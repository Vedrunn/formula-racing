// Valley dressing: a small village with a church, wind turbines on the far ridges, a pylon line with sagging cables across the plain, and flocks of birds.
// Everything is cheap (merged / instanced) and sits on ground() or the coarse far terrain; the village registers its footprint so trees, flora and paddies stay out of it.
window.FRValley = function (c) {
  'use strict';
  const { T, scene, mkCanvas, finish, AN, ground, coarseH, TR, NS, PATCHES, ER, rnd } = c, PI = Math.PI, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const TIME = { value: 0 }, out = { village: null, turbines: 0, pylons: 0, birds: 0 };
  let seed = 4242; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, ri = (a, b) => a + R() * (b - a);

  // ---- tiny geometry builder (unshared vertices => flat shading)
  const geo = () => ({ p: [], u: [], c: [], i: [], n: 0 });
  function quad(g, a, b, c2, d, u, col) { // corners in order: a(0,0) b(1,0) c(1,1) d(0,1); u = [u0,v0,u1,v1]
    [a, b, c2, d].forEach((p, k) => { g.p.push(p[0], p[1], p[2]); g.u.push(k === 0 || k === 3 ? u[0] : u[2], k < 2 ? u[1] : u[3]); g.c.push(col[0], col[1], col[2]); });
    g.i.push(g.n, g.n + 1, g.n + 2, g.n, g.n + 2, g.n + 3); g.n += 4;
  }
  function tri(g, a, b, c2, u, col) { [a, b, c2].forEach((p, k) => { g.p.push(p[0], p[1], p[2]); g.u.push(u[k][0], u[k][1]); g.c.push(col[0], col[1], col[2]); }); g.i.push(g.n, g.n + 1, g.n + 2); g.n += 3; }
  const build = (g) => { const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(g.p, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(g.u, 2)); b.setAttribute('color', new T.Float32BufferAttribute(g.c, 3)); b.setIndex(g.i); b.computeVertexNormals(); return b; };

  // ---- textures
  function facadeCanvas() { // 4 m x 3 m of plaster with one window (white tint: the per-house colour comes from the vertex colours)
    const S = 256, cv = mkCanvas(S, S), x = cv.getContext('2d'); x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '90,80,70'},${R() * 0.06})`; x.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 3); }
    const g0 = x.createLinearGradient(0, S - 40, 0, S); g0.addColorStop(0, 'rgba(70,60,50,0)'); g0.addColorStop(1, 'rgba(70,60,50,0.3)'); x.fillStyle = g0; x.fillRect(0, S - 40, S, 40);
    const wx = 100, wy = 58, ww = 56, wh = 92; x.fillStyle = '#e8e4da'; x.fillRect(wx - 6, wy - 6, ww + 12, wh + 12); x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(wx - 6, wy + wh + 6, ww + 12, 4);
    const gl = x.createLinearGradient(wx, wy, wx + ww, wy + wh); gl.addColorStop(0, '#6f8db0'); gl.addColorStop(0.5, '#2c3e58'); gl.addColorStop(1, '#1a2538'); x.fillStyle = gl; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = '#e8e4da'; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh * 0.42, ww, 4);
    x.fillStyle = '#4d6b3d'; x.fillRect(wx - 36, wy - 4, 28, wh + 8); x.fillRect(wx + ww + 8, wy - 4, 28, wh + 8);   // green shutters
    x.fillStyle = 'rgba(0,0,0,0.18)'; for (let k = 0; k < 7; k++) { x.fillRect(wx - 36, wy + 4 + k * 13, 28, 2); x.fillRect(wx + ww + 8, wy + 4 + k * 13, 28, 2); }
    return cv;
  }
  function roofCanvas() {
    const S = 256, cv = mkCanvas(S, S), x = cv.getContext('2d'); x.fillStyle = '#c9c9c9'; x.fillRect(0, 0, S, S);
    for (let r = 0; r < 12; r++) for (let q = 0; q < 10; q++) { const off = r % 2 ? 12 : 0, v = 0.86 + R() * 0.2; x.fillStyle = `rgb(${Math.round(210 * v)},${Math.round(210 * v)},${Math.round(210 * v)})`; x.fillRect(q * 25.6 + off - 12, r * 21.3, 24, 20); x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(q * 25.6 + off - 12, r * 21.3 + 18, 24, 3); }
    return cv;
  }
  const facadeTex = finish(facadeCanvas()), roofTex = finish(roofCanvas()); facadeTex.wrapS = facadeTex.wrapT = roofTex.wrapS = roofTex.wrapT = T.RepeatWrapping;
  const wallMat = new T.MeshStandardMaterial({ map: facadeTex, vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.5 });
  const roofMat = new T.MeshStandardMaterial({ map: roofTex, vertexColors: true, roughness: 0.8, metalness: 0, envMapIntensity: 0.5 });

  // ---- the village
  function siteVillage() {
    const tr = TR.filter((_, i) => i % 3 === 0), best = { s: 1e9 };
    const hit = (x, z, hw, hh) => PATCHES.some((p) => Math.abs(x - p.x) < p.hw + hw && Math.abs(z - p.z) < p.hh + hh);
    for (let x = ER.x0 + 150; x <= ER.x1 - 150; x += 30) for (let z = ER.z0 + 150; z <= ER.z1 - 150; z += 30) {
      let d = 1e9; for (let k = 0; k < tr.length; k++) { const dx = x - tr[k].x, dz = z - tr[k].z; d = Math.min(d, dx * dx + dz * dz); } d = Math.sqrt(d);
      if (d < 150 || d > 360 || hit(x, z, 72, 58) || (c.inClear && c.inClear(x, z, 80))) continue;
      const h0 = ground(x, z); let sl = 0; for (let a = 0; a < 8; a++) sl = Math.max(sl, Math.abs(ground(x + Math.cos(a * PI / 4) * 50, z + Math.sin(a * PI / 4) * 40) - h0)); if (sl > 2.2) continue;
      const s = Math.abs(d - 220) * 0.05 + sl * 2 + Math.random() * 0.4; if (s < best.s) Object.assign(best, { s, x, z, d });
    }
    return best.s < 1e8 ? best : null;
  }
  function addHouse(gw, gr, x, z, y, w, d, wallH, ang, wc, rc, floors) {
    const ca = Math.cos(ang), sa = Math.sin(ang), P = (lx, ly, lz) => [x + lx * ca - lz * sa, y + ly, z + lx * sa + lz * ca], hw = w / 2, hd = d / 2, base = -1.4, top = wallH, rh = Math.min(w, d) * 0.46, ov = 0.45;
    const ur = (len) => len / 4, vh = (wallH - base) / 3;
    quad(gw, P(-hw, base, hd), P(hw, base, hd), P(hw, top, hd), P(-hw, top, hd), [0, 0, ur(w), vh], wc);          // front (+z)
    quad(gw, P(hw, base, -hd), P(-hw, base, -hd), P(-hw, top, -hd), P(hw, top, -hd), [0, 0, ur(w), vh], wc);       // back
    quad(gw, P(hw, base, hd), P(hw, base, -hd), P(hw, top, -hd), P(hw, top, hd), [0, 0, ur(d), vh], wc);           // right (+x)
    quad(gw, P(-hw, base, -hd), P(-hw, base, hd), P(-hw, top, hd), P(-hw, top, -hd), [0, 0, ur(d), vh], wc);       // left
    // gable roof, ridge along the longer side
    const alongX = w >= d, L = alongX ? hw + ov : hd + ov, Wd = alongX ? hd + ov : hw + ov, rt = [rc[0], rc[1], rc[2]], ridge = top + rh;
    const A = alongX ? [P(-L, top - 0.2, Wd), P(L, top - 0.2, Wd), P(L, ridge, 0), P(-L, ridge, 0)] : [P(Wd, top - 0.2, -L), P(Wd, top - 0.2, L), P(0, ridge, L), P(0, ridge, -L)];
    const B = alongX ? [P(L, top - 0.2, -Wd), P(-L, top - 0.2, -Wd), P(-L, ridge, 0), P(L, ridge, 0)] : [P(-Wd, top - 0.2, L), P(-Wd, top - 0.2, -L), P(0, ridge, -L), P(0, ridge, L)];
    const sl = Math.hypot(Wd, rh); quad(gr, A[0], A[1], A[2], A[3], [0, 0, L * 2 / 2, sl / 2], rt); quad(gr, B[0], B[1], B[2], B[3], [0, 0, L * 2 / 2, sl / 2], rt);
    // gable-end triangles in wall colour
    if (alongX) { tri(gw, P(hw, top, hd), P(hw, top, -hd), P(hw, ridge, 0), [[0, 0], [ur(d), 0], [ur(d) / 2, 0.4]], wc); tri(gw, P(-hw, top, -hd), P(-hw, top, hd), P(-hw, ridge, 0), [[0, 0], [ur(d), 0], [ur(d) / 2, 0.4]], wc); }
    else { tri(gw, P(-hw, top, hd), P(hw, top, hd), P(0, ridge, hd), [[0, 0], [ur(w), 0], [ur(w) / 2, 0.4]], wc); tri(gw, P(hw, top, -hd), P(-hw, top, -hd), P(0, ridge, -hd), [[0, 0], [ur(w), 0], [ur(w) / 2, 0.4]], wc); }
    // chimney
    const cx = alongX ? hw * 0.4 : 0.6, cz = alongX ? -0.5 : hd * 0.4, ch = ridge + 1.0, cc = [0.55, 0.5, 0.46], cw = 0.4;
    quad(gw, P(cx - cw, ridge - 0.8, cz + cw), P(cx + cw, ridge - 0.8, cz + cw), P(cx + cw, ch, cz + cw), P(cx - cw, ch, cz + cw), [0, 0, 0.2, 0.4], cc); quad(gw, P(cx + cw, ridge - 0.8, cz - cw), P(cx - cw, ridge - 0.8, cz - cw), P(cx - cw, ch, cz - cw), P(cx + cw, ch, cz - cw), [0, 0, 0.2, 0.4], cc);
    quad(gw, P(cx + cw, ridge - 0.8, cz + cw), P(cx + cw, ridge - 0.8, cz - cw), P(cx + cw, ch, cz - cw), P(cx + cw, ch, cz + cw), [0, 0, 0.2, 0.4], cc); quad(gw, P(cx - cw, ridge - 0.8, cz - cw), P(cx - cw, ridge - 0.8, cz + cw), P(cx - cw, ch, cz + cw), P(cx - cw, ch, cz - cw), [0, 0, 0.2, 0.4], cc);
  }
  function addChurch(gw, gr, x, z, y, ang) {
    const wc = [1.0, 0.96, 0.88], rc = [0.34, 0.3, 0.3];
    addHouse(gw, gr, x, z, y, 9, 19, 8, ang, wc, rc, 2);   // nave
    const ca = Math.cos(ang), sa = Math.sin(ang), tx = x - 0 * ca + (-12.5) * -sa * 0, P = (lx, ly, lz) => [x + lx * ca - lz * sa, y + ly, z + lx * sa + lz * ca], tz = -10.5, hw = 2.9, th = 19, base = -1.4;
    // bell tower at the west end, slim spire above
    const q4 = [[-hw, hw], [hw, hw], [hw, -hw], [-hw, -hw]];
    for (let k = 0; k < 4; k++) { const a = q4[k], b = q4[(k + 1) % 4]; quad(gw, P(a[0], base, tz + a[1]), P(b[0], base, tz + b[1]), P(b[0], th, tz + b[1]), P(a[0], th, tz + a[1]), [0, 0, 1.5, (th - base) / 3], wc); }
    const sp = th + 9; for (let k = 0; k < 4; k++) { const a = q4[k], b = q4[(k + 1) % 4]; tri(gr, P(a[0] * 1.1, th - 0.3, tz + a[1] * 1.1), P(b[0] * 1.1, th - 0.3, tz + b[1] * 1.1), P(0, sp, tz), [[0, 0], [1, 0], [0.5, 1]], [0.26, 0.27, 0.3]); }
    quad(gw, P(-0.12, sp, tz + 0.12), P(0.12, sp, tz + 0.12), P(0.12, sp + 2.4, tz + 0.12), P(-0.12, sp + 2.4, tz + 0.12), [0, 0, 0.05, 0.5], [0.9, 0.8, 0.4]);   // cross / finial
  }
  const HOUSE = (c.env && c.env.house) || {};
  function village() {
    const site = siteVillage(); if (!site) return; const gw = geo(), gr = geo(), cx = site.x, cz = site.z, st = rnd(0, PI), placed = [];
    const wallCols = HOUSE.walls || [[1.0, 0.96, 0.88], [0.98, 0.84, 0.62], [0.95, 0.78, 0.72], [0.92, 0.94, 0.88], [0.86, 0.9, 0.96], [1.0, 0.9, 0.7]], roofCols = HOUSE.roofs || [[0.78, 0.36, 0.22], [0.72, 0.32, 0.2], [0.42, 0.34, 0.3], [0.56, 0.26, 0.17]];
    const fits = (x, z, r) => placed.every((p) => Math.hypot(p[0] - x, p[1] - z) > p[2] + r);
    { const y = ground(cx, cz); addChurch(gw, gr, cx, cz, y, st); placed.push([cx, cz, 13]); }
    for (let n = 0, tries = 0; n < 17 && tries < 400; tries++) {
      const a = ri(0, PI * 2), rr = Math.sqrt(R()) * 58, x = cx + Math.cos(a) * rr * 1.1, z = cz + Math.sin(a) * rr * 0.85, w = ri(7.5, 12), d = ri(6, 9), r = Math.hypot(w, d) / 2 + 2.5; if (!fits(x, z, r)) continue;
      const y = ground(x, z), ang = st + (R() < 0.5 ? 0 : PI / 2) + ri(-0.14, 0.14); let ymin = y; for (const [ox, oz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) ymin = Math.min(ymin, ground(x + ox, z + oz));
      addHouse(gw, gr, x, z, y, w, d, R() < 0.35 ? 6.4 : 3.6 + (R() < 0.5 ? 0 : 0.4), ang, wallCols[Math.floor(R() * wallCols.length)], roofCols[Math.floor(R() * roofCols.length)], 1); placed.push([x, z, r]); n++;
    }
    const wm = new T.Mesh(build(gw), wallMat), rm = new T.Mesh(build(gr), roofMat); wm.frustumCulled = rm.frustumCulled = false; scene.add(wm, rm);
    PATCHES.push({ x: cx, z: cz, hw: 78, hh: 64 }); out.village = { x: Math.round(cx), z: Math.round(cz), d: Math.round(site.d), houses: placed.length };
  }

  // ---- wind turbines on the far ridges: tower / nacelle / blades are three instanced meshes, the rotors turn every frame
  const turbines = [];
  function windfarm() {
    const sun = c.SUN_DIR, list = [];
    for (let tries = 0; list.length < 9 && tries < 6000; tries++) {
      const an = ri(0, PI * 2), r = ri(950, 2000), x = Math.cos(an) * r, z = 200 + Math.sin(an) * r, h = coarseH(x, z);
      if (h < 90 || h > 260 || list.some((q) => Math.hypot(q.x - x, q.z - z) < 140) || Math.hypot(x, z - 1700) < 900) continue;
      list.push({ x, z, y: h, s: ri(1.5, 2.0), ph: ri(0, PI * 2), spd: ri(0.7, 1.1), yaw: Math.atan2(sun.x, sun.z) + ri(-0.5, 0.5) });
    }
    if (!list.length) return;
    const N = list.length, white = new T.MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.45, metalness: 0.0, envMapIntensity: 0.9 });
    const tower = new T.CylinderGeometry(0.9, 1.5, 1, 14, 1, true); tower.translate(0, 0.5, 0);   // unit height, scaled per instance
    const nac = new T.BoxGeometry(3.4, 3.2, 8.5); nac.translate(0, 0, -1.2); const hub = new T.SphereGeometry(1.5, 14, 10);
    const blade = (() => {   // flat tapered blade, root at y = 1.2, tip at y = 44: leading / trailing edge x per level
      const ys = [1.2, 5, 10, 30, 44], le = [0.4, 0.7, 0.8, 0.35, 0.05], te = [-1.4, -2.2, -1.8, -0.8, -0.05], pos = [], idx = [];
      ys.forEach((y, i) => { pos.push(le[i], y, 0.05 * (1 - i / 4), te[i], y, -0.05 * (1 - i / 4)); });
      for (let i = 0; i < 4; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    })();
    const iT = new T.InstancedMesh(tower, white, N), iN = new T.InstancedMesh(nac, white, N), iH = new T.InstancedMesh(hub, white, N), iB = new T.InstancedMesh(blade, new T.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.4, side: T.DoubleSide, envMapIntensity: 0.9 }), N * 3);
    const M = new T.Matrix4(), Q = new T.Quaternion(), Q0 = new T.Quaternion(), QR = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), UP = new T.Vector3(0, 1, 0), ZA = new T.Vector3(0, 0, 1);
    list.forEach((t, k) => {
      t.hub = 62 * t.s * 0.55 + 36; Q.setFromAxisAngle(UP, t.yaw);
      P.set(t.x, t.y - 3, t.z); S.set(1.4 * t.s, t.hub + 3, 1.4 * t.s); M.compose(P, Q0, S); iT.setMatrixAt(k, M);
      P.set(t.x, t.y + t.hub, t.z); S.set(t.s, t.s, t.s); M.compose(P, Q, S); iN.setMatrixAt(k, M);
      P.set(t.x + Math.sin(t.yaw) * 3.7 * t.s, t.y + t.hub, t.z + Math.cos(t.yaw) * 3.7 * t.s); M.compose(P, Q, S); iH.setMatrixAt(k, M);
    });
    iT.instanceMatrix.needsUpdate = iN.instanceMatrix.needsUpdate = iH.instanceMatrix.needsUpdate = true; [iT, iN, iH, iB].forEach((m) => { m.frustumCulled = false; scene.add(m); }); iB.userData.dyn = true;
    turbines.push({ update(t) {
      list.forEach((q, k) => {
        for (let b = 0; b < 3; b++) {   // yaw to face the wind, then roll about the shaft
          Q.setFromAxisAngle(UP, q.yaw); QR.setFromAxisAngle(ZA, q.ph + t * q.spd * 0.9 + (b * PI * 2) / 3); Q.multiply(QR);
          P.set(q.x + Math.sin(q.yaw) * 3.9 * q.s, q.y + q.hub, q.z + Math.cos(q.yaw) * 3.9 * q.s); S.set(q.s * 0.9, q.s * 0.9, q.s * 0.9); M.compose(P, Q, S); iB.setMatrixAt(k * 3 + b, M);
        }
      }); iB.instanceMatrix.needsUpdate = true;
    } }); out.turbines = N;
  }

  // ---- pylon line with sagging cables across the plain behind the paddies
  function pylons() {
    const A = { x: ER.x0 + 60, z: ER.z0 + 105 }, B = { x: ER.x1 - 60, z: ER.z0 + 150 }, len = Math.hypot(B.x - A.x, B.z - A.z), N = Math.round(len / 150) + 1, step = len / (N - 1), dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
    const g = geo(), beams = []; const col = [0.55, 0.57, 0.6];
    const beam = (a, b, w) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d); let u = [0, 0, 1]; if (Math.abs(d[2]) / L > 0.9) u = [1, 0, 0]; const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; let s = cr(d, u); const sl = Math.hypot(...s); s = s.map((v) => (v / sl) * w); let t = cr(d, s); const tl = Math.hypot(...t); t = t.map((v) => (v / tl) * w);
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([m, n]) => [m * s[0] + n * t[0], m * s[1] + n * t[1], m * s[2] + n * t[2]]); const P0 = c.map((v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]]), P1 = c.map((v) => [b[0] + v[0], b[1] + v[1], b[2] + v[2]]);
      for (let k = 0; k < 4; k++) quad(g, P0[k], P0[(k + 1) % 4], P1[(k + 1) % 4], P1[k], [0, 0, 1, 1], col); };
    // lattice tower: four slanted legs, rings and X-braces in three sections, a waist, and two crossarm levels (local frame: +x across the line, +z along it)
    const H = 38, legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], wd = (h) => 3.4 * (1 - h / H) + 0.9, lvl = [0, 11, 22, 31, H];
    for (let s = 0; s < 4; s++) legs.forEach(([lx, lz]) => beam([lx * wd(lvl[s]), lvl[s], lz * wd(lvl[s])], [lx * wd(lvl[s + 1]), lvl[s + 1], lz * wd(lvl[s + 1])], 0.2));
    for (let s = 0; s <= 4; s++) for (let k = 0; k < 4; k++) { const a = legs[k], b = legs[(k + 1) % 4], w = wd(lvl[s]); beam([a[0] * w, lvl[s], a[1] * w], [b[0] * w, lvl[s], b[1] * w], 0.1); }
    for (let s = 0; s < 3; s++) for (let k = 0; k < 4; k++) { const a = legs[k], b = legs[(k + 1) % 4], w0 = wd(lvl[s]), w1 = wd(lvl[s + 1]); beam([a[0] * w0, lvl[s], a[1] * w0], [b[0] * w1, lvl[s + 1], b[1] * w1], 0.07); beam([b[0] * w0, lvl[s], b[1] * w0], [a[0] * w1, lvl[s + 1], a[1] * w1], 0.07); }
    const arms = [[26, 8.5], [32, 7.2], [37, 5.2]]; arms.forEach(([h, e]) => { beam([-e, h, 0], [e, h, 0], 0.16); beam([-e, h - 1.8, 0], [-e * 0.15, h, 0], 0.08); beam([e, h - 1.8, 0], [e * 0.15, h, 0], 0.08); });
    const tg = build(g), tm = new T.InstancedMesh(tg, new T.MeshStandardMaterial({ vertexColors: true, color: 0xb9bdc2, roughness: 0.55, metalness: 0.5, envMapIntensity: 0.9 }), N), M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(1, 1, 1), UP = new T.Vector3(0, 1, 0);
    const yaw = Math.atan2(dx, dz), tops = [];
    for (let i = 0; i < N; i++) { const x = A.x + dx * step * i, z = A.z + dz * step * i, y = ground(x, z); Q.setFromAxisAngle(UP, yaw + PI / 2); P.set(x, y - 1.2, z); M.compose(P, Q, S); tm.setMatrixAt(i, M); tops.push({ x, z, y }); }
    tm.frustumCulled = false; tm.instanceMatrix.needsUpdate = true; scene.add(tm);
    // cables: 6 conductors per span (three arms, two sides), catenary sag
    const pos = [], cs = Math.cos(yaw + PI / 2), sn = Math.sin(yaw + PI / 2), sagK = 5.5;
    const arm = (t, h, e) => { const lx = e, lz = 0; return [t.x + lx * cs - lz * sn, t.y + h - 1.2, t.z + lx * sn + lz * cs]; };
    for (let i = 0; i < N - 1; i++) arms.forEach(([h, e]) => [-1, 1].forEach((sd) => { const a = arm(tops[i], h - 2, e * sd), b = arm(tops[i + 1], h - 2, e * sd); let prev = a; for (let k = 1; k <= 14; k++) { const f = k / 14, p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - sagK * 4 * f * (1 - f) * (step / 150) * 2.2, a[2] + (b[2] - a[2]) * f]; pos.push(...prev, ...p); prev = p; } }));
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); const ls = new T.LineSegments(lg, new T.LineBasicMaterial({ color: 0x2b2d30 })); ls.frustumCulled = false; scene.add(ls); out.pylons = N;
  }

  // ---- birds: three loose flocks circling the valley, wings flapped in the vertex shader (aPh = per-bird phase)
  const flocks = [];
  function birds() {
    const g = new T.BufferGeometry(), p = [0.2, 0, 0, -0.2, 0, 0, 0, 0, -0.95, 0.2, 0, 0, 0, 0, 0.95, -0.2, 0, 0, 0.42, 0, 0, -0.25, 0.02, 0.07, -0.25, 0.02, -0.07], wing = [0, 0, 1, 0, 1, 0, 0, 0, 0];
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('aW', new T.Float32BufferAttribute(wing, 1)); g.setIndex([0, 1, 2, 3, 5, 4, 6, 7, 8]); g.computeVertexNormals();
    const mat = new T.MeshBasicMaterial({ color: 0x24262b, side: T.DoubleSide });
    mat.onBeforeCompile = (sh) => { sh.uniforms.uTime = TIME; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aW; attribute float aPh; uniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += aW * (sin(uTime * 9.0 + aPh) * 0.42 + 0.12) * abs(transformed.z) * 0.6;'); };
    const per = 8, nf = 3, N = per * nf, m = new T.InstancedMesh(g, mat, N), ph = new Float32Array(N); for (let i = 0; i < N; i++) ph[i] = R() * 6.28; m.geometry.setAttribute('aPh', new T.InstancedBufferAttribute(ph, 1)); m.frustumCulled = false; scene.add(m);
    for (let f = 0; f < nf; f++) flocks.push({ cx: ri(-60, 220), cz: ri(80, 330), R: ri(140, 280), alt: ri(26, 58), w: ri(0.05, 0.085) * (f % 2 ? -1 : 1), ph: ri(0, 6.28), off: Array.from({ length: per }, () => [ri(-9, 9), ri(-3, 3), ri(-9, 9), ri(0, 6.28)]) });
    const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(1.9, 1.9, 1.9), UP = new T.Vector3(0, 1, 0);
    birds.update = (t) => {
      flocks.forEach((fl, f) => { const a = fl.ph + t * fl.w, yaw = Math.atan2(-Math.cos(a) * Math.sign(fl.w), -Math.sin(a) * Math.sign(fl.w)); Q.setFromAxisAngle(UP, yaw);
        fl.off.forEach((o, k) => { P.set(fl.cx + Math.cos(a) * fl.R + o[0] + Math.sin(t * 0.7 + o[3]) * 2, fl.alt + o[1] + Math.sin(t * 0.3 + fl.ph + o[3]) * 3, fl.cz + Math.sin(a) * fl.R + o[2]); M.compose(P, Q, S); m.setMatrixAt(f * per + k, M); }); });
      m.instanceMatrix.needsUpdate = true;
    }; out.birds = N;
  }
  birds.update = () => {};

  // ---- rocky hillside outcrops / boulders on sloped terrain outside the circuit
  function rocks() {
    const tr = TR.filter((_, i) => i % 3 === 0), list = [];
    const nearT = (x, z) => { let d2 = 1e18; for (let k = 0; k < tr.length; k++) { const dx = x - tr[k].x, dz = z - tr[k].z; d2 = Math.min(d2, dx * dx + dz * dz); } return Math.sqrt(d2); };
    const hitP = (x, z) => PATCHES.some((p) => Math.abs(x - p.x) < p.hw + 8 && Math.abs(z - p.z) < p.hh + 8);
    for (let tries = 0; list.length < 75 && tries < 2400; tries++) {
      const x = ri(ER.x0 + 40, ER.x1 - 40), z = ri(ER.z0 + 40, ER.z1 - 40);
      if (nearT(x, z) < 34 || hitP(x, z) || (c.inClear && c.inClear(x, z, 20))) continue;
      const y = ground(x, z), sl = Math.hypot(ground(x + 4, z) - ground(x - 4, z), ground(x, z + 4) - ground(x, z - 4)) / 8;
      if (sl < 0.08 && R() < 0.72) continue;   // mostly cluster on sloped hillsides and ridges
      list.push({ x, y, z, sx: ri(1.4, 4.2), sy: ri(0.9, 2.5), sz: ri(1.4, 3.8), ry: ri(0, PI * 2), rx: ri(-0.25, 0.25), shade: ri(0.68, 1.06) });
    }
    if (!list.length) return;
    const rg = new T.DodecahedronGeometry(1, 1); const rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) { const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i), n = 0.8 + 0.32 * Math.sin(vx * 5.3 + vy * 3.7 + vz * 4.1); rp.setXYZ(i, vx * n, vy * n * 0.72, vz * n); }
    rg.computeVertexNormals();
    const rm = new T.MeshStandardMaterial({ color: (c.env && c.env.rock) || 0x7b7872, roughness: 0.94, metalness: 0.04, flatShading: true });
    const im = new T.InstancedMesh(rg, rm, list.length), M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color();
    list.forEach((o, i) => { E.set(o.rx, o.ry, 0); Q.setFromEuler(E); P.set(o.x, o.y - o.sy * 0.28, o.z); S.set(o.sx, o.sy, o.sz); M.compose(P, Q, S); im.setMatrixAt(i, M); C.setRGB(o.shade, o.shade * 0.98, o.shade * 0.94); im.setColorAt(i, C); });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; scene.add(im);
    out.rocks = list.length;
  }

  const on = (k) => !c.env || !c.env.valley || c.env.valley.includes(k);   // env.valley picks which of these a place has
  if (on('village')) village(); if (on('rocks')) rocks(); if (on('windfarm')) windfarm(); if (on('pylons')) pylons(); if (on('birds')) birds();
  return { info: out, flocks, update(t, world) { TIME.value = t % 1000; birds.update(t); turbines.forEach((w) => w.update(t)); } };
};
