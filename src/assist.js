// Racing line + driving aids (circuits only; phone and desktop).
//
// RACING LINE (L): a ribbon on the road along the minimum-curvature line the rivals drive (race.js LD), coloured by what to do about it at YOUR speed:
//   pale = flat out, yellow = lift / brake lightly, red = brake hard (the harder the braking needed, the stronger the colour). It follows your speed: the faster you are against the safe speed of the road ahead, the more of it turns yellow. The colour comes from the deceleration you would still need to be down to the safe corner speed
//   at that point (the same speed profile the braking aid uses), so it turns red where you should start braking, like the dynamic line in the F1 games.
// DRIVING AIDS (H cycles off / low / high):
//   steering: lane keeping on the racing line. Feed-forward = the line's curvature a moment ahead (the steering lags ~0.3 s), feedback = damped correction of the sideways error and of
//   the direction the car is TRAVELLING (not pointing: at speed the two differ by the sideslip). The curvature wanted is converted to the exact steering command this car's model needs.
//   The more you steer yourself, the less it does, so you always keep the wheel.
//   traffic: moves off the line to pass a car ahead, leaves room to a car alongside, brakes when there is no way past.
//   braking: brakes (proportionally) and lifts before corners so you arrive at, or under, the safe corner speed; low only steps in when you are well over it.
// A lap (or race) driven with the aids on is never saved as a record (game.js / race.js check S.asst / S.asstTot).
window.FRAssist = function (G) {
  'use strict';
  const { T, scene, TR, NS, TLEN, HALF, bankOff, clamp, RACE, S, TU, tyreGrip, ref } = G;
  const ST = TLEN / NS, LD = RACE.LD, AIM = HALF - 3.3;   // the steering aims a little inside the drawn line (which touches within 1.5 m of the edge): a fast car overshoots
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const touch = !!window.FR_TOUCH;
  const A = { cap: 0.76, level: +store.get('fr.assist', touch ? '2' : '0') | 0, lineOn: store.get('fr.line', '1') !== '0', onChange: null };
  A.level = clamp(A.level, 0, 2);
  const NAMES = ['OFF', 'LOW', 'HIGH'];
  A.name = () => NAMES[A.level];
  A.setLevel = (n) => { A.level = ((n % 3) + 3) % 3; store.set('fr.assist', String(A.level)); if (A.onChange) A.onChange(); return A.level; };
  A.setLine = (on) => { A.lineOn = !!on; store.set('fr.line', on ? '1' : '0'); if (A.onChange) A.onChange(); return A.lineOn; };

  // the line the steering follows: the racing line pulled in from the edges, and its signed curvature (+ = right turn): the track's own curvature carried by the offset, plus the offset's second derivative
  const AIMD = new Float32Array(NS), KL = new Float32Array(NS);
  // a circular running average over +-m samples
  const smooth = (a, m) => { const o = a.slice(); for (let i = 0; i < NS; i++) { let q = 0; for (let j = -m; j <= m; j++) q += o[(i + j + NS) % NS]; a[i] = q / (2 * m + 1); } };
  for (let i = 0; i < NS; i++) AIMD[i] = clamp(LD[i], -AIM, AIM);
  smooth(AIMD, 5); smooth(AIMD, 5);   // the drawn line crosses the road in about a second through a fast S: too quick for the steering, which then swung past it and off the far side
  for (let i = 0; i < NS; i++) { const a0 = AIMD[(i - 3 + NS) % NS], a1 = AIMD[i], a2 = AIMD[(i + 3) % NS], kc = TR[i].k; KL[i] = kc / (1 - a1 * kc) + (a2 - 2 * a1 + a0) / (9 * ST * ST); }
  // how sharply the followed line bends around each point (a short average takes out the ripple of the second derivative, then the sharpest bit within ~8 m)
  const KS = new Float32Array(NS), KM = new Float32Array(NS);
  for (let i = 0; i < NS; i++) { let q = 0; for (let m = -3; m <= 3; m++) q += KL[(i + m + NS) % NS]; KS[i] = Math.abs(q / 7); }
  for (let i = 0; i < NS; i++) for (let m = -4; m <= 4; m++) KM[i] = Math.max(KM[i], KS[(i + m + NS) % NS]);
  smooth(KL, 3);

  // the safe speed at every point: matches the car's current garage setup (TU.steer, TU.yawMax, TU.brake) so custom setups get accurate braking zones.
  const P = new Float32Array(NS), PM = new Float32Array(NS);   // P: on the line; PM: holding a place on the road through the bend (in traffic)
  // the bend of the road itself, smoothed (steering into a step in the curvature throws the car wide)
  const KC = new Float32Array(NS); for (let i = 0; i < NS; i++) { let q = 0; for (let m = -5; m <= 5; m++) q += TR[(i + m + NS) % NS].k; KC[i] = q / 11; }
  const TK = new Float32Array(NS); for (let i = 0; i < NS; i++) for (let m = -3; m <= 3; m++) TK[i] = Math.max(TK[i], Math.abs(TR[(i + m + NS) % NS].k));
  function solve(P, bend) {
    const yawMax = (v) => Math.min(TU.yawMax || 1.35, (v * Math.tan((TU.steer || 0.42) / (1 + v / 17))) / 3.4);
    const brkCap = Math.max(20, (TU.brake || 48) * 0.625);
    const vTop = Math.max(70, (TU.vmax || 62) * 1.15);
    for (let i = 0; i < NS; i++) {
      const kk = bend(i);
      const cap = A.cap * (1 + 1.6 * (TR[i].bf || 0)); let lo = 5, hi = vTop;
      if (kk * hi <= cap * yawMax(hi)) { P[i] = hi; continue; }
      for (let n = 0; n < 22; n++) { const m = (lo + hi) / 2; if (kk * m <= cap * yawMax(m)) lo = m; else hi = m; }
      P[i] = lo;
    }
    for (let pass = 0; pass < 2; pass++) for (let i = NS - 1; i >= 0; i--) { const j = (i + 1) % NS; P[i] = Math.min(P[i], Math.sqrt(P[j] * P[j] + 2 * brkCap * ST)); }
  }
  // the line the aids steer, not the bend at the middle of the road: that is far tighter and made them crawl through hairpins
  const build = () => solve(P, (i) => KM[i]);
  // How hard the aids corner is set per circuit, so that holding the throttle on HIGH laps about 6% off this circuit's reference: a clean, decent lap that you can still beat by driving yourself.
  function rebuild() {
    if (!ref) { build(); solve(PM, (i) => TK[i]); return; }
    let lo = 0.5, hi = 0.95;
    for (let n = 0; n < 7; n++) { A.cap = (lo + hi) / 2; build(); if (RACE.lapTime(P, 1, 1) > ref * 1.06) lo = A.cap; else hi = A.cap; }
    solve(PM, (i) => TK[i]);
  }
  rebuild();
  A.build = build; A.rebuild = rebuild;

  // Traffic: the line is only right on an empty road. Among other cars the aids stop following it (it sweeps from one side of the
  // road to the other, across whoever is alongside) and hold a place on the road instead: hold = how much (0..1), place = where (m from the middle, + = right). block = the braking needed if there is no way past.
  let hold = 0, place = 0, block = 0;
  const ROOM = 2.7, EDGE = HALF - 1.3;
  function traffic(i0, d, v) {
    const near = []; block = 0;
    for (const c of RACE.ais) {
      if (!c.on || c.ps >= 2) continue;
      let k = c.u - i0; if (k > NS / 2) k -= NS; else if (k < -NS / 2) k += NS;
      const ds = k * ST, cl = v - c.v; if (ds > -6.5 && ds < Math.max(13, cl * 1.9 + 9)) near.push({ ds, d: c.d, cl });
    }
    const line = AIMD[(i0 + 4) % NS]; let want = line;
    if (near.length) {
      // candidate places on the road: the line itself, where you are, and either side of each car; the cheapest one nobody is in
      const opts = [line, clamp(d, -EDGE, EDGE)]; near.forEach((c) => { opts.push(c.d + ROOM, c.d - ROOM); });
      let best = 1e9;
      for (const o of opts) {
        if (Math.abs(o) > EDGE + 0.01) continue; let cost = Math.abs(o - line) * 0.25 + Math.abs(o - d) * 0.45;
        for (const c of near) {
          const over = Math.max(0, ROOM - 0.1 - Math.abs(o - c.d)); cost += over * (c.ds < 7 ? 9 : 5);
          if (c.ds < 7 && c.ds > -6.5 && (o - c.d) * (d - c.d) < 0 && Math.abs(d - c.d) > 0.8) cost += 30;   // never across the nose of a car alongside
        }
        if (cost < best) { best = cost; want = o; }
      }
      for (const c of near) if (c.ds > 4.5 && c.cl > 0 && Math.abs(d - c.d) < 2.1) block = Math.max(block, (c.cl * c.cl) / (2 * Math.max(0.8, c.ds - 6.5)));
    }
    const busy = near.length && (Math.abs(want - line) > 0.4 || near.some((c) => c.ds < 9 && Math.abs(c.d - line) < 5.5));
    if (hold < 0.05) place = d;
    hold += ((busy ? 1 : 0) - hold) * (busy ? 6 : 1.4) / 60; place += clamp(want - place, -5 / 60, 5 / 60);   // moves over at 5 m/s at most
  }

  A.P = P;   // exposed for tests / tuning
  // ---- driving aids -----------------------------------------------------------------------------------------------------------------------------
  // called every physics step with what the player is asking for (steering -1..1); returns { steer, w, brake } or null when the aids do nothing now
  A.step = (playerSteer) => {
    if (!A.level) return null;
    const fwx = Math.cos(S.h), fwz = -Math.sin(S.h), rtx = Math.sin(S.h), rtz = Math.cos(S.h), vf = S.vx * fwx + S.vz * fwz;
    if (vf < 6) { hold = 0; return null; }   // crawling, reversing, on the grid: all yours
    const hi = A.level >= 2, i0 = S.hint;
    // steering: where the car is against the (inset) line, which way it is TRAVELLING against the line, and what the line does a moment ahead
    const sp = Math.hypot(S.vx, S.vz), ux = S.vx / sp, uz = S.vz / sp, t0 = TR[i0], j2 = (i0 + 2) % NS, t2 = TR[j2];
    const d0 = (S.x - t0.x) * t0.rx + (S.z - t0.z) * t0.rz; traffic(i0, d0, vf);
    const l0 = AIMD[i0] + (place - AIMD[i0]) * hold, l2 = AIMD[j2] + (place - AIMD[j2]) * hold, px = t0.x + t0.rx * l0, pz = t0.z + t0.rz * l0, e = d0 - l0;   // + = right of the line
    let tx = t2.x + t2.rx * l2 - px, tz = t2.z + t2.rz * l2 - pz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const sinPsi = ux * -tz + uz * tx;   // + = travelling to the right of the line's direction
    const jf = (i0 + Math.round(clamp((sp * 0.4) / ST, 1, 40))) % NS, kc = KC[jf], kff = KL[jf] + (kc / (1 - place * kc) - KL[jf]) * hold, WN = 1.2 - 0.15 * hold, kappa = kff - (2 * WN * sp * sinPsi + WN * WN * e) / (sp * sp) + 0.4 * (kff - S.yaw / sp);   // critically damped: e'' = -2 wn e' - wn2 e; the last part unwinds a car still turning after the bend has ended
    const ang = Math.atan(kappa * 3.4), steer = clamp((ang * (1 + vf / 17)) / (TU.steer * Math.max(0.5, tyreGrip())), -1, 1);   // wheelbase 3.4: yaw = v tan(angle) / 3.4
    const w = (hi ? 0.9 : 0.55) * (1 - 0.85 * Math.min(1, Math.abs(playerSteer)));
    // braking: the most deceleration still needed to be down to the line's safe speed at any point ahead (it is the profile's own braking, so on the limit it asks for ~34 m/s2)
    const margin = (hi ? 1.0 : 1.05) * clamp(tyreGrip() / 0.97, 0.7, 1),   // slower on worn tyres and in the wet
       K = Math.min(NS - 1, Math.ceil((vf * vf / 40 + 12) / ST)), v2 = vf * vf; let need = 0;
    for (let k = 0; k <= K; k++) { const pk = (i0 + k) % NS, pj = (P[pk] + (Math.min(P[pk], PM[pk]) - P[pk]) * hold) * margin; if (v2 > pj * pj) need = Math.max(need, (v2 - pj * pj) / (2 * Math.max(4, k * ST - 2))); }
    if (block > 3) need = Math.max(need, Math.min(30, block));
    const brake = clamp((need * 1.25) / TU.brake, 0, hi ? 1 : 0.7);
    return { steer, w, brake: brake > 0.03 ? brake : 0 };
  };

  // ---- the racing line ribbon ---------------------------------------------------------------------------------------------------------------------
  const K = 150, BACK = 3, HW = 0.4;   // samples drawn (~300 m), samples behind the car, half width (m)
  const pos = new Float32Array(K * 2 * 3), col = new Float32Array(K * 2 * 4), idx = [];
  for (let k = 0; k < K - 1; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)); geo.setAttribute('color', new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage)); geo.setIndex(idx);
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new T.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; mesh.userData.dyn = true; scene.add(mesh);
  const U = new Float32Array(K);   // colour demand per drawn sample
  const W0 = [0.93, 0.95, 1.0], Y0 = [1.0, 0.87, 0.42], R0 = [1.0, 0.4, 0.36];   // pale on purpose: soft white = flat out, pastel yellow = lift / light braking, pastel red = brake hard
  const mix = (a, b, f, o) => { o[0] = a[0] + (b[0] - a[0]) * f; o[1] = a[1] + (b[1] - a[1]) * f; o[2] = a[2] + (b[2] - a[2]) * f; }, c3 = [0, 0, 0];
  A.draw = (show) => {
    const on = show && A.lineOn && !S.inPit; mesh.visible = on; if (!on) return;
    const v = Math.max(0, S.vx * Math.cos(S.h) + S.vz * -Math.sin(S.h)), v2 = v * v, i0 = (S.hint - BACK + NS) % NS;
    for (let k = 0; k < K; k++) {
      const j = (i0 + k) % NS, t = TR[j], d = LD[j], l = d - HW, r = d + HW, p = k * 6;
      pos[p] = t.x + t.rx * l; pos[p + 1] = t.h + bankOff(t, l) + 0.05; pos[p + 2] = t.z + t.rz * l;
      pos[p + 3] = t.x + t.rx * r; pos[p + 4] = t.h + bankOff(t, r) + 0.05; pos[p + 5] = t.z + t.rz * r;
      // the colour follows YOUR speed against what each point can take (u: 0 = pale, .5 = yellow, 1 = red). Two parts: the braking still needed to be at the safe speed there (a firm stop is red),
      // and how much faster than the safe speed you are right now, a faint tint over the whole stretch you are too fast for. Below the safe speed the line is plain pale.
      const dist = Math.max(6, (k - BACK) * ST + 4), pj = P[j], need = v2 > pj * pj ? (v2 - pj * pj) / (2 * dist) : 0;   // m/s2 still needed to be at the safe speed here
      const gap = v > pj ? (v - pj) / Math.max(v, 15) : 0;   // how far over the safe speed you are, as a share of your speed
      const br = need / 16;   // the braking needed as a share of a firm stop (16 m/s2, about a third of what the brakes can do): the braking zone itself is the part where it passes 1
      U[k] = Math.max(br < 0.55 ? Math.max(0, br - 0.3) * 2 : 0.5 + Math.min(1, (br - 0.55) / 0.45) * 0.5, 0.35 * Math.min(1, gap / 0.3));   // 0.3..0.55 pale to yellow, 0.55..1 yellow to red
    }
    // warning: a braking zone ahead tints the line before it as yellow, over the next ~2.5 s of driving, so the faster you go the earlier (and the longer, in metres) the line in front of you changes
    const Hs = Math.min(100, Math.max(8, (v * 2.5) / ST));
    for (let k = K - 2; k >= 0; k--) U[k] = Math.max(U[k], Math.min(0.55, U[k + 1]) - 0.55 / Hs);
    for (let k = 0; k < K; k++) {
      const u = U[k];
      if (u < 0.5) mix(W0, Y0, u * 2, c3); else mix(Y0, R0, (u - 0.5) * 2, c3);
      const al = 0.34 + 0.26 * u;   // and the stronger the demand, the stronger the line
      const fade = clamp((k - BACK - 1) / 3, 0, 1) * Math.min(1, (K - 1 - k) / 30), q = k * 8;   // it starts at the nose: drawn over the road, it would also show on the car's floor
      col[q] = col[q + 4] = c3[0]; col[q + 1] = col[q + 5] = c3[1]; col[q + 2] = col[q + 6] = c3[2]; col[q + 3] = col[q + 7] = al * fade;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  };
  return A;
};
