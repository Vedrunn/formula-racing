// Foliage for the circuit and the open field: real leaf-card trees instead of smooth blobs.
//  - crowns are hundreds of alpha-cut cards (painted leaf / needle sprays, colour bled into the transparent texels so mip-maps never fringe), with SPHERICAL normals so the crown
//    shades like a volume, baked ambient occlusion (dark inside / underneath, bright on top) and alpha-to-coverage edges under MSAA
//  - trunks are tapered, kinked, flared at the root and carry real branches; bark is a painted furrow texture with a normal map
//  - kinds: oak (broad), poplar (tall, small leaves), spruce (drooping tiers of needle sprays), bush
//  - trees are planted into ~160 m chunks, each with a high- and a low-detail mesh sharing the same instance buffers: chunks outside the view are skipped, near ones are drawn in detail
//    and cast shadows, far ones use the light version; a light wind sways the crowns in the vertex shader.
(function () {
  window.FRTrees = function (c) {
    const { T, scene, mkCanvas, finish, normalFromCanvas, AN } = c, ENV = c.env || {}, SNOW = ENV.snowTrees || 0, PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
    const TIME = { value: 0 };
    function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

    // ---------------------------------------------------------------- leaf / needle sprays (512 px, transparent background; DataTexture so the hidden colour survives)
    function sprayTexture(kind, seed) {
      const S = 512, cv = mkCanvas(S, S), x = cv.getContext('2d'), R = rng(seed), r = (a, b) => a + (b - a) * R();
      x.clearRect(0, 0, S, S); x.lineCap = 'round'; x.lineJoin = 'round';
      const leaf = (px, py, ang, len, wid, h, s, l) => {
        x.save(); x.translate(px, py); x.rotate(ang);
        const g = x.createLinearGradient(0, -wid, 0, wid); g.addColorStop(0, `hsl(${h},${s}%,${l + 9}%)`); g.addColorStop(0.55, `hsl(${h},${s}%,${l}%)`); g.addColorStop(1, `hsl(${h + 4},${s + 4}%,${l - 8}%)`);
        x.fillStyle = g; x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(len * 0.22, -wid * 1.05, len * 0.74, -wid * 0.85, len, 0); x.bezierCurveTo(len * 0.74, wid * 0.85, len * 0.22, wid * 1.05, 0, 0); x.fill();
        x.strokeStyle = `hsla(${h},${s}%,${l - 14}%,0.45)`; x.lineWidth = 1; x.stroke();
        x.strokeStyle = `hsla(${h - 6},${s - 8}%,${l + 22}%,0.5)`; x.lineWidth = Math.max(1, len * 0.03); x.beginPath(); x.moveTo(len * 0.04, 0); x.lineTo(len * 0.9, 0); x.stroke();
        x.lineWidth = 0.8; x.strokeStyle = `hsla(${h - 6},${s - 8}%,${l + 18}%,0.28)`; for (let k = 1; k < 5; k++) { const vx = len * (0.14 + k * 0.17); x.beginPath(); x.moveTo(vx, 0); x.lineTo(vx + len * 0.12, -wid * 0.62); x.moveTo(vx, 0); x.lineTo(vx + len * 0.12, wid * 0.62); x.stroke(); }
        x.restore();
      };
      if (kind === 'oak' || kind === 'poplar') {
        const small = kind === 'poplar', hue = small ? [78, 104] : [84, 116], sat = small ? [38, 58] : [42, 64], lit = small ? [30, 50] : [22, 40];
        const twigs = []; for (let k = 0; k < 7; k++) { const a = -PI / 2 + (k - 3) * 0.42 + r(-0.12, 0.12), len = r(200, 300), pts = []; let px = S / 2 + r(-20, 20), py = S * 0.95, an = a; for (let t = 0; t <= 8; t++) { pts.push([px, py]); an += r(-0.12, 0.12); px += Math.cos(an) * len / 8; py += Math.sin(an) * len / 8; } twigs.push(pts); }
        x.strokeStyle = 'hsl(28,30%,18%)'; x.lineWidth = 4; twigs.forEach((p) => { x.beginPath(); p.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.stroke(); });
        const items = []; twigs.forEach((p) => p.forEach(([px, py], i) => { if (i < 2) return; for (const sg of [-1, 1]) items.push([px + r(-5, 5), py + r(-5, 5), -PI / 2 + sg * r(0.5, 1.3) + r(-0.4, 0.4)]); }));
        for (let k = 0; k < (small ? 130 : 70); k++) { const a = r(0, PI * 2), d = Math.sqrt(R()) * S * 0.46; items.push([S / 2 + Math.cos(a) * d, S * 0.5 + Math.sin(a) * d * 0.95, r(0, PI * 2)]); }
        items.sort((a, b) => a[1] - b[1]);   // far (top) leaves first, so lower ones overlap them like on a real twig
        items.forEach(([px, py, an]) => { const len = small ? r(30, 46) : r(44, 66), wid = len * (small ? r(0.34, 0.48) : r(0.26, 0.38)), dark = clamp(1 - py / S) * 0; leaf(px, py, an, len, wid, r(hue[0], hue[1]), r(sat[0], sat[1]), r(lit[0], lit[1]) - dark * 6); });
      } else if (kind === 'palm') { // one pinnate frond, base at the bottom centre: a rib with long drooping leaflets
        x.strokeStyle = 'hsl(60,34%,34%)'; x.lineWidth = 9; x.beginPath(); x.moveTo(S / 2, S); x.lineTo(S / 2, 14); x.stroke();
        for (let k = 0; k < 58; k++) { const t = k / 57, py = S * 0.95 - t * S * 0.92, l = 215 * Math.pow(Math.sin(PI * (0.1 + 0.86 * t)), 0.7) * r(0.85, 1.05); for (const sg of [-1, 1]) { const a = -PI / 2 + sg * (1.15 - 0.6 * t + r(-0.08, 0.08)), h = r(74, 96), li = r(24, 40); x.fillStyle = `hsl(${h},${r(34, 52)}%,${li}%)`; const ex = S / 2 + Math.cos(a) * l, ey = py + Math.sin(a) * l + l * 0.12, nx = -Math.sin(a) * 7, ny = Math.cos(a) * 7; x.beginPath(); x.moveTo(S / 2, py); x.quadraticCurveTo((S / 2 + ex) / 2 + nx, (py + ey) / 2 + ny, ex, ey); x.quadraticCurveTo((S / 2 + ex) / 2 - nx, (py + ey) / 2 - ny, S / 2, py - 3); x.fill(); } }
      } else { // spruce: a bough with fine needles, two side boughs
        const bough = (ox, oy, ang, len, depth) => {
          let px = ox, py = oy, an = ang; const n = Math.floor(len / 6);
          for (let i = 0; i < n; i++) {
            const t = i / n; an += r(-0.025, 0.025) + 0.002; px += Math.cos(an) * 6; py += Math.sin(an) * 6;
            x.strokeStyle = 'hsl(22,28%,16%)'; x.lineWidth = 3.4 * (1 - t) + 1; x.beginPath(); x.moveTo(px - Math.cos(an) * 6, py - Math.sin(an) * 6); x.lineTo(px, py); x.stroke();
            const nl = (60 - 40 * t) * (depth ? 0.7 : 1) * r(0.8, 1.15);
            for (const sg of [-1, 1]) { const na = an + sg * r(0.7, 1.05); x.strokeStyle = `hsl(${r(128, 148)},${r(30, 46)}%,${r(13, 21) + t * 8}%)`; x.lineWidth = r(2.2, 3.4); x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); x.stroke(); }
            if (i % 3 === 0 && !depth && t > 0.15 && t < 0.8) bough(px, py, an + (i % 6 === 0 ? 0.75 : -0.75) * (R() < 0.5 ? 1 : 1), len * (0.38 - t * 0.2), 1);
          }
        };
        bough(S / 2, S * 0.97, -PI / 2, 440, 0);
      }
      const id = x.getImageData(0, 0, S, S), src = id.data, out = new Uint8Array(S * S * 4); let sr = 0, sg = 0, sb = 0, sn = 0;
      for (let i = 0; i < S * S; i++) if (src[i * 4 + 3] > 200) { sr += src[i * 4]; sg += src[i * 4 + 1]; sb += src[i * 4 + 2]; sn++; }
      const ar = sn ? sr / sn : 60, ag = sn ? sg / sn : 100, ab = sn ? sb / sn : 30;
      for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) { const i = (y * S + xx) * 4, j = ((S - 1 - y) * S + xx) * 4, a = src[i + 3]; out[j] = a < 24 ? ar : src[i]; out[j + 1] = a < 24 ? ag : src[i + 1]; out[j + 2] = a < 24 ? ab : src[i + 2]; out[j + 3] = a; }   // flip rows; transparent texels carry the average leaf colour
      const tex = new T.DataTexture(out, S, S, T.RGBAFormat, T.UnsignedByteType); tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter; tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping; tex.encoding = T.sRGBEncoding; tex.anisotropy = AN || 4; tex.needsUpdate = true; return tex;
    }
    const barkCanvas = () => {
      const cv = mkCanvas(256, 512), x = cv.getContext('2d'), R = rng(77); x.fillStyle = '#4b3d2e'; x.fillRect(0, 0, 256, 512);
      for (let i = 0; i < 520; i++) { const px = R() * 256, w = 2 + R() * 7, g = R() < 0.5; x.fillStyle = g ? `rgba(24,18,12,${0.12 + R() * 0.3})` : `rgba(150,128,100,${0.06 + R() * 0.16})`; x.beginPath(); x.moveTo(px, R() * 512); x.bezierCurveTo(px + R() * 8 - 4, 120 + R() * 200, px + R() * 8 - 4, 260 + R() * 200, px + R() * 6 - 3, 512 * R() + 80); x.lineTo(px + w, 600); x.lineTo(px + w, -20); x.closePath(); x.globalAlpha = 0.5; x.fill(); x.globalAlpha = 1; }
      for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '120,140,70' : '160,165,150'},${0.08 + R() * 0.14})`; x.beginPath(); x.ellipse(R() * 256, R() * 512, 6 + R() * 22, 4 + R() * 14, 0, 0, PI * 2); x.fill(); }   // lichen
      for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '255,245,230' : '20,14,8'},${R() * 0.1})`; x.fillRect(R() * 256, R() * 512, 1 + R() * 2, 1 + R() * 3); }
      return cv;
    };
    const barkC = barkCanvas(), barkTex = finish(barkC); barkTex.wrapS = barkTex.wrapT = T.RepeatWrapping;
    const barkMat = new T.MeshStandardMaterial({ map: barkTex, normalMap: normalFromCanvas ? normalFromCanvas(barkC, 3.0) : null, normalScale: new T.Vector2(1.2, 1.2), color: 0xd8c4a8, roughness: 0.9, vertexColors: true });
    const sway = (mat, amp) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = TIME;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
          { float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.47; float hh = max(position.y, 0.0); float a = 0.0046 * hh * hh * ${amp.toFixed(3)};
            transformed.x += (sin(uTime * 1.25 + ph) + 0.35 * sin(uTime * 3.1 + ph * 2.3 + position.x * 2.0)) * a;
            transformed.z += (cos(uTime * 1.05 + ph * 1.4) + 0.3 * sin(uTime * 2.7 + position.z * 2.0 + ph)) * a * 0.8; }`);
        if (mat.userData.leaf) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);   // spherical normals: the same on both faces of a card' + (SNOW ? `
  { float up = (vNormal * mat3(viewMatrix)).y; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.86, 0.94) * (0.72 + 0.28 * vColor.g), ${SNOW.toFixed(2)} * smoothstep(0.1, 0.75, up + 0.55 * (vUv.y - 0.5))); }` : ''));
      };
      mat.customProgramCacheKey = () => 'sway' + amp + (mat.userData.leaf ? 'L' : 'B');
    };
    sway(barkMat, 0.7);
    const leafMat = (tex, amp) => { const m = new T.MeshStandardMaterial({ map: tex, vertexColors: true, alphaTest: 0.42, alphaToCoverage: true, side: T.DoubleSide, roughness: 0.78, metalness: 0, emissive: 0x16300a, emissiveIntensity: 0.35, envMapIntensity: 0.8 }); m.userData.leaf = true; sway(m, amp); return m; };
    const MAT = { oak: leafMat(sprayTexture('oak', 11), 1.0), poplar: leafMat(sprayTexture('poplar', 23), 1.5), spruce: leafMat(sprayTexture('spruce', 37), 0.55), bush: leafMat(sprayTexture('oak', 53), 0.35), palm: leafMat(sprayTexture('palm', 61), 0.7) };

    // ---------------------------------------------------------------- geometry accumulation
    function Acc() { return { p: [], n: [], c: [], uv: [], i: [], v: 0 }; }
    function toGeo(a) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(a.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(a.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(a.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(a.uv, 2)); g.setIndex(a.i); g.computeBoundingSphere(); return g; }
    const nrm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
    // one card centred at (cx,cy,cz) facing `n`, half sizes hw x hh, rolled by `roll`; vertex normals blend the card normal with `radial(point)`; ao() gives the baked brightness
    function card(a, R, cx, cy, cz, n, hw, hh, roll, radial, ao, mix) {
      let ux, uy, uz; { const up = Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]; ux = up[1] * n[2] - up[2] * n[1]; uy = up[2] * n[0] - up[0] * n[2]; uz = up[0] * n[1] - up[1] * n[0]; [ux, uy, uz] = nrm(ux, uy, uz); }
      let vx = n[1] * uz - n[2] * uy, vy = n[2] * ux - n[0] * uz, vz = n[0] * uy - n[1] * ux; const cr = Math.cos(roll), sr = Math.sin(roll); [ux, uy, uz, vx, vy, vz] = [ux * cr + vx * sr, uy * cr + vy * sr, uz * cr + vz * sr, -ux * sr + vx * cr, -uy * sr + vy * cr, -uz * sr + vz * cr];
      const rot = Math.floor(R() * 4), flip = R() < 0.5, tint = 0.92 + R() * 0.16, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      corners.forEach(([sx, sy], k) => {
        const px = cx + ux * hw * sx + vx * hh * sy, py = cy + uy * hw * sx + vy * hh * sy, pz = cz + uz * hw * sx + vz * hh * sy;
        const rd = radial(px, py, pz), nn = nrm(n[0] * (1 - mix) + rd[0] * mix, n[1] * (1 - mix) + rd[1] * mix, n[2] * (1 - mix) + rd[2] * mix), v = ao(px, py, pz) * tint;
        a.p.push(px, py, pz); a.n.push(nn[0], nn[1], nn[2]); a.c.push(v * 0.97, v, v * 0.9);
        let u = (sx + 1) / 2, w = (sy + 1) / 2; for (let q = 0; q < rot; q++) { const t = u; u = 1 - w; w = t; } if (flip) u = 1 - u; a.uv.push(u, w);
      });
      const b = a.v; a.i.push(b, b + 1, b + 2, b, b + 2, b + 3); a.v += 4;
    }
    // tapered tube through points with radii (merged into `a`), 6-7 sides, bark uv, darker towards the base (soil / shade)
    function tube(a, pts, radii, sides, uvScale, col) {
      const ring = []; for (let k = 0; k < pts.length; k++) {
        const p = pts[k], q = pts[Math.min(k + 1, pts.length - 1)], o = pts[Math.max(k - 1, 0)]; let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2]; [tx, ty, tz] = nrm(tx, ty, tz);
        const up = Math.abs(ty) > 0.95 ? [1, 0, 0] : [0, 1, 0]; let ux = up[1] * tz - up[2] * ty, uy = up[2] * tx - up[0] * tz, uz = up[0] * ty - up[1] * tx; [ux, uy, uz] = nrm(ux, uy, uz); const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
        ring.push({ p, ux, uy, uz, vx, vy, vz, r: radii[k] });
      }
      const base = a.v; let acc = 0;
      ring.forEach((rg, k) => { if (k) acc += Math.hypot(rg.p[0] - ring[k - 1].p[0], rg.p[1] - ring[k - 1].p[1], rg.p[2] - ring[k - 1].p[2]);
        for (let s = 0; s <= sides; s++) { const an = (s / sides) * PI * 2, cs = Math.cos(an), sn = Math.sin(an), nx = rg.ux * cs + rg.vx * sn, ny = rg.uy * cs + rg.vy * sn, nz = rg.uz * cs + rg.vz * sn, sh = col * (0.8 + 0.2 * Math.max(0, Math.min(1, rg.p[1] / 4)));
          a.p.push(rg.p[0] + nx * rg.r, rg.p[1] + ny * rg.r, rg.p[2] + nz * rg.r); a.n.push(nx, ny, nz); a.c.push(sh, sh, sh); a.uv.push(s / sides * Math.max(1, Math.round(rg.r * 7)), acc * uvScale); } });
      for (let k = 0; k < ring.length - 1; k++) for (let s = 0; s < sides; s++) { const i0 = base + k * (sides + 1) + s, i1 = i0 + sides + 1; a.i.push(i0, i1, i0 + 1, i0 + 1, i1, i1 + 1); }
      a.v += ring.length * (sides + 1);
    }
    const branch = (a, R, from, to, r0, r1, bend) => { const n = 4, pts = [], radii = []; for (let k = 0; k <= n; k++) { const t = k / n; pts.push([from[0] + (to[0] - from[0]) * t + Math.sin(t * 3 + R() * 6) * bend * t * (1 - t) * 2, from[1] + (to[1] - from[1]) * t + (1 - Math.cos(t * PI)) * 0.0, from[2] + (to[2] - from[2]) * t + Math.cos(t * 3 + R() * 6) * bend * t * (1 - t) * 2]); radii.push(r0 + (r1 - r0) * t); } tube(a, pts, radii, 5, 0.4, 0.95); };

    // ---------------------------------------------------------------- the kinds: build(hi, seed) -> { leaves: geo, wood: geo }
    const KINDS = {
      oak(hi, seed) {
        const R = rng(seed), L = Acc(), W = Acc(), cy0 = 6.6, rx = 3.9, ry = 3.1;
        const radial = (x, y, z) => nrm(x / rx, (y - cy0) / ry * 1.1 + 0.15, z / rx), ao = (x, y, z) => { const d = Math.min(1, Math.hypot(x / rx, (y - cy0) / ry, z / rx)); return clamp(0.34 + 0.72 * d * d + 0.3 * ((y - cy0) / ry) * 0.5 + 0.12, 0.3, 1.18); };
        const n = hi ? 70 : 28;
        for (let k = 0; k < n; k++) { const th = R() * PI * 2, ph = Math.acos(1 - R() * 1.55), u = 0.58 + 0.42 * R(), dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph) * (R() < 0.18 ? -0.6 : 1), dz = Math.sin(ph) * Math.sin(th), cx = dx * rx * u, cy = cy0 + dy * ry * u, cz = dz * rx * u, sz = (hi ? 1.55 : 2.15) * (0.8 + 0.5 * R());
          const rd = radial(cx, cy, cz); for (let q = 0; q < (hi ? 2 : 1); q++) { const nn = nrm(rd[0] + (R() - 0.5) * 0.9, rd[1] + (R() - 0.5) * 0.9 + 0.15, rd[2] + (R() - 0.5) * 0.9); card(L, R, cx + (R() - 0.5) * 0.4, cy + (R() - 0.5) * 0.3, cz + (R() - 0.5) * 0.4, nn, sz, sz, R() * PI * 2, radial, ao, 0.72); } }
        for (let k = 0; k < (hi ? 16 : 8); k++) { const th = R() * PI * 2, d = R() * 1.8, y = cy0 + (R() - 0.5) * 3.2; card(L, R, Math.cos(th) * d, y, Math.sin(th) * d, nrm(R() - 0.5, R() * 0.8 + 0.2, R() - 0.5), 1.7, 1.7, R() * 6, radial, () => 0.28, 0.4); }   // dark inner fill: no see-through
        // trunk: flared root, a gentle S-bend, then forks into branches reaching into the crown
        const lean = R() * 0.5 - 0.25, tp = [], tr = []; for (let k = 0; k <= 6; k++) { const t = k / 6; tp.push([Math.sin(t * 2.4 + seed) * 0.12 + lean * t, t * 3.5, Math.cos(t * 2.1 + seed) * 0.12]); tr.push(0.4 - 0.16 * t + (k === 0 ? 0.1 : 0) + (k === 1 ? 0.04 : 0)); }
        tube(W, tp, tr, hi ? 9 : 6, 0.45, 1.0); const top = tp[tp.length - 1];
        const nb = hi ? 6 : 4; for (let k = 0; k < nb; k++) { const th = (k / nb) * PI * 2 + R(), rr = 1.5 + R() * 1.6, yy = 4.6 + R() * 3.2; branch(W, R, [top[0], top[1] - 0.5 - R() * 0.4, top[2]], [Math.cos(th) * rr, yy, Math.sin(th) * rr], 0.17, 0.045, 0.4); }
        return { leaves: toGeo(L), wood: toGeo(W) };
      },
      poplar(hi, seed) {
        const R = rng(seed), L = Acc(), W = Acc(), cy0 = 8.2, rx = 1.55, ry = 5.4;
        const radial = (x, y, z) => nrm(x / rx, (y - cy0) / ry * 0.35, z / rx), ao = (x, y, z) => { const d = Math.min(1, Math.hypot(x / rx, (y - cy0) / (ry * 0.9), z / rx)); return clamp(0.36 + 0.74 * d * d + 0.12 * ((y - cy0) / ry), 0.3, 1.15); };
        const n = hi ? 58 : 24;
        for (let k = 0; k < n; k++) { const y = 2.6 + (k / n) * 10.4 + (R() - 0.5) * 0.7, taper = Math.sin(clamp((y - 2.3) / 11.2) * PI * 0.92 + 0.12) * 0.85 + 0.15, th = R() * PI * 2, d = rx * taper * (0.5 + 0.5 * R()), cx = Math.cos(th) * d, cz = Math.sin(th) * d, sz = (hi ? 1.05 : 1.5) * (0.8 + 0.4 * R()) * (0.7 + 0.3 * taper);
          const rd = radial(cx, y, cz); for (let q = 0; q < (hi ? 2 : 1); q++) card(L, R, cx, y, cz, nrm(rd[0] + (R() - 0.5) * 0.8, rd[1] + (R() - 0.5) * 0.6, rd[2] + (R() - 0.5) * 0.8), sz, sz * 1.15, R() * PI * 2, radial, ao, 0.7); }
        const tp = [], tr = []; for (let k = 0; k <= 8; k++) { const t = k / 8; tp.push([Math.sin(t * 2 + seed) * 0.06, t * 9, Math.cos(t * 1.7 + seed) * 0.06]); tr.push(0.24 - 0.17 * t + (k === 0 ? 0.07 : 0)); } tube(W, tp, tr, hi ? 8 : 6, 0.4, 1.0);
        for (let k = 0; k < (hi ? 7 : 3); k++) { const th = R() * PI * 2, y = 3.2 + R() * 5; branch(W, R, [0, y, 0], [Math.cos(th) * 1.1, y + 1.6 + R(), Math.sin(th) * 1.1], 0.06, 0.02, 0.2); }
        return { leaves: toGeo(L), wood: toGeo(W) };
      },
      spruce(hi, seed) {
        const R = rng(seed), L = Acc(), W = Acc(), H = 13.5, radial = (x, y, z) => nrm(x, 0.55 + (y < 3 ? 0 : 0.0), z), ao = (x, y, z) => { const d = Math.min(1, Math.hypot(x, z) / Math.max(0.6, 3.3 * (1 - (y - 1.4) / H))); return clamp(0.32 + 0.7 * d + 0.18 * (y / H), 0.3, 1.1); };
        const tiers = hi ? 11 : 6;
        for (let t = 0; t < tiers; t++) {
          const f = t / (tiers - 1), y = 1.7 + f * (H - 3.4), rad = 0.5 + 3.1 * Math.pow(1 - f, 0.85), m = Math.max(4, Math.round((hi ? 9 : 6) * (1 - f * 0.55))), off = R() * 6.28;
          for (let k = 0; k < m; k++) {
            const th = off + (k / m) * PI * 2 + (R() - 0.5) * 0.3, ox = Math.cos(th), oz = Math.sin(th), d = rad * 0.55, cy = y - rad * 0.12 + (R() - 0.5) * 0.3, sz = rad * 0.95 + 0.5, sh = sz * (0.8 + 0.2 * R());
            card(L, R, ox * d, cy + 0.15, oz * d, nrm(ox, 0.5 + R() * 0.2, oz), sz, sh, (R() - 0.5) * 0.5, radial, ao, 0.6);                 // the vertical-ish fan seen from the side
            if (hi || k % 2 === 0) card(L, R, ox * d, cy, oz * d, nrm(ox * 0.45, 1, oz * 0.45), sz * 0.8, sh, Math.atan2(oz, ox), radial, ao, 0.5);   // the drooping fan seen from above
          }
        }
        for (let q = 0; q < 2; q++) card(L, R, 0, H - 0.9, 0, nrm(Math.cos(q * PI / 2), 0.15, Math.sin(q * PI / 2)), 0.5, 1.1, 0, radial, () => 0.95, 0.5);   // the leader
        const tp = [], tr = []; for (let k = 0; k <= 7; k++) { const t = k / 7; tp.push([Math.sin(t * 2 + seed) * 0.05, t * H, Math.cos(t * 2) * 0.05]); tr.push(0.3 * (1 - t) + 0.03 + (k === 0 ? 0.08 : 0)); } tube(W, tp, tr, hi ? 8 : 6, 0.4, 1.0);
        for (let k = 0; k < (hi ? 8 : 0); k++) { const th = R() * 6.28, y = 1.0 + R() * 1.4; branch(W, R, [0, y, 0], [Math.cos(th) * 0.9, y - 0.2, Math.sin(th) * 0.9], 0.05, 0.02, 0.1); }   // dead stubs low on the trunk
        return { leaves: toGeo(L), wood: toGeo(W) };
      },
      palm(hi, seed) {
        const R = rng(seed), L = Acc(), W = Acc(), H = 8.2 + R() * 1.6, bend = 0.9 + R() * 0.9, tp = [], tr = [];
        for (let k = 0; k <= 8; k++) { const t = k / 8; tp.push([bend * t * t, t * H, 0.25 * Math.sin(t * 3)]); tr.push(0.3 - 0.13 * t + (k === 0 ? 0.14 : 0) + (k === 8 ? 0.07 : 0)); } tube(W, tp, tr, hi ? 9 : 6, 0.9, 1.05);
        const top = tp[8], n = hi ? 19 : 12, seg = hi ? 5 : 3;
        for (let k = 0; k < n; k++) {
          const a = k * 2.39996 + R() * 0.3, len = 3.5 + R() * 0.9, wd = 0.95, ca = Math.cos(a), sa = Math.sin(a), b0 = L.v, old = k > n - 4 ? 0.72 : 1; let px = 0, py = 0, e = 1.15 - 1.75 * (k / n) + (R() - 0.5) * 0.2;
          for (let j = 0; j <= seg; j++) { const t = j / seg, sag = 0.3 * wd * Math.sin(PI * (0.15 + 0.8 * t)); for (const s of [-1, 0, 1]) { L.p.push(top[0] + ca * px - sa * s * wd, top[1] + py - Math.abs(s) * sag, top[2] + sa * px + ca * s * wd); const nn = nrm(ca * 0.35, 1, sa * 0.35); L.n.push(nn[0], nn[1], nn[2]); const v = (0.55 + 0.5 * t) * old; L.c.push(v * (old < 1 ? 1.5 : 1), v, v * 0.85); L.uv.push((s + 1) / 2, t); } px += Math.cos(e) * len / seg; py += Math.sin(e) * len / seg; e -= 1.35 / seg; }
          for (let j = 0; j < seg; j++) for (let s = 0; s < 2; s++) { const i0 = b0 + j * 3 + s; L.i.push(i0, i0 + 1, i0 + 3, i0 + 1, i0 + 4, i0 + 3); } L.v += (seg + 1) * 3;
        }
        return { leaves: toGeo(L), wood: toGeo(W) };
      },
      bush(hi, seed) {
        const R = rng(seed), L = Acc(), W = Acc(), cy0 = 0.85, rx = 1.2, ry = 0.85, radial = (x, y, z) => nrm(x / rx, (y - cy0) / ry, z / rx), ao = (x, y, z) => { const d = Math.min(1, Math.hypot(x / rx, (y - cy0) / ry, z / rx)); return clamp(0.34 + 0.8 * d * d + 0.18 * (y - cy0), 0.3, 1.12); };
        const n = hi ? 22 : 9; for (let k = 0; k < n; k++) { const th = R() * PI * 2, ph = Math.acos(1 - R() * 1.7), u = 0.5 + 0.5 * R(), cx = Math.sin(ph) * Math.cos(th) * rx * u, cy = cy0 + Math.cos(ph) * ry * u, cz = Math.sin(ph) * Math.sin(th) * rx * u, rd = radial(cx, cy, cz), sz = (hi ? 0.62 : 0.9) * (0.8 + 0.5 * R());
          card(L, R, cx, cy, cz, nrm(rd[0] + (R() - 0.5), rd[1] + (R() - 0.5), rd[2] + (R() - 0.5)), sz, sz, R() * 6.28, radial, ao, 0.7); }
        for (let k = 0; k < 4; k++) { const th = R() * 6.28; branch(W, R, [0, 0, 0], [Math.cos(th) * 0.5, 0.9, Math.sin(th) * 0.5], 0.05, 0.02, 0.1); }
        return { leaves: toGeo(L), wood: toGeo(W) };
      },
    };
    // two seeds per kind so a row of trees is not a row of clones
    const VARS = { oak: [101, 202], poplar: [303], spruce: [404, 505], bush: [606], palm: [707, 808] };
    const GEO = {}; if (!ENV.palms) delete KINDS.palm; Object.keys(KINDS).forEach((k) => { GEO[k] = VARS[k].map((sd) => ({ hi: KINDS[k](true, sd), lo: KINDS[k](false, sd + 7) })); });
    const HSL = { oak: [[0.2, 0.31], [0.3, 0.46], [0.42, 0.68]], poplar: [[0.2, 0.28], [0.28, 0.46], [0.5, 0.74]], spruce: [[0.3, 0.38], [0.28, 0.44], [0.5, 0.74]], bush: [[0.2, 0.32], [0.28, 0.46], [0.42, 0.7]] };   // tint ranges (instance colour multiplies the baked greens)

    HSL.palm = [[0.2, 0.27], [0.24, 0.38], [0.55, 0.78]]; Object.assign(HSL, ENV.treeHSL || {});   // a place can re-tint its trees (dry scrub, dark pines)
    // ---------------------------------------------------------------- planting: every tree is a row in its chunk's list; what is drawn is ONE instanced mesh per kind, variant and
    // detail level, refilled with the trees that are in view. A handful of draws for the whole forest instead of four per chunk, and the detail is chosen tree by tree.
    const CH = 80, chunks = new Map(), pools = new Map(), LITE = c.lite | 0; let total = 0; const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpE = new T.Euler(), tmpP = new T.Vector3(), tmpS = new T.Vector3(), tmpC = new T.Color(), frustum = new T.Frustum(), pv = new T.Matrix4(), sph = new T.Sphere();
    const LODS = [['hi', true], ['hi', false], ['lo', false]];   // detailed + casting a shadow, detailed, light
    function pool(kind, v, world) {
      const key = kind + v + (world || ''); let p = pools.get(key); if (!p) pools.set(key, (p = { kind, v, world, n: 0, cap: 0, trees: [], sets: null })); return p;
    }
    function allocPool(p) {   // (re)build the meshes for the number of trees the pool can hold
      if (p.sets) p.sets.forEach((s) => { scene.remove(s.L, s.W); s.L.dispose(); s.W.dispose(); });
      const g = GEO[p.kind][p.v], n = (p.cap = p.trees.length);
      p.sets = LODS.map(([lod, cast]) => {
        const mk = (geo, mat) => { const m = new T.InstancedMesh(geo, mat, 0); m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = false; m.visible = false; m.userData.dyn = true; return m; };
        const L = mk(g[lod].leaves, MAT[p.kind]), W = mk(g[lod].wood, barkMat);
        L.instanceMatrix = W.instanceMatrix = new T.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(T.DynamicDrawUsage); L.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage);
        scene.add(L, W); return { L, W, ids: new Int32Array(n), n: 0, k: 0, dirty: false };
      });
    }
    function plant(list, parent, world) { // list of { kind, x, y, z, s, r } in world coordinates; world: only drawn while that world is active (the open field)
      const touched = new Set();
      list.forEach((o) => {
        const v = (o.v || 0) % GEO[o.kind].length, p = pool(o.kind, v, world), s = o.s || 1, tilt = (Math.random() - 0.5) * 0.05, t = { x: o.x, y: o.y, z: o.z, m: new Float32Array(16), c: new Float32Array(3), p, id: p.trees.length };
        tmpE.set(tilt, o.r || 0, tilt * 0.7); tmpQ.setFromEuler(tmpE); tmpP.set(o.x, o.y - 0.1, o.z); tmpS.set(s * (0.9 + Math.random() * 0.25), s * (0.92 + Math.random() * 0.2), s * (0.9 + Math.random() * 0.25)); tmpM.compose(tmpP, tmpQ, tmpS).toArray(t.m);
        const h = HSL[o.kind]; tmpC.setHSL(h[0][0] + Math.random() * (h[0][1] - h[0][0]), h[1][0] + Math.random() * (h[1][1] - h[1][0]), h[2][0] + Math.random() * (h[2][1] - h[2][0]));
        if (o.kind !== 'spruce' && o.kind !== 'palm' && Math.random() < 0.07) tmpC.setHSL(0.1 + Math.random() * 0.05, 0.55, 0.62);   // the odd yellowing tree
        tmpC.toArray(t.c); { const g = GEO[o.kind][v].hi.leaves; if (!g.boundingBox) g.computeBoundingBox(); t.top = o.y + g.boundingBox.max.y * tmpS.y; } p.trees.push(t); touched.add(p);
        const key = Math.floor(o.x / CH) + ',' + Math.floor(o.z / CH) + (world || ''); let ch = chunks.get(key); if (!ch) chunks.set(key, (ch = { world, trees: [], cx: (Math.floor(o.x / CH) + 0.5) * CH, cz: (Math.floor(o.z / CH) + 0.5) * CH, cy: o.y + 6, y0: o.y, y1: o.y, top: o.y, rad: CH * 0.71 + 14 }));
        ch.trees.push(t); ch.top = Math.max(ch.top, t.top); ch.y0 = Math.min(ch.y0, o.y); ch.y1 = Math.max(ch.y1, o.y); ch.cy = (ch.y0 + ch.y1) / 2 + 6; ch.rad = CH * 0.71 + 14 + (ch.y1 - ch.y0) / 2; total++;
      });
      touched.forEach(allocPool);
    }
    // per frame: frustum + distance test per chunk, detail and shadow per tree (shadows only where the sun's shadow box reaches). Buffers are refilled only when the selection changed.
    const stats = { drawn: 0, hi: 0, lo: 0 }, NEAR = LITE ? 55 : 125;
    function put(p, l, id) { const s = p.sets[l]; if (s.k >= s.n || s.ids[s.k] !== id) { s.dirty = true; s.ids[s.k] = id; } s.k++; }
    function update(camera, t, car, world, shx, force) {   // force = number of chunks to show with both LODs and shadows regardless of distance (loading-screen warm-up)
      TIME.value = t; camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); stats.drawn = stats.hi = stats.lo = 0;
      const px = camera.position.x, pz = camera.position.z, sr = (shx || 40) * 1.45 + 14, sr2 = sr * sr, near2 = NEAR * NEAR;
      pools.forEach((p) => p.sets.forEach((s) => { s.k = 0; s.dirty = false; }));
      chunks.forEach((ch) => {
        if (ch.world && ch.world !== world) return;
        if (force > 0) { force--; stats.drawn++; ch.trees.forEach((o) => { for (let l = 0; l < 3; l++) put(o.p, l, o.id); }); return; }
        const d = Math.hypot(ch.cx - px, ch.cz - pz); if (d > 900 + ch.rad) return; sph.center.set(ch.cx, ch.cy, ch.cz); sph.radius = ch.rad;
        const seen = d < ch.rad || frustum.intersectsSphere(sph), casts = car && Math.hypot(ch.cx - car.x, ch.cz - car.z) < sr + ch.rad; if ((!seen || ch.occ) && !casts) return;   // a tree behind the camera can still throw its shadow into view
        stats.drawn++; const T0 = ch.trees;
        for (let i = 0; i < T0.length; i++) {
          const o = T0[i]; if (casts) { const ax = o.x - car.x, az = o.z - car.z; if (ax * ax + az * az < sr2) { put(o.p, 0, o.id); stats.hi++; continue; } }
          if (!seen || ch.occ) continue; const bx = o.x - px, bz = o.z - pz; if (bx * bx + bz * bz < near2) { put(o.p, 1, o.id); stats.hi++; } else { put(o.p, 2, o.id); stats.lo++; }
        }
      });
      pools.forEach((p) => p.sets.forEach((s) => {
        if (s.dirty || s.k !== s.n) {
          s.n = s.k; const M = s.L.instanceMatrix, C = s.L.instanceColor; if (s.dirty) { for (let i = 0; i < s.n; i++) { const o = p.trees[s.ids[i]]; M.array.set(o.m, i * 16); C.array.set(o.c, i * 3); } M.updateRange.count = s.n * 16; C.updateRange.count = s.n * 3; M.needsUpdate = C.needsUpdate = true; }
          s.L.count = s.W.count = s.n; s.L.visible = s.W.visible = s.n > 0;
        }
      }));
    }
    return { plant, update, stats, get count() { return total; }, chunks, KINDS: Object.keys(KINDS) };
  };
})();
