// Race weekend: an AI field of up to nine rivals, a grid start under five red lights, positions, gaps, laps, slipstream, contact,
// a live standings tower, a circuit map and a results screen. Practice mode keeps the old free test drive (no rivals).
//
// AI model: every rival rides a precomputed racing line (minimum-curvature relaxation inside the road), with a speed profile built
// from the same limits the player's car has (yaw-rate cap of the arcade model, top speed, braking), scaled by the driver's skill and
// the chosen difficulty. On top of that each car reacts to the cars around it: it lifts behind a slower car, picks a side to pass,
// keeps a car's width away when alongside, and gets a tow in the slipstream. Contact between any two cars (the player included) is
// resolved as two-circle bodies with a soft inelastic impulse. Cars are positioned along the track (u = sample index, d = lateral
// offset), so they can never tunnel through a wall or fall off the bridge.
window.FRRace = function (G) {
  'use strict';
  const { T, scene, TR, NS, TLEN, HALF, BARL, BARR, bankOff, clamp, lerp, damp, angDiff, rnd, W, S, AUD, toast, camera, ERS, CMP, PIT, pitLane, setFlagLights } = G;
  const PI = Math.PI, ST = TLEN / NS, $ = (id) => document.getElementById(id);
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };

  // ------------------------------------------------------------------ settings (menu)
  // Five levels. ratio = the fastest rival's lap over a reference lap driven in the player's own car on that circuit (CIR.ref: a
  // scripted driver at the car's limit, ~what a very good human manages). Each level has a corner speed (cap: share of the yaw
  // limit; ~0.85 is where the player's car really corners), a top speed (vtop: x the player's real top speed) and braking; the lap
  // is then matched with caution around the slow corners (earlier braking, later throttle: where a human loses time too), and only
  // if that is not enough with top speed. So from Pro up rivals are as quick as you on the straights and through the apex: you beat
  // them on the brakes and on the exits. Racecraft scales too: react = start reaction (s), ahead = eases off when leading you,
  // hunt = pushes when behind you, mist = mistakes per lap (runs wide), defend = covers your line when you close in, grid = where
  // you start (0 pole .. 1 back), spread = pace gap between the best and worst rival.
  const DIFF = [
    { name: 'ROOKIE', cap: 0.75, ratio: 1.18, vtop: 0.9, brk: 30, acc: 0.88, react: [0.38, 0.75], ahead: 0.035, hunt: 0.01, mist: 0.35, defend: 0, grid: 0.3, spread: 0.05 },
    { name: 'AMATEUR', cap: 0.8, ratio: 1.1, vtop: 0.95, brk: 34, acc: 0.94, react: [0.28, 0.55], ahead: 0.02, hunt: 0.01, mist: 0.2, defend: 0, grid: 0.5, spread: 0.035 },
    { name: 'PRO', cap: 0.85, ratio: 1.04, vtop: 0.98, brk: 38, acc: 0.98, react: [0.2, 0.4], ahead: 0.008, hunt: 0.01, mist: 0.08, defend: 0.5, grid: 0.6, spread: 0.025 },
    { name: 'ELITE', cap: 0.88, ratio: 1.0, vtop: 1.0, brk: 40, acc: 1.0, react: [0.15, 0.28], ahead: 0, hunt: 0.012, mist: 0.03, defend: 0.85, grid: 0.8, spread: 0.015 },
    { name: 'LEGEND', cap: 0.92, ratio: 0.97, vtop: 1.01, brk: 42, acc: 1.02, react: [0.11, 0.2], ahead: 0, hunt: 0.016, mist: 0, defend: 1, grid: 1, spread: 0.01 },
  ];
  const OPT = { mode: ['race', 'quali', 'practice'], ai: [3, 5, 7, 9], laps: [3, 5, 8, 12], diff: [0, 1, 2, 3, 4], tyre: ['S', 'M', 'H'] };
  const LITE = window.FR_LITE | 0;   // phone / tablet profile: rivals are built when a race needs them, and the default field is smaller
  const SET = Object.assign({ mode: 'race', ai: LITE ? 5 : 7, laps: 5, diff: 2 }, store.get('fr.race', {}));
  if (!SET.lv) { if (SET.diff === 2) SET.diff = 3; SET.lv = 2; store.set('fr.race', SET); }   // 3 levels became 5: the old HARD (too easy) moves up to ELITE
  Object.keys(OPT).forEach((k) => { if (!OPT[k].includes(SET[k])) SET[k] = OPT[k][k === 'mode' ? 0 : k === 'diff' ? 2 : 1]; });

  // ------------------------------------------------------------------ the field: invented teams and drivers
  const ROSTER = [
    { code: 'VAR', driver: 'L. VARGA', team: 'VECTOR', skill: 1.0, pal: { body: '#1d3fbf', swoosh: '#0b1640', accent: '#ffd23a', trim: '#ffffff', num: '3' }, visor: 0xffc02a },
    { code: 'OKA', driver: 'M. OKAFOR', team: 'IRONSIDE', skill: 0.992, pal: { body: '#ff7a1a', swoosh: '#14223f', accent: '#38c6ff', trim: '#ffffff', num: '11' }, visor: 0x38c6ff },
    { code: 'LIN', driver: 'S. LINDQVIST', team: 'NORDLICHT', skill: 0.985, pal: { body: '#c3c8cf', swoosh: '#12161c', accent: '#00d2be', trim: '#eef1f5', num: '21' }, visor: 0x00d2be },
    { code: 'TAN', driver: 'R. TANAKA', team: 'SCARLET', skill: 0.978, pal: { body: '#c8102e', swoosh: '#1a1a1a', accent: '#ffffff', trim: '#f2f2f2', num: '8' }, visor: 0xff3030 },
    { code: 'MOR', driver: 'D. MOREAU', team: 'VIRIDIAN', skill: 0.97, pal: { body: '#0f6b4a', swoosh: '#062a1e', accent: '#c9f24a', trim: '#f0f5ea', num: '27' }, visor: 0xc9f24a },
    { code: 'ALV', driver: 'J. ALVAREZ', team: 'HALCYON', skill: 0.963, pal: { body: '#5a2ca0', swoosh: '#160b2e', accent: '#ff4fa3', trim: '#f4eefc', num: '15' }, visor: 0xff4fa3 },
    { code: 'PET', driver: 'K. PETROV', team: 'SABLE', skill: 0.955, pal: { body: '#26282d', swoosh: '#0b0b0d', accent: '#ffcc00', trim: '#d8d8d8', num: '30' }, visor: 0xffcc00 },
    { code: 'NOV', driver: 'A. NOVAK', team: 'COBALT', skill: 0.948, pal: { body: '#13a6d8', swoosh: '#0a2b4a', accent: '#ffffff', trim: '#ffffff', num: '42' }, visor: 0x2ad0ff },
    { code: 'BRE', driver: 'T. BRENNAN', team: 'AURUM', skill: 0.94, pal: { body: '#f2c230', swoosh: '#2a2a2a', accent: '#e8401a', trim: '#2a2a2a', num: '19' }, visor: 0xe8401a },
  ];
  ROSTER.forEach((r) => { r.trait = window.FRTraits[r.code]; });   // temperament (src/driver.js)
  const PLAYER_ROW = { code: 'YOU', driver: 'YOU', team: '', colour: '#ffffff' };

  // ------------------------------------------------------------------ racing line: minimum curvature inside the road
  // Projected Gauss-Seidel on the second difference: each point moves (along the track normal only) to (4(p-1 + p+1) - (p-2 + p+2)) / 6,
  // the minimiser of the squared curvature around it, then is clamped to the road. Coarse spacing first, then finer. Wide entry, apex, wide exit.
  const LIM = HALF - 1.55, LD = new Float32Array(NS);
  {
    const X = (j) => TR[j].x + TR[j].rx * LD[j], Z = (j) => TR[j].z + TR[j].rz * LD[j];
    for (const [m, it] of [[8, 400], [4, 400], [2, 600], [1, 800]]) for (let n = 0; n < it; n++) for (let i = 0; i < NS; i++) {
      const a = (i - m + NS) % NS, b = (i + m) % NS, a2 = (i - 2 * m + NS) % NS, b2 = (i + 2 * m) % NS, t = TR[i];
      const mx = (4 * (X(a) + X(b)) - (X(a2) + X(b2))) / 6, mz = (4 * (Z(a) + Z(b)) - (Z(a2) + Z(b2))) / 6;
      LD[i] = clamp((mx - t.x) * t.rx + (mz - t.z) * t.rz, -LIM, LIM);
    }
  }
  const SL = new Float32Array(NS);   // length of each racing-line segment (shorter than the centre line through corners)
  for (let i = 0; i < NS; i++) { const j = (i + 1) % NS; SL[i] = Math.hypot(TR[j].x + TR[j].rx * LD[j] - TR[i].x - TR[i].rx * LD[i], TR[j].z + TR[j].rz * LD[j] - TR[i].z - TR[i].rz * LD[i]); }
  const LK = new Float32Array(NS);   // |curvature| of the racing line (Menger curvature over +-3 samples)
  for (let i = 0; i < NS; i++) {
    const a = (i - 3 + NS) % NS, b = (i + 3) % NS, P = (j) => [TR[j].x + TR[j].rx * LD[j], TR[j].z + TR[j].rz * LD[j]], A = P(a), B = P(i), C = P(b);
    const ab = Math.hypot(B[0] - A[0], B[1] - A[1]), bc = Math.hypot(C[0] - B[0], C[1] - B[1]), ac = Math.hypot(C[0] - A[0], C[1] - A[1]), cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    LK[i] = ab * bc * ac > 1e-6 ? Math.abs(2 * cr / (ab * bc * ac)) : 0;
  }
  { const tmp = new Float32Array(NS); for (let i = 0; i < NS; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += LK[(i + j + NS) % NS]; tmp[i] = s / 5; } LK.set(tmp); }
  // the player's car turns at most this fast (rad/s) at speed v: the arcade model's steering lock over (1 + v/17), capped at 1.35
  const yawMax = (v) => Math.min(1.35, v * Math.tan(0.42 / (1 + v / 17)) / 3.4);
  // curvature felt away from the racing line: mostly the bend itself, which is always tighter than the line through it
  const OK = new Float32Array(NS); for (let i = 0; i < NS; i++) { let s = 0; for (let j = -3; j <= 3; j++) s += Math.abs(TR[(i + j + NS) % NS].k); OK[i] = Math.max(LK[i], 0.45 * LK[i] + 0.55 * s / 7); }
  function profile(ai, K = LK) {
    const P = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const k = K[i], cap = ai.cap * (1 + 1.6 * (TR[i].bf || 0)); let lo = 5, hi = ai.vmax;
      if (k * hi <= cap * yawMax(hi)) { P[i] = hi; continue; }
      for (let n = 0; n < 22; n++) { const m = (lo + hi) / 2; if (k * m <= cap * yawMax(m)) lo = m; else hi = m; }
      P[i] = lo;
    }
    for (let pass = 0; pass < 2; pass++) for (let i = NS - 1; i >= 0; i--) { const j = (i + 1) % NS; P[i] = Math.min(P[i], Math.sqrt(P[j] * P[j] + 2 * ai.brk * ST)); }
    return P;
  }

  // ------------------------------------------------------------------ cars
  const ais = [];
  const wheels = window.FRWheelPool(T, scene, ROSTER.length);   // src/batch.js
  let shareFrom = null, blobMat = null, blobGeo = null;
  const AIQ = (window.FR_TEXQ || 2) >= 3 ? 0.75 : 0.5;   // livery canvases at 1536 / 1024 px along the car: plenty for a rival
  function buildCar(k) {
    const R = ROSTER[k];
    const L = { team: 'F', pal: Object.assign({ team: R.team, driver: R.driver }, R.pal), ring: '#f2c500', rimAcc: k === 0 ? '#c9ccd3' : R.pal.accent, visor: R.visor, metal: 0.3, rough: 0.32, env: 1.0, coat: 1, flake: 0.6 };
    const car = W.makeCar(L, { q: AIQ, share: shareFrom, light: true }); wheels.add(car); if (!shareFrom) shareFrom = car;
    Object.values(car.mats).forEach((m) => { if (m.isMeshBasicMaterial) return; m.envMapIntensity = (m.userData.env == null ? 1 : m.userData.env) * 0.72; });
    if (!blobMat) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.scale(1, 0.5); const g = x.createRadialGradient(128, 128, 10, 128, 128, 128);
      g.addColorStop(0, 'rgba(0,0,0,0.85)'); g.addColorStop(0.55, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; blobMat = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); blobGeo = new T.PlaneGeometry(7.4, 3.6).rotateX(-PI / 2);
    }
    const blob = new T.Mesh(blobGeo, blobMat); blob.position.set(0.05, 0.02, 0); blob.renderOrder = 1; car.root.add(blob);
    car.root.visible = false; scene.add(car.root);
    const ai = { k, R, car, led: car.mats.led.color.clone(), ledp: car.mats.ledp.color.clone(), on: false, u: 0, d: 0, dv: 0, v: 0, x: 0, z: 0, y: 0, h: 0, yawR: 0, a: 0, lap: 0, finishT: 0, lapStart: 0, best: 0, last: 0, cpG: -1, cpT: 0, react: 0, draft: 0, P: null, cap: 1, vmax: 62, brk: 30, acc: 19, phase: rnd(0, 6.28), grass: 0, ghost: 0, rpm: 6000, brakeHeat: 0, drs: 0, colour: R.pal.body };
    ais.push(ai); return ai;
  }
  // The player's car, measured (stock set-up, full throttle, flat road): net acceleration (engine minus drag, gear-shift cuts averaged
  // in) per 2 m/s of speed, 1..55 m/s. Rivals use the same curve, so at vtop 1 / acc 1 they are exactly as quick in a straight line.
  const ACC = [16.9, 17.8, 17.4, 17.4, 18.0, 18.6, 19.3, 5.7, 16.1, 18.2, 18.4, 7.3, 11.2, 16.7, 16.6, 16.2, 6.2, 14.2, 13.6, 5.6, 11.3, 10.2, 9.0, 4.2, 6.0, 4.0, 1.9, -0.4, -2.6];
  const ACCS = ACC.map((a, i) => { const p = ACC[Math.max(0, i - 1)], n = ACC[Math.min(ACC.length - 1, i + 1)]; return i < 3 ? a : (p + 2 * a + n) / 4; });   // shift dips spread a little
  const accel = (v, vtop, k) => { const x = clamp((v / vtop - 1) / 2, 0, ACCS.length - 1.001), i = Math.floor(x), f = x - i, a = lerp(ACCS[i], ACCS[i + 1], f); return a > 0 ? a * k : a; };
  const TOP = 54.9;   // where the measured curve crosses zero: the car's real flat-road top speed (~198 km/h)
  // lap time of a speed profile with that acceleration curve (matches the simulated lap within ~1%)
  // How a human loses time to a car that never slides (measured against the player's car): not in the fast bends and not at the
  // apex, but around the slow corners: braking earlier and getting back on the power later. caution(P, w) holds each corner's speed
  // over a window of w samples (40% before the slowest point, 60% after), then re-applies the braking pass.
  function caution(P, w, brk) {
    if (!w) return P; const wf = Math.round(w * 0.4), wb = Math.round(w * 0.6), Q = new Float32Array(NS);
    for (let i = 0; i < NS; i++) { let m = P[i]; for (let j = -wb; j <= wf; j++) { const v = P[(i + j + NS) % NS]; if (v < m) m = v; } Q[i] = m; }
    for (let pass = 0; pass < 2; pass++) for (let i = NS - 1; i >= 0; i--) { const j = (i + 1) % NS; Q[i] = Math.min(Q[i], Math.sqrt(Q[j] * Q[j] + 2 * brk * ST)); }
    return Q;
  }
  function lapTime(Pv, vtop, acc, seg) {
    let v = Pv[NS - 1], t = 0;
    for (let pass = 0; pass < 2; pass++) { t = 0; for (let i = 0; i < NS; i++) { const j = (i + 1) % NS, ds = seg ? seg[i] : ST, sl = Math.atan2(TR[j].h - TR[i].h, ds), a = accel(v, vtop, acc) - 12.5 * Math.sin(sl), vn = Math.min(Pv[j], Math.sqrt(Math.max(1, v * v + 2 * a * ds))); t += (2 * ds) / (v + vn); v = vn; } }
    return t;
  }
  const WET = { grip: 0.88, brk: 0.84 };
  let REF = 0;   // reference lap on this circuit: measured in the player's car (CIR.ref), else estimated
  function tune(ai) {
    const D = DIFF[SET.diff], sk = ai.R.skill, tr = ai.R.trait, brk = D.brk * (1 + 0.16 * (tr.late - 0.5));   // late brakers brake harder; the solver below keeps the lap time
    if (!REF) REF = (G.circuitRef && G.circuitRef()) || lapTime(profile({ cap: 0.85, vmax: TOP, brk: 40 }), 1, 1) * 1.02;
    const target = 1.008 * REF * D.ratio * (1 + ((1 - sk) / 0.06) * D.spread), WMAX = 110;
    const run = (cap, vt, w) => { const Pv = caution(profile({ cap, vmax: TOP * vt, brk }), w, brk); return { Pv, t: lapTime(Pv, vt, D.acc, SL) }; };
    let cap = D.cap * (1 - 0.05 * (tr.late - 0.5)), vt = D.vtop, w = 0;   // ...and carry a little less through the corner
    if (run(cap, vt, 0).t > target) {   // too slow even flat out through the corners: corner harder (Legend on fast circuits)
      let lo = cap, hi = 1.12; for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (run(m, vt, 0).t > target) lo = m; else hi = m; } cap = hi;
    } else if (run(cap, vt, WMAX).t < target) {   // even very cautious is too quick: lower the top speed as well
      w = WMAX; let lo = 0.5, hi = vt; for (let n = 0; n < 16; n++) { const m = (lo + hi) / 2; if (run(cap, m, w).t > target) lo = m; else hi = m; } vt = (lo + hi) / 2;
    } else { let lo = 0, hi = WMAX; for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (run(cap, vt, m).t > target) hi = m; else lo = m; } w = Math.round((lo + hi) / 2); }
    const res = run(cap, vt, w);
    ai.P = res.Pv;
    ai.PO = caution(profile({ cap, vmax: TOP * vt, brk }, OK), w, brk);   // off the racing line
    const wc = cap * WET.grip, wb = brk * WET.brk;                        // rain: the same losses the player's car has
    ai.PW = caution(profile({ cap: wc, vmax: TOP * vt, brk: wb }), w, wb); ai.PWO = caution(profile({ cap: wc, vmax: TOP * vt, brk: wb }, OK), w, wb);
    ai.vtop = vt; ai.vmax = TOP * vt; ai.acc = D.acc; ai.brk = brk; ai.cap = cap; ai.caution = w; ai.est = res.t; ai.target = target;
  }

  // ------------------------------------------------------------------ race state + championship standings + VSC + Qualifying
  const R = { state: 'off', t: 0, lights: 0, lightT: 0, outAt: 0, laps: SET.laps, field: 0, hold: false, draft: 0, ghostT: 0, results: null, doneT: 0, contacts: 0, contactsP: 0, secB: [0, 0, 0], fl: null, flMsgT: -99, showInt: false, resT: 0, blue: 0, blueMsgT: -99, vsc: 0, vscUsed: false, vscEndWarn: false, greenT: 0, yellowT: 0, qualiSlot: null, qualiPhase: 0, qualiGrid: null, radioTyre: false, radioFinal: false, champAwarded: false };
  const CHAMP_KEY = 'fr.champ';
  function loadChamp() {
    const def = { races: 0, pts: { YOU: 0 }, wins: { YOU: 0 } };
    ROSTER.forEach((r) => { def.pts[r.code] = 0; def.wins[r.code] = 0; });
    const saved = store.get(CHAMP_KEY, null);
    if (!saved || !saved.pts) return def;
    Object.assign(def.pts, saved.pts); Object.assign(def.wins, saved.wins || {}); def.races = saved.races || 0;
    return def;
  }
  let CHAMP = loadChamp();
  function saveChamp() { store.set(CHAMP_KEY, CHAMP); }
  function awardChamp(L) {
    if (R.champAwarded) return;
    R.champAwarded = true; CHAMP.races++;
    L.forEach((c, i) => {
      if (c.dnf || !c.fin) return;
      const code = c.pl ? 'YOU' : c.ai.R.code, p = PTS[i] || 0;
      CHAMP.pts[code] = (CHAMP.pts[code] || 0) + p;
      if (i === 0) CHAMP.wins[code] = (CHAMP.wins[code] || 0) + 1;
    });
    saveChamp();
  }
  function champRows() {
    const list = [{ code: 'YOU', driver: 'YOU', team: 'PLAYER', colour: '#E10600', pts: CHAMP.pts.YOU || 0, wins: CHAMP.wins.YOU || 0, pl: true }];
    ROSTER.forEach((r) => list.push({ code: r.code, driver: r.driver, team: r.team, style: r.trait.style, colour: r.pal.body, pts: CHAMP.pts[r.code] || 0, wins: CHAMP.wins[r.code] || 0 }));
    list.sort((a, b) => (b.pts - a.pts) || (b.wins - a.wins));
    return list;
  }
  // F1 rules used here: points 25-18-15-12-10-8-6-4-2-1 (no fastest-lap point since 2025); a dry race needs two different compounds (5+ laps here);
  // Overtake Mode (2026, replaces DRS): within 1 s of the car ahead at the line = stronger, cheaper battery deployment for the next lap;
  // track limits (forgiving: a phone driver runs wide now and then): fully off the road for TL.hold s deletes the lap, the first TL.warns offences are warnings only, the next one brings the
  // black-and-white flag, every one after that a TL.pen s penalty.
  const TL = { hold: 0.8, warns: 4, pen: 3 };
  const PTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
  const SB1 = Math.round(NS / 3), SB2 = Math.round((2 * NS) / 3), secOf = (u) => (u < SB1 ? 0 : u < SB2 ? 1 : 2);
  const twoCompounds = () => SET.mode === 'race' && R.laps >= 5;
  // AI tyres: pace multiplier when new, pace lost per lap of wear, laps before the cliff (then 1.5% a lap more)
  const ACMP = { S: { pace: 1.009, fade: 0.008, life: 6 }, M: { pace: 1, fade: 0.0042, life: 11 }, H: { pace: 0.992, fade: 0.0025, life: 18 } };
  const BOXES = [26, 32, 38, 44, 63, 69, 75, 81, 87];   // each team's pit box along the lane (the player's crew is at PIT.BOX)
  const LIMV = PIT.LIM - 0.6;   // pit lane speed limit, just under 80 km/h
  const NC = 24;   // timing checkpoints per lap (for the gaps)
  let firstT = new Map();
  const P = { lap: 0, prev: 0, raw: 0, cpG: -1, cpT: 0, finishT: 0, best: 0, last: 0, lapStart: 0, d: 0, i: 0, tl: 0, pen: 0, offNow: false, onT: 0, lapDel: false, sec: 0, secT0: 0, secOK: false, secs: [0, 0, 0], secB: [0, 0, 0], lineT: 0, lineLap: -1, ot: false };
  const rawOf = (lap, u) => lap * NS + u;
  const wrapDs = (a, b) => { let d = b - a; if (d > NS / 2) d -= NS; if (d < -NS / 2) d += NS; return d * ST; };   // metres along the track from a to b

  function gridPos(j) { const i = (NS - 4 - j * 4 + NS * 4) % NS; return { u: i + (j % 2 ? 0 : 1.5), d: j % 2 ? 2.7 : -2.7 }; }
  function placeAI(ai, u, d) { ai.u = (u + NS) % NS; ai.d = d; ai.dv = 0; ai.v = 0; ai.yawR = 0; ai.a = 0; pose(ai, 0); ai.h = ai.hT; }
  function configure() {
    const n = SET.mode === 'race' ? SET.ai : 0; R.field = n;
    while (ais.length < Math.min(n, ROSTER.length)) buildCar(ais.length);   // phones build rivals on demand (boot only makes the ones the saved setup uses)
    ais.forEach((ai, i) => { ai.on = i < n; ai.car.root.visible = ai.on; if (ai.on) tune(ai); });
  }
  function setupGrid() {
    configure(); AUD.traffic([]); S.asstTot = false; R.laps = SET.laps; firstT = new Map(); R.results = null; hideResults();
    R.vsc = 0; R.vscUsed = false; R.vscEndWarn = false; R.greenT = 0; R.yellowT = 0; R.introT = -99; R.dirty = 0; R.contacts = R.contactsP = 0; R.radioTyre = false; R.radioFinal = false; R.champAwarded = false;
    if (setFlagLights) setFlagLights('off');
    if (SET.mode === 'practice') { R.state = 'off'; R.hold = false; G.setCones(true); showHud(false); return; }
    if (SET.mode === 'quali') {
      // One-Shot Flying Lap Qualifying: solo on track, rolling start 110m before the start/finish line!
      ais.forEach((ai) => { ai.on = false; ai.car.root.visible = false; });
      G.setCones(false);
      const uStart = (NS - 55 + NS) % NS;
      G.placePlayer(uStart, 0);
      const t0 = TR[uStart]; S.vx = t0.tx * 42; S.vz = t0.tz * 42; S.vf = 42; S.speed = 42; S.gear = 5; S.rpm = 11500;
      Object.assign(P, { lap: 0, prev: uStart, cpG: -1, finishT: 0, finLaps: 0, dnf: false, best: 0, last: 0, lapStart: 0, tl: 0, pen: 0, offNow: false, offT: 0, onT: 0, lapDel: false, sec: secOf(uStart), secT0: 0, secOK: false, secs: [0, 0, 0], secB: [0, 0, 0], lineT: 0, lineLap: -1, ot: false });
      Object.assign(S, { cmp: 'S', used: 'S', nextCmp: 'S', bat: 1, deploy: 0, otm: true, tyres: 1, tyreTemp: 94 });
      if (G.syncCompound) G.syncCompound();
      R.secB = [0, 0, 0]; R.fl = null; R.blue = 0; rcEl.innerHTML = ''; secEls.forEach((e, i) => { e.className = 'old'; e.textContent = 'S' + (i + 1); });
      R.state = 'quali'; R.qualiPhase = 0; R.qualiGrid = null; R.t = 0; R.lights = 0; R.hold = false; R.draft = 0; R.doneT = 0;
      showHud(true); drawLights(); updateTower(true);
      toast('QUALIFYING  ·  FLYING LAP'); radio('Soft tyres fitted, full battery. Push from the line!');
      return;
    }
    G.setCones(false);
    const n = R.field, pslot = R.qualiSlot != null ? clamp(R.qualiSlot, 0, n) : clamp(Math.round(n * DIFF[SET.diff].grid), 0, n);   // earned qualifying slot, else difficulty grid
    R.qualiSlot = null;
    let j = 0; const order = ais.filter((a) => a.on);
    // the grid: the order you qualified in, or (no session) each driver's one-lap form on the day, so quick cars sometimes start behind slow ones
    if (R.qualiGrid) { const at = (a) => { const k = R.qualiGrid.findIndex((q) => q.code === a.R.code); return k < 0 ? 99 : k; }; order.sort((a, b) => at(a) - at(b)); R.qualiGrid = null; }
    else { order.forEach((a) => { a.gridF = a.R.skill + rnd(-0.03, 0.03) * (1.3 - 0.5 * a.R.trait.cons); }); order.sort((a, b) => b.gridF - a.gridF); }
    for (let s = 0; s <= n; s++) {
      const g = gridPos(s);
      if (s === pslot) { G.placePlayer(g.u, g.d); continue; }
      const ai = order[j++]; placeAI(ai, g.u, g.d);
    }
    order.forEach((ai) => { ai.lap = 0; ai.finishT = 0; ai.best = 0; ai.last = 0; ai.lapStart = 0; ai.finLaps = 0; ai.cpG = -1; ai.react = lerp(DIFF[SET.diff].react[1], DIFF[SET.diff].react[0], clamp(ai.R.trait.start + rnd(-0.35, 0.35))); DRV.reset(ai); ai.met = false; ai.near = 0; ai.grass = 0; ai.ghost = 0; ai.brakeHeat = 0; ai.drs = 0;
      strategy(ai); if (ai.car.setCompound) ai.car.setCompound(ai.cmp); Object.assign(ai, { tDist: 0, ps: 0, pitted: false, stopT: 0, box: BOXES[ai.k % BOXES.length], bat: 1, dep: 0, ot: false, blue: 0, sec: secOf(ai.u), secT0: 0, secOK: false, secs: [0, 0, 0], secB: [0, 0, 0], lineT: 0, lineLap: -1 }); });
    Object.assign(P, { lap: 0, prev: S.hint, cpG: -1, finishT: 0, finLaps: 0, dnf: false, best: 0, last: 0, lapStart: 0, tl: 0, pen: 0, offNow: false, offT: 0, onT: 0, lapDel: false, sec: secOf(S.hint), secT0: 0, secOK: false, secs: [0, 0, 0], secB: [0, 0, 0], lineT: 0, lineLap: -1, ot: false });
    Object.assign(S, { cmp: SET.tyre, used: SET.tyre, nextCmp: SET.tyre === 'M' ? 'H' : 'M', bat: 1, deploy: 0, otm: false, tyres: 1, tyreTemp: 74 });
    if (G.syncCompound) G.syncCompound();
    R.secB = [0, 0, 0]; R.fl = null; R.flMsgT = -99; R.blue = 0; R.blueMsgT = -99; rcEl.innerHTML = ''; secEls.forEach((e, i) => { e.className = 'old'; e.textContent = 'S' + (i + 1); });
    R.state = 'grid'; R.leaderT = 0; R.allT = 0; R.flagToast = false; R.t = 0; R.lights = 0; R.lightT = 0; R.outAt = 5 + rnd(0.5, 2.0); R.hold = true; R.draft = 0; R.doneT = 0;
    showHud(true); drawLights(); updateTower(true);
  }
  // a one-stop plan (races of 5+ laps): start compound, the lap it pits at the end of, the set it fits. Shorter races: no stop, mostly softs.
  function strategy(ai) {
    const L = R.laps;
    if (L < 5) { ai.cmp = Math.random() < 0.7 ? 'S' : 'M'; ai.pitLap = 0; ai.nextCmp = ai.cmp; ai.used = ai.cmp; return; }
    const r = Math.random(); ai.cmp = r < 0.5 ? 'M' : r < 0.8 ? 'S' : 'H';
    ai.pitLap = clamp(Math.round(L * (ai.cmp === 'S' ? 0.35 : ai.cmp === 'M' ? 0.5 : 0.62) + rnd(-1, 1)), 1, L - 1);
    const rest = L - ai.pitLap; ai.nextCmp = ai.cmp === 'H' ? (rest <= 4 ? 'S' : 'M') : ai.cmp === 'S' ? (rest > 6 ? 'H' : 'M') : (rest <= 4 ? 'S' : 'H');
    ai.used = ai.cmp;
  }
  function tyrePace(ai) { const c = ACMP[ai.cmp] || ACMP.M, age = ai.tDist / TLEN; return c.pace * (1 - c.fade * (1.45 - 0.9 * ai.R.trait.tyre) * age - (age > c.life ? 0.015 * (age - c.life) : 0)); }
  function stop() { R.state = 'off'; R.hold = false; ais.forEach((ai) => { ai.on = false; ai.car.root.visible = false; }); G.setCones(true); showHud(false); hideResults(); AUD.traffic([]); }

  // ------------------------------------------------------------------ per-frame: pose from (u, d)
  const _t = { tx: 0, tz: 0, rx: 0, rz: 0 };
  function frameAt(u, d) {
    u = ((u % NS) + NS) % NS;
    const i0 = Math.floor(u) % NS, i1 = (i0 + 1) % NS, f = u - Math.floor(u), a = TR[i0], b = TR[i1];
    let tx = lerp(a.tx, b.tx, f), tz = lerp(a.tz, b.tz, f); const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    _t.tx = tx; _t.tz = tz; _t.rx = -tz; _t.rz = tx;
    return { x: lerp(a.x, b.x, f) + _t.rx * d, z: lerp(a.z, b.z, f) + _t.rz * d, y: lerp(a.h, b.h, f) + bankOff(f < 0.5 ? a : b, d), i0, i1, f, bk: lerp(a.bk || 0, b.bk || 0, f) };
  }
  function pose(ai, dt) {
    const p = frameAt(ai.u, ai.d); ai.x = p.x; ai.z = p.z; ai.y = p.y; ai.tx = _t.tx; ai.tz = _t.tz; ai.rx = _t.rx; ai.rz = _t.rz; ai.i = p.i0; ai.bk = p.bk;
    const vx = _t.tx * ai.v + _t.rx * ai.dv, vz = _t.tz * ai.v + _t.rz * ai.dv; ai.vx = vx; ai.vz = vz;
    ai.hT = ai.v > 0.6 ? Math.atan2(-vz, vx) : Math.atan2(-_t.tz, _t.tx);
    if (dt > 0) { const dh = angDiff(ai.h, ai.hT); ai.yawR = damp(ai.yawR, -dh / dt, 10, dt); ai.h += dh * (1 - Math.exp(-16 * dt)); }
  }
  function render(ai, dt) {
    const c = ai.car, cam = camera.position, dx = ai.x - cam.x, dz = ai.z - cam.z, vis = ai.on && dx * dx + dz * dz < 480 * 480;
    c.root.visible = vis; if (!vis) return;
    c.root.position.set(ai.x, ai.y, ai.z); c.root.rotation.y = ai.h;
    const ha = frameAt(ai.u + 1.5, ai.d).y, hb = frameAt(ai.u - 1.5, ai.d).y;
    c.body.rotation.z = damp(c.body.rotation.z, Math.atan2(ha - hb, 3 * ST) + clamp(ai.a * 0.0022, -0.07, 0.06), 8, dt);
    c.body.rotation.x = damp(c.body.rotation.x, -Math.atan(ai.bk || 0) + clamp(-ai.yawR * ai.v * 0.0022, -0.07, 0.07), 8, dt);
    const ang = Math.atan(ai.yawR * 3.4 / Math.max(ai.v, 3)), sv = -clamp(ang, -0.4, 0.4) * 1.25;
    c.wheels.forEach((w) => { w.spin.rotation.z -= (ai.v / w.r) * dt; if (w.front) w.pivot.rotation.y = sv; });
    const b = ai.a < -6 ? 1 : 0, lvl = 0.55 + b * 3.2; c.mats.led.color.copy(ai.led).multiplyScalar(lvl * 0.9); c.mats.ledp.color.copy(ai.ledp).multiplyScalar(lvl);
    const heatIn = b && ai.v > 14 ? clamp((-ai.a - 6) / 28) * clamp(ai.v / 35) : 0;
    ai.brakeHeat = clamp(ai.brakeHeat + (heatIn * 1.9 - (0.35 + ai.v * 0.012) * ai.brakeHeat) * dt, 0, 1);
    if (c.setBrakeHeat) c.setBrakeHeat(ai.brakeHeat);
    ai.drs = damp(ai.drs || 0, ai.dep ? 1 : 0, 14, dt);
    if (c.setDrs) c.setDrs(ai.drs);
  }

  // ------------------------------------------------------------------ AI driving
  const others = [];   // everyone on the road this step; the driving itself is in src/driver.js
  const isWet = () => !!(G.wet && G.wet());
  function playerBody() { return { me: null, u: P.i + 0, d: P.d, dv: S.vx * TR[P.i].rx + S.vz * TR[P.i].rz, v: Math.max(0, S.vf), player: true }; }
  function advance(ai, dt) {
    const i0 = Math.floor(ai.u) % NS, k = TR[i0].k;
    const du = (ai.v * dt) / Math.max(ST * 0.5, ST * (1 - k * ai.d));
    const prev = ai.u; ai.u += du; ai.tDist += ai.v * dt;
    if (ai.u >= NS) { ai.u -= NS; lapDone(ai); }
    else if (ai.u < 0) ai.u += NS;
    checkpoint(ai, prev);
    const sc = secOf(ai.u); if (sc !== ai.sec) sectorCross(ai, sc);
  }
  function lapDone(ai) {
    ai.lap++; DRV.newForm(ai);
    if (ai.lap >= 2) { const lt = R.t - ai.lapStart; ai.last = lt; if (!ai.best || lt < ai.best) ai.best = lt; fastest(ai, lt); }
    ai.lapStart = R.t; lineCross(ai);
    if (!ai.finishT && R.state !== 'grid' && (ai.lap > R.laps || R.leaderT)) finish(ai);
  }
  // the chequered flag: the winner after the full distance, everyone else (lapped cars too) the next time they cross the line
  function finish(c) {
    c.finishT = R.t; c.finLaps = c.lap - 1; if (!R.leaderT) R.leaderT = R.t;
    if (c === P && twoCompounds() && S.used.length < 2) { P.pen += 30; P.oneCmp = true; rc('30 SECOND PENALTY  ·  ONLY ONE TYRE COMPOUND USED', 'r'); }
    if (c !== P && !R.flagToast && R.state === 'run' && !P.finishT) { R.flagToast = true; toast('CHEQUERED FLAG IS OUT'); }
  }
  // sectors: purple = fastest of anyone this race, green = your own best, yellow = slower
  function sectorCross(c, sec) {
    const prev = c.sec; c.sec = sec;
    if (sec !== (prev + 1) % 3) { c.secOK = false; return; }
    if (c.secOK && R.state === 'run') {
      const t = R.t - c.secT0; c.secs[prev] = t; let col = 'y';
      if (!c.secB[prev] || t < c.secB[prev]) { c.secB[prev] = t; col = 'g'; }
      if (!R.secB[prev] || t < R.secB[prev]) { R.secB[prev] = t; col = 'p'; }
      if (c === P) showSector(prev, t, col);
    }
    c.secT0 = R.t; c.secOK = R.state === 'run';
  }
  function fastest(c, lt) {
    if (R.state === 'grid' || (R.fl && lt >= R.fl.t)) return;
    R.fl = { t: lt, c };
    if (c === P) rc('FASTEST LAP  ·  YOU  ·  ' + fmt(lt), 'p');
    else if (R.t - R.flMsgT > 8) { R.flMsgT = R.t; rc('FASTEST LAP  ·  ' + c.R.code + '  ·  ' + fmt(lt), 'p'); }
  }
  // Overtake Mode: within 1 s of the car ahead (same lap) when crossing the line, from the second lap on
  function lineCross(c) {
    let gap = 1e9;
    if (R.state === 'run' && c.lap >= 2 && !c.finishT) {
      const L = ais.filter((a) => a.on && a !== c); if (c !== P) L.push(P);
      L.forEach((o) => { if (o.lineLap === c.lap) gap = Math.min(gap, R.t - o.lineT); });
    }
    c.lineT = R.t; c.lineLap = c.lap;
    const ot = gap <= 1.0;
    if (c === P) { if (ot && !S.otm) rc('OVERTAKE MODE  ·  ' + gap.toFixed(2) + ' S TO THE CAR AHEAD', 'm'); if (ot) S.bat = Math.min(1, S.bat + 0.25); S.otm = ot; P.ot = ot; }
    else { if (ot) c.bat = Math.min(1, c.bat + 0.25); c.ot = ot; }
  }
  function checkpoint(c, prevU) {
    const g = c.lap * NC + Math.floor((c.u / NS) * NC);
    if (g > c.cpG) { c.cpG = g; c.cpT = R.t; if (!firstT.has(g)) firstT.set(g, R.t); }
  }

  const DRV = window.FRDriver({ NS, ST, TR, LD, LK, HALF, LIM, BARL, BARR, clamp, lerp, damp, rnd, R, P, S, PIT, ERS, CMP, DIFF, SET, LIMV, pitLane, others, rawOf, wrapDs, tyrePace, accel, advance, rc: (t, k) => rc(t, k), isWet, puff: G.puff });

  // ------------------------------------------------------------------ contact (two circles per car, soft inelastic impulse; height-checked for flyovers + pit-lane ghosting)
  const CR = 1.02, CO = 1.38;
  function bodies() {
    const list = [];
    ais.forEach((ai) => { if (ai.on && !ai.finishedHidden && ai.ps < 2) list.push({ ai, x: ai.x, y: ai.y, z: ai.z, h: ai.h, vx: ai.vx, vz: ai.vz }); });
    if (G.onCircuit() && R.ghostT <= 0 && !S.inPit) list.push({ pl: true, x: S.x, y: S.y, z: S.z, h: S.h, vx: S.vx, vz: S.vz });
    return list;
  }
  function collide() {
    const L = bodies();
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      const A = L[a], B = L[b], dx0 = A.x - B.x, dz0 = A.z - B.z;
      if (dx0 * dx0 + dz0 * dz0 > 49 || Math.abs(A.y - B.y) > 2.5) continue;
      let pen = 0, nx = 0, nz = 0, cx = 0, cz = 0;
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const ax = A.x + Math.cos(A.h) * CO * sa, az = A.z - Math.sin(A.h) * CO * sa, bx = B.x + Math.cos(B.h) * CO * sb, bz = B.z - Math.sin(B.h) * CO * sb;
        const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz) || 1e-4, p = 2 * CR - d;
        if (p > pen) { pen = p; nx = dx / d; nz = dz / d; cx = (ax + bx) / 2; cz = (az + bz) / 2; }
      }
      if (pen <= 0) continue;
      const rel = (A.vx - B.vx) * nx + (A.vz - B.vz) * nz; let J = 0;
      if (rel < 0) J = -(1 + 0.25) * rel / 2;
      push(A, nx, nz, pen / 2, J); push(B, -nx, -nz, pen / 2, J);
      const impact = Math.max(0, -rel);
      if (impact > 1) { R.contacts++; if (A.pl || B.pl) R.contactsP++; }
      if (impact > 2.2 && (A.pl || B.pl)) G.contact(cx, cz, nx, nz, impact);
      else if (impact > 4 && Math.hypot(camera.position.x - cx, camera.position.z - cz) < 60) G.contact(cx, cz, nx, nz, impact * 0.5, true);
    }
  }
  function push(B, nx, nz, sep, J) {
    if (B.pl) {
      S.x += nx * sep; S.z += nz * sep; S.vx += nx * J; S.vz += nz * J;
      const fx = Math.cos(S.h), fz = -Math.sin(S.h), side = nx * Math.sin(S.h) + nz * Math.cos(S.h); S.yaw += side * J * 0.02; void fx; void fz;
      return;
    }
    const ai = B.ai; ai.u = (ai.u + (nx * ai.tx + nz * ai.tz) * sep / ST + NS) % NS; ai.d += (nx * ai.rx + nz * ai.rz) * sep;
    ai.v = Math.max(0, ai.v + (nx * ai.tx + nz * ai.tz) * J); ai.dv += (nx * ai.rx + nz * ai.rz) * J * 0.6;
    pose(ai, 0);
  }

  // ------------------------------------------------------------------ the player's progress + slipstream
  function trackPlayer(dt) {
    const q = G.trackQuery(S.x, S.z, S.hint, 30, S.y); P.i = q.i; P.d = q.d;
    if (P.prev > NS * 0.75 && q.i < NS * 0.25) playerLap();
    else if (P.prev < NS * 0.25 && q.i > NS * 0.75) P.lap--;
    P.prev = q.i; P.raw = rawOf(P.lap, q.i);
    { const sc = secOf(q.i); if (sc !== P.sec) sectorCross(P, sc); }
    const g = P.lap * NC + Math.floor((q.i / NS) * NC); if (g > P.cpG) { P.cpG = g; P.cpT = R.t; if (!firstT.has(g)) firstT.set(g, R.t); }
    // tow: a car 4..34 m ahead in the same lane, at speed
    let dr = 0; if (S.vf > 25) for (const ai of ais) { if (!ai.on) continue; const ds = wrapDs(q.i, ai.u), dd = Math.abs(ai.d - q.d); if (ds > 4 && ds < 34 && dd < 1.7) dr = Math.max(dr, 1 - ds / 34); }
    R.draft = damp(R.draft, dr, 3, dt);
    // dirty air: close behind another car the wings lose bite (game.js takes it off the cornering grip)
    let da = 0; if (S.vf > 20) for (const ai of ais) { if (!ai.on || ai.ps >= 2) continue; const ds = wrapDs(q.i, ai.u); if (ds > 3 && ds < 26 && Math.abs(ai.d - q.d) < 3.5) da = Math.max(da, 1 - ds / 26); }
    R.dirty = damp(R.dirty || 0, da, 4, dt);
  }
  function playerLap() {
    if (R.state === 'quali') {
      if (R.qualiPhase === 0) {
        R.qualiPhase = 1; P.lap = 1; P.lapStart = R.t; P.lapDel = false; P.secOK = true; P.secT0 = R.t; P.sec = 0;
        toast('TIMED LAP STARTED'); AUD.beep(880, 0.16, 0.22); return;
      }
      if (R.qualiPhase === 1) {
        R.qualiPhase = 2; const lt = R.t - P.lapStart; P.last = lt;
        if (!P.lapDel) { P.best = lt; if (G.onRaceLap) G.onRaceLap(lt); }
        // Rank against the AI field's calibrated qualifying times
        const n = SET.ai, grid = [];
        for (let k = 0; k < Math.min(n, ROSTER.length); k++) {
          const ai = ais[k] || buildCar(k); tune(ai);
          grid.push({ code: ai.R.code, driver: ai.R.driver, team: ai.R.team, colour: ai.R.pal.body, t: ai.est * rnd(0.988, 1.014) });
        }
        grid.push({ pl: true, code: 'YOU', driver: 'YOU', team: '', colour: '#E10600', t: P.lapDel ? 9999 : lt, del: P.lapDel });
        grid.sort((a, b) => a.t - b.t);
        const pos = grid.findIndex((c) => c.pl);
        R.qualiSlot = pos; R.qualiGrid = grid; R.state = 'done'; R.doneT = 1.0;
        toast(P.lapDel ? 'LAP DELETED  ·  START P' + (pos + 1) : pos === 0 ? 'POLE POSITION  ·  ' + fmt(lt) : 'QUALIFIED P' + (pos + 1) + '  ·  ' + fmt(lt));
        if (pos === 0 && !P.lapDel) { AUD.cheer(1); radio('YES! POLE POSITION! Mega lap!'); }
        else AUD.beep(P.lapDel ? 440 : 1100, 0.25);
        return;
      }
      return;
    }
    P.lap++;
    if (P.lap >= 2) { const lt = R.t - P.lapStart; P.last = lt; if (P.lapDel) { if (R.state === 'run') rc('LAP ' + (P.lap - 1) + ' TIME DELETED  ·  TRACK LIMITS', 'y'); } else { if (!P.best || lt < P.best) P.best = lt; fastest(P, lt); if (G.onRaceLap) G.onRaceLap(lt); } }
    P.lapStart = R.t; P.lapDel = false; lineCross(P);
    if (R.state === 'run' && !P.finishT && (P.lap > R.laps || R.leaderT)) {
      finish(P); R.state = 'done'; R.doneT = 0; const pos = order().findIndex((c) => c.pl) + 1;
      const penTag = P.pen ? '  (+' + P.pen + 'S PEN)' : '';
      toast((pos === 1 && !P.pen ? 'CHEQUERED FLAG  ·  WINNER' : 'CHEQUERED FLAG  ·  P' + pos) + penTag); AUD.cheer(pos <= 3 ? 1 : 0.6); AUD.beep(1320, 0.3);
      if (pos === 1 && !P.pen) radio('P1! What a drive — chequered flag is yours!');
    } else if (R.state === 'run' && P.lap === R.laps) {
      toast('FINAL LAP'); AUD.beep(990, 0.2);
      if (!R.radioFinal) { R.radioFinal = true; radio('Final lap! Push now — use all remaining ERS!'); }
    } else if (R.state === 'run' && P.lap >= 2) toast('LAP ' + P.lap + ' / ' + R.laps + (P.last && !P.lapDel ? '  ·  ' + fmt(P.last) : ''));
  }

  // ------------------------------------------------------------------ order + gaps
  function order() {
    const L = ais.filter((a) => a.on).map((a) => ({ ai: a, raw: rawOf(a.lap, a.u), fin: a.finishT, finLaps: a.finLaps, cpG: a.cpG, cpT: a.cpT, code: a.R.code, colour: a.colour, best: a.best }));
    L.push({ pl: true, raw: P.raw, fin: P.finishT, finLaps: P.finLaps, dnf: P.dnf, cpG: P.cpG, cpT: P.cpT, code: PLAYER_ROW.code, colour: '#ffffff', best: P.best, pen: P.pen });
    // progress: a finisher counts as being on the line it crossed; a retired car is last
    L.forEach((c) => { c.prog = c.dnf ? -1e9 + c.raw : c.fin ? (c.finLaps + 1) * NS + 0.5 : c.raw; });
    L.forEach((c) => { c.pen = c.pen || 0; c.ft = c.fin ? c.fin + c.pen : 0; });
    L.sort((x, y) => (y.prog - x.prog) || ((x.ft || 1e9) - (y.ft || 1e9)));
    return L;
  }
  const gapNum = (c) => { const t0 = firstT.get(c.cpG); return t0 == null ? null : Math.max(0, c.cpT - t0); };
  function intervalOf(c, ahead, lead) {   // to the car directly in front (F1 TV's INTERVAL), when both are on the lead lap and still running
    if (c === lead || c.fin || c.dnf || ahead.fin) return gapOf(c, lead);
    if (Math.floor((ahead.cpG - c.cpG) / NC) >= 1) return gapOf(c, lead);
    const a = gapNum(ahead), b = gapNum(c); return a == null || b == null ? '' : '+' + Math.max(0, b - a).toFixed(1);
  }
  const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(3); };
  function gapOf(c, lead) {
    if (c === lead) return c.fin ? fmt(c.ft) : 'LAP ' + Math.max(1, Math.min(R.laps, Math.floor(lead.raw / NS)));
    if (c.dnf) return 'DNF';
    if (c.fin && lead.fin) { const n = lead.finLaps - c.finLaps; return n >= 1 ? '+' + n + ' LAP' + (n > 1 ? 'S' : '') : '+' + (c.ft - lead.ft).toFixed(3); }
    const laps = Math.floor((lead.cpG - c.cpG) / NC); if (laps >= 1) return '+' + laps + ' LAP' + (laps > 1 ? 'S' : '');
    const t0 = firstT.get(c.cpG); return t0 == null ? '' : '+' + Math.max(0, c.cpT - t0).toFixed(1);
  }

  // ------------------------------------------------------------------ HUD (injected: F1 TV Broadcast Styling + Proximity Radar)
  const css = document.createElement('style');
  css.textContent = `
  #rHud{position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .4s;font-family:var(--font);font-weight:800;color:var(--cream);font-variant-numeric:tabular-nums}
  body.driving.racing #rHud{opacity:1} body.garage #rHud,body.field #rHud{opacity:0}
  #rPos{position:absolute;left:50%;top:14px;transform:translateX(-50%);text-align:center;line-height:1;background:linear-gradient(180deg,rgba(12,14,19,.84),rgba(8,10,14,.74));border:1px solid rgba(255,255,255,.11);border-top:3px solid var(--hot);border-radius:4px;padding:8px 22px 9px;box-shadow:0 10px 28px rgba(0,0,0,.38)}
  #rPos b{font-size:48px;letter-spacing:.02em;line-height:.9} #rPos b i{font-style:normal;font-size:22px;color:rgba(244,244,242,.5);margin-left:2px}
  #rPos div{font-size:15px;letter-spacing:.2em;color:var(--gold);margin-top:4px} #rPos small{display:block;font-size:12px;letter-spacing:.22em;color:#38bdf8;height:14px;margin-top:3px}
  #rTower{position:absolute;left:24px;top:92px;width:272px;font-size:16px;letter-spacing:.05em;background:rgba(10,12,16,.84);border:1px solid rgba(255,255,255,.1);border-radius:4px;overflow:hidden;box-shadow:0 12px 30px rgba(0,0,0,.38)}
  #rTower .r{display:flex;align-items:center;height:27px;border-bottom:1px solid rgba(255,255,255,.05);padding:0 10px 0 0;transition:background .15s}
  #rTower .r:last-child{border-bottom:none}
  #rTower .r.me{background:linear-gradient(90deg,rgba(225,6,0,.85),rgba(180,8,4,.62))} #rTower .r.fin span.g{color:var(--gold)}
  #rTower .p{width:30px;text-align:center;color:rgba(244,244,242,.72);font-size:15px} #rTower .c{width:4px;height:17px;border-radius:1px;margin-right:8px} #rTower .n{flex:1;letter-spacing:.08em} #rTower .g{color:rgba(244,244,242,.82);font-size:14px;letter-spacing:.04em}
  #rTower .t{width:19px;height:19px;line-height:13px;border-radius:50%;border:3px solid #FFD23F;box-sizing:border-box;font-size:10px;text-align:center;margin:0 7px 0 2px;color:var(--cream);background:#0c0e12}
  #rTower .fl{display:inline-block;width:8px;height:8px;border-radius:50%;background:#c056ff;box-shadow:0 0 8px #c056ff;margin-left:6px;vertical-align:middle} #rTower .pn{color:#ff6b60;font-size:12px;margin-left:5px} #rTower .g.pit{color:#38bdf8;letter-spacing:.12em}
  #rTower .hd{font-size:11px;letter-spacing:.22em;color:rgba(244,244,242,.62);padding:6px 10px 5px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.08);display:flex;justify-content:space-between}
  #rSec{display:flex;gap:5px;justify-content:center;margin-top:6px} #rSec i{font-style:normal;font-size:13px;letter-spacing:.06em;padding:3px 7px 2px;background:rgba(255,255,255,.06);border-bottom:3px solid transparent;border-radius:2px;min-width:74px}
  #rSec i.p{border-color:#c056ff;color:#e8c4ff;background:rgba(192,86,255,.16)} #rSec i.g{border-color:#38D96B;color:#a8f5c1;background:rgba(56,217,107,.14)} #rSec i.y{border-color:#FFD23F;color:#ffec99;background:rgba(255,210,63,.12)} #rSec i.old{opacity:.38}
  #rRC{position:absolute;left:50%;top:138px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:5px}
  #rRC .m{font-size:16px;letter-spacing:.11em;background:rgba(10,12,16,.88);padding:6px 16px 5px;border:1px solid rgba(255,255,255,.1);border-left:5px solid #9aa0a8;border-radius:3px;white-space:nowrap;animation:rcin .22s ease-out;box-shadow:0 8px 22px rgba(0,0,0,.4)}
  #rRC .m b{font-size:10px;letter-spacing:.24em;color:rgba(244,244,242,.55);margin-right:12px} #rRC .y{border-left-color:#FFD23F} #rRC .r{border-left-color:#E10600} #rRC .p{border-left-color:#c056ff} #rRC .m.m{border-left-color:#ff4fd8} #rRC .b{border-left-color:#38bdf8}
  #rRC .bw{border-left-color:#fff;box-shadow:inset 5px 0 0 #000,0 8px 22px rgba(0,0,0,.4)}
  @keyframes rcin{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
  #rPos small.blue{color:#38bdf8}
  #rMap{position:absolute;right:24px;bottom:24px;width:196px;height:196px;opacity:.94;background:rgba(10,12,16,.63);border:1px solid rgba(255,255,255,.09);border-radius:6px}
  #rRadar{position:absolute;left:50%;bottom:178px;transform:translateX(-50%);width:132px;height:132px;opacity:0;transition:opacity .22s;pointer-events:none}
  #rRadar.on{opacity:1}
  #rRadio{position:absolute;right:24px;top:222px;width:276px;background:linear-gradient(180deg,rgba(14,16,22,.9),rgba(8,10,14,.92));border:1px solid rgba(255,255,255,.12);border-left:4px solid var(--hot);border-radius:4px;padding:9px 14px 10px;opacity:0;transform:translateX(14px);transition:opacity .25s,transform .25s;box-shadow:0 12px 28px rgba(0,0,0,.45)}
  #rRadio.on{opacity:1;transform:none}
  #rRadio .rh{display:flex;align-items:center;justify-content:space-between;font-size:11px;letter-spacing:.22em;color:var(--gold);margin-bottom:5px}
  #rRadio .rw{display:flex;gap:3px;align-items:flex-end;height:12px}
  #rRadio .rw i{display:block;width:3px;background:var(--hot);border-radius:1px;animation:rwave .55s ease-in-out infinite alternate}
  #rRadio .rw i:nth-child(2){animation-delay:.12s} #rRadio .rw i:nth-child(3){animation-delay:.24s} #rRadio .rw i:nth-child(4){animation-delay:.08s} #rRadio .rw i:nth-child(5){animation-delay:.2s}
  @keyframes rwave{0%{height:3px}100%{height:12px}}
  #rRadio p{margin:0;font-size:14px;letter-spacing:.04em;line-height:1.25;color:var(--cream);font-weight:700}
  #rLaunch{position:absolute;left:50%;top:31%;transform:translateX(-50%);background:rgba(10,12,16,.84);border:1px solid rgba(255,255,255,.15);border-radius:4px;padding:6px 16px;font-size:15px;letter-spacing:.18em;color:rgba(244,244,242,.75);opacity:0;transition:opacity .2s}
  #rLaunch.on{opacity:1} #rLaunch.opt{border-color:var(--leaf);color:var(--leaf);box-shadow:0 0 18px rgba(56,217,107,.35)} #rLaunch.hi{border-color:var(--hot);color:#ff6b60}
  #rChamp{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,7,10,.8);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);z-index:45;font-family:var(--font);font-weight:800;color:var(--cream);font-variant-numeric:tabular-nums}
  #rChamp.show{display:flex}
  #rChamp .box{min-width:560px;max-width:92vw;max-height:90vh;overflow:auto;background:linear-gradient(180deg,rgba(18,21,28,.96),rgba(10,12,17,.98));border:1px solid rgba(255,255,255,.12);border-top:5px solid var(--gold);border-radius:6px;padding:24px 30px 22px;box-shadow:0 26px 68px rgba(0,0,0,.72)}
  #rChamp h2{margin:0 0 4px;font-size:40px} #rChamp h2 em{font-style:normal;color:var(--gold)} #rChamp .sub{font-size:13px;letter-spacing:.2em;color:rgba(244,244,242,.55);margin-bottom:14px}
  #rChamp table{width:100%;border-collapse:collapse;font-size:17px;letter-spacing:.05em} #rChamp td{padding:5px 9px;border-bottom:1px solid rgba(255,255,255,.06)} #rChamp tr.me td{background:rgba(225,6,0,.45)}
  #rChamp td.c i{display:inline-block;width:4px;height:16px;vertical-align:middle} #rChamp .row{display:flex;gap:10px;margin-top:16px}
  #rChamp button{padding:8px 16px 7px;font:800 15px var(--font);letter-spacing:.12em;color:var(--cream);background:rgba(244,244,242,.08);border:1px solid rgba(244,244,242,.24);border-radius:4px;cursor:pointer}
  #rChamp button:hover{background:rgba(244,244,242,.18)} #rChamp button.danger{border-color:rgba(225,6,0,.55);color:#ff8a82}
  #openChamp{display:block;padding:9px 18px 8px;font:inherit;font-weight:800;font-size:17px;width:max-content;background:rgba(255,210,63,.14);color:var(--gold);border:1px solid rgba(255,210,63,.55);border-radius:4px;cursor:pointer;letter-spacing:.14em;text-transform:uppercase;transition:background .15s}
  #openChamp:hover{background:rgba(255,210,63,.28)}
  #rLights{position:absolute;left:50%;top:20%;transform:translateX(-50%);display:flex;gap:14px;padding:14px 20px;background:linear-gradient(180deg,#161920,#0a0c10);border:1px solid rgba(255,255,255,.14);border-radius:10px;box-shadow:0 18px 46px rgba(0,0,0,.65);opacity:0;transition:opacity .25s}
  #rLights.on{opacity:1} #rLights i{width:50px;height:50px;border-radius:50%;background:#1e0808;box-shadow:inset 0 0 0 4px #0e1014,inset 0 2px 6px rgba(0,0,0,.8)}
  #rLights i.lit{background:radial-gradient(circle at 38% 36%,#ffd0c8 0,#ff2614 36%,#9e0000 100%);box-shadow:0 0 28px 8px rgba(255,36,18,.62),inset 0 0 0 4px #121316}
  #rRes{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,7,10,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-family:var(--font);font-weight:800;color:var(--cream);z-index:20;font-variant-numeric:tabular-nums}
  #rRes.show{display:flex} #rRes .box{min-width:680px;max-width:92vw;background:linear-gradient(180deg,rgba(18,21,28,.96),rgba(11,13,18,.97));border:1px solid rgba(255,255,255,.12);border-top:5px solid var(--hot);border-radius:6px;padding:28px 34px 26px;box-shadow:0 28px 70px rgba(0,0,0,.7)}
  #rRes h2{margin:0 0 4px;font-size:48px;letter-spacing:.01em} #rRes h2 em{font-style:normal;color:var(--gold)} #rRes .sub{font-size:15px;letter-spacing:.18em;color:rgba(244,244,242,.62);margin-bottom:18px}
  #rRes table{width:100%;border-collapse:collapse;font-size:18px;letter-spacing:.05em} #rRes td{padding:6px 10px;border-bottom:1px solid rgba(255,255,255,.06)} #rRes tr.me td{background:rgba(225,6,0,.48)}
  #rRes td.c i{display:inline-block;width:4px;height:18px;border-radius:1px;vertical-align:middle} #rRes .keys{margin-top:20px;font-size:16px;letter-spacing:.16em;color:rgba(244,244,242,.75)} #rRes .keys b{color:var(--gold)}
  .rset{display:grid;grid-template-columns:auto auto;gap:8px 16px;align-items:center;margin:0 0 18px;width:max-content;cursor:default;background:rgba(10,12,16,.68);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.1);border-left:3px solid var(--hot);border-radius:4px;padding:14px 18px}
  .rset span{font-size:14px;letter-spacing:.2em;color:rgba(244,244,242,.58);text-transform:uppercase}
  .rset div{display:flex;gap:5px} .rset button{padding:6px 13px 5px;font-size:15px;background:rgba(244,244,242,.06);border:1px solid rgba(244,244,242,.18);border-radius:3px;color:var(--cream);font-family:var(--font);font-weight:800;letter-spacing:.09em;cursor:pointer;transition:background .12s,border-color .12s}
  .rset button:hover:not(.on){background:rgba(244,244,242,.14);border-color:rgba(244,244,242,.35)}
  .rset button.on{background:var(--hot);border-color:var(--hot);color:#fff;box-shadow:0 0 14px rgba(225,6,0,.35)}
  .rset.practice .ro{opacity:.28;pointer-events:none}
  .rset .rtabs{display:none}
  .rset.wiz{display:flex;flex-direction:column;align-items:stretch;gap:7px;width:100%;max-width:360px;margin:0;padding:10px}
  .rset.wiz > span{display:none!important} .rset.wiz > div[data-k]{display:none} .rset.wiz > div[data-k].cur{display:flex;flex-wrap:wrap;gap:5px}
  .rset.wiz .rtabs{display:flex;gap:4px} .rset.wiz .rtabs button{flex:1 1 0;min-width:0;padding:4px 2px 3px;background:rgba(244,244,242,.08);border:1px solid rgba(244,244,242,.2);color:var(--cream);font-family:var(--font);font-weight:800;line-height:1.1;display:flex;flex-direction:column;align-items:center;gap:1px}
  .rset.wiz .rtabs small{font-size:7px;letter-spacing:.14em;color:rgba(244,244,242,.55)} .rset.wiz .rtabs b{font-size:11px;letter-spacing:.04em;font-weight:800;white-space:nowrap}
  .rset.wiz .rtabs button.on{border-color:var(--hot);background:rgba(225,6,0,.28)}
  .rset.wiz > div[data-k] button{flex:1 1 auto;padding:9px 8px 7px;font-size:14px}
  #rRes .rbtns{display:none;gap:8px;margin-top:12px;flex-wrap:wrap} html.touch #rRes .rbtns{display:flex} html.touch #rRes .keys{display:none}
  #rRes .rbtns button{padding:11px 18px 9px;font:800 16px var(--font);letter-spacing:.12em;color:var(--cream);background:rgba(244,244,242,.1);border:1px solid rgba(244,244,242,.3);border-radius:3px} #rRes .rbtns button.main{background:var(--hot);border-color:var(--hot);color:#fff}
  `;
  document.head.appendChild(css);
  const hud = document.createElement('div'); hud.id = 'rHud';
  hud.innerHTML = '<div id="rPos"><b>P1<i>/10</i></b><div>LAP 1 / 5</div><small></small><div id="rSec"><i>S1</i><i>S2</i><i>S3</i></div></div><div id="rRC"></div><div id="rTower"></div><div id="rRadio"><div class="rh"><span>TEAM RADIO · ENGINEER</span><span class="rw"><i></i><i></i><i></i><i></i><i></i></span></div><p></p></div><div id="rLaunch">REV TO 10–12K FOR OPTIMAL LAUNCH</div><canvas id="rMap" width="420" height="420"></canvas><canvas id="rRadar" width="264" height="264"></canvas><div id="rLights"><i></i><i></i><i></i><i></i><i></i></div>';
  document.body.appendChild(hud);
  const res = document.createElement('div'); res.id = 'rRes'; document.body.appendChild(res);
  const champEl = document.createElement('div'); champEl.id = 'rChamp'; document.body.appendChild(champEl);
  champEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  champEl.addEventListener('click', (e) => {
    if (e.target === champEl || (e.target.dataset && e.target.dataset.a === 'close')) { champEl.classList.remove('show'); return; }
    if (e.target.dataset && e.target.dataset.a === 'reset') { try { localStorage.removeItem(CHAMP_KEY); } catch (er) {} CHAMP = loadChamp(); openChamp(); }
  });
  function openChamp() {
    const rows = champRows().map((c, i) => `<tr class="${c.pl ? 'me' : ''}"><td>${i + 1}</td><td class="c"><i style="background:${c.colour}"></i></td><td>${c.driver}</td><td>${c.team}</td><td style="color:rgba(244,244,242,.6);font-size:.8em">${c.style || ''}</td><td>${c.wins || '-'}</td><td style="color:var(--gold)">${c.pts}</td></tr>`).join('');
    champEl.innerHTML = `<div class="box"><h2>Season <em>Standings.</em></h2><div class="sub">F1 DRIVERS CHAMPIONSHIP  ·  ${CHAMP.races} RACE${CHAMP.races === 1 ? '' : 'S'} COMPLETED</div>
      <table><tr style="color:rgba(244,244,242,.5);font-size:13px;letter-spacing:.2em"><td>POS</td><td></td><td>DRIVER</td><td>TEAM</td><td>STYLE</td><td>WINS</td><td>PTS</td></tr>${rows}</table>
      <div class="row"><button type="button" data-a="close">CLOSE</button><button type="button" data-a="reset" class="danger">RESET SEASON</button></div></div>`;
    champEl.classList.add('show');
  }
  res.addEventListener('pointerdown', (e) => e.stopPropagation());
  res.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button[data-k]'); if (b) key(b.dataset.k); });   // touch: the results keys as buttons
  const posB = hud.querySelector('#rPos b'), posL = hud.querySelector('#rPos div'), posS = hud.querySelector('#rPos small'), tower = $('rTower'), lightsEl = $('rLights'), lightEls = Array.from(lightsEl.children), mapCv = $('rMap'), mx = mapCv.getContext('2d'), radarCv = $('rRadar'), rx = radarCv.getContext('2d'), radioEl = $('rRadio'), radioP = radioEl.querySelector('p'), launchEl = $('rLaunch');
  let radioTimer = 0;
  function radio(msg) {
    if (!radioEl) return;
    radioP.textContent = msg; radioEl.classList.add('on');
    if (AUD && AUD.radioBeep) AUD.radioBeep();
    clearTimeout(radioTimer); radioTimer = setTimeout(() => radioEl.classList.remove('on'), 4800);
  }
  const secEls = Array.from(hud.querySelectorAll('#rSec i')), rcEl = $('rRC');
  function put(el, k, v) { const c = el._put || (el._put = {}); if (k === 'className' ? el.className !== v : c[k] !== v) { c[k] = v; el[k] = v; } }   // touch the page only when something changed: every write costs a new layout
  function showSector(s, t, col) { const e = secEls[s]; e.textContent = 'S' + (s + 1) + '  ' + t.toFixed(3); e.className = col; if (s === 0) { secEls[1].classList.add('old'); secEls[2].classList.add('old'); } }
  function rc(text, kind) {   // race control message (top centre), a few seconds each, three at most
    const d = document.createElement('div'); d.className = 'm ' + (kind || ''); d.innerHTML = '<b>RACE CONTROL</b>' + text; rcEl.prepend(d);
    while (rcEl.children.length > 3) rcEl.lastChild.remove(); setTimeout(() => d.remove(), 4800);
  }
  function showHud(on) { document.body.classList.toggle('racing', !!on); }
  function drawLights() { lightEls.forEach((l, i) => l.classList.toggle('lit', i < R.lights)); lightsEl.classList.toggle('on', R.state === 'grid' || (R.state === 'run' && R.t < 1.2)); }
  let towerT = 0, boardT = 0, lastTower = '';
  function updateTower(force) {
    const L = order(), lead = L[0], n = L.length, pi = L.findIndex((c) => c.pl);
    put(posB, 'innerHTML', 'P' + (pi + 1) + '<i>/' + n + '</i>');
    const lapShown = R.state === 'grid' ? 0 : clamp(P.lap, 1, R.laps); put(posL, 'textContent', R.state === 'grid' ? 'GRID  ·  ' + R.laps + ' LAPS' : P.finishT ? 'FINISHED' : 'LAP ' + lapShown + ' / ' + R.laps);
    const html = '<div class="hd"><span>' + (R.showInt ? 'INTERVAL' : 'GAP TO LEADER') + '</span><span>[I]</span></div>' + L.map((c, i) => {
      const cmp = c.pl ? S.cmp : c.ai.cmp, col = (CMP[cmp] || CMP.M).col, inPit = c.pl ? S.inPit : c.ai.ps >= 2, fl = R.fl && (c.pl ? R.fl.c === P : R.fl.c === c.ai);
      const g = R.state === 'grid' ? '' : inPit && !c.fin ? 'PIT' : R.showInt && i > 0 ? intervalOf(c, L[i - 1], lead) : gapOf(c, lead);
      return `<div class="r${c.pl ? ' me' : ''}${c.fin ? ' fin' : ''}"><span class="p">${i + 1}</span><span class="c" style="background:${c.colour}"></span><span class="t" style="border-color:${col}">${cmp}</span><span class="n">${c.code}${fl ? '<i class="fl"></i>' : ''}${c.pen ? '<span class="pn">+' + c.pen + 'S</span>' : ''}</span><span class="g${g === 'PIT' ? ' pit' : ''}">${g}</span></div>`; }).join('');
    if (force || html !== lastTower) { tower.innerHTML = html; lastTower = html; }
    if (G.setScoreboard) { boardT = 0; G.setScoreboard(L.map((c, i) => [String(i + 1), c.pl ? 'YOU' : c.ai.R.driver.split(' ').pop(), i === 0 ? (R.state === 'grid' ? '' : 'LEAD') : gapOf(c, lead), c.pl]), R.state === 'grid' ? 'GRID' : 'LAP ' + clamp(Math.floor(lead.raw / NS), 1, R.laps) + ' / ' + R.laps); }
  }
  // circuit map: outline fitted into the canvas once, car dots every frame it is drawn
  const MAP = (() => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; TR.forEach((t) => { x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); z0 = Math.min(z0, t.z); z1 = Math.max(z1, t.z); }); const W2 = mapCv.width, s = (W2 - 40) / Math.max(x1 - x0, z1 - z0), ox = (W2 - (x1 - x0) * s) / 2, oz = (W2 - (z1 - z0) * s) / 2; return { P: (x, z) => [ox + (x - x0) * s, oz + (z - z0) * s] }; })();
  const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = mapCv.width;
  { const x = mapBase.getContext('2d'); x.lineJoin = 'round'; x.beginPath(); TR.forEach((t, i) => { const p = MAP.P(t.x, t.z); i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]); }); x.closePath();
    x.strokeStyle = 'rgba(10,11,14,.75)'; x.lineWidth = 20; x.stroke(); x.strokeStyle = 'rgba(244,244,242,.85)'; x.lineWidth = 7; x.stroke();
    const s = MAP.P(TR[0].x, TR[0].z); x.fillStyle = '#E10600'; x.fillRect(s[0] - 9, s[1] - 9, 18, 18); }
  let mapT = 0;
  function drawMap() {
    mx.clearRect(0, 0, mapCv.width, mapCv.height); mx.drawImage(mapBase, 0, 0);
    ais.forEach((ai) => { if (!ai.on) return; const p = MAP.P(ai.x, ai.z); mx.fillStyle = ai.colour; mx.strokeStyle = '#0a0b0e'; mx.lineWidth = 3; mx.beginPath(); mx.arc(p[0], p[1], 9, 0, PI * 2); mx.fill(); mx.stroke(); });
    const p = MAP.P(S.x, S.z); mx.fillStyle = '#E10600'; mx.strokeStyle = '#fff'; mx.lineWidth = 4; mx.beginPath(); mx.arc(p[0], p[1], 12, 0, PI * 2); mx.fill(); mx.stroke();
  }
  function drawRadar() {
    if (R.state !== 'run') { radarCv.classList.remove('on'); return; }
    const fwx = Math.cos(S.h), fwz = -Math.sin(S.h), rtx = Math.sin(S.h), rtz = Math.cos(S.h);
    const RANGE = 18, near = [];
    for (let i = 0; i < ais.length; i++) {
      const ai = ais[i]; if (!ai.on || Math.abs(ai.y - S.y) > 2.5) continue;
      const dx = ai.x - S.x, dz = ai.z - S.z, d = Math.hypot(dx, dz);
      if (d < RANGE) near.push({ fwd: dx * fwx + dz * fwz, right: dx * rtx + dz * rtz, d, col: ai.colour });
    }
    const on = near.length > 0; radarCv.classList.toggle('on', on); if (!on) return;
    const W2 = radarCv.width, cx = W2 / 2, cy = W2 / 2, sc = (W2 * 0.45) / RANGE;
    rx.clearRect(0, 0, W2, W2);
    rx.fillStyle = 'rgba(10,12,16,.66)'; rx.beginPath(); rx.arc(cx, cy, cx - 4, 0, PI * 2); rx.fill();
    rx.strokeStyle = 'rgba(255,255,255,.16)'; rx.lineWidth = 2; rx.stroke();
    rx.strokeStyle = 'rgba(255,255,255,.08)'; rx.beginPath(); rx.arc(cx, cy, (cx - 4) * 0.5, 0, PI * 2); rx.stroke();
    rx.beginPath(); rx.moveTo(cx, 12); rx.lineTo(cx, W2 - 12); rx.moveTo(12, cy); rx.lineTo(W2 - 12, cy); rx.stroke();
    // player car outline in centre
    rx.fillStyle = '#F4F4F2'; rx.fillRect(cx - 5, cy - 12, 10, 24);
    near.forEach((n) => {
      const px = cx + n.right * sc, py = cy - n.fwd * sc;
      const danger = n.d < 6 ? '#ff3b30' : n.d < 11 ? '#FFD23F' : '#38bdf8';
      rx.fillStyle = danger; rx.fillRect(px - 6, py - 12, 12, 24);
      rx.strokeStyle = '#090b0f'; rx.lineWidth = 2; rx.strokeRect(px - 6, py - 12, 12, 24);
    });
  }
  function showResults() {
    if (R.qualiGrid) {
      const G0 = R.qualiGrid, poleT = G0[0].t, pi = G0.findIndex((c) => c.pl) + 1;
      const rows = G0.map((c, i) => `<tr class="${c.pl ? 'me' : ''}"><td>${i + 1}</td><td class="c"><i style="background:${c.colour}"></i></td><td>${c.driver}</td><td>${c.team}</td><td>${c.del ? 'DELETED' : fmt(c.t)}</td><td>${c.del ? '-' : i === 0 ? 'POLE' : '+' + (c.t - poleT).toFixed(3)}</td></tr>`).join('');
      res.innerHTML = `<div class="box"><h2>${pi === 1 && !P.lapDel ? 'Pole <em>Position.</em>' : 'Qualified <em>P' + pi + '</em>'}</h2><div class="sub">${G.circuitName().toUpperCase()}  ·  ONE-SHOT QUALIFYING  ·  ${DIFF[SET.diff].name}</div>
        <table><tr style="color:rgba(244,244,242,.5);font-size:14px;letter-spacing:.2em"><td>GRID</td><td></td><td>DRIVER</td><td>TEAM</td><td>LAP TIME</td><td>GAP</td></tr>${rows}</table>
        <div class="keys"><b>ENTER</b> START GRAND PRIX FROM P${pi} &nbsp; · &nbsp; <b>R</b> RE-QUALIFY &nbsp; · &nbsp; <b>ESC</b> COOL-DOWN</div>
        <div class="rbtns"><button type="button" data-k="Enter" class="main">START RACE FROM P${pi}</button><button type="button" data-k="KeyR">RE-QUALIFY</button><button type="button" data-k="Escape">COOL-DOWN</button></div></div>`;
      res.classList.add('show'); R.results = true; return;
    }
    const L = order(), lead = L[0];
    if (P.finishT && !P.dnf && !R.champAwarded) awardChamp(L);
    // cars still running get their place by progress; the player has finished
    const rows = L.map((c, i) => { const R0 = c.pl ? PLAYER_ROW : c.ai.R; const time = i === 0 ? (c.fin ? fmt(c.ft) : '-') : gapOf(c, lead);
      const used = c.pl ? S.used : c.ai.used, tyres = used.split('').map((k) => `<span style="color:${CMP[k].col}">${k}</span>`).join('-'), fl = R.fl && (c.pl ? R.fl.c === P : R.fl.c === c.ai);
      const pts = c.dnf || !c.fin ? 0 : PTS[i] || 0;
      return `<tr class="${c.pl ? 'me' : ''}"><td>${i + 1}</td><td class="c"><i style="background:${c.colour}"></i></td><td>${R0.driver}</td><td>${c.pl ? '' : R0.team}</td><td>${time}${c.pen ? ' <span style="color:#ff5a4f">(+' + c.pen + 'S)</span>' : ''}</td><td${fl ? ' style="color:#d9a6ff"' : ''}>${c.best ? fmt(c.best) : '-'}</td><td>${tyres}</td><td>${pts ? '+' + pts : ''}</td></tr>`; }).join('');
    const pi = L.findIndex((c) => c.pl) + 1;
    let prevBest = 99; try { prevBest = +localStorage.getItem('fr.podium.' + G.circuitId()) || 99; } catch (e) { /* storage blocked */ }
    const bestTxt = !P.dnf && pi < prevBest ? (prevBest < 99 ? '  ·  NEW BEST FINISH (WAS P' + prevBest + ')' : '') : prevBest < 99 ? '  ·  BEST FINISH HERE P' + prevBest : '';
    res.innerHTML = `<div class="box"><h2>${P.dnf ? 'Did not <em>finish.</em>' : pi === 1 ? 'Winner<em>.</em>' : 'Finished <em>P' + pi + '</em>'}</h2><div class="sub">${G.circuitName().toUpperCase()}  ·  ${R.laps} LAPS  ·  ${DIFF[SET.diff].name}  ·  BEST LAP ${P.best ? fmt(P.best) : '-'}${S.asstTot ? '  ·  DRIVING AIDS ON' : bestTxt}${R.fl ? '  ·  FASTEST LAP ' + (R.fl.c === P ? 'YOU' : R.fl.c.R.code) + ' ' + fmt(R.fl.t) : ''}</div>
      <table><tr style="color:rgba(244,244,242,.5);font-size:14px;letter-spacing:.2em"><td>POS</td><td></td><td>DRIVER</td><td>TEAM</td><td>TIME / GAP</td><td>BEST LAP</td><td>TYRES</td><td>PTS</td></tr>${rows}</table>
      <div class="keys"><b>ENTER</b> RACE AGAIN &nbsp; · &nbsp; <b>S</b> STANDINGS (${CHAMP.pts.YOU || 0} PTS) &nbsp; · &nbsp; <b>P</b> PRACTICE &nbsp; · &nbsp; <b>ESC</b> COOL-DOWN</div>
      <div class="rbtns"><button type="button" data-k="Enter" class="main">RACE AGAIN</button><button type="button" data-k="KeyS">STANDINGS</button><button type="button" data-k="KeyP">PRACTICE</button><button type="button" data-k="Escape">COOL-DOWN</button></div></div>`;
    res.classList.add('show'); R.results = true;
    try { const k = 'fr.podium.' + G.circuitId(), b = +localStorage.getItem(k) || 99; if (!P.dnf && !S.asstTot && pi < b) localStorage.setItem(k, String(pi)); } catch (e) { /* storage blocked */ }
  }
  function hideResults() { res.classList.remove('show'); R.results = false; }

  // ------------------------------------------------------------------ menu: race setup
  const SETUP = [['mode', 'MODE', (v) => v.toUpperCase()], ['aid', 'ASSISTS', (v) => (v === 'on' ? 'ASSISTED' : 'NOT ASSISTED')], ['ai', 'RIVALS', String], ['laps', 'LAPS', String], ['diff', 'AI LEVEL', (v) => DIFF[v].name], ['tyre', 'START TYRES', (v) => CMP[v].name]];
  // the same panel sits on the start menu (changes apply at once: nothing is running) and in the pause menu (they apply on restart)
  const syncs = [];
  // On a phone (touch, or a short screen) the panel is a step-by-step wizard instead of five rows: a tab strip shows what is picked so far, only the current
  // setting's options are on screen, and choosing one moves on to the next step (tap a tab to go back).
  const compact = () => document.documentElement.classList.contains('touch') || window.innerHeight <= 560;
  const aidVal = () => { const a = G.assist && G.assist(); return a && a.level ? 'on' : 'off'; };   // ASSISTED / NOT ASSISTED lives in the driving-aids module (src/assist.js), not in SET
  const optsOf = (k) => (k === 'aid' ? ['on', 'off'] : OPT[k]), valOf = (k) => (k === 'aid' ? aidVal() : String(SET[k])), freeK = (k) => k === 'mode' || k === 'tyre' || k === 'aid';   // freeK: still available in practice
  const TABTXT = { mode: () => SET.mode.toUpperCase(), aid: () => (aidVal() === 'on' ? 'ON' : 'OFF'), ai: () => String(SET.ai), laps: () => String(SET.laps), diff: () => DIFF[SET.diff].name, tyre: () => CMP[SET.tyre || 'M'].name };
  function setupPanel(onChange) {
    const box = document.createElement('div'); box.className = 'rset';
    const tabs = document.createElement('div'); tabs.className = 'rtabs'; box.appendChild(tabs);
    SETUP.forEach(([k, label, fmtv]) => {
      const lab = document.createElement('span'); lab.textContent = label; if (!freeK(k)) lab.className = 'ro'; const row = document.createElement('div'); if (!freeK(k)) row.className = 'ro';
      lab.dataset.k = row.dataset.k = k;
      optsOf(k).forEach((v) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = fmtv(v); b.dataset.k = k; b.dataset.v = v; row.appendChild(b); });
      box.appendChild(lab); box.appendChild(row);
    });
    let step = 0;
    const steps = () => SETUP.map((s) => s[0]).filter((k) => SET.mode === 'race' || freeK(k));   // practice has no rivals, laps or level to pick
    const sync = () => {
      box.querySelectorAll('div[data-k] button').forEach((b) => b.classList.toggle('on', valOf(b.dataset.k) === b.dataset.v)); box.classList.toggle('practice', SET.mode !== 'race');
      const list = steps(); step = Math.max(0, Math.min(step, list.length - 1)); const cur = list[step];
      box.classList.toggle('wiz', compact());
      box.querySelectorAll('[data-k]').forEach((n) => n.classList.toggle('cur', n.dataset.k === cur));
      tabs.innerHTML = list.map((k, i) => '<button type="button" data-step="' + i + '" class="' + (i === step ? 'on' : '') + '"><small>' + SETUP.find((s) => s[0] === k)[1] + '</small><b>' + TABTXT[k]() + '</b></button>').join('');
    };
    syncs.push(sync);
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    box.addEventListener('click', (e) => {
      e.stopPropagation(); const t = e.target.closest('.rtabs button'); if (t) { step = +t.dataset.step; sync(); return; }
      const b = e.target.closest('div[data-k] button'); if (!b) return; const k = b.dataset.k;
      if (k === 'aid') { const a = G.assist && G.assist(); if (a) a.setLevel(b.dataset.v === 'on' ? a.level || 2 : 0); if (box.classList.contains('wiz')) step = Math.min(step + 1, steps().length - 1); syncs.forEach((f) => f()); return; }
      SET[k] = k === 'mode' || k === 'tyre' ? b.dataset.v : +b.dataset.v; store.set('fr.race', SET);
      if (box.classList.contains('wiz')) step = Math.min(step + 1, steps().length - 1);   // wizard: on to the next setting
      syncs.forEach((f) => f()); onChange();
    });
    sync(); return box;
  }
  window.addEventListener('resize', () => syncs.forEach((f) => f()));
  { const menu = $('menu'), btns = menu && menu.querySelector('.btns');
    if (btns) {
      btns.parentNode.insertBefore(setupPanel(() => setupGrid()), btns);
      const cb = document.createElement('button'); cb.type = 'button'; cb.id = 'openChamp'; cb.textContent = 'Standings';
      cb.addEventListener('click', (e) => { e.stopPropagation(); openChamp(); });
      btns.appendChild(cb);
    } }

  // ------------------------------------------------------------------ main update (called from the game's step, same dt)
  function update(dt) {
    if (R.state === 'off') return;
    if (!G.onCircuit()) return;
    R.t += dt; if (R.ghostT > 0) R.ghostT -= dt;
    if (R.state === 'grid') {
      const n = clamp(Math.floor(R.t - 0.6), 0, 5); if (n !== R.lights) { R.lights = n; drawLights(); if (n > 0) AUD.beep(440, 0.14, 0.24); }
      if (launchEl) {
        const rpm = S.rpm || 3800, opt = rpm >= 9500 && rpm <= 12800, hi = rpm > 12800;
        put(launchEl, 'className', 'on' + (opt ? ' opt' : hi ? ' hi' : ''));
        put(launchEl, 'textContent', opt ? 'OPTIMAL LAUNCH RPM' : hi ? 'HIGH REVS · WHEELSPIN RISK' : 'HOLD THROTTLE · 10–12K OPTIMAL');
      }
      if (R.t >= R.outAt) {
        if (launchEl) launchEl.className = '';
        const rpm = S.rpm || 3800;
        if (rpm >= 9500 && rpm <= 12800) { S.boostT = Math.max(S.boostT || 0, 0.35); toast('LIGHTS OUT  ·  PERFECT LAUNCH'); }
        else toast('LIGHTS OUT');
        R.state = 'run'; R.t = 0; R.lights = 0; R.hold = false; drawLights(); AUD.beep(880, 0.28, 0.28); P.lapStart = 0; ais.forEach((ai) => { ai.lapStart = 0; }); firstT = new Map();
      }
      trackPlayer(dt); ais.forEach((ai) => { if (ai.on) { pose(ai, dt); render(ai, dt); } });
      if ((towerT += dt) > 0.5) { towerT = 0; updateTower(); }
      traffic(); return;
    }
    if (launchEl && launchEl.classList.contains('on')) launchEl.className = '';
    if (R.state === 'quali') {
      trackPlayer(dt);
      if (R.qualiPhase === 1) {
        P.offT = S.pastLimit && S.vf > 12 ? (P.offT || 0) + dt : 0;
        if (P.offT > TL.hold && !P.lapDel) { P.lapDel = true; rc('QUALIFYING LAP DELETED  ·  TRACK LIMITS', 'r'); AUD.beep(440, 0.25); }
      }
      put(posB, 'innerHTML', 'Q<i>1</i>'); put(posL, 'textContent', R.qualiPhase === 0 ? 'OUT LAP · CROSS LINE' : 'FLYING LAP · ' + fmt(R.t - P.lapStart));
      put(posS, 'textContent', P.lapDel ? 'LAP DELETED' : 'SOFT · FULL ERS');
      if (tower.innerHTML !== '') tower.innerHTML = '';
      if (R.state === 'done' && !R.results && (R.doneT += dt) > 1.2) showResults();
      return;
    }
    if (R.t > 1.2 && lightsEl.classList.contains('on')) drawLights();
    trackPlayer(dt);
    // VSC & Marshal Flags lifecycle
    if (R.vsc > 0) {
      R.vsc -= dt;
      if (R.vsc <= 2.5 && !R.vscEndWarn) { R.vscEndWarn = true; rc('VSC ENDING  ·  PREPARE FOR GREEN FLAG', 'y'); }
      if (R.vsc <= 0) { R.vsc = 0; R.greenT = 3.2; rc('GREEN FLAG  ·  TRACK CLEAR', ''); toast('GREEN FLAG'); AUD.beep(880, 0.2, 0.22); }
    } else if (R.greenT > 0) R.greenT = Math.max(0, R.greenT - dt);
    else if (R.yellowT > 0) R.yellowT = Math.max(0, R.yellowT - dt);
    if (R.state === 'run' && !P.finishT) {
      const anyOff = ais.some((a) => a.on && a.grass);
      if (anyOff && R.vsc <= 0 && R.yellowT <= 0) R.yellowT = 2.5;
      if (!R.vscUsed && R.laps >= 5 && R.t > 28 && P.lap < R.laps && (anyOff || R.contacts >= 2) && Math.random() < dt * 0.09) {
        R.vscUsed = true; R.vsc = 12; R.vscEndWarn = false;
        rc('VIRTUAL SAFETY CAR DEPLOYED  ·  135 KM/H DELTA', 'y'); toast('VIRTUAL SAFETY CAR');
        if (AUD && AUD.vscAlert) AUD.vscAlert();
        radio('Virtual Safety Car deployed — good window to box for tyres!');
      }
      if (!R.radioTyre && S.tyres < 0.34 && P.lap < R.laps && !S.inPit) {
        R.radioTyre = true; radio('Box this lap, box this lap — tyres are falling off.');
      }
    }
    if (setFlagLights) setFlagLights(R.vsc > 0 || R.yellowT > 0 ? 'yellow' : R.greenT > 0 ? 'green' : R.blue ? 'blue' : 'off');
    if (R.state === 'run' && !P.finishT && R.t > 3) {   // track limits: the whole car past the white line and the kerb (S.pastLimit, game.js)
      P.offT = S.pastLimit && S.vf > 12 ? (P.offT || 0) + dt : 0;   // fully off for most of a second: brushing the line (or a quick run wide) doesn't count
      if (P.offT > TL.hold && !P.offNow) {
        P.offNow = true; P.lapDel = true; P.secOK = false; P.tl++;
        if (P.tl <= TL.warns) rc('TRACK LIMITS  ·  LAP DELETED  ·  WARNING ' + P.tl + ' OF ' + TL.warns, 'y');
        else if (P.tl === TL.warns + 1) rc('BLACK AND WHITE FLAG  ·  TRACK LIMITS  ·  NEXT ONE IS A PENALTY', 'bw');
        else { P.pen += TL.pen; rc(TL.pen + ' SECOND TIME PENALTY  ·  TRACK LIMITS', 'r'); AUD.beep(440, 0.25); }
      }
      if (!S.onGrass && Math.abs(P.d) < HALF) { if ((P.onT += dt) > 1) P.offNow = false; } else P.onT = 0;
    }
    { // blue flag for you: a car a lap up is closing in behind
      let blue = 0; if (R.state === 'run' && !P.finishT) for (const ai of ais) { if (!ai.on) continue; const ds = wrapDs(P.i, ai.u); if (rawOf(ai.lap, ai.u) - P.raw > NS * 0.5 && ds < -2 && ds > -80) { blue = 1; break; } }
      if (blue && !R.blue && R.t - R.blueMsgT > 10) { R.blueMsgT = R.t; rc('BLUE FLAG  ·  LET THE LEADER THROUGH', 'b'); }
      R.blue = blue;
    }
    // the engineer introduces a rival the first time you run nose to tail with them
    if (R.state === 'run' && !P.finishT && R.t > 14 && R.t - (R.introT || -99) > 16) for (const ai of ais) {
      if (!ai.on || ai.met || ai.ps) continue; const ds = wrapDs(P.i, ai.u); if (Math.abs(ds) > 16) { ai.near = 0; continue; }
      if ((ai.near = (ai.near || 0) + dt) > 2.5) { ai.met = true; R.introT = R.t; const n = ai.R.driver.split(' ')[1]; radio((ds > 0 ? n + ' ahead. ' : n + ' behind. ') + ai.R.trait.radio); break; }
    }
    const pRaw = P.raw; others.length = 0;
    ais.forEach((ai) => { if (ai.on) others.push(ai); });
    others.push({ u: P.i, d: P.d, v: Math.max(0, S.vf), pl: true, lap: P.lap });
    ais.forEach((ai) => {
      if (!ai.on) return;
      if (ai.react > 0 && R.t < ai.react) { pose(ai, dt); render(ai, dt); return; }
      DRV.drive(ai, dt, pRaw); pose(ai, dt);
    });
    collide();
    ais.forEach((ai) => { if (ai.on) render(ai, dt); });
    if ((towerT += dt) > 0.25) { towerT = 0; updateTower(); }
    put(posS, 'textContent', R.vsc > 0 ? 'VSC · 135 KM/H' : R.blue ? 'BLUE FLAG' : S.otm ? 'OVERTAKE MODE' : R.draft > 0.25 ? 'SLIPSTREAM' : ''); posS.classList.toggle('blue', !!R.blue);
    if (R.state === 'run' && R.leaderT && ais.every((a) => !a.on || a.finishT)) {   // everyone else is in: 30 s to get to the line, then you're out
      if (!R.allT) { R.allT = R.t; toast('30 SECONDS TO TAKE THE FLAG'); }
      if (R.t - R.allT > 30) { P.dnf = true; P.finishT = R.t; R.state = 'done'; R.doneT = 2.4; toast('RACE OVER'); }
    }
    if (R.state === 'done' && !R.results && (R.doneT += dt) > 2.4) showResults();
    else if (R.results) { const nf = ais.filter((a) => a.on && a.finishT).length; if (nf !== R.resN) { R.resN = nf; showResults(); } }   // cars still coming in: the classification updates as each one takes the flag
    traffic();
  }
  // nearest two rival engines, panned and Doppler-shifted for the camera
  const _cr = new T.Vector3();
  function traffic() {
    if (!AUD.on) return; const cam = camera.position; camera.getWorldDirection(_cr); const rx = -_cr.z, rz = _cr.x;   // camera right on the ground plane
    const near = [];
    ais.forEach((ai) => { if (!ai.on) return; const dx = ai.x - cam.x, dz = ai.z - cam.z, d = Math.hypot(dx, dz); if (d < 140) near.push({ ai, d, dx, dz }); });
    near.sort((a, b) => a.d - b.d);
    AUD.traffic(near.slice(0, 3).map(({ ai, d, dx, dz }) => {
      const ux = dx / (d || 1), uz = dz / (d || 1), closing = -((ai.vx - S.vx) * ux + (ai.vz - S.vz) * uz), g = Math.pow(1 - d / 140, 2), top = ai.vmax, gr = Math.min(7, 1 + Math.floor((ai.v / top) * 7)), lo = (top * (gr - 1)) / 7, hi = (top * gr) / 7;
      ai.rpm = 7000 + 7000 * clamp((ai.v - lo) / Math.max(1, hi - lo)) * (ai.a > 0 ? 1 : 0.85);
      return { rpm: ai.rpm, gain: g * (0.35 + 0.65 * clamp(ai.v / 40)), pan: clamp((ux * rx + uz * rz) / Math.hypot(rx, rz)), doppler: clamp((343 + closing) / 343, 0.8, 1.25) };
    }));
  }
  function frameIdle(dt, stepped) { if (!stepped || R.state === 'off') ais.forEach((ai) => { if (ai.on) render(ai, dt); }); if ((mapT += dt) > 0.05 && document.body.classList.contains('racing')) { mapT = 0; drawMap(); drawRadar(); } }

  // keys while racing (the game forwards them)
  function key(code) {
    if (champEl.classList.contains('show')) { if (code === 'Escape' || code === 'KeyS') champEl.classList.remove('show'); return true; }
    if (code === 'KeyI' && R.state !== 'off' && !R.results) { R.showInt = !R.showInt; updateTower(true); return true; }
    if (R.results) {
      if (R.qualiGrid) {
        if (code === 'Enter' || code === 'NumpadEnter') { SET.mode = 'race'; store.set('fr.race', SET); syncs.forEach((f) => f()); setupGrid(); return true; }
        if (code === 'KeyR') { setupGrid(); return true; }
        if (code === 'Escape') { hideResults(); return true; }
        return true;
      }
      if (code === 'Enter' || code === 'NumpadEnter') { setupGrid(); return true; }
      if (code === 'KeyS') { openChamp(); return true; }
      if (code === 'KeyP') { SET.mode = 'practice'; store.set('fr.race', SET); stop(); toast('FREE PRACTICE'); return true; }
      if (code === 'Escape') { hideResults(); return true; }
      return true;
    }
    return false;
  }
  function recover() {   // back onto the track where you are, pointing the right way (racing only)
    const q = G.trackQuery(S.x, S.z, S.hint, 40, S.y); let d = clamp(q.d, -4, 4); G.placePlayer(q.i, d, true); R.ghostT = 2.0; toast('RECOVERED');
  }

  return {
    get state() { return R.state; }, get twoCompounds() { return twoCompounds(); }, get hold() { return R.hold; }, get draft() { return R.state === 'run' ? R.draft : 0; }, get dirty() { return R.state === 'run' ? R.dirty || 0 : 0; }, get racing() { return R.state !== 'off'; }, get results() { return R.results; }, get vsc() { return R.vsc; },
    SET, ais, wheels, ROSTER, LD, LK, SL, P, R, buildCar, setupPanel, lapTime, accel, DIFF, get REF() { return REF; }, refreshSetup: () => syncs.forEach((f) => f()), count: ROSTER.length, bootCount: LITE ? Math.min(ROSTER.length, SET.ai) : ROSTER.length, configure, setupGrid, stop, update, frameIdle, key, recover, order, profile, tune, openChamp, radio,
    startLights() { if (R.state === 'grid') { R.t = 0; } },
  };
};
