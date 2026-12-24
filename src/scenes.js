// Places. Everything that makes a circuit look like somewhere: a lit city, a red-rock desert, a coastline with a harbour, tunnels, lakes. Data-driven from the circuit's `env` block
// (src/circuits.js); a circuit without one keeps the original valley. All procedural: merged or instanced meshes, a handful of draw calls per place.
//
//   env.city    { lit, count, screens }   blocks of buildings lining the track, a skyline beyond, street lamps with light pools, shop fronts, big screens
//   env.sea     { z, x, y }               open water beyond z < env.sea.z and / or x > env.sea.x at height y, with a shore, yachts, a breakwater and a lighthouse
//   env.mesas   n                         layered sandstone buttes and spires around the circuit
//   env.cacti   n                         saguaros
//   env.lakes   [[x, z, rx, rz, 'ice' | 'water']]
//   env.tunnel  [[from, to, openSide]]    a roofed gallery over the road between two fractions of the lap; openSide -1 / 1 leaves columns on that side
//   env.drift   [r, g, b]                 sand or snow blown over the edges of the asphalt
window.FRScenes = function (c) {
  'use strict';
  const { T, scene, CIR, mkCanvas, finish, ground, TR, NS, TLEN, BARL, BARR, HALF, PIT, PATCHES, ER, LITE, waterMat, ribbonGeo, edge, macroVar, bankOff } = c;
  const E = CIR.env || {}, PI = Math.PI, ST = TLEN / NS, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  let seed = 9151; for (const ch of CIR.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const R = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, ri = (a, b) => a + R() * (b - a), pick = (a) => a[Math.floor(R() * a.length)];
  const info = {}, M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S1 = new T.Vector3(1, 1, 1), SV = new T.Vector3(), UP = new T.Vector3(0, 1, 0);

  // ---------------------------------------------------------------- merged geometry
  const geo = () => ({ p: [], u: [], c: [], i: [], n: 0 });
  function quad(g, a, b, c2, d, u, col) { [a, b, c2, d].forEach((p, k) => { g.p.push(p[0], p[1], p[2]); g.u.push(k === 0 || k === 3 ? u[0] : u[2], k < 2 ? u[1] : u[3]); g.c.push(col[0], col[1], col[2]); }); g.i.push(g.n, g.n + 1, g.n + 2, g.n, g.n + 2, g.n + 3); g.n += 4; }
  const build = (g) => { const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(g.p, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(g.u, 2)); b.setAttribute('color', new T.Float32BufferAttribute(g.c, 3)); b.setIndex(g.i); b.computeVertexNormals(); return b; };
  const put = (g, mat, o = {}) => { if (!g.n) return null; const m = new T.Mesh(build(g), mat); m.frustumCulled = false; m.castShadow = !!o.cast; m.receiveShadow = !!o.recv; if (o.order) m.renderOrder = o.order; scene.add(m); return m; };
  // an oriented box: walls into gw (uv in tiles of tu x tv metres from a per-building offset), roof into gr
  function box(gw, gr, x, z, y0, y1, w, d, hdg, col, tu, tv, uo, vo, rc) {
    const ca = Math.cos(hdg), sa = Math.sin(hdg), q = (lx, y, lz) => [x + lx * ca + lz * sa, y, z - lx * sa + lz * ca], hw = w / 2, hd = d / 2, v0 = vo, v1 = vo + (y1 - y0) / tv;
    const side = (ax, az, bx, bz, len, o) => quad(gw, q(ax, y0, az), q(bx, y0, bz), q(bx, y1, bz), q(ax, y1, az), [uo + o, v0, uo + o + len / tu, v1], col);
    side(-hw, hd, hw, hd, w, 0); side(hw, hd, hw, -hd, d, 0.37); side(hw, -hd, -hw, -hd, w, 0.61); side(-hw, -hd, -hw, hd, d, 0.13);
    if (gr) quad(gr, q(-hw, y1, hd), q(hw, y1, hd), q(hw, y1, -hd), q(-hw, y1, -hd), [0, 0, w / 8, d / 8], rc || [0.3, 0.3, 0.32]);
  }

  // ---------------------------------------------------------------- distances to the track
  const CELL = 50, GRID = new Map(); TR.forEach((t, i) => { const k = Math.floor(t.x / CELL) * 8192 + Math.floor(t.z / CELL); let l = GRID.get(k); if (!l) GRID.set(k, (l = [])); l.push(i); });
  function near(x, z) {   // { d: metres to the centre line, i, side } within ~100 m, else d = 100+
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let b = 1e18, bi = -1; for (let a = -2; a <= 2; a++) for (let e = -2; e <= 2; e++) { const l = GRID.get((cx + a) * 8192 + cz + e); if (l) for (const i of l) { const dx = x - TR[i].x, dz = z - TR[i].z, d2 = dx * dx + dz * dz; if (d2 < b) { b = d2; bi = i; } } }
    if (bi < 0) return { d: 100, i: -1, side: 0 }; const t = TR[bi]; return { d: Math.sqrt(b), i: bi, side: (x - t.x) * t.rx + (z - t.z) * t.rz > 0 ? 1 : -1 };
  }
  // room beside the wall for something solid: clear of the barrier, the pit complex and the grandstands
  function clearOf(x, z, m) {
    const n = near(x, z); if (n.i < 0) return true; const bar = n.side > 0 ? BARR[n.i] : BARL[n.i]; if (n.d < bar + m) return false;
    const cd = (a, b) => { const d = Math.abs(a - b); return Math.min(d, NS - d); };
    if (n.side > 0 && (n.i <= PIT.X1 + 16 || n.i >= NS - 16) && n.d < 54) return false;
    if (n.side < 0 && n.i >= 38 && n.i <= 104 && n.d < 46) return false;
    return !(CIR.stands || []).some(([si, sg]) => sg === n.side && cd(si, n.i) < 28 && n.d < bar + 32);
  }

  // ---------------------------------------------------------------- CITY
  // Facades are painted 8 bays x 8 floors (4 m x 3.6 m each) with a matching light map: which windows are lit, and how warmly, is random per window.
  const BAY = 32, FLR = 28.8;
  function facade(style, lit) {
    const S = 1024, a = mkCanvas(S, S), e = mkCanvas(S, S), x = a.getContext('2d'), y = e.getContext('2d'), q = S / 8; y.fillStyle = '#000'; y.fillRect(0, 0, S, S);
    x.fillStyle = style === 0 ? '#56616d' : style === 1 ? '#b9b2a6' : style === 2 ? '#8d6a55' : '#a7abb0'; x.fillRect(0, 0, S, S);
    for (let k = 0; k < 5200; k++) { x.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '20,18,16'},${R() * 0.05})`; x.fillRect(R() * S, R() * S, 1 + R() * 5, 1 + R() * 5); }
    if (style === 2) { x.fillStyle = 'rgba(40,20,12,0.14)'; for (let r = 0; r < S; r += 8) { x.fillRect(0, r, S, 1.5); } }
    for (let f = 0; f < 8; f++) for (let b = 0; b < 8; b++) {
      const X = b * q, Y = f * q; let wx, wy, ww, wh, n = 1;
      if (style === 0) { wx = X + 3; wy = Y + 18; ww = q - 6; wh = q - 24; n = 3; } else if (style === 1) { wx = X + 22; wy = Y + 26; ww = q - 44; wh = q - 50; n = 2; } else if (style === 2) { wx = X + 36; wy = Y + 28; ww = q - 72; wh = q - 52; n = 2; } else { wx = X; wy = Y + 40; ww = q; wh = q - 66; n = 4; }
      const gl = x.createLinearGradient(wx, wy, wx + ww * 0.7, wy + wh), t = ri(0.8, 1.15), cc = (r, g2, b2) => `rgb(${Math.round(r * t)},${Math.round(g2 * t)},${Math.round(b2 * t)})`;
      gl.addColorStop(0, style === 0 ? cc(92, 122, 146) : cc(70, 88, 104)); gl.addColorStop(0.5, cc(34, 46, 58)); gl.addColorStop(1, cc(20, 27, 35)); x.fillStyle = gl; x.fillRect(wx, wy, ww, wh);
      if (R() < 0.4) { x.fillStyle = `rgba(226,220,206,${ri(0.15, 0.5)})`; x.fillRect(wx, wy, ww, wh * ri(0.15, 0.6)); }   // blinds
      if (R() < lit) { const warm = R() < (style === 0 || style === 3 ? 0.4 : 0.85), v = ri(0.35, 1), col = warm ? [255, 196, 120] : [206, 226, 255], sp = R() < 0.35 ? 0.5 : 1, g3 = y.createLinearGradient(0, wy, 0, wy + wh); g3.addColorStop(0, `rgba(${col},${v})`); g3.addColorStop(1, `rgba(${col},${v * 0.45})`); y.fillStyle = g3; y.fillRect(wx + (R() < 0.5 ? 0 : ww * (1 - sp)), wy, ww * sp, wh); }
      x.fillStyle = y.fillStyle = 'rgba(16,18,20,1)'; const fw = style === 0 ? 3 : 4; x.fillStyle = style === 1 || style === 2 ? '#d8d2c6' : '#2a2f35';
      for (let k = 1; k < n; k++) { x.fillRect(wx + (ww * k) / n - fw / 2, wy, fw, wh); y.fillStyle = '#000'; y.fillRect(wx + (ww * k) / n - fw / 2, wy, fw, wh); }
      if (style === 1 || style === 2) { x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(wx - 4, wy + wh, ww + 8, 5); x.fillStyle = 'rgba(0,0,0,0.2)'; x.fillRect(wx, wy, ww, 5); }
      if (style === 1 && b % 2 === 0) { x.fillStyle = '#8f8a80'; x.fillRect(X + 10, wy + wh * 0.62, q - 20, wh * 0.46); x.fillStyle = 'rgba(0,0,0,0.3)'; for (let k = 0; k < 12; k++) x.fillRect(X + 12 + k * ((q - 24) / 12), wy + wh * 0.66, 2, wh * 0.36); y.fillStyle = 'rgba(0,0,0,0.7)'; y.fillRect(X + 10, wy + wh * 0.62, q - 20, wh * 0.46); }   // balconies
      if (style !== 0) { const sg = x.createLinearGradient(0, wy + wh, 0, Y + q); sg.addColorStop(0, 'rgba(40,36,30,0.16)'); sg.addColorStop(1, 'rgba(40,36,30,0)'); x.fillStyle = sg; x.fillRect(X, wy + wh, q, q - (wy - Y) - wh); }   // rain streaks under the sills
    }
    return [finish(a), finish(e)];
  }
  function shopCanvas() {   // 32 m x 4.4 m of street level: glass fronts, awnings, signs
    const a = mkCanvas(2048, 282), e = mkCanvas(2048, 282), x = a.getContext('2d'), y = e.getContext('2d'); x.fillStyle = '#26282c'; x.fillRect(0, 0, 2048, 282); y.fillStyle = '#000'; y.fillRect(0, 0, 2048, 282);
    const names = ['CAFE', 'HOTEL', 'BAR', 'NOODLES', 'GALLERY', 'RECORDS', 'BAKERY', 'PHARMACY'], cols = ['#ff5a3c', '#ffd23f', '#38c6ff', '#ff4fa3', '#7dff9a', '#ffffff', '#ffb067', '#5cf2d6'];
    for (let k = 0; k < 8; k++) { const X = k * 256, open = R() < 0.72, col = cols[k];
      const g = y.createLinearGradient(0, 80, 0, 270); g.addColorStop(0, open ? 'rgba(255,214,150,0.95)' : 'rgba(120,130,150,0.12)'); g.addColorStop(1, open ? 'rgba(255,190,120,0.35)' : 'rgba(80,90,110,0.05)');
      x.fillStyle = '#39424c'; x.fillRect(X + 12, 84, 232, 186); y.fillStyle = g; y.fillRect(X + 12, 84, 232, 186); x.fillStyle = y.fillStyle = '#111'; for (const o of [88, 164]) { x.fillRect(X + o, 84, 5, 186); y.fillRect(X + o, 84, 5, 186); }
      y.fillStyle = 'rgba(0,0,0,0.55)'; for (let n = 0; n < 5; n++) { const px = X + ri(24, 220), h = ri(40, 96); y.fillRect(px, 270 - h, ri(8, 22), h); }   // people and furniture in silhouette
      x.fillStyle = '#17181c'; x.fillRect(X + 6, 22, 244, 52); [x, y].forEach((t) => { t.fillStyle = col; t.font = '800 42px "Fira Sans Extra Condensed", sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillText(names[k], X + 128, 50); }); }
    const f = [finish(a), finish(e)]; f.forEach((t) => { t.wrapT = T.ClampToEdgeWrapping; }); return f;
  }
  const LAMPLIT = CIR.look.night || (E.city && E.city.lit > 0.35), before = PATCHES.slice();   // paddies chosen earlier keep their ground
  const blocks = [];   // oriented footprints [x, z, hw, hd, cos, sin] for overlap tests
  const hitOBB = (a, b) => { const ax = [[a[4], -a[5]], [a[5], a[4]], [b[4], -b[5]], [b[5], b[4]]], dx = b[0] - a[0], dz = b[1] - a[1]; return ax.every(([ux, uz]) => { const pr = (o) => o[2] * Math.abs(o[4] * ux - o[5] * uz) + o[3] * Math.abs(o[5] * ux + o[4] * uz); return Math.abs(dx * ux + dz * uz) < pr(a) + pr(b); }); };
  function city() {
    const C = E.city, lit = C.lit == null ? 0.5 : C.lit, night = lit > 0.35, styles = [0, 1, 2, 3].map(() => geo()), roofs = geo(), shops = geo(), red = [], screens = [];
    const seaBlock = (x, z) => inSea(x, z, -14);
    const fits = (x, z, w, d, hdg, m) => {
      const ca = Math.cos(hdg), sa = Math.sin(hdg), o = [x, z, w / 2 + 2, d / 2 + 2, ca, sa];
      for (const [lx, lz] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [0, 0]]) { const px = x + (lx * w / 2) * ca + (lz * d / 2) * sa, pz = z - (lx * w / 2) * sa + (lz * d / 2) * ca; if (!clearOf(px, pz, m) || seaBlock(px, pz)) return null; }
      if (before.some((p) => Math.abs(p.x - x) < p.hw + w * 0.7 && Math.abs(p.z - z) < p.hh + d * 0.7)) return null;
      return blocks.some((b) => Math.abs(b[0] - x) < 90 && Math.abs(b[1] - z) < 90 && hitOBB(b, o)) ? null : o;
    };
    const tints = [[[0.85, 0.95, 1.05], [0.7, 0.8, 0.85], [0.95, 0.9, 0.8]], C.town ? [[1.15, 1.05, 0.9], [1.15, 0.9, 0.68], [1.12, 0.78, 0.6], [1.18, 1.12, 1.02]] : [[1, 0.96, 0.88], [0.94, 0.8, 0.66], [0.82, 0.86, 0.9]], [[1, 0.95, 0.9], [0.9, 0.7, 0.6], [0.75, 0.75, 0.78]], [[1, 1, 1], [0.78, 0.82, 0.88], [0.9, 0.86, 0.8]]];
    function tower(x, z, w, d, h, hdg, front) {
      const st = C.town ? 1 : h > 46 ? (R() < 0.62 ? 0 : 3) : Math.floor(ri(1, 4)), col = pick(tints[st]); let y = 1e9; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) y = Math.min(y, ground(x + a * w / 2, z + b * d / 2));
      const uo = Math.floor(R() * 8) / 8, vo = Math.floor(R() * 8) / 8, base = y - 2, shop = front ? 4.4 : 0, g = styles[st];
      if (shop) { const yt = ground(x, z) + shop; box(shops, null, x, z, yt - 4.4, yt, w + 0.3, d + 0.3, hdg, [1, 1, 1], BAY, 4.4, uo, 0); box(g, null, x, z, base, yt - 4.3, w, d, hdg, [0.3, 0.3, 0.3], BAY, FLR, uo, vo); }
      const y0 = shop ? ground(x, z) + shop : base, top = ground(x, z) + h;
      if (h > 60) {   // podium, shaft, crown
        const p = y0 + ri(10, 18); box(g, roofs, x, z, y0, p, w, d, hdg, col, BAY, FLR, uo, vo); const k = ri(0.68, 0.84), t1 = lerp(p, top, ri(0.72, 0.9)); box(g, roofs, x, z, p, t1, w * k, d * k, hdg, col, BAY, FLR, uo + 0.25, vo); box(g, roofs, x, z, t1, top, w * k * 0.72, d * k * 0.72, hdg, col, BAY, FLR, uo + 0.5, vo);
        if (R() < 0.5) box(roofs, null, x, z, top, top + ri(10, 26), 0.7, 0.7, hdg, [0.5, 0.5, 0.52], 8, 8, 0, 0); red.push([x, top + 1.2, z]);
      } else if (C.town) {   // a low hipped terracotta roof over the eaves
        box(g, null, x, z, y0, top, w, d, hdg, col, BAY, FLR, uo, vo); const ca = Math.cos(hdg), sa = Math.sin(hdg), q = (lx, y, lz) => [x + lx * ca + lz * sa, y, z - lx * sa + lz * ca], a = w / 2 + 0.6, b = d / 2 + 0.6, rh = d * 0.26, rl = Math.max(0.5, a - b), v = ri(0.8, 1.15), tc = [0.36 * v, 0.12 * v, 0.055 * v], u = [0, 0, 1, 1];
        quad(roofs, q(-a, top, b), q(a, top, b), q(rl, top + rh, 0), q(-rl, top + rh, 0), u, tc); quad(roofs, q(a, top, -b), q(-a, top, -b), q(-rl, top + rh, 0), q(rl, top + rh, 0), u, tc); quad(roofs, q(a, top, b), q(a, top, -b), q(rl, top + rh, 0), q(rl, top + rh, 0), u, tc); quad(roofs, q(-a, top, -b), q(-a, top, b), q(-rl, top + rh, 0), q(-rl, top + rh, 0), u, tc);
      } else {
        box(g, roofs, x, z, y0, top, w, d, hdg, col, BAY, FLR, uo, vo); const ca = Math.cos(hdg), sa = Math.sin(hdg);
        box(roofs, null, x, z, top, top + 0.9, w + 0.3, d + 0.3, hdg, [0.42, 0.42, 0.42], 8, 8, 0, 0);
        for (let k = 0; k < 2 + R() * 3; k++) { const lx = ri(-0.32, 0.32) * w, lz = ri(-0.32, 0.32) * d; box(roofs, roofs, x + lx * ca + lz * sa, z - lx * sa + lz * ca, top, top + ri(1.4, 3.2), ri(2, 5), ri(2, 4), hdg, [0.5, 0.5, 0.5], 8, 8, 0, 0); }
      }
    }
    const add = (x, z, w, d, h, hdg, m, front) => { const o = fits(x, z, w, d, hdg, m); if (!o) return false; blocks.push(o); PATCHES.push({ x, z, hw: Math.hypot(w, d) / 2 + 2, hh: Math.hypot(w, d) / 2 + 2 }); tower(x, z, w, d, h, hdg, front); return true; };
    // the street wall: buildings shoulder to shoulder behind the fence, facing the track
    for (const sd of [-1, 1]) for (let i = 0; i < NS;) {
      if ((C.street != null && R() > C.street) || inTunnel(i) || inTunnel(i + 12)) { i += 10; continue; }
      const t = TR[i], w = ri(17, 32), d = ri(14, 22), bar = sd > 0 ? BARR[i] : BARL[i], l = bar + 8.5 + d / 2, hdg = Math.atan2(-t.tz, t.tx), x = t.x + t.rx * sd * l, z = t.z + t.rz * sd * l, h = C.town ? ri(10, 26) : R() < 0.16 ? ri(48, 84) : ri(14, 38);
      const ok = add(x, z, w, d, h, hdg, 7, true); if (ok && night && R() < (C.screens || 0) && screens.length < 14) screens.push([x - t.rx * sd * (d / 2 + 0.35), ground(x, z) + ri(9, 13), z - t.rz * sd * (d / 2 + 0.35), hdg + (sd > 0 ? PI : 0), Math.min(w - 3, 18)]);
      i += ok ? Math.round((w + 3) / ST) : 5;
    }
    // the blocks behind: a loose grid, taller away from the track
    const want = LITE ? Math.round((C.count || 260) * 0.45) : C.count || 260;
    for (let n = 0, tries = 0; n < want && tries < want * 14; tries++) { const x = ri(ER.x0 + 30, ER.x1 - 30), z = ri(ER.z0 + 30, ER.z1 - 30), low = C.town, w = low ? ri(12, 22) : ri(20, 38), d = low ? ri(10, 16) : ri(18, 34), dn = near(x, z).d; if (low && Math.hypot(low[0] - x, (low[1] - z) * 1.3) > low[2] * (0.25 + 0.75 * R())) continue; if (low) { if (add(x, z, w, d, ri(8, 24), Math.atan2(z - low[1], x - low[0]) + PI / 2 + ri(-0.12, 0.12), 12, false)) n++; continue; } if (add(x, z, w, d, dn > 70 ? (R() < 0.35 ? ri(60, 150) : ri(24, 60)) : ri(16, 44), Math.round(R() * 4) * PI / 2, 14, dn < 70)) n++; }
    // the skyline beyond
    const far = C.town ? 0 : LITE ? 90 : 220; for (let k = 0; k < far; k++) { const a = R() * PI * 2, r = ri(880, 1750), x = 120 + Math.cos(a) * r, z = 190 + Math.sin(a) * r; if (x > ER.x0 - 30 && x < ER.x1 + 30 && z > ER.z0 - 30 && z < ER.z1 + 30) continue; if (seaBlock(x, z)) continue; const h = ri(50, 130) + 170 * Math.pow(R(), 3), w = ri(28, 58), st = R() < 0.6 ? 0 : 3; box(styles[st], roofs, x, z, -6, h, w, ri(26, 50), R() * PI, pick(tints[st]), BAY, FLR, Math.floor(R() * 8) / 8, Math.floor(R() * 8) / 8); if (h > 150) red.push([x, h + 2, z]); }
    styles.forEach((g, st) => { const [map, em] = facade(st, lit); put(g, new T.MeshStandardMaterial({ map, vertexColors: true, roughness: st === 0 ? 0.22 : st === 3 ? 0.4 : 0.82, metalness: st === 0 ? 0.45 : 0.05, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: night ? 1.5 : 0.7, envMapIntensity: 1 }), { cast: true, recv: true }); });
    { const [map, em] = shopCanvas(); put(shops, new T.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.4, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: night ? 1.9 : 0.8 }), { recv: true }); }
    put(roofs, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { recv: true });
    if (red.length) { const m = new T.InstancedMesh(new T.SphereGeometry(0.9, 8, 6), new T.MeshBasicMaterial({ color: new T.Color(4.5, 0.25, 0.15) }), red.length); red.forEach((p, k) => m.setMatrixAt(k, M.makeTranslation(p[0], p[1], p[2]))); m.frustumCulled = false; scene.add(m); }
    info.buildings = blocks.length; api.screens = screens;
  }
  // street lamps: poles behind the fence with an arm over the run-off, and the pool of light each one throws on the road
  function lamps() {
    const list = [], step = Math.max(12, Math.round((E.lamps || 32) / ST)); let sd = 1;
    for (let i = 4; i < NS - 4; i += step) { sd = -sd; const s = sd > 0 && (i <= PIT.X1 + 4 || i >= NS - 6) ? -1 : sd; if (inTunnel(i)) continue; const t = TR[i], l = (s > 0 ? BARR[i] : BARL[i]) + 0.9; list.push([t.x + t.rx * s * l, t.z + t.rz * s * l, Math.atan2(-t.tz, t.tx) + (s > 0 ? PI : 0), i, s]); }
    const n = list.length, g = geo(), col = [1, 1, 1]; box(g, g, 0, 0, 0, 9.4, 0.2, 0.2, 0, col, 1, 1, 0, 0, col); box(g, g, 0, 2.3, 9.2, 9.4, 0.14, 4.6, 0, col, 1, 1, 0, 0, col);
    const head = new T.BoxGeometry(0.55, 0.12, 1.9).translate(0, 9.16, 4.2), mP = new T.InstancedMesh(build(g), new T.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.45, metalness: 0.7 }), n), mH = new T.InstancedMesh(head, new T.MeshBasicMaterial({ color: LAMPLIT ? new T.Color(6.5, 6.1, 5.2) : new T.Color(0.7, 0.7, 0.68) }), n);
    const cv = mkCanvas(128, 128), x = cv.getContext('2d'), gr = x.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.42)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const pool = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2), new T.MeshBasicMaterial({ map: finish(cv), color: CIR.look.night ? new T.Color(0.26, 0.24, 0.2) : LAMPLIT ? new T.Color(0.13, 0.11, 0.08) : new T.Color(0, 0, 0), transparent: true, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n);
    list.forEach(([px, pz, h, i, s], k) => {
      Q.setFromAxisAngle(UP, h); P.set(px, ground(px, pz) - 0.1, pz); M.compose(P, Q, S1); mP.setMatrixAt(k, M); mH.setMatrixAt(k, M);
      const t = TR[i], a = TR[(i - 4 + NS) % NS], b = TR[(i + 4) % NS], o = s * ((s > 0 ? BARR[i] : BARL[i]) - 6.5), pitch = Math.atan2(b.h - a.h, 8 * ST); Q.setFromEuler(new T.Euler(0, Math.atan2(-t.tz, t.tx), pitch, 'YXZ')); P.set(t.x + t.rx * o, t.h + 0.03, t.z + t.rz * o); SV.set(30, 1, 22); M.compose(P, Q, SV); pool.setMatrixAt(k, M);
    });
    [mP, mH, pool].forEach((m) => { m.frustumCulled = false; scene.add(m); }); pool.renderOrder = 2; info.lamps = n;
  }

  // ---------------------------------------------------------------- SEA
  const SEA = E.sea || null;
  const seaD = c.seaD;   // metres past the shoreline (> 0 = at sea), shared with ground()
  const inSea = (x, z, m = 0) => seaD(x, z) > m;
  function sea() {
    const y = SEA.y, W = 8, nx = Math.round((ER.x1 - ER.x0) / W), nz = Math.round((ER.z1 - ER.z0) / W), pos = [], col = [], idx = [], map = new Map();
    const vert = (i, j) => { const k = i * 4096 + j; let v = map.get(k); if (v == null) { const x = ER.x0 + i * W, z = ER.z0 + j * W, dep = clamp((y - ground(x, z)) / 9), foam = 1 - clamp((y - ground(x, z)) / 0.7); v = pos.length / 3; map.set(k, v); pos.push(x, y, z); const f = clamp(foam) * 0.6; col.push(lerp(lerp(0.13, 0.012, dep), 0.8, f), lerp(lerp(0.42, 0.075, dep), 0.86, f), lerp(lerp(0.42, 0.15, dep), 0.88, f)); } return v; };
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = ER.x0 + (i + 0.5) * W, z = ER.z0 + (j + 0.5) * W; if (seaD(x, z) < -26) continue; const a = vert(i, j), b = vert(i, j + 1), c2 = vert(i + 1, j), d = vert(i + 1, j + 1); idx.push(a, b, c2, b, d, c2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const mk = (o) => waterMat(new T.MeshStandardMaterial(Object.assign({ roughness: 0.09, metalness: 0, envMapIntensity: 1.15 }, o)));
    const a = new T.Mesh(g, mk({ vertexColors: true })); a.frustumCulled = false; a.receiveShadow = true; scene.add(a);
    // open water beyond the landscape patch: a frame of big quads round it, only where the sea runs on
    const F = geo(), B = 4200, cl = [0.012, 0.075, 0.15], strip = (x0, z0, x1, z1) => { if (x1 > x0 && z1 > z0) quad(F, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 0, 1, 1], cl); };
    if (SEA.z != null) { strip(-B, -B, B, ER.z0); strip(-B, ER.z0, ER.x0, SEA.z + 16); strip(ER.x1, ER.z0, B, SEA.z + 16); }
    if (SEA.x != null) { strip(ER.x1, SEA.z != null ? SEA.z + 16 : -B, B, B); strip(SEA.x - 16, ER.z1, ER.x1, B); }
    put(F, mk({ vertexColors: true }));
    yachts(); info.sea = true;
  }
  function yachts() {
    const n = SEA.boats == null ? 46 : SEA.boats; if (!n) return;
    const hull = geo(), w = [1, 1, 1], dk = [0.12, 0.14, 0.18], wood = [0.55, 0.36, 0.2];
    // a motor yacht, bow toward +x: flared hull, deck, two cabin levels with dark glazing, a mast
    const L = [[-9, 2.3], [-3, 2.6], [4, 2.3], [8, 1.2], [10.5, 0.05]];
    for (let k = 0; k < L.length - 1; k++) for (const s of [-1, 1]) { const [x0, b0] = L[k], [x1, b1] = L[k + 1], u = [0, 0, 1, 1], A = [x0, -0.6, s * b0 * 0.7], B = [x1, -0.6, s * b1 * 0.6], C = [x1, 1.7 + k * 0.14, s * b1], D = [x0, 1.56 + k * 0.14, s * b0]; if (s > 0) quad(hull, A, B, C, D, u, w); else quad(hull, B, A, D, C, u, w); }
    quad(hull, [-9, -0.6, -1.6], [-9, -0.6, 1.6], [-9, 1.6, 2.3], [-9, 1.6, -2.3], [0, 0, 1, 1], w);
    for (let k = 0; k < L.length - 1; k++) quad(hull, [L[k][0], 1.55 + k * 0.14, L[k][1]], [L[k + 1][0], 1.69 + k * 0.14, L[k + 1][1]], [L[k + 1][0], 1.69 + k * 0.14, -L[k + 1][1]], [L[k][0], 1.55 + k * 0.14, -L[k][1]], [0, 0, 1, 1], wood);
    box(hull, hull, -1.5, 0, 1.6, 2.1, 9.5, 3.7, 0, w, 1, 1, 0, 0, w); box(hull, hull, -1.5, 0, 2.1, 3.0, 9.0, 3.5, 0, dk, 1, 1, 0, 0, w); box(hull, hull, -1.6, 0, 3.0, 3.35, 9.8, 3.8, 0, w, 1, 1, 0, 0, w); box(hull, hull, -2.2, 0, 3.35, 4.3, 5, 2.7, 0, dk, 1, 1, 0, 0, w); box(hull, hull, -2.4, 0, 4.3, 4.55, 6, 3.0, 0, w, 1, 1, 0, 0, w); box(hull, hull, -3.6, 0, 4.5, 7.2, 0.14, 0.14, 0, [0.8, 0.8, 0.82], 1, 1, 0, 0, w);
    const m = new T.InstancedMesh(build(hull), new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.15, side: T.DoubleSide }), n); m.castShadow = false; m.frustumCulled = false; m.userData.dyn = true; const boats = [];
    for (let k = 0, tries = 0; k < n && tries < 4000; tries++) {
      const moored = k < n * 0.7; let x, z; if (SEA.z != null && (SEA.x == null || R() < 0.6)) { x = ri(-320, 560); z = SEA.z - (moored ? ri(24, 78) : ri(120, 700)); } else { z = ri(-60, 620); x = SEA.x + (moored ? ri(24, 78) : ri(120, 700)); }
      const sd = seaD(x, z); if (sd < 18 || boats.some((b) => Math.hypot(b.x - x, b.z - z) < 17)) continue; boats.push({ x, z, s: moored ? ri(0.7, 1.5) : ri(0.9, 2.2), h: moored ? (SEA.x != null && x > SEA.x ? 0 : -PI / 2) + ri(-0.1, 0.1) + (R() < 0.5 ? PI : 0) : ri(0, 6.28), ph: ri(0, 6.28) }); k++;
    }
    m.count = boats.length; scene.add(m); info.boats = boats.length;
    ticks.push((t) => { boats.forEach((b, k) => { Q.setFromEuler(new T.Euler(Math.sin(t * 0.9 + b.ph) * 0.02, b.h, Math.sin(t * 0.7 + b.ph * 2) * 0.012)); P.set(b.x, SEA.y + 0.1 + Math.sin(t * 0.8 + b.ph) * 0.12, b.z); SV.set(b.s, b.s, b.s); m.setMatrixAt(k, M.compose(P, Q, SV)); }); m.instanceMatrix.needsUpdate = true; }); ticks[ticks.length - 1](0);
    if (SEA.lighthouse !== false) {   // breakwater of boulders with a lighthouse at its head
      const bx = SEA.z != null ? 330 : SEA.x + 20, bz = SEA.z != null ? SEA.z - 20 : 300, dx = SEA.z != null ? -0.45 : 0.9, dz = SEA.z != null ? -0.89 : -0.44, N = 150, rk = new T.InstancedMesh(new T.DodecahedronGeometry(1, 0), new T.MeshStandardMaterial({ color: 0x8b857a, roughness: 0.95, flatShading: true }), N);
      for (let k = 0; k < N; k++) { const f = k / N * 150, o = ri(-5, 5); Q.setFromEuler(new T.Euler(ri(0, 3), ri(0, 3), 0)); P.set(bx + dx * f - dz * o, SEA.y + 0.7 - Math.abs(o) * 0.28 + ri(-0.4, 0.4), bz + dz * f + dx * o); SV.set(ri(1.6, 3), ri(1.2, 2.2), ri(1.6, 3)); rk.setMatrixAt(k, M.compose(P, Q, SV)); } rk.frustumCulled = false; scene.add(rk);
      const lx = bx + dx * 152, lz = bz + dz * 152, wm = new T.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 }), rm = new T.MeshStandardMaterial({ color: 0xc02a1c, roughness: 0.5 });
      [[2.5, 3, 5, 0, wm], [2.2, 2.5, 5, 5, rm], [1.9, 2.2, 5, 10, wm], [2.5, 2.5, 0.5, 15, rm], [1.3, 1.3, 2.4, 15.5, new T.MeshBasicMaterial({ color: new T.Color(3.4, 3, 2) })], [0.1, 1.8, 1.7, 17.9, rm]].forEach(([a, b, h, y, mt]) => { const q = new T.Mesh(new T.CylinderGeometry(a, b, h, 20), mt); q.position.set(lx, SEA.y + 1.6 + y + h / 2, lz); scene.add(q); });
    }
  }

  // ---------------------------------------------------------------- LAKES (ground() already sinks the bed: see LAKES in game.js)
  function lakes() {
    (c.LAKES || []).forEach((l) => {
      const g = new T.CircleGeometry(1, 64); g.rotateX(-PI / 2); g.scale(l.rx * 1.06, 1, l.rz * 1.06); let mat;
      if (l.kind === 'ice') { const cv = mkCanvas(1024, 1024), x = cv.getContext('2d'); x.fillStyle = '#a9c3d4'; x.fillRect(0, 0, 1024, 1024);
        for (let k = 0; k < 70; k++) { const a = ri(0, 1024), b = ri(0, 1024), r = ri(60, 260), gr = x.createRadialGradient(a, b, 0, a, b, r), wh = R() < 0.6; gr.addColorStop(0, wh ? 'rgba(238,245,250,0.5)' : 'rgba(60,98,124,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 1024, 1024); }
        x.strokeStyle = 'rgba(245,250,255,0.55)'; for (let k = 0; k < 60; k++) { let a = ri(0, 1024), b = ri(0, 1024), an = ri(0, 6.28); x.lineWidth = ri(0.6, 2.4); x.beginPath(); x.moveTo(a, b); for (let q = 0; q < 14; q++) { an += ri(-0.5, 0.5); a += Math.cos(an) * 26; b += Math.sin(an) * 26; x.lineTo(a, b); } x.stroke(); }
        mat = new T.MeshPhysicalMaterial({ map: finish(cv), roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 1.2 }); }
      else mat = waterMat(new T.MeshStandardMaterial({ color: 0x123c44, roughness: 0.06, envMapIntensity: 1.15 }));
      const m = new T.Mesh(g, mat); m.position.set(l.x, l.y, l.z); m.receiveShadow = true; scene.add(m);
    }); info.lakes = (c.LAKES || []).length;
  }

  // ---------------------------------------------------------------- DESERT: mesas, spires, saguaros
  const n1 = (a, k) => { const h = (i) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); }, i = Math.floor(a), f = a - i, u = f * f * (3 - 2 * f); return lerp(h(i), h(i + 1), u); };
  const STRATA = [[0.36, 0.125, 0.06], [0.44, 0.17, 0.08], [0.29, 0.095, 0.05], [0.5, 0.24, 0.125], [0.38, 0.135, 0.07], [0.55, 0.32, 0.19], [0.32, 0.105, 0.055]];
  function mesa(g, x, z, r, h, spire) {
    const A = LITE ? 30 : 54, L = 20, k = ri(0, 900), y = Math.min(ground(x, z), ground(x + r * 0.7, z), ground(x - r * 0.7, z), ground(x, z + r * 0.7), ground(x, z - r * 0.7)) - 2, base = g.n, talus = spire ? 0.22 : 0.4;
    for (let j = 0; j <= L; j++) { const f = j / L, hh = f * h;
      for (let i = 0; i <= A; i++) { const a = (i % A) / A * PI * 2, lobes = 0.78 + 0.36 * n1((i % A) / A * 9, k) * 1 + 0.16 * n1((i % A) / A * 23, k + 3), q = i % A === 0 ? 0.78 + 0.36 * n1(0, k) + 0.16 * n1(0, k + 3) : lobes, wrap = clamp(Math.min(i, A - i) / 4), lob = lerp(0.78 + 0.36 * n1(0, k) + 0.16 * n1(0, k + 3), q, wrap);
        const prof = f < talus ? lerp(1.55, spire ? 0.62 : 0.94, Math.pow(f / talus, 0.72)) : (spire ? lerp(0.62, 0.4, (f - talus) / (1 - talus)) : lerp(0.94, 0.8, (f - talus) / (1 - talus))) + (Math.floor(hh / 7) % 2 ? 0.03 : 0) + 0.05 * n1(i * 0.9, k + j * 0.3), rr = r * prof * lerp(1, lob, clamp(f / talus + 0.2)), top = j === L ? 0.96 : 1;
        g.p.push(x + Math.cos(a) * rr * top, y + hh + (j === L ? 0 : 1.4 * (n1(i * 1.7, k + j) - 0.5)), z + Math.sin(a) * rr * top); g.u.push(i / 6, hh / 12);
        const b = STRATA[Math.floor(hh / 5.5 + n1(i * 0.12, 5) * 1.2) % STRATA.length], s = f < talus ? 0.75 : 1, v = 0.86 + 0.26 * n1(i * 2.1 + j * 3.3, k); g.c.push(lerp(0.5, b[0], s) * v, lerp(0.22, b[1], s) * v, lerp(0.12, b[2], s) * v); } }
    for (let j = 0; j < L; j++) for (let i = 0; i < A; i++) { const a = base + j * (A + 1) + i, b = a + A + 1; g.i.push(a, b, a + 1, a + 1, b, b + 1); }
    g.n += (L + 1) * (A + 1); g.p.push(x, y + h + 1, z); g.u.push(0, 0); g.c.push(0.46, 0.21, 0.11); const ct = g.n++; for (let i = 0; i < A; i++) { const a = base + L * (A + 1) + i; g.i.push(a, ct, a + 1); }
  }
  function mesas() {
    const g = geo(), list = [];
    for (let tries = 0; list.length < E.mesas && tries < 6000; tries++) {
      const k = list.length, spire = k % 4 === 3, inner = k < E.mesas * 0.4, r = spire ? ri(12, 22) : inner ? ri(26, 60) : ri(70, 190), h = spire ? ri(38, 84) : inner ? ri(26, 62) : ri(70, 190), a = R() * PI * 2, d = inner ? ri(0, 620) : ri(820, 1900), x = 110 + Math.cos(a) * d, z = 230 + Math.sin(a) * d * (inner ? 0.8 : 1);
      const reach = r * 1.6; if (list.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2] * 1.4 + reach)) continue; let ok = true; for (let q = 0; q < 16 && ok; q++) for (const f of [0, 0.5, 1]) if (near(x + Math.cos(q * PI / 8) * reach * f, z + Math.sin(q * PI / 8) * reach * f).d < 46) ok = false; if (!ok || !clearOf(x, z, 40)) continue;
      if (Math.hypot(x, z - 1700) < 1000 + reach) continue;   // leaves the open field clear
      list.push([x, z, r]); mesa(g, x, z, r, h, spire); if (inner) PATCHES.push({ x, z, hw: reach, hh: reach });
    }
    const cv = mkCanvas(512, 512), q = cv.getContext('2d'); q.fillStyle = '#d8d8d8'; q.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 60; k++) { const y = R() * 512; q.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '60,50,44'},${ri(0.06, 0.22)})`; q.fillRect(0, y, 512, ri(2, 16)); }   // bedding planes
    for (let k = 0; k < 90; k++) { const X = R() * 512, y = R() * 512, h = ri(40, 260); q.strokeStyle = `rgba(40,30,26,${ri(0.12, 0.42)})`; q.lineWidth = ri(1, 4); for (const o of [0, -512]) { q.beginPath(); q.moveTo(X, y + o); q.bezierCurveTo(X + ri(-10, 10), y + o + h * 0.3, X + ri(-10, 10), y + o + h * 0.6, X + ri(-8, 8), y + o + h); q.stroke(); } }   // cracks
    for (let k = 0; k < 9000; k++) { q.fillStyle = `rgba(${R() < 0.5 ? '255,250,240' : '40,30,24'},${R() * 0.2})`; q.fillRect(R() * 512, R() * 512, 1 + R() * 3, 1 + R() * 3); }
    const m = new T.MeshStandardMaterial({ map: finish(cv), normalMap: c.normalFromCanvas(cv, 3), vertexColors: true, roughness: 0.96, metalness: 0 }); macroVar(m, 0.05, 0.82, 1.16, 0, 0.3, 0.12); put(g, m, { cast: true, recv: true }); info.mesas = list.length;
  }
  function cacti() {
    const g = geo(), col = [0.2, 0.3, 0.13], tube = (pts, r) => { const N = 9; let pr = null; pts.forEach((p, j) => { const q = pts[Math.min(j + 1, pts.length - 1)], o = pts[Math.max(j - 1, 0)], tx = q[0] - o[0], ty = q[1] - o[1], l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l, rr = r * (j === pts.length - 1 ? 0.35 : j === pts.length - 2 ? 0.85 : 1), b = g.n; for (let k = 0; k <= N; k++) { const a = k / N * PI * 2, e = rr * (k % 2 ? 1.12 : 0.9), v = k % 2 ? 1.15 : 0.7; g.p.push(p[0] + nx * Math.cos(a) * e, p[1] + ny * Math.cos(a) * e, Math.sin(a) * e); g.u.push(0, 0); g.c.push(col[0] * v, col[1] * v, col[2] * v); } g.n += N + 1; if (pr != null) for (let k = 0; k < N; k++) g.i.push(pr + k, pr + k + 1, b + k, pr + k + 1, b + k + 1, b + k); pr = b; }); };
    tube([[0, -0.3], [0, 2], [0, 4.2], [0, 5.1], [0, 5.35]], 0.3); tube([[0, 2.1], [0.75, 2.2], [1.0, 2.6], [1.02, 3.6], [1.02, 4.2], [1.02, 4.4]], 0.2); tube([[0, 2.9], [-0.65, 3.0], [-0.9, 3.3], [-0.92, 4.0], [-0.92, 4.5], [-0.92, 4.65]], 0.18);
    const n = LITE ? E.cacti >> 1 : E.cacti, m = new T.InstancedMesh(build(g), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide }), n); let k = 0;
    for (let tries = 0; k < n && tries < 5000; tries++) { const i = Math.floor(R() * NS), sd = R() < 0.5 ? -1 : 1, t = TR[i], l = (sd > 0 ? BARR[i] : BARL[i]) + 5 + Math.pow(R(), 1.8) * 120, x = t.x + t.rx * sd * l, z = t.z + t.rz * sd * l; if (!clearOf(x, z, 4) || PATCHES.some((p) => Math.abs(x - p.x) < p.hw && Math.abs(z - p.z) < p.hh)) continue; const s = ri(0.6, 1.35); Q.setFromAxisAngle(UP, ri(0, 6.28)); P.set(x, ground(x, z) - 0.15, z); SV.set(s, s * ri(0.85, 1.2), s); m.setMatrixAt(k++, M.compose(P, Q, SV)); }
    m.count = k; m.castShadow = true; m.frustumCulled = false; scene.add(m); info.cacti = k;
  }

  // ---------------------------------------------------------------- TUNNEL / GALLERY
  const TUN = (E.tunnel || []).map(([a, b, open]) => ({ a: Math.round(a * NS), b: Math.round(b * NS), open: open || 0 }));
  const inTunnel = (i) => TUN.some((t) => i >= t.a - 2 && i <= t.b + 2);
  function tunnels() {
    const H = 6.3, cap = geo(), lights = geo(), shade = geo(), glow = geo(), conc = [0.62, 0.61, 0.58], dark = [0.3, 0.3, 0.3];
    TUN.forEach((U) => {
      const at = (i, l, y) => { const t = TR[(i + NS) % NS]; return [t.x + t.rx * l, t.h + y, t.z + t.rz * l]; }, wall = (i, sd) => sd * ((sd > 0 ? BARR[(i + NS) % NS] : BARL[(i + NS) % NS]) + 0.2);
      for (let i = U.a; i < U.b; i++) { const j = i + 1, s0 = i * ST / 6, s1 = j * ST / 6, L0 = wall(i, -1), L1 = wall(j, -1), R0 = wall(i, 1), R1 = wall(j, 1);
        quad(cap, at(i, L0, H), at(j, L1, H), at(j, R1, H), at(i, R0, H), [s0, 0, s1, 4], dark);                                     // ceiling (seen from below)
        quad(cap, at(i, R0 + 1.2, H + 1.3), at(j, R1 + 1.2, H + 1.3), at(j, L1 - 1.2, H + 1.3), at(i, L0 - 1.2, H + 1.3), [s0, 0, s1, 4], conc);   // roof
        for (const sd of [-1, 1]) { const a0 = wall(i, sd), a1 = wall(j, sd), o = sd * 1.2;
          const f = (p, q, r, s, u) => (sd > 0 ? quad(cap, p, q, r, s, u, conc) : quad(cap, q, p, s, r, u, conc));
          f(at(j, a1 + o, H - 0.2), at(i, a0 + o, H - 0.2), at(i, a0 + o, H + 2), at(j, a1 + o, H + 2), [s1, 0, s0, 0.4]);              // parapet
          if (U.open === sd) { if (i % 4 === 0) { const t = TR[(i + NS) % NS], q = at(i, a0 + sd * 0.55, 0); box(cap, null, q[0], q[2], t.h - 1.5, t.h + H + 0.1, 0.8, 0.8, Math.atan2(-t.tz, t.tx), conc, 6, 6, 0, 0); } }
          else { f(at(i, a0, -0.5), at(j, a1, -0.5), at(j, a1, H), at(i, a0, H), [s0, 0, s1, 1]); f(at(j, a1 + o, -2), at(i, a0 + o, -2), at(i, a0 + o, H), at(j, a1 + o, H), [s1, 0, s0, 1]); } }
        if (i % 4 < 2) for (const l of [-5.2, 5.2]) quad(lights, at(i, l - 0.22, H - 0.06), at(j, l - 0.22, H - 0.06), at(j, l + 0.22, H - 0.06), at(i, l + 0.22, H - 0.06), [0, 0, 1, 1], [1, 1, 1]);
        for (const l of [-5.2, 5.2]) quad(glow, at(i, l - 5, 0.045), at(i, l + 5, 0.045), at(j, l + 5, 0.045), at(j, l - 5, 0.045), [0, i % 4 / 4, 1, (i % 4 + 1) / 4], [1, 1, 1]);
        const e = clamp(Math.min(i - U.a, U.b - i) / 12), e1 = clamp(Math.min(j - U.a, U.b - j) / 12); quad(shade, at(i, L0, 0.035), at(j, L1, 0.035), at(j, R1, 0.035), at(i, R0, 0.035), [e, 0, e1, 1], [0, 0, 0]);
      }
      for (const i of [U.a, U.b]) { const fw = i === U.a ? 1 : -1, L0 = wall(i, -1) - 1.2, R0 = wall(i, 1) + 1.2; const p = [at(i, L0, H), at(i, R0, H), at(i, R0, H + 2.4), at(i, L0, H + 2.4)]; if (fw > 0) quad(cap, p[0], p[1], p[2], p[3], [0, 0, 5, 0.4], conc); else quad(cap, p[1], p[0], p[3], p[2], [0, 0, 5, 0.4], conc); }
    });
    const cc = mkCanvas(512, 512), cx = cc.getContext('2d'); cx.fillStyle = '#b9b6ae'; cx.fillRect(0, 0, 512, 512); for (let k = 0; k < 5000; k++) { cx.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '40,38,34'},${R() * 0.09})`; cx.fillRect(R() * 512, R() * 512, 1 + R() * 5, 1 + R() * 5); }
    for (let k = 0; k < 26; k++) { const X = R() * 512, w = 4 + R() * 20, g = cx.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(50,46,40,0.28)'); g.addColorStop(1, 'rgba(50,46,40,0)'); cx.fillStyle = g; cx.fillRect(X, 0, w, 512); } cx.fillStyle = 'rgba(30,28,24,0.5)'; cx.fillRect(0, 0, 3, 512); cx.fillRect(0, 254, 512, 3);
    const cm = new T.MeshStandardMaterial({ map: finish(cc), vertexColors: true, roughness: 0.9, side: T.DoubleSide }); put(cap, cm, { cast: true, recv: true });
    put(lights, new T.MeshBasicMaterial({ color: new T.Color(5.4, 4.7, 3.4), side: T.DoubleSide }));
    { const cv = mkCanvas(64, 4), x = cv.getContext('2d'), g = x.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.42)'); x.fillStyle = g; x.fillRect(0, 0, 64, 4); const tx = new T.CanvasTexture(cv); tx.encoding = T.sRGBEncoding; put(shade, new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), { order: 2 }); }
    { const cv = mkCanvas(64, 64), x = cv.getContext('2d'), im = x.createImageData(64, 64); for (let v = 0; v < 64; v++) for (let u = 0; u < 64; u++) { const a = Math.exp(-Math.pow((u - 31.5) / 15, 2)) * (0.72 + 0.28 * Math.cos(v / 64 * PI * 2 - PI / 2)), k = (v * 64 + u) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 255 * a; im.data[k + 3] = 255; } x.putImageData(im, 0, 0);
      put(glow, new T.MeshBasicMaterial({ map: finish(cv), color: new T.Color(0.2, 0.15, 0.085), blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), { order: 3 }); }   // warm lamp light on the road
    info.tunnels = TUN.length;
  }

  // ---------------------------------------------------------------- DRIFT: sand or snow blown in from the verges, feathered over the edge of the asphalt
  function drift() {
    const cv = mkCanvas(256, 1024), x = cv.getContext('2d'), im = x.createImageData(256, 1024), d = im.data, h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }, vn = (u, v, pv) => { const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g), J = (j + pv) % pv, K = (j + 1) % pv; return lerp(lerp(h(i, J), h(i + 1, J), a), lerp(h(i, K), h(i + 1, K), a), b); };
    for (let v = 0; v < 1024; v++) for (let u = 0; u < 256; u++) { const n = 0.55 * vn(u / 40, v / 64, 16) + 0.3 * vn(u / 14, v / 32, 32) + 0.15 * vn(u / 3, v / 4, 256), e = u / 255, a = clamp((e * 1.25 - 0.62 + (n - 0.5) * 1.1) * 2.4), k = (v * 256 + u) * 4; d[k] = d[k + 1] = d[k + 2] = 215 + 40 * vn(u / 3, v / 3 + 9, 341); d[k + 3] = a * 225; }
    x.putImageData(im, 0, 0); const tex = finish(cv); tex.wrapS = T.ClampToEdgeWrapping; const mat = new T.MeshStandardMaterial({ map: tex, color: new T.Color(E.drift[0], E.drift[1], E.drift[2]), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    [-1, 1].forEach((sd) => { const m = new T.Mesh(sd > 0 ? ribbonGeo(edge(HALF - 2.6, HALF + 0.6), 0.016, (s) => [0, s / 26, 1, s / 26]) : ribbonGeo(edge(-HALF - 0.6, -HALF + 2.6), 0.016, (s) => [1, s / 26 + 0.4, 0, s / 26 + 0.4]), mat); m.receiveShadow = true; m.renderOrder = 2; scene.add(m); });
  }

  // light snowfall: a box of flakes that wraps round the camera, streaking past as the car gathers speed
  function snowfall() {
    const n = LITE ? 500 : 1500, B = 46, H = 22, pos = new Float32Array(n * 3), sd = new Float32Array(n * 4); for (let k = 0; k < n; k++) { sd[k * 4] = R() * B; sd[k * 4 + 1] = R() * H; sd[k * 4 + 2] = R() * B; sd[k * 4 + 3] = ri(0.7, 1.4); }
    const g = new T.BufferGeometry(), at = new T.BufferAttribute(pos, 3); g.setAttribute('position', at); const cv = mkCanvas(32, 32), x = cv.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const m = new T.Points(g, new T.PointsMaterial({ map: finish(cv), size: 0.11, transparent: true, opacity: 0.8, depthWrite: false, color: 0xf2f6ff })); m.frustumCulled = false; scene.add(m); const md = (a, b) => ((a % b) + b) % b, C = c.camera.position;
    ticks.push((t) => { for (let k = 0; k < n; k++) { const v = sd[k * 4 + 3], j = k * 3; pos[j] = C.x + md(sd[k * 4] + t * 1.1 * v + Math.sin(t * 0.9 + k) * 0.4 - C.x, B) - B / 2; pos[j + 1] = C.y + md(sd[k * 4 + 1] - t * 1.7 * v - C.y, H) - H * 0.4; pos[j + 2] = C.z + md(sd[k * 4 + 2] + t * 0.5 * v - C.z, B) - B / 2; } at.needsUpdate = true; });
  }

  const ticks = [], api = { info, TUN, inTunnel, screens: [], seaD,
    // called before the trees and the village are placed (they keep out of whatever stands here)
    build() { if (E.mesas) mesas(); if (E.city) city(); if (SEA) sea(); lakes(); if (TUN.length) tunnels(); if (E.lamps || (E.city && !E.city.town)) lamps(); if (E.cacti) cacti(); if (E.drift) drift(); if (E.snowfall) snowfall(); return api; },
    // the big screens show the sponsor boards, which are painted later in the boot
    dress(paint, ids) { if (!api.screens.length) return; const mats = ids.slice(0, 5).map((id) => { const cv = mkCanvas(896, 448), x = cv.getContext('2d'); x.fillStyle = '#05070c'; x.fillRect(0, 0, 896, 448); x.save(); x.translate(0, 84); paint(x, id); x.restore(); const tx = finish(cv); return new T.MeshStandardMaterial({ map: tx, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 1.5, roughness: 0.3 }); });
      api.screens.forEach((s, k) => { const m = new T.Mesh(new T.PlaneGeometry(s[4], s[4] / 2), mats[k % mats.length]); m.position.set(s[0], s[1], s[2]); m.rotation.y = s[3]; scene.add(m); }); },
    tunnelAt(i) { for (const t of TUN) if (i >= t.a && i <= t.b) return clamp(Math.min(i - t.a, t.b - i) / 6); return 0; },
    update(t) { for (const f of ticks) f(t); } };
  return api;
};
