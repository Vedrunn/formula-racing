// Procedural F1 car, v4: lofted monocoque / nose / sidepods / engine cover, multi-element wings, floor + diffuser, bargeboards, push/pull-rod suspension,
// tyres with a coloured sidewall ring and patterned rim covers (spin is visible), halo, helmet, mirrors, lights. About 5.5 m long, 2.06 m wide incl. tyres.
// Local frame: forward +x, up +y, right +z, origin on the ground at mid wheelbase. Team liveries are canvas textures (three planar projections of the body:
// side / top / back, blended in the shader) + a wing texture + a helmet texture. Fictional teams only.
(function () {
  const W = window.W, T = THREE, PI = Math.PI;
  const sgn = (v) => (v < 0 ? -1 : 1);
  const UP = new T.Vector3(0, 1, 0);
  W.carList = [];

  // ================= geometry utilities =================
  const _m = new T.Matrix4(), _e = new T.Euler(), _q = new T.Quaternion();
  const M4 = (x, y, z, rx, ry, rz, sx, sy, sz) => { _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e); return new T.Matrix4().compose(new T.Vector3(x || 0, y || 0, z || 0), _q.clone(), new T.Vector3(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz)); };
  const MIRZ = new T.Matrix4().makeScale(1, 1, -1);
  // merge [geometry, matrix?] pairs into one indexed geometry (position, normal, uv)
  function merge(list) {
    const pos = [], nor = [], uv = [], idx = []; let base = 0; const v = new T.Vector3(), nm = new T.Matrix3();
    list.forEach(([g, m]) => {
      m = m || new T.Matrix4(); if (!g.attributes.normal) g.computeVertexNormals();
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; nm.getNormalMatrix(m); const flip = m.determinant() < 0;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
        uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      }
      const ix = g.index ? g.index.array : null, cnt = ix ? ix.length : p.count;
      for (let i = 0; i < cnt; i += 3) { const a = ix ? ix[i] : i, b = ix ? ix[i + 1] : i + 1, c = ix ? ix[i + 2] : i + 2; if (flip) idx.push(base + a, base + c, base + b); else idx.push(base + a, base + b, base + c); }
      base += p.count;
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(base > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1)); return g;
  }
  // box-projected uv (for the carbon weave): tiles of `s` metres
  function boxUV(g, s) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / s, p.getZ(i) / s); else if (az >= ax) uv.setXY(i, p.getX(i) / s, p.getY(i) / s); else uv.setXY(i, p.getZ(i) / s, p.getY(i) / s);
    }
    return g;
  }
  // monotone cubic interpolation (works for decreasing x as well)
  function pchip(xs, ys) {
    const n = xs.length, h = [], d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) { if (d[i - 1] * d[i] <= 0) m[i] = 0; else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); } }
    return (x) => {
      let i = 0; while (i < n - 2 && (x - xs[i + 1]) * (xs[i + 1] - xs[i]) > 0) i++;
      const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
    };
  }
  function fixWinding(g, want) { // flip all triangles if the first one disagrees with `want` (unit vector)
    const p = g.attributes.position, ix = g.index.array, a = new T.Vector3().fromBufferAttribute(p, ix[0]), b = new T.Vector3().fromBufferAttribute(p, ix[1]), c = new T.Vector3().fromBufferAttribute(p, ix[2]);
    const nrm = b.sub(a).cross(c.sub(a)); if (nrm.dot(want) < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  }

  // ---- loft of superellipse sections; keys = [x, halfWidth, yBottom, yTop, exponent, zCentre, bottomWidthFactor], nose -> tail (x decreasing)
  function makeLoft(keys, sub, nu, o) {
    o = o || {};
    const xs = keys.map((k) => k[0]), fns = [1, 2, 3, 4, 5, 6].map((c) => pchip(xs, keys.map((k) => (k[c] == null ? (c === 4 ? 2.6 : c === 5 ? 0 : 1) : k[c]))));
    const sx = []; for (let i = 0; i < keys.length - 1; i++) for (let s = 0; s < sub; s++) sx.push(xs[i] + (xs[i + 1] - xs[i]) * (s / sub)); sx.push(xs[xs.length - 1]);
    const n = sx.length, pos = [], idx = [];
    const sec = (x) => ({ w: Math.max(0.0015, fns[0](x)), yb: fns[1](x), yt: fns[2](x), p: fns[3](x), zc: fns[4](x), wb: fns[5](x) });
    const ringPt = (s, a) => {
      const c = Math.cos(a), sn = Math.sin(a), yc = (s.yb + s.yt) / 2, h = Math.max(0.001, (s.yt - s.yb) / 2), e = 2 / s.p;
      let z = s.w * sgn(c) * Math.pow(Math.abs(c), e); if (sn < 0) z *= 1 - (1 - s.wb) * (-sn);
      return [s.zc + z, yc + h * sgn(sn) * Math.pow(Math.abs(sn), e)];
    };
    for (let i = 0; i < n; i++) { const s = sec(sx[i]); for (let j = 0; j <= nu; j++) { const [z, y] = ringPt(s, -PI / 2 + (j / nu) * PI * 2); pos.push(sx[i], y, z); } }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < nu; j++) { const a = i * (nu + 1) + j, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    // outward normals: test the top of a middle section
    { const m = Math.floor(n / 2), top = m * (nu + 1) + Math.round(nu / 2); if (g.attributes.normal.getY(top) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); } }
    const nr = g.attributes.normal;
    for (let i = 0; i < n; i++) { const a = i * (nu + 1), b = a + nu; const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1; nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l); }
    const parts = [[g]];
    const cap = (i, dir) => {
      const s = sec(sx[i]), pp = [], ii = [], yc = (s.yb + s.yt) / 2; pp.push(sx[i], yc, s.zc);
      for (let j = 0; j < nu; j++) { const [z, y] = ringPt(s, -PI / 2 + (j / nu) * PI * 2); pp.push(sx[i], y, z); }
      for (let j = 0; j < nu; j++) ii.push(0, 1 + j, 1 + ((j + 1) % nu));
      const cg = new T.BufferGeometry(); cg.setAttribute('position', new T.Float32BufferAttribute(pp, 3)); cg.setIndex(ii); cg.computeVertexNormals(); fixWinding(cg, new T.Vector3(dir, 0, 0)); cg.computeVertexNormals(); parts.push([cg]);
    };
    if (o.capFront) cap(0, 1); if (o.capRear) cap(n - 1, -1);
    const geo = parts.length > 1 ? merge(parts) : g;
    // top surface height at (x, z) for placing things on it
    geo.userData.topY = (x, z) => { const s = sec(x), yc = (s.yb + s.yt) / 2, h = (s.yt - s.yb) / 2, c = Math.min(0.999, Math.abs((z - s.zc) / s.w)); return yc + h * Math.pow(1 - Math.pow(c, s.p), 1 / s.p); };
    return geo;
  }

  // ---- airfoil lofted along the span (z). fn(z) -> {x (leading edge), y (leading edge), chord, aoa (rad, trailing edge up), thick, camber}
  function makeFoil(zs, fn, o) {
    o = o || {}; const N = o.N || 9, nr = 2 * N + 1, pos = [], uv = [], idx = [], z0 = zs[0], z1 = zs[zs.length - 1];
    zs.forEach((z) => {
      const f = fn(z), ca = Math.cos(f.aoa), sa = Math.sin(f.aoa);
      for (let r = 0; r < nr; r++) {
        const lower = r <= N, xn = lower ? 1 - r / N : (r - N) / N;
        const yt = 5 * f.thick * (0.2969 * Math.sqrt(xn) - 0.126 * xn - 0.3516 * xn * xn + 0.2843 * xn * xn * xn - 0.1036 * xn * xn * xn * xn);
        const off = (f.camber * Math.sin(PI * xn) + (lower ? -yt : yt)) * f.chord, s = xn * f.chord;
        pos.push(f.x - ca * s + sa * off, f.y + sa * s + ca * off, z); uv.push((z - z0) / (z1 - z0), o.uvConst != null ? o.uvConst : 1 - xn);
      }
    });
    for (let k = 0; k < zs.length - 1; k++) for (let r = 0; r < nr - 1; r++) { const a = k * nr + r, b = a + 1, c = a + nr, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mid = Math.floor(zs.length / 2) * nr + N + Math.floor(N / 2); if (g.attributes.normal.getY(mid) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
    return g;
  }
  const span = (a, b, n, dense) => { const o = []; for (let i = 0; i <= n; i++) { let t = i / n; if (dense) t = 0.5 - 0.5 * Math.cos(PI * t); o.push(a + (b - a) * t); } return o; };

  // ---- thin plate from an x-y outline, centred at z = zc, thickness th, leaning outward (towards +z if lean>0) with height above yRef
  function plate(poly, th, zc, lean, yRef) {
    const sh = new T.Shape(); poly.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
    const g = new T.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 1, steps: 1 }), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - th / 2 + zc + (lean || 0) * (p.getY(i) - (yRef || 0)));
    g.computeVertexNormals(); return g;
  }
  // vertical ribbon along a polyline: pts = [[x, z, y0, y1], ...]
  function ribbon(pts) {
    const pos = [], idx = []; pts.forEach((p) => { pos.push(p[0], p[2], p[1], p[0], p[3], p[1]); });
    for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  // slim aero-faired strut between two points (flat in the vertical direction)
  function arm(a, b, wd, ht) {
    const d = new T.Vector3().subVectors(b, a), L = d.length(); d.normalize();
    let xa = new T.Vector3().crossVectors(d, UP); if (xa.lengthSq() < 1e-6) xa.set(1, 0, 0); xa.normalize();
    const za = new T.Vector3().crossVectors(xa, d).normalize(), mm = new T.Matrix4().makeBasis(xa, d, za); mm.setPosition(a.clone().addScaledVector(d, L / 2));
    const g = new T.CylinderGeometry(0.5, 0.5, L, 8, 1, true); g.scale(wd, 1, ht); return [g, mm];
  }
  const V3 = (x, y, z) => new T.Vector3(x, y, z);

  // ---- rim cover disc (dished), planar uv
  function discGeo(R, dome, light) {
    const nr = light ? 5 : 12, ns = light ? 40 : 96, pos = [], uv = [], idx = [];
    pos.push(0, 0, dome); uv.push(0.5, 0.5);
    for (let i = 1; i <= nr; i++) { const r = (i / nr) * R, z = dome * (1 - Math.pow(i / nr, 2)); for (let j = 0; j < ns; j++) { const a = (j / ns) * PI * 2; pos.push(r * Math.cos(a), r * Math.sin(a), z); uv.push(0.5 + 0.5 * (r / R) * Math.cos(a), 0.5 + 0.5 * (r / R) * Math.sin(a)); } }
    for (let j = 0; j < ns; j++) idx.push(0, 1 + j, 1 + ((j + 1) % ns));
    for (let i = 1; i < nr; i++) for (let j = 0; j < ns; j++) { const a = 1 + (i - 1) * ns + j, b = 1 + (i - 1) * ns + ((j + 1) % ns), c = a + ns, d = b + ns; idx.push(a, c, b, b, c, d); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); fixWinding(g, V3(0, 0, 1)); g.computeVertexNormals(); return g;
  }
  // ---- tyre: lathe about the wheel axis (z); the profile has a rounded shoulder and a bulging sidewall
  const TYRE_PTS = (R, w) => {
    const half = [[0.64, 0.43], [0.66, 0.455], [0.72, 0.47], [0.785, 0.475], [0.835, 0.472], [0.88, 0.46], [0.945, 0.43], [0.985, 0.35], [0.9985, 0.2], [1, 0.1]];
    const neg = half.map((p) => [p[0] * R, -p[1] * w]), posi = half.slice().reverse().map((p) => [p[0] * R, p[1] * w]); return neg.concat(posi);
  };
  const tyreCache = {};
  function tyreGeo(R, w, segs) {
    const k = R + '_' + w + '_' + (segs || 128); if (tyreCache[k]) return tyreCache[k];
    const g = new T.LatheGeometry(TYRE_PTS(R, w).map((p) => new T.Vector2(p[0], p[1])), segs || 128); g.rotateX(PI / 2); g.computeVertexNormals(); return (tyreCache[k] = g);
  }

  // ================= textures =================
  const mkCv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const mkTex = (c, srgb, rep) => { const t = new T.CanvasTexture(c); if (srgb !== false) t.encoding = T.sRGBEncoding; t.anisotropy = 16; if (rep) t.wrapS = t.wrapT = T.RepeatWrapping; else t.wrapS = t.wrapT = T.ClampToEdgeWrapping; return t; };
  // carbon twill weave
  let weaveTex = null, weaveBump = null;
  function weave() {
    if (weaveTex) return;
    const N = 512, c = mkCv(N, N), x = c.getContext('2d'), id = x.createImageData(N, N), d = id.data, b = mkCv(N, N), bx = b.getContext('2d'), bi = bx.createImageData(N, N), bd = bi.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const cell = 64, ci = Math.floor(i / cell), cj = Math.floor(j / cell), u = (i % cell) / cell, v = (j % cell) / cell, over = (ci + cj) % 2;
      const fib = over ? 0.5 + 0.5 * Math.sin(u * PI) : 0.5 + 0.5 * Math.sin(v * PI), tw = over ? 0.5 + 0.5 * Math.sin((u + v) * PI * 2) : 0.5 + 0.5 * Math.sin((u - v) * PI * 2);
      const L = 0.011 + 0.014 * fib * (0.7 + 0.3 * tw), o = (j * N + i) * 4; d[o] = d[o + 1] = d[o + 2] = Math.pow(L, 1 / 2.2) * 255; d[o + 3] = 255;
      const hb = (0.3 + 0.7 * fib) * 255; bd[o] = bd[o + 1] = bd[o + 2] = hb; bd[o + 3] = 255;
    }
    x.putImageData(id, 0, 0); bx.putImageData(bi, 0, 0); weaveTex = mkTex(c, true, true); weaveBump = mkTex(b, false, true);
  }

  // ---- livery drawing: a "view" maps car coordinates to a canvas
  function mkView(cv, kind, K) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const P = kind === 'side' ? (a, b) => [(a + 2.9) * K, (1.1 - b) * K] : kind === 'top' ? (a, b) => [(a + 2.9) * K, (b + h / K / 2) * K] : (a, b) => [(a + 1.2) * K, (1.1 - b) * K];
    const V = {
      ctx, K, w, h, P,
      fill(c) { ctx.fillStyle = c; ctx.fillRect(0, 0, w, h); },
      grad(stops, dir) { const g = dir === 'x' ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h); stops.forEach((s) => g.addColorStop(s[0], s[1])); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); },
      poly(pts, fill, stroke, lw) { ctx.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw * K; ctx.stroke(); } },
      rect(a0, a1, b0, b1, fill) { const p0 = P(a0, b1), p1 = P(a1, b0); ctx.fillStyle = fill; ctx.fillRect(Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1])); },
      line(pts, col, lw) { ctx.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.strokeStyle = col; ctx.lineWidth = lw * K; ctx.lineCap = 'butt'; ctx.stroke(); },
      text(s, a, b, hm, col, o) { // hm = font size in metres, (a,b) = anchor at the text baseline
        o = o || {}; const q = P(a, b); ctx.save(); ctx.translate(q[0], q[1]); if (o.rot) ctx.rotate(o.rot); ctx.fillStyle = col; ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic';
        ctx.font = (o.weight || 800) + ' ' + Math.round(hm * K) + 'px "' + (o.font || 'Fira Sans Extra Condensed') + '"'; if (o.ls != null && 'letterSpacing' in ctx) ctx.letterSpacing = (o.ls * hm * K) + 'px';
        if (V.mirror) { const w = ctx.measureText(s).width, al = o.align || 'left', x0 = al === 'center' ? -w / 2 : al === 'right' ? -w : 0, cx = x0 + w / 2; ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.translate(-cx, 0); }
        ctx.fillText(s, 0, 0); ctx.restore();
      },
      speck(a0, a1, b0, b1, n, seed, cols) { const r = W.mulberry(seed); for (let i = 0; i < n; i++) { const q = P(a0 + (a1 - a0) * r(), b0 + (b1 - b0) * r()); ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(r() * PI); ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.beginPath(); ctx.ellipse(0, 0, 0.0028 * K * (0.7 + r()), 0.0011 * K * (0.7 + r()), 0, 0, PI * 2); ctx.fill(); ctx.restore(); } },
    };
    return V;
  }
  // ---- team liveries: painted by src/livery.js (palette-driven, one painter for every team)
  const PAINT = {};
  if (window.FR_LIVERY) PAINT.F = window.FR_LIVERY({ helmet, mulberry: W.mulberry });
  function helmet(H, base, band, acc) {
    const c = H.ctx, w = H.w, h = H.h; c.fillStyle = base; c.fillRect(0, 0, w, h);
    c.fillStyle = band; c.fillRect(w * 0.455, 0, w * 0.09, h); c.fillRect(0, 0, w * 0.03, h); c.fillRect(w * 0.97, 0, w * 0.03, h); c.fillRect(0, h * 0.62, w, h * 0.13);
    c.fillStyle = acc; c.fillRect(0, h * 0.75, w, h * 0.03); c.fillRect(0, h * 0.6, w, h * 0.02); c.fillStyle = band; c.fillRect(0, h * 0.78, w, h * 0.22);
  }

  // ================= the car =================
  let ductGeo = null, brakeRotorGeo = null;
  const cmpTyreTexCache = {};
  function paintTyreCanvas(cv, ringCol, label) {
    const TW = cv.width, TH = cv.height, tx = cv.getContext('2d'), pts = TYRE_PTS(1, 1), n = pts.length, rg = W.mulberry(7);
    tx.fillStyle = '#0d0d0d'; tx.fillRect(0, 0, TW, TH);
    for (let j = 0; j < n - 1; j++) {
      const rm = (pts[j][0] + pts[j + 1][0]) / 2, y0 = (1 - j / (n - 1)) * TH, y1 = (1 - (j + 1) / (n - 1)) * TH;
      if (rm > 0.79 && rm < 0.86) { tx.fillStyle = ringCol; tx.fillRect(0, y1, TW, y0 - y1); }
      else if (rm >= 0.86 && rm < 0.995) { tx.fillStyle = '#121212'; tx.fillRect(0, y1, TW, y0 - y1); } else if (rm >= 0.995) { tx.fillStyle = '#0a0a0a'; tx.fillRect(0, y1, TW, y0 - y1); }
    }
    tx.fillStyle = 'rgba(255,255,255,0.82)'; for (let k = 0; k < 4; k++) [[610, 22], [392, 22]].forEach((r) => tx.fillRect(k * (TW / 4) + TW * 0.044, r[0] * (TH / 1024), TW * 0.073, r[1] * (TH / 1024)));
    { const line = label || 'SLICK  •  MEDIUM  •  C3  •  SLICK  •  RACE', col = 'rgba(238,234,222,0.88)';
      [[700, false], [324, true]].forEach((p2) => [0.02, 0.52].forEach((u0) => {
        tx.save(); tx.translate(TW * u0, p2[0] * (TH / 1024)); if (p2[1]) tx.rotate(PI); tx.scale(0.42, 1); tx.fillStyle = col; tx.textBaseline = 'middle'; tx.textAlign = 'left';
        tx.font = '800 ' + Math.round(74 * (TH / 1024)) + 'px "Montserrat", "Fira Sans Extra Condensed", sans-serif';
        tx.fillText(line, p2[1] ? -TW * 0.46 / 0.42 : 0, 0); tx.restore();
      })); }
    for (let i = 0; i < 260; i++) { const y = (440 + rg() * 145) * (TH / 1024), x0 = rg() * TW, len = (80 + rg() * 520) * (TW / 2048); tx.fillStyle = rg() < 0.7 ? 'rgba(70,70,74,' + (0.04 + rg() * 0.07) + ')' : 'rgba(0,0,0,' + (0.1 + rg() * 0.15) + ')'; tx.fillRect(x0, y, len, 1 + rg() * 2.5); }
    { const id = tx.getImageData(0, 0, TW, TH), d = id.data; for (let i = 0; i < d.length; i += 4) { const g = (rg() - 0.5) * 7; d[i] += g; d[i + 1] += g; d[i + 2] += g; } tx.putImageData(id, 0, 0); }
  }
  const CMP_SPEC = {
    S: { col: '#E10600', label: 'P-ZERO  •  SOFT  •  C4  •  P-ZERO  •  RACE' },
    M: { col: '#FFD23F', label: 'P-ZERO  •  MEDIUM  •  C3  •  P-ZERO  •  RACE' },
    H: { col: '#F3EEE2', label: 'P-ZERO  •  HARD  •  C1  •  P-ZERO  •  RACE' },
  };
  function compoundTyreTex(cmp) {
    const k = CMP_SPEC[cmp] ? cmp : 'M';
    if (cmpTyreTexCache[k]) return cmpTyreTexCache[k];
    const lite = window.FR_LITE | 0, cv = mkCv(lite ? 1024 : 2048, lite ? 512 : 1024);
    paintTyreCanvas(cv, CMP_SPEC[k].col, CMP_SPEC[k].label);
    return (cmpTyreTexCache[k] = mkTex(cv));
  }
  W.compoundTyreTex = compoundTyreTex;
  // opts: { q: texture scale (default window.FR_TEXQ), share: another car whose tyre + rim textures are reused (the AI field) }
  W.makeCar = function (L, opts) {
    opts = opts || {}; const SH = opts.share || null;
    weave();
    const root = new T.Group(), body = new T.Group(); root.add(body);
    // ---- textures
    // FR: Q scales every livery canvas (2 = 4096 px along the car). The shader below only uses ratios, so it needs no change.
    const Q = opts.q || window.FR_TEXQ || 2;
    const Kt = (2048 * Q) / 5.8, cvS = mkCv(2048 * Q, 424 * Q), cvT = mkCv(2048 * Q, 848 * Q), cvB = mkCv(1024 * Q, 512 * Q), cvW = mkCv(1024 * Q, 256 * Q), cvH = mkCv(512 * Q, 256 * Q), cvTy = SH ? SH.canvases.tyre : mkCv(2048, 1024), cvR = SH ? SH.canvases.rim : mkCv(1024, 1024);
    const cvSL = mkCv(2048 * Q, 424 * Q), vSL = mkView(cvSL, 'side', Kt); vSL.mirror = true;
    const vS = mkView(cvS, 'side', Kt), vT = mkView(cvT, 'top', Kt), vB = mkView(cvB, 'back', (1024 * Q) / 2.4), vW = mkView(cvW, 'wing', 1), vH = mkView(cvH, 'wing', 1);
    const texSL = mkTex(cvSL), texS = mkTex(cvS), texT = mkTex(cvT), texB = mkTex(cvB), texW = mkTex(cvW), texH = mkTex(cvH), texTy = SH ? SH.mats.tyre.map : mkTex(cvTy), texR = SH ? SH.mats.rim.map : mkTex(cvR);
    // FR: rear LED matrix panel (dot grid; the game scales its HDR colour with braking)
    const cvLed = mkCv(256, 128), texLed = mkTex(cvLed);
    { const lx = cvLed.getContext('2d'); lx.fillStyle = '#160404'; lx.fillRect(0, 0, 256, 128);
      const cols = 16, rows = 6, cw = 256 / cols, rh = 128 / rows;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const cx = (c + 0.5) * cw, cy = (r + 0.5) * rh, edge = (r === 0 || r === rows - 1) ? 0.55 : 1;
        const g = lx.createRadialGradient(cx, cy, 0, cx, cy, cw * 0.46); g.addColorStop(0, 'rgba(255,235,225,' + edge + ')'); g.addColorStop(0.45, 'rgba(255,90,60,' + edge + ')'); g.addColorStop(1, 'rgba(120,10,5,0)');
        lx.fillStyle = g; lx.beginPath(); lx.arc(cx, cy, cw * 0.46, 0, PI * 2); lx.fill();
      } }
    // FR: colours live in a mutable object so the garage can repaint tyre band / rim accent without rebuilding the car
    const trim = { ring: L.ring || '#d8201c', rimAcc: L.rimAcc || '#ffb300', rimRing: L.rimRing || null };
    const redraw = () => {
      const ringCol = trim.ring, rimAcc = trim.rimAcc;
      PAINT[L.team](vS, vT, vB, vW, vH, L);
      PAINT[L.team](vSL, null, null, null, null, Object.assign({}, L, { sideOnly: true }));
      if (!SH) {   // a car that shares another's tyre + rim textures leaves them alone
      paintTyreCanvas(cvTy, ringCol, 'P-ZERO  •  CUSTOM  •  SLICK  •  RACE');
      const rg = W.mulberry(7);
      // rim cover (1024 px, drawn in 512-unit coordinates): blades, brushed finish, accent ring, hub nut with bolts, one marker wedge so the spin reads
      const rx = cvR.getContext('2d'); rx.setTransform(2, 0, 0, 2, 0, 0); rx.fillStyle = '#17171a'; rx.fillRect(0, 0, 512, 512); rx.save(); rx.translate(256, 256);
      const g0 = rx.createRadialGradient(0, 0, 10, 0, 0, 250); g0.addColorStop(0, '#3a3b40'); g0.addColorStop(0.7, '#202125'); g0.addColorStop(1, '#101012'); rx.fillStyle = g0; rx.beginPath(); rx.arc(0, 0, 250, 0, PI * 2); rx.fill();
      for (let k = 0; k < 10; k++) { rx.save(); rx.rotate((k / 10) * PI * 2); rx.beginPath(); rx.moveTo(30, -8); rx.quadraticCurveTo(110, -70, 235, -34); rx.lineTo(235, -6); rx.quadraticCurveTo(120, -36, 40, 14); rx.closePath(); const bg = rx.createLinearGradient(30, -40, 235, 0); bg.addColorStop(0, k % 2 ? '#686a72' : '#8a8c95'); bg.addColorStop(1, k % 2 ? '#4a4c53' : '#6b6d76'); rx.fillStyle = bg; rx.fill(); rx.lineWidth = 1.2; rx.strokeStyle = 'rgba(0,0,0,0.45)'; rx.stroke(); rx.restore(); }
      rx.lineWidth = 0.6; for (let i = 0; i < 260; i++) { const a = rg() * PI * 2, r0 = 36 + rg() * 60, r1 = r0 + 40 + rg() * 130; rx.strokeStyle = rg() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)'; rx.beginPath(); rx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); rx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); rx.stroke(); }
      rx.lineWidth = 12; rx.strokeStyle = trim.rimRing || ringCol; rx.beginPath(); rx.arc(0, 0, 236, 0, PI * 2); rx.stroke(); rx.lineWidth = 5; rx.strokeStyle = '#08080a'; rx.beginPath(); rx.arc(0, 0, 214, 0, PI * 2); rx.stroke();
      rx.fillStyle = '#c9ccd3'; rx.beginPath(); rx.arc(0, 0, 30, 0, PI * 2); rx.fill(); rx.fillStyle = '#8d9098'; for (let k = 0; k < 6; k++) { rx.beginPath(); rx.arc(Math.cos(k * PI / 3) * 21, Math.sin(k * PI / 3) * 21, 3.2, 0, PI * 2); rx.fill(); } rx.fillStyle = rimAcc; rx.beginPath(); rx.arc(0, 0, 11, 0, PI * 2); rx.fill();
      rx.fillStyle = rimAcc; rx.beginPath(); rx.moveTo(0, 0); rx.arc(0, 0, 200, -0.2, 0.2); rx.closePath(); rx.globalAlpha = 0.9; rx.fill(); rx.globalAlpha = 1; rx.restore(); rx.setTransform(1, 0, 0, 1, 0, 0);
      }
      [texS, texSL, texT, texB, texW, texH].concat(SH ? [] : [texTy, texR]).forEach((t) => (t.needsUpdate = true));
    };
    redraw();

    // ---- materials
    const P0 = { colour: 0xffffff };
    const paint = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: L.rough == null ? 0.3 : L.rough, metalness: L.metal == null ? 0.18 : L.metal, clearcoat: L.coat == null ? 1 : L.coat, clearcoatRoughness: 0.05 });
    paint.userData.env = L.env == null ? 0.85 : L.env;
    const old = paint.onBeforeCompile;
    const bias = new T.Vector3(1, 1, 1);
    const uFlake = { value: L.flake == null ? 0 : L.flake };
    paint.onBeforeCompile = function (sh, r) {
      sh.uniforms.uFlake = uFlake;
      sh.uniforms.tSide = { value: texS }; sh.uniforms.tSideL = { value: texSL }; sh.uniforms.tTop = { value: texT }; sh.uniforms.tBack = { value: texB }; sh.uniforms.uBias = { value: bias };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
      // FR: metallic flake. A hashed 4 mm grid in object space: ~10% of cells get a lower roughness and a tilted normal, so they glint as the camera moves.
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D tSide, tSideL, tTop, tBack; uniform vec3 uBias; uniform float uFlake; varying vec3 vOP; varying vec3 vON;
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float flakeAmt = 0.0;`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  { float fl = h31(floor(vOP * 250.0)); flakeAmt = step(0.95, fl) * uFlake; roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, flakeAmt); }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { vec3 q = floor(vOP * 250.0); normal = normalize(normal + (vec3(h31(q + 1.7), h31(q + 4.1), h31(q + 8.3)) - 0.5) * 0.3 * flakeAmt); }`).replace('#include <map_fragment>', `
{
  vec3 nO = normalize(vON); vec3 aw = pow(abs(nO), vec3(4.0)) * uBias; aw /= (aw.x + aw.y + aw.z + 1e-5);
  float sd = nO.z < 0.0 ? -1.0 : 1.0;
  vec2 uvS = vec2((vOP.x + 2.9) / 5.8, (vOP.y - (1.1 - 424.0 / 353.1)) / (424.0 / 353.1)); vec3 cS = sd > 0.0 ? texture2D(tSide, uvS).rgb : texture2D(tSideL, uvS).rgb;
  vec3 cT = texture2D(tTop, vec2((vOP.x + 2.9) / 5.8, (848.0 / 706.2 - vOP.z) / (848.0 / 353.1))).rgb;
  float bu = nO.x < 0.0 ? (vOP.z + 1.2) / 2.4 : (1.2 - vOP.z) / 2.4;
  vec3 cB = texture2D(tBack, vec2(bu, (vOP.y + 0.1) / 1.2)).rgb;
  diffuseColor.rgb *= cS * aw.z + cT * aw.y + cB * aw.x;
}`);
    };
    const M = {
      paint,
      wing: new T.MeshPhysicalMaterial({ map: texW, roughness: 0.32, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06, side: T.DoubleSide }),
      carbon: new T.MeshStandardMaterial({ map: weaveTex, bumpMap: weaveBump, bumpScale: 0.1, color: 0xffffff, roughness: 0.55, metalness: 0.0, side: T.DoubleSide }),
      ti: new T.MeshStandardMaterial({ color: 0x6a6c70, roughness: 0.28, metalness: 0.9 }),
      tyre: new T.MeshStandardMaterial({ map: texTy, roughness: 0.86, metalness: 0 }),
      rim: new T.MeshStandardMaterial({ map: texR, roughness: 0.38, metalness: 0.7 }),
      helmet: new T.MeshPhysicalMaterial({ map: texH, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 }),
      visor: new T.MeshStandardMaterial({ color: L.visor || 0x1b1408, roughness: 0.05, metalness: 1.0 }),
      dark: new T.MeshStandardMaterial({ color: 0x060606, roughness: 0.75 }),
      led: new T.MeshBasicMaterial({ color: new T.Color(6, 0.2, 0.1) }),
      ledp: new T.MeshBasicMaterial({ map: texLed, color: new T.Color(4.2, 0.6, 0.4) }),
      exh: new T.MeshBasicMaterial({ color: new T.Color(2.6, 0.8, 0.25) }),
      brakeGlow: new T.MeshBasicMaterial({ color: new T.Color(6.2, 1.35, 0.12), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
    };
    M.carbon.userData.env = 0.45; M.tyre.userData.env = 0.3; M.dark.userData.env = 0.3; M.visor.userData.env = 1.0; M.ti.userData.env = 0.9; M.wing.userData.env = L.env == null ? 0.85 : L.env;
    const parts = { paint: [], wing: [], carbon: [], ti: [], dark: [], led: [], ledp: [], exh: [], helmet: [], visor: [] };
    const put = (mat, g, m) => parts[mat].push([g, m || null]);
    const putMirror = (mat, g, m) => { put(mat, g, m); put(mat, g, m ? MIRZ.clone().multiply(m) : MIRZ); };

    // ---- hull: nose, survival cell, cockpit surround, engine cover, crash structure
    const hullKeys = [
      [2.74, 0.006, 0.252, 0.274, 2.4], [2.7, 0.04, 0.236, 0.298, 2.4], [2.55, 0.068, 0.212, 0.33, 2.4], [2.25, 0.1, 0.19, 0.375, 2.4], [1.9, 0.12, 0.165, 0.42, 2.5], [1.5, 0.16, 0.13, 0.475, 2.6],
      [1.1, 0.225, 0.105, 0.535, 2.8], [0.75, 0.3, 0.09, 0.58, 3.0], [0.4, 0.31, 0.085, 0.6, 3.2], [0.05, 0.3, 0.085, 0.57, 3.2], [-0.35, 0.29, 0.09, 0.575, 3.0],
      [-0.58, 0.27, 0.09, 0.66, 2.6], [-0.85, 0.26, 0.09, 0.78, 2.5], [-1.15, 0.24, 0.1, 0.8, 2.5], [-1.5, 0.19, 0.11, 0.72, 2.5], [-1.9, 0.125, 0.13, 0.6, 2.4], [-2.2, 0.085, 0.17, 0.5, 2.4], [-2.4, 0.06, 0.2, 0.44, 2.4]];
    const hull = makeLoft(hullKeys, 3, 40, { capRear: true }); put('paint', hull);
    // airbox behind the halo (mouth faces forward) + shark fin
    const air = makeLoft([[-0.57, 0.135, 0.6, 0.925, 2.8], [-0.7, 0.15, 0.6, 0.93, 2.7], [-0.9, 0.15, 0.6, 0.9, 2.6], [-1.15, 0.12, 0.64, 0.85, 2.5], [-1.4, 0.08, 0.7, 0.8, 2.4], [-1.65, 0.04, 0.72, 0.77, 2.3]], 3, 28, { capFront: true }); put('paint', air);
    { const mouth = new T.CircleGeometry(1, 28); mouth.scale(0.098, 0.135, 1); mouth.rotateY(PI / 2); mouth.translate(-0.5655, 0.765, 0); put('dark', mouth); }
    put('paint', plate([[-0.95, 0.5], [-0.95, 0.8], [-1.25, 0.9], [-1.65, 0.9], [-2.05, 0.8], [-2.4, 0.58], [-2.4, 0.4], [-1.0, 0.4]], 0.012, 0, 0, 0));
    // cockpit opening, seat, headrest, steering wheel
    {
      const cg = new T.CircleGeometry(1, 36), p = cg.attributes.position; for (let i = 0; i < p.count; i++) { const x = 0.05 + p.getX(i) * 0.46, z = p.getY(i) * 0.2; p.setXYZ(i, x, hull.userData.topY(x, z) + 0.004, z); } cg.computeVertexNormals(); fixWinding(cg, V3(0, 1, 0)); cg.computeVertexNormals(); put('dark', cg);
      put('dark', new T.BoxGeometry(0.1, 0.2, 0.3), M4(-0.35, 0.67, 0)); put('dark', new T.BoxGeometry(0.34, 0.12, 0.4), M4(-0.04, 0.575, 0, 0, 0, 0.0));
      put('carbon', new T.BoxGeometry(0.05, 0.075, 0.24), M4(0.34, 0.63, 0, 0, 0, -0.25));
    }
    // helmet
    { const hm = new T.SphereGeometry(0.155, 28, 20); hm.scale(1.15, 1, 0.96); hm.translate(-0.14, 0.7, 0); put('helmet', hm);
      const vz = new T.SphereGeometry(0.1575, 20, 10, PI - 0.9, 1.8, 1.12, 0.52); vz.scale(1.15, 1, 0.96); vz.translate(-0.14, 0.7, 0); put('visor', vz); }

    // ---- sidepods (mirrored): inlet mouth, undercut, sloping coke-bottle tail
    const podKeys = [[0.98, 0.15, 0.2, 0.47, 2.8, 0.46, 0.6], [0.8, 0.17, 0.17, 0.51, 2.7, 0.48, 0.55], [0.4, 0.19, 0.14, 0.52, 2.6, 0.5, 0.6], [-0.1, 0.2, 0.13, 0.51, 2.6, 0.51, 0.7], [-0.6, 0.19, 0.12, 0.45, 2.5, 0.49, 0.8], [-1.1, 0.15, 0.12, 0.37, 2.5, 0.42, 0.9], [-1.55, 0.1, 0.12, 0.3, 2.4, 0.33, 1], [-1.95, 0.06, 0.13, 0.25, 2.4, 0.22, 1]];
    const pod = makeLoft(podKeys, 3, 32, { capFront: true, capRear: true }); putMirror('paint', pod);
    { const inl = new T.CircleGeometry(1, 28); inl.scale(0.115, 0.13, 1); inl.rotateY(PI / 2); inl.translate(0.9855, 0.335, 0.46); putMirror('dark', inl);
      const lip = new T.TorusGeometry(1, 0.045, 6, 28); lip.scale(0.125, 0.14, 0.6); lip.rotateY(PI / 2); lip.translate(0.975, 0.335, 0.46); putMirror('carbon', lip); }
    // ---- floor, edge fence, diffuser with strakes, bargeboards
    {
      const fl = [[1.4, 0.3], [1.15, 0.62], [0.8, 0.74], [0.1, 0.78], [-0.6, 0.76], [-1.2, 0.68], [-1.55, 0.56], [-1.7, 0.52], [-2.45, 0.5]];
      const sh = new T.Shape(); sh.moveTo(fl[0][0], -fl[0][1]); fl.forEach((p) => sh.lineTo(p[0], -p[1])); for (let i = fl.length - 1; i >= 0; i--) sh.lineTo(fl[i][0], fl[i][1]); sh.closePath();
      const fg = new T.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false, curveSegments: 1 }); fg.rotateX(-PI / 2); fg.translate(0, 0.04, 0); put('carbon', fg);
      putMirror('carbon', ribbon(fl.slice(1, 8).map((p, i) => [p[0], p[1], 0.07, 0.1 + 0.025 * Math.sin(i * 1.3) + (i > 4 ? 0.04 : 0)])));
      const ramp = (x) => 0.04 + 0.29 * Math.pow((-1.65 - x) / 0.81, 1.7), top = [], bot = [], xs = []; for (let i = 0; i <= 14; i++) xs.push(-1.65 - (i / 14) * 0.81);
      const dsh = new T.Shape(); dsh.moveTo(xs[0], ramp(xs[0])); xs.forEach((x) => dsh.lineTo(x, ramp(x))); dsh.lineTo(-2.46, 0.4); dsh.lineTo(-1.65, 0.1); dsh.closePath();
      const dg = new T.ExtrudeGeometry(dsh, { depth: 1.0, bevelEnabled: false, curveSegments: 1 }); dg.translate(0, 0, -0.5); put('carbon', dg);
      [0.17, 0.34].forEach((z) => { const s2 = new T.Shape(); s2.moveTo(xs[0], ramp(xs[0])); xs.forEach((x) => s2.lineTo(x, ramp(x))); for (let i = xs.length - 1; i >= 0; i--) s2.lineTo(xs[i], Math.max(0.03, ramp(xs[i]) - 0.095 * Math.min(1, (-1.65 - xs[i]) / 0.2))); s2.closePath(); const sg = new T.ExtrudeGeometry(s2, { depth: 0.012, bevelEnabled: false, curveSegments: 1 }); sg.translate(0, 0, z - 0.006); putMirror('carbon', sg); });
      [[[1.28, 0.78, 0.02, 0.02], [1.08, 0.62, 0.02, 0.22], [0.88, 0.47, 0.02, 0.31]], [[1.2, 0.7, 0.02, 0.02], [1.02, 0.55, 0.02, 0.2], [0.86, 0.41, 0.02, 0.28]], [[1.12, 0.62, 0.02, 0.02], [0.96, 0.49, 0.02, 0.16], [0.84, 0.37, 0.02, 0.24]], [[1.34, 0.4, 0.04, 0.04], [1.02, 0.3, 0.04, 0.15]], [[0.7, 0.77, 0.05, 0.16], [0.2, 0.79, 0.05, 0.13]], [[0.74, 0.7, 0.07, 0.26], [0.3, 0.72, 0.07, 0.24]]].forEach((v) => putMirror('carbon', ribbon(v)));
    }
    // ---- front wing: main plane + 3 flaps + cascades, curved endplates with footplates
    {
      const zs = span(-0.92, 0.92, 22, true), ym = (z) => 0.07 + 0.065 * Math.exp(-Math.pow(z / 0.3, 2));
      put('carbon', makeFoil(zs, (z) => ({ x: 2.76, y: ym(z), chord: 0.34, aoa: 0.09, thick: 0.05, camber: -0.07 }), { N: 8 }));
      const up = (z) => 0.05 * Math.pow(Math.max(0, Math.abs(z) - 0.55) / 0.37, 1.5);
      put('carbon', makeFoil(zs, (z) => ({ x: 2.6, y: ym(z) + 0.055 + up(z), chord: 0.22 - 0.03 * Math.abs(z), aoa: 0.28, thick: 0.045, camber: -0.07 }), { N: 8 }));
      put('carbon', makeFoil(zs, (z) => ({ x: 2.54, y: ym(z) + 0.105 + up(z) * 1.6, chord: 0.19 - 0.035 * Math.abs(z), aoa: 0.42, thick: 0.04, camber: -0.07 }), { N: 8 }));
      put('wing', makeFoil(zs, (z) => ({ x: 2.49, y: ym(z) + 0.15 + up(z) * 2.3, chord: 0.16 - 0.03 * Math.abs(z), aoa: 0.56, thick: 0.035, camber: -0.06 }), { N: 8, uvConst: L.flapV == null ? 0.2 : L.flapV }));
      putMirror('carbon', makeFoil(span(0.5, 0.9, 6), (z) => ({ x: 2.56, y: ym(z) + 0.215 + up(z) * 2.3, chord: 0.14, aoa: 0.5, thick: 0.03, camber: -0.07 }), { N: 7 }));
      const ep = [[2.78, 0.03], [2.8, 0.09], [2.72, 0.15], [2.58, 0.215], [2.45, 0.265], [2.38, 0.285], [2.32, 0.27], [2.34, 0.2], [2.36, 0.05], [2.4, 0.03]];
      putMirror('paint', plate(ep, 0.012, 0.935, 0.18, 0.03));
      putMirror('carbon', new T.BoxGeometry(0.46, 0.008, 0.16), M4(2.58, 0.03, 0.9));
      putMirror('carbon', plate([[2.7, 0.02], [2.7, 0.07], [2.4, 0.07], [2.4, 0.02]], 0.008, 0.83, 0, 0));
      putMirror('carbon', new T.BoxGeometry(0.1, 0.12, 0.028), M4(2.52, 0.16, 0.05));
      putMirror('carbon', new T.BoxGeometry(0.2, 0.01, 0.05), M4(2.62, 0.255, 0.0));
    }
    // ---- rear wing: pylon, beam wing, main plane, animated DRS / active-aero flap, endplates
    let drsPivot = null;
    {
      const zs = span(-0.47, 0.47, 14, true);
      put('carbon', makeFoil(zs, () => ({ x: -2.42, y: 0.77, chord: 0.3, aoa: 0.2, thick: 0.045, camber: -0.07 }), { N: 9 }));
      // separate pivoted upper DRS flap so it visibly opens flat during ERS Boost / Overtake Mode
      const flapGeo = makeFoil(zs, () => ({ x: -2.46, y: 0.835, chord: 0.25, aoa: 0.58, thick: 0.035, camber: -0.05 }), { N: 9 });
      flapGeo.translate(2.68, -0.98, 0);
      drsPivot = new T.Group(); drsPivot.position.set(-2.68, 0.98, 0);
      const drsMesh = new T.Mesh(flapGeo, M.wing); drsMesh.castShadow = drsMesh.receiveShadow = true; drsPivot.add(drsMesh); body.add(drsPivot);
      put('carbon', makeFoil(span(-0.4, 0.4, 8, true), () => ({ x: -2.27, y: 0.3, chord: 0.21, aoa: 0.16, thick: 0.04, camber: -0.07 }), { N: 8 }));
      put('carbon', plate([[-2.18, 0.42], [-2.18, 0.55], [-2.38, 0.76], [-2.55, 0.78], [-2.55, 0.72], [-2.36, 0.55], [-2.36, 0.42]], 0.03, 0, 0, 0));
      put('carbon', new T.BoxGeometry(0.1, 0.05, 0.12), M4(-2.52, 0.835, 0));
      const rep = [[-2.3, 0.7], [-2.31, 0.88], [-2.4, 1.0], [-2.52, 1.055], [-2.66, 1.06], [-2.75, 1.03], [-2.76, 0.66], [-2.62, 0.62], [-2.45, 0.63]];
      putMirror('paint', plate(rep, 0.012, 0.485, 0.05, 0.6));
      putMirror('carbon', plate([[-2.18, 0.28], [-2.4, 0.3], [-2.43, 0.4], [-2.2, 0.42]], 0.01, 0.4, 0, 0));
      put('ledp', new T.BoxGeometry(0.014, 0.085, 0.21), M4(-2.437, 0.47, 0));                 // LED matrix panel behind the exhaust
      put('led', new T.BoxGeometry(0.012, 0.012, 0.21), M4(-2.441, 0.5275, 0));                // light bar above it
      putMirror('led', new T.BoxGeometry(0.016, 0.3, 0.03), M4(-2.758, 0.85, 0.488));          // endplate strips (rain light bars)
      { const ex = new T.CylinderGeometry(0.036, 0.045, 0.14, 14, 1, true); ex.rotateZ(PI / 2); put('carbon', ex, M4(-2.33, 0.485, 0)); const ec = new T.CircleGeometry(0.034, 14); ec.rotateY(-PI / 2); put('exh', ec, M4(-2.405, 0.485, 0)); }
    }
    // ---- halo (titanium), mirrors on stalks, pitot
    {
      const curve = (pts) => new T.CatmullRomCurve3(pts.map((p) => V3(p[0], p[1], p[2])));
      const tube = (pts, r, seg) => new T.TubeGeometry(curve(pts), seg || 22, r, 7, false);
      putMirror('ti', tube([[-0.36, 0.58, 0.26], [-0.33, 0.7, 0.285], [-0.2, 0.83, 0.285], [0.05, 0.895, 0.235], [0.27, 0.9, 0.12], [0.38, 0.89, 0.0]], 0.021, 28));
      put('ti', tube([[0.38, 0.89, 0.0], [0.44, 0.78, 0.0], [0.53, 0.6, 0.0]], 0.026, 10));
      put('ti', new T.SphereGeometry(0.03, 10, 8), M4(0.38, 0.89, 0));
      const stalk = tube([[0.5, 0.6, 0.3], [0.48, 0.7, 0.42], [0.47, 0.745, 0.52]], 0.011, 8); putMirror('carbon', stalk);
      const mg = new T.BoxGeometry(0.1, 0.07, 0.022); putMirror('paint', mg, M4(0.44, 0.76, 0.57, 0, -0.35, 0));
      put('ti', new T.CylinderGeometry(0.003, 0.006, 0.14, 6), M4(2.76, 0.275, 0, 0, 0, -PI / 2));
    }
    // ---- suspension: aero-faired wishbones, push-rod (front) and pull-rod (rear), track rods
    {
      const hubF = (sd) => ({ x: 1.55, y: 0.355, z: 0.63 * sd }), hubR = (sd) => ({ x: -1.85, y: 0.37, z: 0.575 * sd });
      [1, -1].forEach((sd) => {
        const hf = hubF(sd), hr = hubR(sd), A = (a, b, w, h) => { const r = arm(a, b, w, h); put('carbon', r[0], r[1]); };
        // front
        A(V3(1.74, 0.31, 0.16 * sd), V3(hf.x, 0.44, hf.z), 0.034, 0.011); A(V3(1.34, 0.32, 0.16 * sd), V3(hf.x, 0.44, hf.z), 0.034, 0.011);
        A(V3(1.8, 0.14, 0.2 * sd), V3(hf.x, 0.27, hf.z), 0.036, 0.012); A(V3(1.3, 0.14, 0.2 * sd), V3(hf.x, 0.27, hf.z), 0.036, 0.012);
        A(V3(hf.x, 0.28, hf.z), V3(1.43, 0.42, 0.2 * sd), 0.026, 0.026); A(V3(1.3, 0.2, 0.15 * sd), V3(1.5, 0.33, hf.z), 0.02, 0.01);
        // rear
        A(V3(-1.7, 0.35, 0.12 * sd), V3(hr.x, 0.47, hr.z), 0.034, 0.011); A(V3(-2.02, 0.35, 0.12 * sd), V3(hr.x, 0.47, hr.z), 0.034, 0.011);
        A(V3(-1.68, 0.16, 0.15 * sd), V3(hr.x, 0.29, hr.z), 0.036, 0.012); A(V3(-2.04, 0.16, 0.15 * sd), V3(hr.x, 0.29, hr.z), 0.036, 0.012);
        A(V3(hr.x, 0.3, hr.z), V3(-1.98, 0.47, 0.12 * sd), 0.026, 0.026); A(V3(-1.7, 0.22, 0.12 * sd), V3(-1.8, 0.35, hr.z), 0.02, 0.01);
      });
    }
    // ---- build merged meshes
    parts.carbon = [[boxUV(merge(parts.carbon), 0.1)]];
    const meshes = {};
    Object.keys(parts).forEach((k) => { if (!parts[k].length) return; const g = k === 'carbon' ? parts.carbon[0][0] : merge(parts[k]); const mesh = new T.Mesh(g, M[k]); mesh.castShadow = mesh.receiveShadow = k !== 'led' && k !== 'ledp' && k !== 'exh'; body.add(mesh); meshes[k] = mesh; });

    // ---- wheels
    const Wf = { x: 1.55, r: 0.355, w: 0.4, z: 0.83 }, Wr = { x: -1.85, r: 0.37, w: 0.46, z: 0.8 };
    if (!ductGeo) ductGeo = {};
    const duct = (wh, front) => { // brake drum + scoop, built for the right side (inboard = -z)
      const k = wh.r + '_' + wh.w; if (ductGeo[k]) return ductGeo[k];
      const dr = new T.CylinderGeometry(wh.r * 0.55, wh.r * 0.55, 0.1, 22, 1, true); dr.rotateX(PI / 2); dr.translate(0, 0, -(wh.w / 2 + 0.01 + 0.05 - 0.07));
      const dcap = new T.CircleGeometry(wh.r * 0.55, 22); dcap.rotateY(PI); dcap.translate(0, 0, -(wh.w / 2 + 0.06 - 0.07 + 0.05));
      const sc = new T.BoxGeometry(wh.r * 0.55, 0.05, 0.1); sc.translate(front ? wh.r * 0.62 : -wh.r * 0.55, wh.r * 0.2, -(wh.w / 2 + 0.03));
      return (ductGeo[k] = merge([[dr], [dcap], [sc]]));
    };
    const wheels = [], dgc = (W.rimCache = W.rimCache || {}), light = !!opts.light;   // rivals: 52-sided tyres and lighter rims (a third of the triangles), drawn together by src/batch.js
    const rimGeo = (R, w) => { const k = R + '_' + w + light; if (dgc[k]) return dgc[k]; const off = w / 2 - 0.058, d = discGeo(R, 0.035, light); return (dgc[k] = merge([[d, M4(0, 0, off)], [d, M4(0, 0, -off, 0, PI, 0)]])); };   // both faces of the wheel in one mesh
    if (!brakeRotorGeo) brakeRotorGeo = new T.RingGeometry(0.11, 0.195, 28);
    [[Wf, 1], [Wr, 0]].forEach(([wh, front]) => [1, -1].forEach((sd) => {
      const pivot = new T.Group(), spin = new T.Group(); pivot.position.set(wh.x, wh.r, wh.z * sd); pivot.add(spin); body.add(pivot);
      const ty = new T.Mesh(tyreGeo(wh.r, wh.w, light ? 52 : 128), M.tyre); ty.castShadow = ty.receiveShadow = true; spin.add(ty);
      const rim = new T.Mesh(rimGeo(wh.r * 0.635, wh.w), M.rim); spin.add(rim);
      const dm = new T.Mesh(duct(wh, front), M.carbon); dm.scale.z = sd; dm.castShadow = true; pivot.add(dm);
      const bg = new T.Mesh(brakeRotorGeo, M.brakeGlow); bg.position.z = -sd * (wh.w * 0.52); bg.visible = false; pivot.add(bg);
      wheels.push({ ty, rim, duct: dm, pivot, spin, brake: bg, r: wh.r, front: !!front, sd });
    }));
    root.traverse((o) => { if (o.isMesh && o.material !== M.led && o.material !== M.ledp && o.material !== M.exh && o.material !== M.brakeGlow) { o.castShadow = true; o.receiveShadow = true; } });
    wheels.forEach((w) => { w.duct.castShadow = false; });   // hidden behind the tyre: its shadow never shows
    // FR: paint finish presets, switched live by the garage (no shader recompile: flake is a uniform)
    const FINISH = { gloss: { rough: 0.3, coat: 1, cr: 0.05, flake: 1, wrough: 0.32 }, satin: { rough: 0.5, coat: 0.35, cr: 0.35, flake: 0.55, wrough: 0.5 }, matte: { rough: 0.88, coat: 0.02, cr: 0.6, flake: 0.0, wrough: 0.9 } };   // coat stays >0 so the clearcoat shader define never changes
    const setFinish = (name) => {
      const f = FINISH[name] || FINISH.gloss;
      paint.roughness = f.rough; paint.clearcoat = f.coat; paint.clearcoatRoughness = f.cr; uFlake.value = f.flake;
      M.wing.roughness = f.wrough; M.wing.clearcoat = f.coat; M.wing.clearcoatRoughness = f.cr;
    };
    const setCompound = (cmp) => {
      const tex = cmp ? compoundTyreTex(cmp) : texTy;
      if (M.tyre.map !== tex) { M.tyre.map = tex; M.tyre.needsUpdate = true; }
    };
    const setBrakeHeat = (h) => {
      const on = h > 0.04;
      M.brakeGlow.opacity = on ? Math.min(1, h) * 0.95 : 0;
      M.brakeGlow.color.setRGB(3.5 + 4.5 * h, 0.35 + 1.85 * h * h, 0.05 + 0.35 * h * h * h);
      for (let i = 0; i < wheels.length; i++) if (wheels[i].brake) wheels[i].brake.visible = on;
    };
    const setDrs = (open01) => { if (drsPivot) drsPivot.rotation.z = -0.44 * Math.max(0, Math.min(1, open01)); };

    // Exhaust shift fireball cone + dynamic rear light (inspired by skill-endless-scene car-controller VFX)
    const flameGeo = new T.ConeGeometry(0.11, 0.85, 10, 1, true);
    flameGeo.rotateZ(-PI / 2); flameGeo.translate(-0.42, 0, 0);
    const flameMat = new T.MeshBasicMaterial({ color: 0xff6a12, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
    const flameCoreGeo = new T.ConeGeometry(0.055, 0.5, 8, 1, true);
    flameCoreGeo.rotateZ(-PI / 2); flameCoreGeo.translate(-0.25, 0, 0);
    const flameCoreMat = new T.MeshBasicMaterial({ color: 0xffe4a0, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
    const flameGrp = new T.Group(); flameGrp.position.set(-2.36, 0.46, 0); flameGrp.visible = false;
    flameGrp.add(new T.Mesh(flameGeo, flameMat), new T.Mesh(flameCoreGeo, flameCoreMat));
    body.add(flameGrp);

    // Rear brake / rain-light additive bloom halo (soft radial sprite, no depth test so it spills over rear wing)
    const haloCv = mkCv(128, 128); const hctx = haloCv.getContext('2d');
    const hg = hctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    hg.addColorStop(0, 'rgba(255,60,30,1)'); hg.addColorStop(0.28, 'rgba(255,20,10,0.65)'); hg.addColorStop(0.65, 'rgba(220,0,0,0.18)'); hg.addColorStop(1, 'rgba(180,0,0,0)');
    hctx.fillStyle = hg; hctx.fillRect(0, 0, 128, 128);
    const haloMat = new T.SpriteMaterial({ map: mkTex(haloCv, true, false), color: 0xff2210, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, depthTest: false });
    const brakeHalo = new T.Sprite(haloMat); brakeHalo.position.set(-2.46, 0.34, 0); brakeHalo.scale.set(0.95, 0.95, 1); brakeHalo.visible = false;
    body.add(brakeHalo);

    const setExhaustFlame = (lvl) => {
      const a = Math.max(0, Math.min(1, lvl));
      flameGrp.visible = a > 0.03;
      if (!flameGrp.visible) return;
      const jit = 0.85 + Math.random() * 0.35;
      flameGrp.scale.set(0.55 + a * 0.95 * jit, 0.75 + a * 0.45, 0.75 + a * 0.45);
      flameMat.opacity = Math.min(0.92, a * 0.95);
      flameCoreMat.opacity = Math.min(0.95, a * 1.05);
    };
    const setBrakeHalo = (lvl) => {
      const a = Math.max(0, Math.min(1, lvl));
      const sq = a * a;
      brakeHalo.visible = sq > 0.04;
      if (!brakeHalo.visible) return;
      haloMat.opacity = sq * 0.72;
      const sc = 0.65 + sq * 0.75;
      brakeHalo.scale.set(sc, sc, 1);
    };

    const car = { root, body, wheels, mats: M, redraw, trim, texLed, setFinish, setCompound, setBrakeHeat, setDrs, setExhaustFlame, setBrakeHalo, meshes, canvases: { side: cvS, sideL: cvSL, top: cvT, back: cvB, wing: cvW, helmet: cvH, tyre: cvTy, rim: cvR } };
    W.carList.push(car); return car;
  };

  W.CAR_LIV = {
    F: { team: 'F', ring: '#f2c500', rimAcc: '#d0101e', visor: 0x3a78ff, metal: 0.3, rough: 0.3, env: 1.0, coat: 1, flake: 1 },
  };
})();
