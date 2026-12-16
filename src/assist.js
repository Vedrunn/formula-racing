// Racing line + driving aids (circuits only; phone and desktop).
//
// RACING LINE (L): a ribbon on the road along the minimum-curvature line the rivals drive (race.js LD), coloured by what to do about it at YOUR speed:
//   pale = flat out, yellow = lift / brake lightly, red = brake hard (the harder the braking needed, the stronger the colour). It follows your speed: the faster you are against the safe speed of the road ahead, the more of it turns yellow. The colour comes from the deceleration you would still need to be down to the safe corner speed
//   at that point (the same speed profile the braking aid uses), so it turns red where you should start braking, like the dynamic line in the F1 games.
// DRIVING AIDS (H cycles off / low / high):
//   steering: lane keeping on the racing line. Feed-forward = the line's curvature a moment ahead (the steering lags ~0.3 s), feedback = damped correction of the sideways error and of
//   the direction the car is TRAVELLING (not pointing: at speed the two differ by the sideslip). The curvature wanted is converted to the exact steering command this car's model needs.
//   The more you steer yourself, the less it does, so you always keep the wheel.
//   braking: brakes (proportionally) and lifts before corners so you arrive at, or under, the safe corner speed; low only steps in when you are well over it.
// A lap (or race) driven with the aids on is never saved as a record (game.js / race.js check S.asst / S.asstTot).
window.FRAssist = function (G) {
  'use strict';
  const { T, scene, TR, NS, TLEN, HALF, bankOff, clamp, RACE, S, TU, tyreGrip } = G;
  const ST = TLEN / NS, LD = RACE.LD, AIM = HALF - 3.3;   // the steering aims a little inside the drawn line (which touches within 1.5 m of the edge): a fast car overshoots
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const touch = !!window.FR_TOUCH;
  const A = { level: +store.get('fr.assist', touch ? '2' : '0') | 0, lineOn: store.get('fr.line', '1') !== '0', onChange: null };
  A.level = clamp(A.level, 0, 2);
  const NAMES = ['OFF', 'LOW', 'HIGH'];
  A.name = () => NAMES[A.level];
  A.setLevel = (n) => { A.level = ((n % 3) + 3) % 3; store.set('fr.assist', String(A.level)); if (A.onChange) A.onChange(); return A.level; };
  A.setLine = (on) => { A.lineOn = !!on; store.set('fr.line', on ? '1' : '0'); if (A.onChange) A.onChange(); return A.lineOn; };

  // the safe speed at every point: the speed at which the car's yaw limit (the arcade model's steering lock over 1 + v/17, capped at 1.35 rad/s) still covers 62% of the corner, then braked
  // backwards at 30 m/s2 so the speed is already down where the corner starts. The corner is the WORSE of the racing line's curvature and the track's own (a car that has to turn in
  // from the line cannot take the corner at the line's gentle radius), looking a few samples either side. The top speed is above the car's own, so straights never limit it.
  const yawMax = (v) => Math.min(1.35, (v * Math.tan(0.42 / (1 + v / 17))) / 3.4), LK = RACE.LK, P = new Float32Array(NS);
  for (let i = 0; i < NS; i++) {
    let kk = LK[i]; for (let m = -4; m <= 4; m++) kk = Math.max(kk, 0.85 * Math.abs(TR[(i + m + NS) % NS].k));
    const cap = 0.62 * (1 + 1.6 * (TR[i].bf || 0)); let lo = 5, hi = 70;
    if (kk * hi <= cap * yawMax(hi)) { P[i] = hi; continue; }
    for (let n = 0; n < 22; n++) { const m = (lo + hi) / 2; if (kk * m <= cap * yawMax(m)) lo = m; else hi = m; }
    P[i] = lo;
  }
  for (let pass = 0; pass < 2; pass++) for (let i = NS - 1; i >= 0; i--) { const j = (i + 1) % NS; P[i] = Math.min(P[i], Math.sqrt(P[j] * P[j] + 2 * 30 * ST)); }

  A.P = P;   // exposed for tests / tuning
  // the line the steering follows: the racing line pulled in from the edges, and its signed curvature (+ = right turn): the track's own curvature carried by the offset, plus the offset's second derivative
  const AIMD = new Float32Array(NS), KL = new Float32Array(NS);
  for (let i = 0; i < NS; i++) AIMD[i] = clamp(LD[i], -AIM, AIM);
  for (let i = 0; i < NS; i++) { const a0 = AIMD[(i - 3 + NS) % NS], a1 = AIMD[i], a2 = AIMD[(i + 3) % NS], kc = TR[i].k; KL[i] = kc / (1 - a1 * kc) + (a2 - 2 * a1 + a0) / (9 * ST * ST); }

  // ---- driving aids -----------------------------------------------------------------------------------------------------------------------------
  // called every physics step with what the player is asking for (steering -1..1); returns { steer, w, brake } or null when the aids do nothing now
  A.step = (playerSteer) => {
    if (!A.level) return null;
    const fwx = Math.cos(S.h), fwz = -Math.sin(S.h), rtx = Math.sin(S.h), rtz = Math.cos(S.h), vf = S.vx * fwx + S.vz * fwz;
    if (vf < 6) return null;   // crawling, reversing, on the grid: all yours
    const hi = A.level >= 2, i0 = S.hint;
    // steering: where the car is against the (inset) line, which way it is TRAVELLING against the line, and what the line does a moment ahead
    const sp = Math.hypot(S.vx, S.vz), ux = S.vx / sp, uz = S.vz / sp, t0 = TR[i0], j2 = (i0 + 2) % NS, t2 = TR[j2];
    const px = t0.x + t0.rx * AIMD[i0], pz = t0.z + t0.rz * AIMD[i0], e = (S.x - px) * t0.rx + (S.z - pz) * t0.rz;   // + = right of the line
    let tx = t2.x + t2.rx * AIMD[j2] - px, tz = t2.z + t2.rz * AIMD[j2] - pz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const sinPsi = ux * -tz + uz * tx;   // + = travelling to the right of the line's direction
    const kff = KL[(i0 + Math.round(clamp((sp * 0.3) / ST, 1, 40))) % NS], WN = 0.9, kappa = kff - (2 * WN * sp * sinPsi + WN * WN * e) / (sp * sp);   // critically damped: e'' = -2 wn e' - wn2 e
    const ang = Math.atan(kappa * 3.4), steer = clamp((ang * (1 + vf / 17)) / (TU.steer * Math.max(0.5, tyreGrip())), -1, 1);   // wheelbase 3.4: yaw = v tan(angle) / 3.4
    const w = (hi ? 0.9 : 0.55) * (1 - 0.85 * Math.min(1, Math.abs(playerSteer)));
    // braking: the most deceleration still needed to be down to the line's safe speed at any point ahead (it is the profile's own braking, so on the limit it asks for ~34 m/s2)
    const margin = hi ? 1.0 : 1.1, K = Math.min(NS - 1, Math.ceil((vf * vf / 40 + 12) / ST)), v2 = vf * vf; let need = 0;
    for (let k = 0; k <= K; k++) { const pj = P[(i0 + k) % NS] * margin; if (v2 > pj * pj) need = Math.max(need, (v2 - pj * pj) / (2 * Math.max(4, k * ST - 2))); }
    const brake = clamp((need * 1.25) / TU.brake, 0, hi ? 1 : 0.7);
    return { steer, w, brake: brake > 0.03 ? brake : 0 };
  };

  // ---- the racing line ribbon ---------------------------------------------------------------------------------------------------------------------
  const K = 150, BACK = 3, HW = 0.4;   // samples drawn (~300 m), samples behind the car, half width (m)
  const pos = new Float32Array(K * 2 * 3), col = new Float32Array(K * 2 * 4), idx = [];
  for (let k = 0; k < K - 1; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)); geo.setAttribute('color', new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage)); geo.setIndex(idx);
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new T.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; scene.add(mesh);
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
      const fade = Math.min(1, k / 3) * Math.min(1, (K - 1 - k) / 30), q = k * 8;
      col[q] = col[q + 4] = c3[0]; col[q + 1] = col[q + 5] = c3[1]; col[q + 2] = col[q + 6] = c3[2]; col[q + 3] = col[q + 7] = al * fade;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  };
  return A;
};
