// Rival drivers: how an AI car decides where to put itself and how fast to go (src/race.js owns the race, the cars and the lap-time tuning; this file is the head in the helmet).
//
//  - every driver has a temperament (TRAITS): aggression, defending, consistency, nerve under pressure, tyre care, touch in the rain, how late they brake
//  - speed comes from two profiles solved for the car: one on the racing line, one off it. A car that leaves the line to pass or defend is slower through the corner, as in real life,
//    so a dive down the inside costs exit speed and the car outside can cut back
//  - overtaking is planned: judge the closing speed and the next corner, pick a side (inside preferred, blocked lanes avoided), COMMIT to it, finish it or back out and wait
//  - defending is one move to the inside per straight, never once a car is alongside
//  - following closely through a corner costs grip (dirty air); on a straight it gives a tow
//  - pressure from behind, worn tyres and rain all raise the odds of a mistake: a lock-up that runs wide, or a messy exit
window.FRTraits = {
  //            agg   def   cons  nerve tyre  wet   late  start   radio = what the engineer tells you the first time you meet them
  VAR: { style: 'COMPLETE', agg: 0.62, def: 0.6, cons: 0.95, nerve: 0.95, tyre: 0.75, wet: 0.7, late: 0.55, start: 0.7, radio: 'No weak spots. Make the first move count.' },
  OKA: { style: 'ATTACKER', agg: 0.95, def: 0.55, cons: 0.7, nerve: 0.75, tyre: 0.3, wet: 0.55, late: 0.9, start: 0.8, radio: 'Dives late. Cover the inside.' },
  LIN: { style: 'SMOOTH', agg: 0.35, def: 0.4, cons: 0.97, nerve: 0.85, tyre: 1.0, wet: 0.75, late: 0.25, start: 0.4, radio: 'Looks after the tyres. Quick at the end of a stint.' },
  TAN: { style: 'LATE BRAKER', agg: 0.8, def: 0.6, cons: 0.75, nerve: 0.7, tyre: 0.45, wet: 0.5, late: 1.0, start: 0.6, radio: 'Brakes later than anyone. Expect a lock-up under pressure.' },
  MOR: { style: 'TACTICIAN', agg: 0.5, def: 0.75, cons: 0.88, nerve: 0.8, tyre: 0.85, wet: 0.65, late: 0.45, start: 0.5, radio: 'Waits for the tow. Watch the straights.' },
  ALV: { style: 'HOTHEAD', agg: 1.0, def: 0.85, cons: 0.5, nerve: 0.35, tyre: 0.2, wet: 0.35, late: 0.85, start: 0.95, radio: 'Rash under pressure. Stay close and wait for the mistake.' },
  PET: { style: 'THE WALL', agg: 0.3, def: 1.0, cons: 0.85, nerve: 0.9, tyre: 0.6, wet: 0.5, late: 0.5, start: 0.55, radio: 'Defends everything. Try the outside, then cut back.' },
  NOV: { style: 'RAIN MASTER', agg: 0.6, def: 0.45, cons: 0.8, nerve: 0.8, tyre: 0.7, wet: 1.0, late: 0.4, start: 0.45, radio: 'Very fast when it is wet.' },
  BRE: { style: 'ROOKIE', agg: 0.7, def: 0.3, cons: 0.4, nerve: 0.25, tyre: 0.35, wet: 0.3, late: 0.65, start: 0.35, radio: 'Inexperienced. Give some room.' },
};

window.FRDriver = function (c) {
  'use strict';
  const { NS, ST, TR, LD, LK, HALF, LIM, BARL, BARR, clamp, lerp, damp, rnd, R, P, S, PIT, ERS, CMP, DIFF, SET, LIMV, pitLane, others, rawOf, wrapDs, tyrePace, accel, advance, rc, isWet, puff } = c;

  // ---- corners: runs of real bend, so a driver can think "the next corner is a right-hander in 180 m"
  const CORN = [], NEXT = new Int16Array(NS), KS = new Float32Array(NS);
  {
    for (let i = 0; i < NS; i++) { let s = 0; for (let j = -4; j <= 4; j++) s += TR[(i + j + NS) % NS].k; KS[i] = s / 9; }
    const on = (i) => Math.abs(KS[((i % NS) + NS) % NS]) > 0.0075; let s0 = 0; while (s0 < NS && on(s0)) s0++;   // begin on a straight so no corner is split by the seam
    let cur = null;
    for (let n = 0; n <= NS; n++) {
      const i = (s0 + n) % NS, sg = Math.sign(KS[i]);
      if (on(i) && n < NS && (!cur || cur.sign === sg)) { if (!cur) cur = { start: i, end: i, apex: i, sign: sg, turn: 0, kmax: 0 }; cur.end = i; cur.turn += Math.abs(KS[i]) * ST; if (Math.abs(KS[i]) > cur.kmax) { cur.kmax = Math.abs(KS[i]); cur.apex = i; } }
      else if (cur) { if (cur.turn > 0.2) CORN.push(cur); cur = on(i) && n < NS ? { start: i, end: i, apex: i, sign: sg, turn: Math.abs(KS[i]) * ST, kmax: Math.abs(KS[i]) } : null; }
    }
    if (!CORN.length) CORN.push({ start: 0, end: 1, apex: 0, sign: 1, turn: 0, kmax: 0 });
    for (let i = 0; i < NS; i++) { let b = 0, bd = 1e9; CORN.forEach((q, k) => { const d = (q.end - i + NS) % NS; if (d < bd) { bd = d; b = k; } }); NEXT[i] = b; }   // the corner I'm in, or the next one
  }
  const toStart = (u, q) => { const d = ((q.start - u) % NS + NS) % NS; return d > NS - (q.end - q.start + NS) % NS - 1 ? 0 : d * ST; };   // metres to turn-in, 0 while in the corner

  function reset(ai) {
    Object.assign(ai, { atk: null, cool: rnd(0.5, 2.5), defC: -1, defT: 0, defD: 0, press: 0, err: 0, errKind: 0, errSide: 0, errC: -1, form: 1, lane0: ai.d, moved: 0, lastAhead: null, dirty: 0, rejT: 0 });
    newForm(ai);
  }
  // no two laps alike: an inconsistent driver swings by about +-0.8%, a metronome by +-0.1%
  function newForm(ai) { ai.form = 1 + (Math.random() + Math.random() - 1) * 0.009 * (1.1 - ai.R.trait.cons); }

  const keyOf = (o) => (o.pl ? 'P' : o.k);

  function drive(ai, dt, pRaw) {
    const D = DIFF[SET.diff], tr = ai.R.trait, wet = isWet(), i0 = Math.floor(ai.u) % NS, i1 = (i0 + 1) % NS, f = ai.u - Math.floor(ai.u), lvl = SET.diff / 4;
    const cid = NEXT[i0], cn = CORN[cid], dc = toStart(i0, cn), inCorner = dc === 0;
    const lineD = lerp(LD[i0], LD[i1], f), slopeD = clamp((LD[(i0 + 3) % NS] - LD[(i0 - 2 + NS) % NS]) / (5 * ST), -0.16, 0.16);
    const look = Math.floor(ai.u + clamp(ai.v * 0.3 / ST, 2, 12)) % NS;

    // ---- pace: the car's speed profile (dry or wet), slower away from the line, times tyres, form and the level's behaviour around the player
    const rel = (rawOf(ai.lap, ai.u) - pRaw) * ST, band = rel > 0 ? -D.ahead * clamp(rel / 260) : D.hunt * clamp(-rel / 200);
    const pace = ai.form * tyrePace(ai) * (1 + band) * (wet ? 1 + (tr.wet - 0.6) * 0.045 : 1);
    const PL = wet ? ai.PW : ai.P, PO = wet ? ai.PWO : ai.PO, off = clamp((Math.abs(ai.d - lineD) - 1.5) / 3);
    let vT = lerp(lerp(PL[i0], PL[i1], f), lerp(PO[i0], PO[i1], f), off) * pace;
    let dT = lineD, onLine = true;   // onLine: follow the shape of the racing line (feed-forward); otherwise hold a lane

    // off the grid: hold your side of the road, funnel onto the line over the first ~300 m instead of everyone diving for it at once
    if (ai.lap === 0 || (ai.lap === 1 && ai.tDist < 420)) { const w = clamp((ai.tDist - 60) / 300); if (w < 1) { dT = lerp(ai.lane0 * 1.15, lineD, w * w); onLine = false; } }

    if (ai.rejT > 0) { ai.rejT -= dt; dT = Math.max(lineD, HALF - 2.1); onLine = false; }   // out of the pits: stay right until up to speed

    // ---- who is around me
    const inLane = (o) => o.ps >= 2 && !(o.ps === 4 && o.u > PIT.X1 - 14);   // a car leaving the lane is back in play before it reaches the road
    let ahead = null, ads = 1e9, behind = null, bds = -1e9;
    for (const o of others) { if (o === ai || inLane(o)) continue; const ds = wrapDs(ai.u, o.u); if (ds > 0 && ds < ads) { ads = ds; ahead = o; } if (ds <= 0 && ds > bds) { bds = ds; behind = o; } }
    const racing = R.state === 'run' && !ai.ps && R.vsc <= 0 && !ai.finishT;

    // pressure builds while somebody sits in the mirrors and drains away when they drop back
    ai.press = clamp(ai.press + (racing && behind && bds > -16 ? dt : -1.5 * dt), 0, 14);

    // ---- mistakes: one roll of the dice per corner. A lock-up (brakes too late, runs wide) or a scruffy exit (wheelspin, slow away)
    if (ai.err > 0) {
      ai.err -= dt;
      if (ai.errKind === 1) { dT = clamp(lineD * 0.4 - cn.sign * 4.2, -LIM - 0.6, LIM + 0.6); onLine = false; vT *= ai.err > ai.errT * 0.7 ? 1.07 : 0.86; if (puff && ai.err > ai.errT * 0.6 && ai.v > 14) puff(ai); }
      else vT *= 0.88;
    } else if (racing && ai.errC !== cid && dc < 45 && R.t > 6) {
      ai.errC = cid;
      const perLap = (D.mist * 0.8 + 0.035) * (0.35 + 1.3 * (1 - tr.nerve)) * (1 + ai.press * 0.16 * (1.2 - tr.nerve)) * (wet ? 2 - tr.wet : 1) * (1 + 0.5 * clamp(1 - tyrePace(ai) * 1.02, 0, 0.06) * 16);
      if (Math.random() < perLap / CORN.length) { ai.errKind = Math.random() < 0.35 + 0.4 * tr.late ? 1 : 2; ai.err = ai.errT = ai.errKind === 1 ? rnd(1.1, 1.9) : rnd(0.8, 1.4); ai.atk = null; }
    }

    // ---- defending: one move toward the inside of the next corner while a quicker car closes in on a straight, held to the braking zone
    if (ai.defT > 0) {
      ai.defT -= dt; if (inCorner || !behind || bds < -45 || cid !== ai.defC) ai.defT = 0;
      else { dT = ai.defD; onLine = false; }
    } else if (racing && behind && bds < -5.5 && bds > -28 && dc > 45 && dc < 240 && ai.defC !== cid && !ai.atk && behind.v > ai.v - 0.6 && cn.kmax > 0.012) {
      const will = tr.def * (behind.pl ? 0.35 + 0.65 * D.defend : 0.75);
      if (Math.random() < dt * 2.4 * will) { ai.defC = cid; ai.defT = 6; ai.defD = cn.sign * lerp(1.5, LIM * 0.72, tr.def); }
    }

    // ---- attacking
    ai.cool -= dt;
    if (ai.atk) {
      const A = ai.atk, o = others.find((q) => keyOf(q) === A.k); A.t += dt; const ds = o ? wrapDs(ai.u, o.u) : 1e9;
      if (!o || !racing || ds > 80 || A.t > 9) { ai.atk = null; ai.cool = 1 + 3 * (1 - tr.agg); }
      else if (ds < -7.5) { ai.atk = null; ai.cool = 0.4; ai.moved++; }                                                       // done: past and clear
      else if (inCorner && ds > 5.2 && o.v > 12) { ai.atk = null; ai.cool = 0.8 + 2.6 * (1 - tr.agg); }                                  // not alongside at turn-in: tuck back in and think again
      else {
        const w = o.pl ? 3.25 : 3.0, lane = o.d + A.s * w;
        if (Math.abs(lane) > LIM + 0.55) { if (ds > 5.6) { ai.atk = null; ai.cool = 0.5; } else { dT = clamp(lane, -LIM - 0.5, LIM + 0.5); onLine = false; } }   // the door is closed
        else { dT = lane; onLine = false; }
        if (dc < 70 && dc > 0 && A.s === cn.sign && ds < 10) vT *= 1 + 0.028 * tr.late;   // the late-braking lunge down the inside
      }
    }
    const hazard = racing && ahead && ads < 75 && ahead.v < 0.4 * Math.max(ai.v, vT * 0.8) && Math.abs(ahead.d - ai.d) < 3.4;   // stopped or crawling: go round it now, no racecraft needed
    if (!ai.atk && racing && ahead && (hazard || (ai.cool <= 0 && !ai.err && R.t > 4))) {
      const o = ahead, closing = ai.v - o.v, gap = ads - 5.6, tow = ai.draft > 0.3, want = vT - o.v;
      const reach = 3.5 + Math.max(0, closing) * 1.5 + tr.agg * 9 + (tow ? 5 : 0) + (o.err > 0 ? 14 : 0);
      const place = !inCorner && dc > 28 ? 1 : tr.agg > 0.75 && closing > 2.5 ? 0.5 : 0;   // straights and braking zones; only the bold try it mid-corner
      if (hazard || (gap < reach && place && (closing > 0.4 - tr.agg || want > 0.8 || o.err > 0))) {
        let best = 0, bc = 1e9;
        for (const s of [-1, 1]) {
          const lane = o.d + s * (o.pl ? 3.25 : 3.0); if (Math.abs(lane) > LIM + 0.4) continue;
          let q = Math.abs(lane - ai.d) * 0.45 + (dc < 190 && s !== cn.sign ? 1.7 - tr.agg * 0.7 : 0) + (ai.lastSide === -s && ai.lastK === keyOf(o) ? 0.6 : 0);
          for (const z of others) { if (z === ai || z === o) continue; const dz = wrapDs(ai.u, z.u); if (dz > -8 && dz < ads + 16 && Math.abs(z.d - lane) < 2.5) q += 6; }
          if (q < bc) { bc = q; best = s; }
        }
        if (best && (hazard || bc < 3.2 + tr.agg * 2.2)) { ai.atk = { k: keyOf(o), s: best, t: 0 }; ai.lastSide = best; ai.lastK = keyOf(o); ai.defT = 0; }
        else ai.cool = 0.3;
      }
    }

    // ---- traffic: brake for a car in my lane, share the road with a car beside me
    let draft = 0, side = 0, sideN = 0, dirty = 0, lW = -99, rW = 99, pinch = 99;
    for (const o of others) {
      if (o === ai) continue; const ds = wrapDs(ai.u, o.u), dd = o.d - ai.d, add = Math.abs(dd);
      if (ai.ps && o.ps && (ai.ps === 1 || ai.ps === 4)) { if (ds > 0 && ds < 40) vT = Math.min(vT, Math.sqrt(o.v * o.v + 2 * 18 * Math.max(0, ds - 9)) - (ds < 7 ? 3 : 0)); continue; }   // one at a time in and out of the lane
      if (ai.ps >= 2) { if (ds > 0 && ds < 30 && add < 2.0) vT = Math.min(vT, Math.sqrt(o.v * o.v + 2 * 20 * Math.max(0, ds - 6))); continue; }   // pit lane: just don't run into the car in front
      if (inLane(o)) continue;
      const wd = o.pl ? 3.25 : 3.0;
      const drift = Math.max(0, dd > 0 ? ai.dv - (o.dv || 0) : (o.dv || 0) - ai.dv) * 0.35;   // how much closer the two will be in a moment
      if (ds > -7 && ds < 6.4 && add < wd + 0.15 + drift) {   // overlapped: nobody turns in on anybody
        const away = dd > 0 ? -1 : 1, want = o.d + away * wd; if (away > 0) lW = Math.max(lW, want); else rW = Math.min(rW, want); if (ds > -2) pinch = Math.min(pinch, o.v);
        if (Math.abs(want) <= LIM + 0.55) { side += want; sideN++; }
        else { side += Math.sign(want) * (LIM + 0.55); sideN++; if (ds > 0.5) vT = Math.min(vT, Math.max(0, o.v - 2.5)); }   // squeezed: drop in behind
        continue;
      }
      if (ds > 0 && ds < 60) {
        if (add < 2.35) {
          const room = inCorner || dc < 40 ? 0.035 * ai.v * (1.25 - tr.agg) : 0, g = ds - 5.5 - room;   // a little more respect through the corners
          vT = Math.min(vT, g > 0 ? Math.sqrt(o.v * o.v + 2 * ai.brk * 0.8 * g) : Math.max(ai.atk && o.v < 8 ? 5 : 0, o.v + 1.6 * g));   // round a stopped car: keep rolling so the steering works
        }
        if (add < 1.7 && o.v > 25 && ds > 4 && ds < 38) draft = Math.max(draft, 1 - ds / 38);
        if (add < 3.5 && ds < 24) dirty = Math.max(dirty, 1 - ds / 24);
      }
    }
    if (sideN) { dT = side / sideN; onLine = false; if (lW > rW + 0.5 && pinch < 99) vT = Math.min(vT, Math.max(6, pinch - 3)); }   // three abreast without the room: the car in the middle backs out
    ai.draft = damp(ai.draft, draft, 3, dt); ai.dirty = damp(ai.dirty, dirty, 4, dt);
    if (LK[i0] > 0.006) vT *= 1 - 0.022 * ai.dirty;   // turbulent air: less downforce behind another car in a corner

    // ---- blue flag: a car a lap up is right behind me: lift a touch and give it the other side of the road
    ai.blue = 0;
    if (R.state === 'run' && !ai.ps) {
      const me = rawOf(ai.lap, ai.u);
      for (const o of others) { if (o === ai) continue; const oRaw = o.pl ? pRaw : rawOf(o.lap, o.u), ds = wrapDs(ai.u, o.u); if (oRaw - me > NS * 0.5 && ds < -2 && ds > -70) { ai.blue = 1; ai.atk = null; onLine = false; dT = clamp(o.d + (o.d > ai.d ? -3.4 : 3.4), -LIM, LIM); if (LK[look] < 0.008) vT *= 0.94; break; } }
    }
    const lim = Math.min(LIM + 0.6, (ai.d > 0 ? BARR[i0] : BARL[i0]) - 1.4); dT = clamp(dT, -lim, lim);

    // ---- pit stop: in on the right before the line, the lane at 80 km/h, the team's box, out again
    if (!ai.ps && ai.pitLap && !ai.pitted && ai.lap === ai.pitLap && !R.leaderT && R.state === 'run' && ai.u > NS - 45) ai.ps = 1;
    if (ai.ps) {
      const ln = pitLane(clamp(ai.u, 0, PIT.X1 + 1)), lin = ln[0], lout = ln[1], fast = lin + 1.15;   // the fast lane along the pit wall: clear of a car in the boxes
      ai.atk = null; onLine = false;
      if (ai.ps === 1) {
        if (ai.u < NS / 2) ai.ps = 2;
        else { dT = HALF - 1.2; vT = Math.min(vT, Math.sqrt(LIMV * LIMV + 2 * 26 * Math.max(0, (NS - ai.u) * ST))); }
      }
      if (ai.ps === 2) {
        const toBox = (ai.box - ai.u) * ST; dT = toBox < 9 ? lout - 1.25 : fast;
        vT = Math.min(vT, LIMV, Math.sqrt(2 * 14 * Math.max(0, toBox)) + 0.4);
        if (toBox < 1.6 && ai.v < 4) { ai.ps = 3; ai.v = 0; ai.stopT = Math.random() < 0.08 ? rnd(3.4, 5) : rnd(2.0, 2.7); ai.stopDur = ai.stopT; }   // now and then a sticking wheel nut
      } else if (ai.ps === 3) {
        dT = ai.d; vT = 0; ai.v = 0; ai.stopT -= dt;
        if (ai.stopT <= 0) { ai.ps = 4; ai.pitted = true; ai.cmp = ai.nextCmp; if (!ai.used.includes(ai.cmp)) ai.used += ai.cmp; ai.tDist = 0; ai.wearD = 0; if (ai.car.setCompound) ai.car.setCompound(ai.cmp); rc('PIT STOP  ·  ' + ai.R.code + '  ·  ' + ai.stopDur.toFixed(1) + ' S  ·  ' + CMP[ai.cmp].name + 'S', ''); }
      } else if (ai.ps === 4) {
        dT = ai.u < ai.box + 7 ? lerp(lout - 1.25, fast, clamp((ai.u - ai.box) / 7)) : ai.u < PIT.X0 ? fast : (lin + lout) / 2;
        if (ai.u < PIT.X1 - 6) vT = Math.min(vT, LIMV);
        if (ai.u > PIT.X1 + 1 && ai.u < NS / 2) { ai.ps = 0; ai.rejT = 1.6; }
      }
    }
    if (R.vsc > 0 && !ai.ps) vT = Math.min(vT, 36);   // Virtual Safety Car delta (~130 km/h)
    if (ai.finishT && !ai.ps) vT *= 0.8;              // cool-down lap
    ai.grass = !ai.ps && Math.abs(ai.d) > HALF + 0.6 ? 1 : 0; if (ai.grass) { vT = Math.min(vT, 22); dT = clamp(LD[i0], -3, 3); onLine = false; }

    // ---- longitudinal: engine, battery, tow, slope; brakes
    const slope = Math.atan2(TR[i1].h - TR[i0].h, ST), fight = !!ai.atk || ai.defT > 0 || draft > 0.05 || (racing && behind && bds > -22);
    ai.dep = !ai.ps && ai.v < vT && ai.v > 20 && LK[look] < 0.004 && (inCorner || dc > 40) && ai.bat > (fight || ai.ot ? 0.01 : 0.35) ? 1 : 0;
    const trac = wet && ai.v < 26 ? 0.84 + 0.12 * tr.wet : 1; let a;
    if (ai.v < vT) a = accel(ai.v, ai.vtop * (1 + 0.035 * ai.draft + (ai.dep ? ERS.vtop : 0)), ai.acc * trac) - 12.5 * Math.sin(slope) + 1.6 * ai.draft + (ai.dep ? (ai.ot ? ERS.accOT : ERS.acc) : 0);
    else a = -Math.min((ai.brk + 10) * (wet ? 0.86 : 1), (ai.v - vT) * 7 + 3);
    if (ai.dep) ai.bat = Math.max(0, ai.bat - dt * (ai.ot ? ERS.drainOT : ERS.drain));
    else if (a < -6 && ai.v > 8) ai.bat = Math.min(1, ai.bat + dt * ERS.harvestBrk);
    else if (ai.v >= vT && ai.v > 18) ai.bat = Math.min(1, ai.bat + dt * ERS.harvestLift);
    if (ai.grass) a -= 6 + ai.v * 0.2;
    ai.a = damp(ai.a, a, 12, dt); ai.v = Math.max(0, ai.v + a * dt);

    // ---- lateral: track the line's own shape when on it, otherwise ease into the chosen lane; never faster sideways than the speed allows
    if (ai.ps >= 2) { ai.dv = 0; ai.d = damp(ai.d, dT, 5, dt); }   // in the pit lane: follow the lane
    else {
      const maxLat = Math.min(5.5, 0.5 + 0.13 * ai.v), near = onLine ? 1 - clamp((Math.abs(dT - ai.d) - 1.2) / 2.5) : 0, ff = slopeD * ai.v * near;
      const want = clamp((dT - ai.d) * (1.5 + 0.7 * near), -maxLat, maxLat) + ff;
      ai.dv = damp(ai.dv, want, sideN ? 7 : 4.5 + 3 * near, dt); ai.d += ai.dv * dt;
      const wall = (ai.d > 0 ? BARR[i0] : BARL[i0]) - 1.15; if (Math.abs(ai.d) > wall) { ai.d = Math.sign(ai.d) * wall; ai.dv = 0; ai.v *= Math.exp(-1.5 * dt); }
    }
    advance(ai, dt);
  }

  return { drive, reset, newForm, corners: CORN, next: NEXT };
};
