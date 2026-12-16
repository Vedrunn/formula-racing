// Team livery: painted into the car's side / top / back / wing / helmet canvases by car.js (hook: window.FR_LIVERY).
// Layers: pearlescent base with soft grain, speckle, honeycomb, a long swoosh from nose tip to tail carrying the team name,
// a decaying bar motif, carbon-weave accents, panel lines, number roundels, baked ambient-occlusion + grime.
// Palette-driven: { body, swoosh, accent, trim, num, team, driver }. The player's palette is global (garage); a car built with
// L.pal (the AI field) is painted with its own palette and the global one is restored afterwards.
window.FR_LIVERY = function (H) {
  'use strict';
  const PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  // ---------- palette: every colour below derives from five inputs, so the garage can recolour the whole car
  const hex2rgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
  function hsl2rgb(h, s, l) { h /= 360; const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; if (!s) return [l * 255, l * 255, l * 255]; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255]; }
  const sh = (hx, dh, ds, dl) => { const c = rgb2hsl(...hex2rgb(hx)); return rgb2hex(...hsl2rgb((c[0] + dh + 360) % 360, clamp(c[1] + ds), clamp(c[2] + dl))); };
  const dark = (hx, f) => { const c = rgb2hsl(...hex2rgb(hx)); return rgb2hex(...hsl2rgb(c[0], clamp(c[1] + 0.04), c[2] * f)); };
  const mixHex = (a, b, t) => { const x = hex2rgb(a), y = hex2rgb(b); return rgb2hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); };
  const rgba = (hx, a) => { const c = hex2rgb(hx); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
  const rgbArr = (hx, a) => { const c = hex2rgb(hx); return [c[0], c[1], c[2], a]; };
  const DEFAULT = { body: '#eceef1', swoosh: '#d0101e', accent: '#15171c', trim: '#ffffff', num: '7', team: 'FORMULA', driver: 'YOU' };
  const PAL = Object.assign({}, DEFAULT), C = {};
  function setPalette(p) {
    Object.assign(PAL, p); const b = PAL.body;
    C.g0 = b; C.hi = sh(b, 2, 0.08, 0.09); C.g1 = sh(b, -1, -0.08, -0.09); C.g3 = sh(b, -2, -0.08, -0.15); C.mid = sh(b, -3, -0.08, -0.17); C.e1 = sh(b, -4, -0.09, -0.19); C.g2 = sh(b, -5, -0.08, -0.22); C.g4 = sh(b, -6, -0.07, -0.29);
    C.hi2 = sh(b, 3, 0.1, 0.17); C.hiL = sh(b, 3, 0.1, 0.28); C.ink = sh(b, -6, 0, -0.45);
    C.dg2 = PAL.swoosh; C.dg = dark(PAL.swoosh, 0.78); C.dgd = dark(PAL.swoosh, 0.6);
    C.cream = PAL.trim; C.leaf = PAL.accent; C.leafD = sh(PAL.accent, 0, 0, -0.14);
    C.num = String(PAL.num || '').slice(0, 2); C.team = String(PAL.team || 'FORMULA').toUpperCase().slice(0, 12); C.driver = String(PAL.driver || '').toUpperCase().slice(0, 16);
    // tints for blotches, speckle and ambient-occlusion multiplies
    C.mot = [rgbArr(sh(b, 3, 0.1, 0.2), 0.07), rgbArr(sh(b, -6, -0.1, -0.34), 0.06), rgbArr(sh(b, 0, 0, 0.12), 0.07), rgbArr(sh(b, -6, -0.05, -0.41), 0.045)];
    C.hc = [rgba(sh(b, -6, -0.1, -0.34), 0.3), rgba(sh(b, 3, 0.1, 0.2), 0.3), rgba(sh(b, -6, -0.05, -0.41), 0.24), rgba(sh(b, 2, 0.05, 0.28), 0.24)];
    C.aoMid = mixHex('#ffffff', b, 0.07); C.aoLo = mixHex('#ffffff', b, 0.28); C.aoLo2 = mixHex('#ffffff', C.g2, 0.55); C.aoTop2 = mixHex('#ffffff', b, 0.12); C.aoLo3 = mixHex('#ffffff', b, 0.3); C.aoLo4 = mixHex('#ffffff', C.g2, 0.4);
  }
  setPalette(DEFAULT);
  window.FR_LIVERY_API = { get: () => Object.assign({}, PAL), set: setPalette, DEFAULT: Object.assign({}, DEFAULT) };
  const FONT = 'Fira Sans Extra Condensed', MONT = 'Montserrat';

  // ---------- helpers (V = a view from car.js: ctx, K px/m, P(a,b) -> px, w, h)
  const pathOf = (V, pts) => { const c = V.ctx; c.beginPath(); pts.forEach((p, i) => { const q = V.P(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); };
  const clipPoly = (V, pts, fn) => { const c = V.ctx; c.save(); pathOf(V, pts); c.clip(); fn(); c.restore(); };
  const vgrad = (V, b0, b1, stops) => { const g = V.ctx.createLinearGradient(0, V.P(0, b0)[1], 0, V.P(0, b1)[1]); stops.forEach((s) => g.addColorStop(s[0], s[1])); return g; };
  const hgrad = (V, a0, a1, stops) => { const g = V.ctx.createLinearGradient(V.P(a0, 0)[0], 0, V.P(a1, 0)[0], 0); stops.forEach((s) => g.addColorStop(s[0], s[1])); return g; };
  let weaveCv = null;
  function weavePattern(ctx) { // 2x2 twill carbon tile
    if (!weaveCv) {
      const c = (weaveCv = document.createElement('canvas')); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#0a0a0b'; x.fillRect(0, 0, 32, 32);
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const over = (i + j) % 2, ox = i * 16, oy = j * 16, g = over ? x.createLinearGradient(ox, 0, ox + 16, 0) : x.createLinearGradient(0, oy, 0, oy + 16);
        g.addColorStop(0, '#141416'); g.addColorStop(0.5, over ? '#34343a' : '#2a2a2f'); g.addColorStop(1, '#141416'); x.fillStyle = g; x.fillRect(ox + 0.5, oy + 0.5, 15, 15);
      }
    }
    return ctx.createPattern(weaveCv, 'repeat');
  }
  const carbon = (V, pts) => clipPoly(V, pts, () => { V.ctx.fillStyle = weavePattern(V.ctx); V.ctx.fillRect(0, 0, V.w, V.h); });
  function hex(V, a0, a1, b0, b1, s, col, lw, fade) { // honeycomb outline, `fade(a,b)` -> 0..1 opacity
    const c = V.ctx, dx = 1.5 * s, dy = Math.sqrt(3) * s; c.save(); c.lineWidth = lw * V.K; c.strokeStyle = col; c.lineJoin = 'round';
    for (let i = 0, a = a0; a < a1; a += dx, i++) for (let b = b0 - (i % 2) * dy / 2; b < b1; b += dy) {
      const al = fade ? fade(a, b) : 1; if (al <= 0.02) continue; c.globalAlpha = al; c.beginPath();
      for (let k = 0; k < 6; k++) { const q = V.P(a + s * Math.cos(k * PI / 3), b + s * Math.sin(k * PI / 3)); k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }
      c.closePath(); c.stroke();
    }
    c.restore();
  }
  function waves(V, a0, a1, yc, hmax, step, col, seed) { // vertical bars, tall at a0, calming to a flat line at a1
    const r = H.mulberry(seed), n = Math.max(2, Math.floor(Math.abs(a1 - a0) / step)), dir = Math.sign(a1 - a0), c = V.ctx;
    c.save(); c.lineCap = 'round'; c.strokeStyle = col; c.lineWidth = step * 0.5 * V.K;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), env = Math.pow(1 - t, 1.6), h = 0.004 + hmax * env * (0.4 + 0.6 * r()), a = a0 + dir * i * step, p0 = V.P(a, yc - h / 2), p1 = V.P(a, yc + h / 2);
      c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.stroke();
    }
    c.restore();
  }
  function mottle(V, a0, a1, b0, b1, n, seed, cols) { // soft low-contrast blotches: reads as a bio-composite pigment
    const r = H.mulberry(seed), c = V.ctx;
    for (let i = 0; i < n; i++) {
      const q = V.P(a0 + (a1 - a0) * r(), b0 + (b1 - b0) * r()), rad = Math.max(2, (0.02 + 0.1 * r()) * V.K), k = cols[Math.floor(r() * cols.length)];
      const g = c.createRadialGradient(q[0], q[1], 0, q[0], q[1], rad); g.addColorStop(0, `rgba(${k[0]},${k[1]},${k[2]},${k[3]})`); g.addColorStop(1, `rgba(${k[0]},${k[1]},${k[2]},0)`);
      c.fillStyle = g; c.fillRect(q[0] - rad, q[1] - rad, rad * 2, rad * 2);
    }
  }
  const disc = (V, a, b, r, fill) => { const q = V.P(a, b), c = V.ctx; c.fillStyle = fill; c.beginPath(); c.arc(q[0], q[1], r * V.K, 0, PI * 2); c.fill(); };
  const ring = (V, a, b, r, col, lw) => { const q = V.P(a, b), c = V.ctx; c.strokeStyle = col; c.lineWidth = lw * V.K; c.beginPath(); c.arc(q[0], q[1], r * V.K, 0, PI * 2); c.stroke(); };
  const offs = (pts, d) => pts.map((p) => [p[0], p[1] + d]);
  const ribbon = (V, pts, d0, d1, fill) => V.poly(offs(pts, d0).concat(offs(pts, d1).reverse()), fill);
  function shade(V, top, mid, low) { // baked ambient occlusion: lighter on top, darker towards the floor
    const c = V.ctx; c.save(); c.globalCompositeOperation = 'multiply'; const g = c.createLinearGradient(0, 0, 0, V.h);
    g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(0.84, low[0]); g.addColorStop(1, low[1]); c.fillStyle = g; c.fillRect(0, 0, V.w, V.h); c.restore();
  }

  // ---------- geometry shared by the side painters
  const EC = [[-0.95, 0.9], [-1.3, 0.94], [-1.65, 0.93], [-2.05, 0.82], [-2.4, 0.6], [-2.4, 0.38], [-1.0, 0.38]];            // engine cover + shark fin
  const BAND_TOP = [[2.62, 0.255], [2.0, 0.335], [1.5, 0.47], [1.0, 0.47], [0.4, 0.49], [-0.5, 0.445], [-1.2, 0.35], [-1.85, 0.29]];
  const BAND_BOT = [[-1.85, 0.19], [-1.2, 0.2], [-0.4, 0.18], [0.3, 0.17], [1.0, 0.2], [1.5, 0.26], [2.0, 0.21], [2.62, 0.2]];
  const BAND = BAND_TOP.concat(BAND_BOT);
  const CARBON_STRIP = [[1.0, 0.2], [0.3, 0.17], [-0.4, 0.18], [-1.2, 0.2], [-1.85, 0.19], [-1.85, 0.14], [-1.2, 0.14], [-0.4, 0.13], [0.3, 0.12], [1.0, 0.145]];

  function side(S) {
    S.ctx.fillStyle = vgrad(S, 1.1, -0.1, [[0, C.hi], [0.2, C.g0], [0.5, C.g1], [0.8, C.mid], [1, C.g4]]); S.ctx.fillRect(0, 0, S.w, S.h);
    mottle(S, -2.9, 2.9, -0.1, 1.1, 200, 21, C.mot);
    const hc = C.hc;
    S.speck(1.2, 2.7, 0.15, 0.5, 1000, 11, hc); S.speck(-2.4, -0.5, 0.35, 0.85, 1000, 13, hc); S.speck(-0.4, 1.4, 0.3, 0.58, 600, 17, hc);

    // engine cover + shark fin: deeper gold panel with a green honeycomb fading in towards the top
    S.poly(EC, vgrad(S, 0.95, 0.38, [[0, C.g0], [1, C.e1]]));
    clipPoly(S, EC, () => { hex(S, -2.5, -0.9, 0.3, 1.0, 0.046, rgba(C.dg, 0.55), 0.0032, (a, b) => clamp((b - 0.56) / 0.22) * 0.95); hex(S, -2.5, -0.9, 0.3, 1.0, 0.046, rgba(C.hiL, 0.5), 0.0016, (a, b) => clamp((b - 0.56) / 0.3) * 0.7); });
    S.rect(-2.4, -0.95, 0.62, 0.64, C.cream); S.rect(-2.4, -0.95, 0.60, 0.62, C.leaf);
    waves(S, -1.0, -2.34, 0.495, 0.1, 0.046, C.cream, 5);                  // the noise dies out towards the tail
    S.line([[-0.95, 0.9], [-1.3, 0.94], [-1.65, 0.93], [-2.05, 0.82], [-2.4, 0.6]], rgba(C.ink, 0.55), 0.004);

    // the long paddy-green swoosh, nose tip to tail
    S.poly(BAND, vgrad(S, 0.5, 0.17, [[0, C.dg2], [1, C.dgd]]));
    ribbon(S, BAND_TOP, 0.006, 0.02, C.cream); ribbon(S, BAND_TOP, 0.024, 0.036, C.leaf);
    carbon(S, CARBON_STRIP); S.line([[1.0, 0.2], [0.3, 0.17], [-0.4, 0.18], [-1.2, 0.2], [-1.85, 0.19]], C.leaf, 0.004);
    S.text(C.team, -0.5, 0.235, 0.105, C.cream, { font: MONT, ls: 0.04 });
    S.text('RACING', 0.82, 0.24, 0.045, C.cream, { align: 'right', ls: 0.14 });
    // number roundel on the nose swoosh
    disc(S, 1.78, 0.318, 0.074, C.cream); ring(S, 1.78, 0.318, 0.074, C.leaf, 0.008); S.text(C.num, 1.78, 0.292, 0.09, C.dg, { align: 'center', font: MONT });

    // nose: cream collar, leaf tip, paddy-row pinstripes
    S.rect(1.32, 1.4, 0.1, 0.62, C.cream); S.rect(1.4, 1.42, 0.1, 0.62, C.leaf); S.rect(2.6, 2.86, 0.14, 0.4, C.leaf);
    for (let i = 0; i < 4; i++) S.rect(1.5, 2.4, 0.36 + i * 0.014, 0.364 + i * 0.014, rgba(C.cream, 0.28));
    S.line([[2.64, 0.4], [2.3, 0.38], [1.8, 0.46]], rgba(C.ink, 0.4), 0.003);

    // cockpit rim name strip + panel seams
    S.rect(-0.3, 0.5, 0.545, 0.585, C.dg); S.text(C.driver, 0.46, 0.553, 0.03, C.cream, { align: 'right', ls: 0.14 });
    S.line([[-0.6, 0.6], [0.5, 0.585], [1.1, 0.54]], rgba(C.ink, 0.5), 0.003); S.line([[1.0, 0.47], [1.0, 0.2]], rgba(C.ink, 0.45), 0.003);
    S.text(C.num, -1.62, 0.78, 0.2, C.cream, { align: 'center', font: MONT });

    // front wing endplate (x 2.3..2.9, y 0..0.3)
    S.rect(2.3, 2.9, 0.0, 0.3, vgrad(S, 0.3, 0, [[0, C.g0], [1, C.g3]])); S.rect(2.3, 2.9, 0.07, 0.1, C.cream); S.rect(2.3, 2.9, 0.1, 0.115, C.leaf); S.rect(2.3, 2.9, 0.0, 0.035, C.dg);
    // rear wing endplate (x -2.9..-2.25, y 0.6..1.1)
    S.rect(-2.9, -2.25, 0.6, 1.1, vgrad(S, 1.1, 0.6, [[0, C.g0], [1, C.g3]]));
    clipPoly(S, [[-2.9, 0.6], [-2.25, 0.6], [-2.25, 1.1], [-2.9, 1.1]], () => hex(S, -2.95, -2.2, 0.55, 1.15, 0.04, rgba(C.dg, 0.35), 0.003, (a, b) => 0.9));
    S.rect(-2.9, -2.25, 0.6, 0.66, C.dg); S.rect(-2.9, -2.25, 0.66, 0.675, C.leaf); S.text(C.team, -2.8, 0.88, 0.07, C.cream, { font: MONT, ls: 0.02 }); S.text(C.num, -2.8, 0.75, 0.07, C.dg, { font: MONT });
    // gloss + grime
    shade(S, '#ffffff', C.aoMid, [C.aoLo, C.aoLo2]);
    const c = S.ctx, g = c.createLinearGradient(0, S.P(0, 0.2)[1], 0, S.P(0, -0.05)[1]); g.addColorStop(0, 'rgba(30,22,12,0)'); g.addColorStop(1, 'rgba(30,22,12,0.12)'); c.fillStyle = g; c.fillRect(0, S.P(0, 0.2)[1], S.w, S.P(0, -0.1)[1] - S.P(0, 0.2)[1]);
    // brake-dust / rubber smear behind the rear wheel
    mottle(S, -2.3, -1.5, 0.0, 0.3, 16, 33, [[24, 18, 10, 0.06]]);
  }

  function top(Tp) {
    Tp.ctx.fillStyle = vgrad(Tp, 1.2, -1.2, [[0, C.g2], [0.2, C.g1], [0.5, C.hi], [0.8, C.g1], [1, C.g2]]); Tp.ctx.fillRect(0, 0, Tp.w, Tp.h);
    mottle(Tp, -2.9, 2.9, -1.2, 1.2, 260, 41, C.mot);
    const hc = C.hc;
    Tp.speck(0.7, 2.7, -0.22, 0.22, 2400, 3, hc); Tp.speck(-2.4, -0.5, -0.3, 0.3, 2000, 5, hc); Tp.speck(-1.3, 0.9, 0.3, 0.7, 900, 7, hc); Tp.speck(-1.3, 0.9, -0.7, -0.3, 900, 8, hc);
    // honeycomb over the engine cover and the sidepod tops
    hex(Tp, -2.45, -0.45, -0.3, 0.3, 0.05, rgba(C.dg, 0.45), 0.0036, (a, b) => clamp((-0.45 - a) / 0.9) * 0.9);
    hex(Tp, -1.3, 0.9, 0.3, 0.72, 0.05, rgba(C.dg, 0.3), 0.003, () => 0.7); hex(Tp, -1.3, 0.9, -0.72, -0.3, 0.05, rgba(C.dg, 0.3), 0.003, () => 0.7);
    // centre line, pin-stripes, nose tip, collar
    Tp.rect(-2.4, 2.55, -0.035, 0.035, C.cream); Tp.rect(-2.4, 2.55, -0.085, -0.06, C.leaf); Tp.rect(-2.4, 2.55, 0.06, 0.085, C.leaf); Tp.rect(2.5, 2.9, -0.16, 0.16, C.leaf);
    Tp.rect(1.2, 1.28, -0.28, 0.28, C.cream); Tp.rect(1.28, 1.3, -0.28, 0.28, C.leaf);
    Tp.poly([[1.7, 0.0], [1.3, 0.2], [1.3, 0.15], [1.62, 0.0], [1.3, -0.15], [1.3, -0.2]], C.dg);              // forward-pointing chevron on the nose
    Tp.text(C.num, 2.02, -0.1, 0.22, C.dg, { font: MONT, rot: PI / 2 });
    Tp.poly([[0.98, 0.34], [0.2, 0.36], [-0.7, 0.33], [-1.5, 0.22], [-1.5, 0.19], [-0.7, 0.28], [0.2, 0.3], [0.98, 0.3]], C.cream); Tp.poly([[0.98, -0.34], [0.2, -0.36], [-0.7, -0.33], [-1.5, -0.22], [-1.5, -0.19], [-0.7, -0.28], [0.2, -0.3], [0.98, -0.3]], C.cream);
    Tp.text(C.team, -1.25, -0.1, 0.09, C.dg, { rot: PI / 2, font: MONT, ls: 0.02 });
    shade(Tp, '#ffffff', C.aoTop2, [C.aoLo3, C.aoLo4]);
  }

  function back(B) {
    B.ctx.fillStyle = vgrad(B, 1.1, -0.1, [[0, C.hi], [0.5, C.g1], [1, C.g2]]); B.ctx.fillRect(0, 0, B.w, B.h);
    mottle(B, -1.2, 1.2, -0.1, 1.1, 70, 51, C.mot.slice(0, 2));
    B.rect(-0.3, 0.3, 0.4, 0.46, C.dg); B.rect(-0.3, 0.3, 0.46, 0.475, C.leaf);
    B.rect(-0.035, 0.035, 0.5, 0.93, C.cream); B.rect(-0.085, -0.06, 0.5, 0.93, C.leaf); B.rect(0.06, 0.085, 0.5, 0.93, C.leaf);
    hex(B, -1.2, 1.2, -0.1, 1.1, 0.05, rgba(C.dg, 0.3), 0.003, (a, b) => 0.6);
    shade(B, '#ffffff', C.aoMid, [mixHex('#ffffff', C.g1, 0.4), mixHex('#ffffff', C.g2, 0.7)]);
  }

  function wing(Wg) { // 2048x512; rear flap shows it chord x span, the front flap samples one row (v = 0.2, i.e. the lower band)
    const c = Wg.ctx, w = Wg.w, h = Wg.h, g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, C.hi); g.addColorStop(0.5, C.g0); g.addColorStop(0.62, C.g3); g.addColorStop(1, C.g2); c.fillStyle = g; c.fillRect(0, 0, w, h);
    // lower band (front flap row): gold, with paddy-green ends, cream + leaf lines near the endplates
    const col = (x0, x1, fill) => { c.fillStyle = fill; c.fillRect(w * x0, h * 0.62, w * (x1 - x0), h * 0.38); };
    col(0, 0.1, C.dg); col(0.9, 1, C.dg); col(0.1, 0.115, C.cream); col(0.885, 0.9, C.cream); col(0.115, 0.13, C.leaf); col(0.87, 0.885, C.leaf); col(0.47, 0.53, C.dg);
    c.fillStyle = C.leaf; c.fillRect(0, h * 0.6, w, h * 0.03);
    c.fillStyle = C.cream; c.font = '800 ' + Math.round(h * 0.34) + `px "${MONT}"`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(C.team, w * 0.5, h * 0.56);
    c.fillStyle = C.dg; c.font = '800 ' + Math.round(h * 0.1) + `px "${FONT}"`; c.textAlign = 'center'; c.letterSpacing = Math.round(h * 0.03) + 'px'; c.fillText(C.team + '  ·  ' + C.num + '  ·  ' + C.driver, w * 0.5, h * 0.9);
    c.letterSpacing = '0px';
    // flap hexes
    c.save(); c.strokeStyle = rgba(C.dg, 0.25); c.lineWidth = h * 0.006; const s = h * 0.07; for (let i = 0, x = 0; x < w; x += 1.5 * s, i++) for (let y = (i % 2) * s * 0.87; y < h * 0.3; y += s * 1.73) { c.beginPath(); for (let k = 0; k < 6; k++) { const px = x + s * Math.cos(k * PI / 3), py = y + s * Math.sin(k * PI / 3); k ? c.lineTo(px, py) : c.moveTo(px, py); } c.closePath(); c.stroke(); } c.restore();
  }

  function helmet(Hm) { // 1024x512 wrapped around a sphere: crown, visor band, chin
    const c = Hm.ctx, w = Hm.w, h = Hm.h;
    let g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, C.g0); g.addColorStop(0.3, C.g1); g.addColorStop(0.36, C.cream); g.addColorStop(0.6, C.cream); g.addColorStop(0.62, C.dg); g.addColorStop(1, C.dgd); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = C.dg; c.fillRect(w * 0.455, 0, w * 0.09, h * 0.62); c.fillRect(0, 0, w * 0.03, h); c.fillRect(w * 0.97, 0, w * 0.03, h);
    c.fillStyle = C.leaf; c.fillRect(0, h * 0.62, w, h * 0.025); c.fillStyle = C.cream; c.fillRect(0, h * 0.645, w, h * 0.012);
    c.save(); c.lineCap = 'round'; c.strokeStyle = C.g1; c.lineWidth = w * 0.009; const r = H.mulberry(9);
    for (let i = 0; i < 64; i++) { const x = (i / 64) * w + w * 0.005, bh = h * (0.03 + 0.07 * (0.3 + 0.7 * r()) * (0.5 + 0.5 * Math.sin((i / 64) * PI * 4))); c.beginPath(); c.moveTo(x, h * 0.53 - bh); c.lineTo(x, h * 0.53 + bh); c.stroke(); }
    c.restore();
    c.fillStyle = C.cream; c.font = '800 ' + Math.round(h * 0.09) + `px "${MONT}"`; c.textAlign = 'center'; c.fillText(C.num, w * 0.25, h * 0.2); c.fillText(C.num, w * 0.75, h * 0.2);
  }

  return function paint(S, Tp, B, Wg, Hm, o) {
    const saved = o && o.pal ? Object.assign({}, PAL) : null; if (saved) setPalette(Object.assign({}, DEFAULT, o.pal));
    side(S);
    if (!(o && o.sideOnly)) { top(Tp); back(B); wing(Wg); helmet(Hm); }
    if (saved) { for (const k in PAL) delete PAL[k]; setPalette(saved); }
  };
};
