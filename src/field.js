// The OPEN FIELD. A 1 km runway for top-speed runs, a skid pad, kicker ramps, whoops, boost pads, speed traps,
// slalom / cone grid / tyre stacks / hay-bale pyramid to knock over, hot-air balloons. Everything lives in a group translated to
// the field centre (local +x = runway direction), far from the circuit on a flattened part of the terrain.
// The game asks it for: ground height, surface, boost pads, speed traps, the list of knockable props, and animates it with update().
window.FRField = function (E) {
  'use strict';
  const { T, scene, rnd, clamp, lerp, mkCanvas, finish, once, roadMat, macroVar, normalFromCanvas, AN } = E, MAXT = E.maxTex || 4096, PI = Math.PI, C = E.center;
  const root = new T.Group(); root.position.set(C.x, 0, C.z); root.visible = false; scene.add(root);
  const R_FENCE = 730, RW_LEN = 1040, RW_W = 40;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // ---------------------------------------------------------------- layout (local coordinates: x along the runway, z across, h = heading)
  const RAMPS = [
    { x: 420, z: 0, h: 0, len: 26, w: 18, hgt: 5.0 },                                   // the big one at the end of the runway
    { x: -300, z: -100, h: 0, len: 14, w: 9, hgt: 2.0 }, { x: -140, z: -100, h: 0, len: 15, w: 9, hgt: 2.7 }, { x: 30, z: -100, h: 0, len: 17, w: 9, hgt: 3.4 },
    { x: -150, z: 170, h: -PI / 2 + 0.25, len: 16, w: 10, hgt: 2.8 },                    // aimed across the skid pad
  ];
  const PADS = [{ x: -330, z: 0, len: 16, w: 12 }, { x: -80, z: 0, len: 16, w: 12 }, { x: 180, z: 0, len: 16, w: 12 }, { x: 345, z: 0, len: 18, w: 14 }, { x: -340, z: -100, len: 12, w: 8 }, { x: -20, z: -100, len: 12, w: 8 }];
  const TRAPS = [{ x: -200, name: 'TRAP 1' }, { x: 60, name: 'TRAP 2' }, { x: 300, name: 'TRAP 3' }];
  const SKID = { x: 20, z: 190, r0: 26, r1: 56 };
  const WHOOPS = { x0: -140, x1: 112, z: -190, half: 15, period: 14, hgt: 1.25 };      // seven ridges across a 30 m wide strip
  const HILL = { x: 640, z: 0, r: 95, hgt: 3.4 };                                       // the landing hill behind the big ramp

  // ground height from ramps (wedges with a sharp lip) and the bump fields; also reports pad / asphalt
  const out = { h: 0, pad: false, asphalt: false };
  const bumpH = (lx, lz) => {
    let h = 0;
    const d = Math.hypot(lx - HILL.x, lz - HILL.z); if (d < HILL.r) { const c = Math.cos((d / HILL.r) * PI / 2); h = Math.max(h, HILL.hgt * c * c); }
    if (lx > WHOOPS.x0 && lx < WHOOPS.x1) { const dz = Math.abs(lz - WHOOPS.z); if (dz < WHOOPS.half + 4) { const s = Math.sin((PI * (lx - WHOOPS.x0)) / WHOOPS.period); h = Math.max(h, WHOOPS.hgt * s * s * (1 - smooth(WHOOPS.half - 2, WHOOPS.half + 4, dz))); } }
    return h;
  };
  function sample(wx, wz) {
    const lx = wx - C.x, lz = wz - C.z; let h = bumpH(lx, lz);
    for (let i = 0; i < RAMPS.length; i++) {
      const r = RAMPS[i], dx = lx - r.x, dz = lz - r.z, cs = Math.cos(r.h), sn = Math.sin(r.h), u = dx * cs - dz * sn, v = dx * sn + dz * cs;
      if (u > 0 && u < r.len && Math.abs(v) < r.w / 2) h = Math.max(h, (r.hgt * u) / r.len);
    }
    out.h = h;
    out.pad = false; for (let i = 0; i < PADS.length; i++) { const p = PADS[i]; if (Math.abs(lx - p.x) < p.len / 2 && Math.abs(lz - p.z) < p.w / 2) { out.pad = true; break; } }
    const rd = Math.hypot(lx - SKID.x, lz - SKID.z);
    out.asphalt = (Math.abs(lx) < RW_LEN / 2 && Math.abs(lz) < RW_W / 2) || (rd > SKID.r0 && rd < SKID.r1);
    return out;
  }
  const trapCross = (x0, z0, x1, z1) => { // did the car cross one of the speed-trap lines between two positions? returns its index or -1
    const a = x0 - C.x, b = x1 - C.x, z = z1 - C.z; if (Math.abs(z) > 24) return -1;
    for (let i = 0; i < TRAPS.length; i++) if ((a < TRAPS[i].x) !== (b < TRAPS[i].x)) return i; return -1;
  };

  // ---------------------------------------------------------------- helpers
  const worldUV = (g, s) => { const p = g.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / s; uv[i * 2 + 1] = p.getZ(i) / s; } g.setAttribute('uv', new T.BufferAttribute(uv, 2)); return g; };
  const bake = (parts) => { // merge geometries with a flat colour (and optional per-vertex variation) into one non-indexed geometry
    const pos = [], nor = [], col = [], uvs = [];
    parts.forEach((p) => {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone(); if (p.m) g.applyMatrix4(p.m); const P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv;
      for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uvs.push(UV ? UV.getX(i) : 0, UV ? UV.getY(i) : 0); const hh = Math.sin(i * 12.9898 + (p.seed || 0) * 78.2) * 43758.5453, j = 1 + ((hh - Math.floor(hh)) - 0.5) * (p.vary || 0); col.push(p.color[0] * j, p.color[1] * j, p.color[2] * j); }
    });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); return g;
  };
  const M4 = (x, y, z, rx = 0, ry = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1));
  const po = (f) => ({ polygonOffset: true, polygonOffsetFactor: -f, polygonOffsetUnits: -f });

  // meadow tile (2048 px = 9 m): blades in several greens, dry straw, clover clusters, wild flowers, soil specks. No rows: this is not a paddy.
  const grassCv = (() => {
    const S2 = 2048, c = mkCanvas(S2 * 2, S2 * 2), x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = '#35541f'; x.fillRect(0, 0, S2, S2);
    for (let i = 0; i < 80; i++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.5 ? '170,210,90' : '10,25,5'},${rnd(0.012, 0.035)})`; x.beginPath(); x.ellipse(rnd(0, S2), rnd(0, S2), rnd(80, 320), rnd(60, 220), rnd(0, PI), 0, PI * 2); x.fill(); }
    const greens = ['79,122,42', '111,154,58', '44,74,24', '134,168,71', '163,176,90', '30,52,16'];
    x.lineCap = 'round';
    for (let i = 0; i < 120000; i++) { x.strokeStyle = `rgba(${greens[Math.floor(rnd(0, greens.length))]},${rnd(0.3, 0.8)})`; x.lineWidth = rnd(0.8, 1.7); const px = rnd(0, S2), py = rnd(0, S2); x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + rnd(-3, 3), py - rnd(3, 8), px + rnd(-5, 5), py - rnd(7, 18)); x.stroke(); }
    for (let i = 0; i < 4200; i++) { x.strokeStyle = `rgba(181,154,82,${rnd(0.3, 0.6)})`; x.lineWidth = rnd(0.8, 1.4); const px = rnd(0, S2), py = rnd(0, S2); x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd(-4, 4), py - rnd(6, 16)); x.stroke(); }
    for (let k = 0; k < 40; k++) { const cx = rnd(0, S2), cy = rnd(0, S2); for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.4 ? '96,148,52' : '70,118,40'},0.85)`; x.beginPath(); x.arc(cx + rnd(-30, 30), cy + rnd(-30, 30), rnd(3, 6), 0, PI * 2); x.fill(); } }
    for (let i = 0; i < 900; i++) { const f = ['255,255,245', '255,224,80', '190,150,230', '255,170,200'][Math.floor(rnd(0, 4))]; x.fillStyle = `rgba(${f},0.9)`; x.beginPath(); x.arc(rnd(0, S2), rnd(0, S2), rnd(1.1, 2.1), 0, PI * 2); x.fill(); }
    for (let i = 0; i < 420; i++) { x.fillStyle = `rgba(60,42,22,${rnd(0.2, 0.5)})`; x.fillRect(rnd(0, S2), rnd(0, S2), rnd(1.5, 4), rnd(1.5, 4)); }
    return c;
  })();
  const grassBase = once(finish(grassCv)), grassTexAt = (rep) => { const t = grassBase.clone(); t.needsUpdate = true; t.repeat.set(rep, rep); return t; };
  const grassNrm = (() => { const nc = mkCanvas(2048, 2048); nc.getContext('2d').drawImage(grassCv, 0, 0, 2048, 2048); return normalFromCanvas(nc, 0.9); })();

  // ---------------------------------------------------------------- ground: tiled grass x a big mask (mown stripes, worn dirt, rough patches)
  {
    const SZ = 2048, mc = mkCanvas(SZ, SZ), mx = mc.getContext('2d'), span = 1700; // the mask covers 1700 m: 0.83 m per px
    mx.fillStyle = 'rgb(128,128,128)'; mx.fillRect(0, 0, SZ, SZ);
    const px = (m) => (m / span + 0.5) * SZ;
    // mowing: wide bands along the runway, a lighter/darker diagonal pass on top
    for (let i = -60; i < 60; i++) { mx.fillStyle = i % 2 ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.085)'; mx.fillRect(0, px(i * 12), SZ, (12 / span) * SZ); }
    mx.save(); mx.translate(SZ / 2, SZ / 2); mx.rotate(0.55); for (let i = -80; i < 80; i++) { mx.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)'; mx.fillRect(-SZ, i * 18, SZ * 2, 9); } mx.restore();
    const blob = (x, z, rx, rz, rgb, a) => { const g = mx.createRadialGradient(px(x), px(z), 0, px(x), px(z), px(x + rx) - px(x)); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); mx.save(); mx.translate(px(x), px(z)); mx.scale(1, rz / rx); mx.translate(-px(x), -px(z)); mx.fillStyle = g; mx.beginPath(); mx.arc(px(x), px(z), px(x + rx) - px(x), 0, PI * 2); mx.fill(); mx.restore(); };
    for (let i = 0; i < 90; i++) blob(rnd(-520, 520), rnd(-520, 520), rnd(14, 60), rnd(10, 40), rnd(0, 1) > 0.5 ? '40,30,10' : '200,255,120', rnd(0.05, 0.16));   // rough / lush patches
    for (let i = 0; i < 26; i++) blob(rnd(-480, 480), rnd(-480, 480), rnd(6, 22), rnd(5, 16), '255,205,150', rnd(0.2, 0.38));                                         // bare, dry earth
    blob(SKID.x, SKID.z, 62, 62, '255,200,140', 0.3);                                                                                                               // worn ground round the skid pad
    for (const z of [-36, 36]) { mx.fillStyle = 'rgba(255,205,150,0.22)'; mx.fillRect(px(-540), px(z) - 6, px(540) - px(-540), 12); }                               // trodden verges along the runway
    
    const mask = once(new T.CanvasTexture(mc)); mask.wrapS = mask.wrapT = T.ClampToEdgeWrapping; mask.anisotropy = AN;
    const tile = grassTexAt(span / 9); grassNrm.repeat.set(span / 9, span / 9);
    const mat = new T.MeshStandardMaterial(Object.assign({ map: tile, normalMap: grassNrm, normalScale: new T.Vector2(0.7, 0.7), color: new T.Color(1.15, 1.1, 0.95), roughness: 1, metalness: 0 }, po(4)));
    macroVar(mat, 0.012, 0.82, 1.18, 0.0, 0.18, 0.03);
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
      prev(sh); sh.uniforms.tMask = { value: mask }; sh.uniforms.uCtr = { value: new T.Vector2(C.x, C.z) }; sh.uniforms.uSpan = { value: span };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMask; uniform vec2 uCtr; uniform float uSpan;').replace('#include <map_fragment>', `#include <map_fragment>
  { vec2 mu = (vWP.xz - uCtr) / uSpan + 0.5; vec3 mk = texture2D(tMask, mu).rgb * 2.0; float inside = step(0.0, mu.x) * step(mu.x, 1.0) * step(0.0, mu.y) * step(mu.y, 1.0); diffuseColor.rgb *= mix(vec3(1.0), mk, inside); }`);
    };
    mat.customProgramCacheKey = () => 'fieldground';
    const g = new T.CircleGeometry(span / 2 + 40, 256); g.rotateX(-PI / 2);
    const m = new T.Mesh(g, mat); m.position.y = -0.03; m.receiveShadow = true; root.add(m);
  }

  // ---------------------------------------------------------------- runway + skid pad (the circuit's asphalt, with its own polygon offset) and painted markings
  const rwMat = new T.MeshPhysicalMaterial(Object.assign({ map: roadMat.map, normalMap: roadMat.normalMap, roughness: 0.84, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.46, envMapIntensity: 1.1 }, po(6))); rwMat.normalScale.set(0.45, 0.45);
  macroVar(rwMat, 0.04, 0.84, 1.14, 0.08, 0.24, 0.05); rwMat.customProgramCacheKey = () => 'fieldasphalt';
  {
    const g = new T.PlaneGeometry(RW_LEN, RW_W); g.rotateX(-PI / 2); worldUV(g, 9); const rw = new T.Mesh(g, rwMat); rw.position.y = 0.0; rw.receiveShadow = true; root.add(rw);
    const sg = new T.RingGeometry(SKID.r0, SKID.r1, 256, 1); sg.rotateX(-PI / 2); worldUV(sg, 9); const sk = new T.Mesh(sg, rwMat); sk.position.set(SKID.x, 0.0, SKID.z); sk.receiveShadow = true; root.add(sk);
    // markings: one long texture (8192 x 512 for 1040 x 40 m: 0.13 m per px)
    const W = MAXT >= 16384 ? 16384 : 8192, H = W / 16, K = W / 8192, c = mkCanvas(W, H), x = c.getContext('2d'), mpx = W / RW_LEN, X = (m) => (m + RW_LEN / 2) * mpx, Z = (m) => (m + RW_W / 2) * (H / RW_W);
    x.fillStyle = '#f2efe6'; x.fillRect(0, Z(-RW_W / 2 + 1.2), W, 0.35 * (H / RW_W)); x.fillRect(0, Z(RW_W / 2 - 1.55), W, 0.35 * (H / RW_W));                               // edge lines
    for (let m = -RW_LEN / 2 + 60; m < RW_LEN / 2 - 60; m += 24) x.fillRect(X(m), Z(-0.15), 9 * mpx, 0.3 * (H / RW_W));                                                      // centre dashes
    for (const sd of [-1, 1]) { const e = sd < 0 ? -RW_LEN / 2 + 6 : RW_LEN / 2 - 6; for (let i = -8; i < 8; i++) x.fillRect(X(e) - (sd > 0 ? 10 * mpx : 0), Z(i * 1.1 + 0.2), 10 * mpx, 0.5 * (H / RW_W)); }   // threshold piano keys
    x.fillStyle = '#f2efe6'; x.save(); x.font = `800 ${Math.round(9 * (H / RW_W))}px "Montserrat", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.translate(X(-RW_LEN / 2 + 48), Z(0)); x.rotate(PI / 2); x.fillText('09', 0, 0); x.restore();
    x.save(); x.font = `800 ${Math.round(9 * (H / RW_W))}px "Montserrat", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.translate(X(RW_LEN / 2 - 48), Z(0)); x.rotate(-PI / 2); x.fillText('27', 0, 0); x.restore();
    TRAPS.forEach((t) => { x.fillStyle = '#f2efe6'; x.fillRect(X(t.x) - 0.3 * mpx, 0, 0.6 * mpx, H); x.fillStyle = '#e8501a'; x.fillRect(X(t.x) - 0.3 * mpx, 0, 0.6 * mpx, 12 * K); });                  // speed-trap lines
    x.fillStyle = 'rgba(0,0,0,0.38)'; for (let i = 0; i < 90; i++) x.fillRect(rnd(0, W), Z(rnd(-6, 6)), rnd(80, 600) * K, rnd(1.5, 4) * K);                                              // rubber from launches
    const t = once(new T.CanvasTexture(c)); t.encoding = T.sRGBEncoding; t.anisotropy = AN;
    const mk = new T.Mesh(new T.PlaneGeometry(RW_LEN, RW_W).rotateX(-PI / 2), new T.MeshPhysicalMaterial(Object.assign({ map: t, transparent: true, roughness: 0.5, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.25, depthWrite: false }, po(9)))); mk.position.y = 0.01; mk.receiveShadow = true; root.add(mk);
    // skid-pad ring lines
    const lc = mkCanvas(2048, 2048), lx = lc.getContext('2d'); lx.translate(1024, 1024); lx.strokeStyle = '#f2efe6'; lx.lineWidth = 14; const sc = 1024 / (SKID.r1 + 2);
    for (const r of [SKID.r0 + 1.2, SKID.r1 - 1.2]) { lx.beginPath(); lx.arc(0, 0, r * sc, 0, PI * 2); lx.stroke(); }
    lx.setLineDash([72, 104]); lx.lineWidth = 12; lx.beginPath(); lx.arc(0, 0, ((SKID.r0 + SKID.r1) / 2) * sc, 0, PI * 2); lx.stroke();
    const lt = once(new T.CanvasTexture(lc)); lt.encoding = T.sRGBEncoding; lt.anisotropy = AN;
    const ring = new T.Mesh(new T.PlaneGeometry((SKID.r1 + 2) * 2, (SKID.r1 + 2) * 2).rotateX(-PI / 2), new T.MeshPhysicalMaterial(Object.assign({ map: lt, transparent: true, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.25, depthWrite: false }, po(9)))); ring.position.set(SKID.x, 0.01, SKID.z); root.add(ring);
  }

  // ---------------------------------------------------------------- ramps, whoops, landing hill
  {
    const hz = mkCanvas(1024, 1024), hx = hz.getContext('2d'); hx.scale(4, 4); hx.fillStyle = '#17171a'; hx.fillRect(0, 0, 256, 256); hx.fillStyle = '#f2c500';
    for (let i = -4; i < 8; i++) { hx.beginPath(); hx.moveTo(i * 64, 0); hx.lineTo(i * 64 + 32, 0); hx.lineTo(i * 64 + 32 - 128, 256); hx.lineTo(i * 64 - 128, 256); hx.closePath(); hx.fill(); }
    for (let i = 0; i < 500; i++) { hx.fillStyle = `rgba(${rnd(0, 1) > 0.5 ? '255,255,255' : '0,0,0'},${rnd(0.02, 0.07)})`; hx.fillRect(rnd(0, 256), rnd(0, 256), rnd(1, 3), rnd(1, 3)); }
    const ht = new T.CanvasTexture(hz); ht.encoding = T.sRGBEncoding; ht.wrapS = ht.wrapT = T.RepeatWrapping; ht.anisotropy = AN;
    const top = new T.MeshPhysicalMaterial({ map: ht, roughness: 0.5, metalness: 0.1, clearcoat: 0.3, clearcoatRoughness: 0.2, envMapIntensity: 0.8 }), side = new T.MeshPhysicalMaterial({ color: 0x2a2c30, roughness: 0.34, metalness: 0.6, clearcoat: 0.8, clearcoatRoughness: 0.14 });
    RAMPS.forEach((r) => {
      const L = r.len, w = r.w / 2, H = r.hgt, p = [], uv = [];
      const tri = (a, b, c) => p.push(...a, ...b, ...c);
      tri([0, 0, -w], [L, H, w], [L, H, -w]); tri([0, 0, -w], [0, 0, w], [L, H, w]);           // top (6 verts)
      tri([0, 0, -w], [L, H, -w], [L, 0, -w]); tri([0, 0, w], [L, 0, w], [L, H, w]);           // sides
      tri([L, 0, -w], [L, H, -w], [L, H, w]); tri([L, 0, -w], [L, H, w], [L, 0, w]);           // back
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
      for (let i = 0; i < 6; i++) { const x = p[i * 3], z = p[i * 3 + 2]; uv.push(x / 4, (z + w) / 4); } for (let i = 6; i < 18; i++) uv.push(0, 0);
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.addGroup(0, 6, 0); g.addGroup(6, 12, 1); g.computeVertexNormals();
      const m = new T.Mesh(g, [top, side]); m.position.set(r.x, 0.0, r.z); m.rotation.y = r.h; m.castShadow = m.receiveShadow = true; root.add(m);
    });
    // bump fields built by sampling the same height function the car uses
    const bump = (cx, cz, sx, sz, seg) => {
      const g = new T.PlaneGeometry(sx, sz, Math.round(sx / seg), Math.round(sz / seg)); g.rotateX(-PI / 2); const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, bumpH(cx + p.getX(i), cz + p.getZ(i)) + 0.0); g.computeVertexNormals();
      worldUV(g, 9); const m = new T.Mesh(g, new T.MeshStandardMaterial(Object.assign({ map: grassTexAt(1), color: new T.Color(1.1, 1.02, 0.85), roughness: 1 }, po(5))));
      macroVar(m.material, 0.03, 0.86, 1.14, 0.0, 0.18, 0.03); m.position.set(cx, -0.02, cz); m.receiveShadow = m.castShadow = true; root.add(m);
    };
    bump((WHOOPS.x0 + WHOOPS.x1) / 2, WHOOPS.z, WHOOPS.x1 - WHOOPS.x0 + 6, WHOOPS.half * 2 + 12, 1.0);
    bump(HILL.x, HILL.z, HILL.r * 2 + 4, HILL.r * 2 + 4, 2.0);
  }

  // ---------------------------------------------------------------- boost pads (scrolling HDR chevrons)
  const padTex = (() => {
    const c = mkCanvas(512, 512), x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = '#0c0d10'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#ffd53a'; x.beginPath(); x.moveTo(128, 30); x.lineTo(236, 150); x.lineTo(236, 206); x.lineTo(128, 86); x.lineTo(20, 206); x.lineTo(20, 150); x.closePath(); x.fill();
    x.fillRect(0, 0, 10, 256); x.fillRect(246, 0, 10, 256);
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = AN; return t;
  })();
  PADS.forEach((p) => {
    const g = new T.PlaneGeometry(p.len, p.w); g.rotateX(-PI / 2); const m = new T.Mesh(g, new T.MeshBasicMaterial({ map: padTex, color: new T.Color(3.6, 3.2, 1.7), transparent: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 }));
    // the chevrons point along +x: rotate the texture so its "up" is the runway direction
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, v, u * (p.len / 4.5)); } padTex.repeat.set(1, 1);
    m.position.set(p.x, 0.02, p.z); root.add(m);
  });

  // ---------------------------------------------------------------- speed traps: gate, banner, LED read-out
  const sign = mkCanvas(1024, 320), sx = sign.getContext('2d'), signTex = new T.CanvasTexture(sign); signTex.encoding = T.sRGBEncoding; signTex.anisotropy = AN;
  function drawSign(txt) { sx.setTransform(2, 0, 0, 2, 0, 0); sx.fillStyle = '#0a0d0a'; sx.fillRect(0, 0, 512, 160); sx.fillStyle = '#E10600'; sx.font = '800 30px "Fira Sans Extra Condensed", sans-serif'; sx.textAlign = 'center'; sx.fillText('SPEED TRAP', 256, 40); sx.fillStyle = '#ffd53a'; sx.font = '800 84px "Montserrat", sans-serif'; sx.fillText(txt, 256, 124); signTex.needsUpdate = true; }
  drawSign('- - -');
  const signs = [];
  TRAPS.forEach((t) => {
    const g = new T.Group(); g.position.set(t.x, 0, 0);
    const pole = new T.MeshPhysicalMaterial({ color: 0x16181d, roughness: 0.32, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.2 });
    [-23, 23].forEach((z) => { const m = new T.Mesh(new T.BoxGeometry(0.6, 9, 0.6), pole); m.position.set(0, 4.5, z); m.castShadow = true; g.add(m); });
    const beam = new T.Mesh(new T.BoxGeometry(0.7, 1.1, 46.6), pole); beam.position.set(0, 9, 0); beam.castShadow = true; g.add(beam);
    const panel = new T.Mesh(new T.PlaneGeometry(10, 3.1), new T.MeshBasicMaterial({ map: signTex, color: new T.Color(2.3, 2.3, 2.3) })); panel.position.set(-0.4, 7.6, 0); panel.rotation.y = -PI / 2; g.add(panel);
    const panel2 = panel.clone(); panel2.position.x = 0.4; panel2.rotation.y = PI / 2; g.add(panel2);
    const led = new T.Mesh(new T.BoxGeometry(0.9, 0.1, 46), new T.MeshBasicMaterial({ color: new T.Color(3.4, 1.5, 0.25) })); led.position.set(0, 8.4, 0); g.add(led);
    root.add(g); signs.push(g);
  });

  // ---------------------------------------------------------------- start: gantry, paddock containers, pennants, distance boards, rope fence
  {
    const start = new T.Group(); start.position.set(-RW_LEN / 2 + 30, 0, 0);
    const gm = new T.MeshPhysicalMaterial({ color: 0x16181d, roughness: 0.32, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.2 });
    [-22, 22].forEach((z) => { const m = new T.Mesh(new T.BoxGeometry(1.1, 11, 1.1), gm); m.position.set(0, 5.5, z); m.castShadow = true; start.add(m); });
    const bc = mkCanvas(4096, 512), bx = bc.getContext('2d'); bx.scale(2, 2); bx.fillStyle = '#16181d'; bx.fillRect(0, 0, 2048, 256); bx.fillStyle = '#E10600'; bx.fillRect(0, 0, 2048, 14); bx.fillRect(0, 242, 2048, 14);
    bx.fillStyle = '#F3EEE2'; bx.font = '800 150px "Montserrat", sans-serif'; bx.textAlign = 'center'; bx.textBaseline = 'middle'; bx.fillText('OPEN FIELD', 1024, 134);
    const bt = new T.CanvasTexture(bc); bt.encoding = T.sRGBEncoding; bt.anisotropy = AN;
    const banner = new T.Mesh(new T.BoxGeometry(1.0, 3.6, 46), [new T.MeshPhysicalMaterial({ map: bt, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12 }), new T.MeshPhysicalMaterial({ map: bt, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12 }), new T.MeshStandardMaterial({ color: 0x16181d }), new T.MeshStandardMaterial({ color: 0x16181d }), new T.MeshStandardMaterial({ color: 0x16181d }), new T.MeshStandardMaterial({ color: 0x16181d })]);
    banner.position.set(0, 10.4, 0); banner.castShadow = true; start.add(banner);
    const sl = new T.Mesh(new T.BoxGeometry(1.1, 0.12, 45.4), new T.MeshBasicMaterial({ color: new T.Color(3.4, 0.3, 0.22) })); sl.position.set(0, 8.5, 0); start.add(sl);   // glowing red strip
    [-22, 22].forEach((z) => { const b = new T.Mesh(new T.SphereGeometry(0.34, 24, 16), new T.MeshBasicMaterial({ color: new T.Color(3.6, 3.4, 2.6) })); b.position.set(0, 11.3, z); start.add(b); });
    // chequered start strip
    const cc = mkCanvas(64, 512), cx = cc.getContext('2d'); for (let j = 0; j < 16; j++) for (let i = 0; i < 2; i++) { cx.fillStyle = (i + j) % 2 ? '#f2efe6' : '#101010'; cx.fillRect(i * 32, j * 32, 32, 32); }
    const ct = new T.CanvasTexture(cc); ct.encoding = T.sRGBEncoding; const chk = new T.Mesh(new T.PlaneGeometry(2, RW_W - 6).rotateX(-PI / 2), new T.MeshStandardMaterial(Object.assign({ map: ct, roughness: 0.8 }, po(11)))); chk.rotation.y = 0; chk.position.set(-3, 0.02, 0);
    const uvc = chk.geometry.attributes.uv; for (let i = 0; i < uvc.count; i++) uvc.setXY(i, uvc.getX(i), uvc.getY(i) * 1); root.add(start); start.add(chk);
    // paddock containers behind the line
    const box = (col, name) => { const kc = mkCanvas(1024, 512), kx = kc.getContext('2d'); kx.scale(4, 4); kx.fillStyle = col; kx.fillRect(0, 0, 256, 128); kx.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 0; i < 24; i++) kx.fillRect(i * 11, 0, 4, 128); kx.fillStyle = '#F3EEE2'; kx.font = '800 40px "Montserrat", sans-serif'; kx.textAlign = 'center'; kx.fillText(name, 128, 78); const t = new T.CanvasTexture(kc); t.encoding = T.sRGBEncoding; t.anisotropy = AN; return new T.MeshPhysicalMaterial({ map: t, roughness: 0.36, metalness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 1.1 }); };
    [['#2a3d6b', 'TEAM'], ['#9a7a2a', 'TYRES'], ['#16181d', 'PIT'], ['#7a2a2a', 'SPARES'], ['#3d3a2a', 'TOOLS'], ['#b0401a', 'FUEL']].forEach((d, i) => {
      const m = new T.Mesh(new T.BoxGeometry(12, 2.6, 2.6), box(d[0], d[1])); m.position.set(-RW_LEN / 2 + 8 + (i % 3) * 13.5, 1.3 + (i > 2 ? 2.6 : 0), -34); m.castShadow = m.receiveShadow = true; root.add(m);
    });
    // distance boards every 100 m along the runway's south edge
    for (let k = -4; k <= 4; k++) {
      const c = mkCanvas(512, 512), x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = '#16181d'; x.fillRect(0, 0, 256, 256); x.strokeStyle = '#E10600'; x.lineWidth = 12; x.strokeRect(8, 8, 240, 240); x.fillStyle = '#F3EEE2'; x.font = '800 120px "Montserrat", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(Math.abs(k * 100 + 500)), 128, 118); x.font = '800 36px "Fira Sans Extra Condensed", sans-serif'; x.fillText('M TO END', 128, 206);
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = AN;
      const b = new T.Mesh(new T.PlaneGeometry(2.4, 2.4), new T.MeshPhysicalMaterial({ map: t, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.14, side: T.DoubleSide })); b.position.set(k * 100, 2.4, 25); b.rotation.y = -PI / 2; b.castShadow = true;
      const post = new T.Mesh(new T.BoxGeometry(0.16, 2.4, 0.16), gm); post.position.set(k * 100, 1.2, 25.2); post.castShadow = true; root.add(b, post);
    }
    // rope fence round the field: posts + a red / white rope
    const N = 360, posts = new T.InstancedMesh(new T.BoxGeometry(0.2, 1.3, 0.2), new T.MeshPhysicalMaterial({ color: 0xF3EEE2, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 }), N), mm = new T.Matrix4();
    for (let i = 0; i < N; i++) { const a = (i / N) * PI * 2; mm.makeTranslation(Math.cos(a) * R_FENCE, 0.65, Math.sin(a) * R_FENCE); posts.setMatrixAt(i, mm); } posts.frustumCulled = false; root.add(posts);
    const rope = new T.Mesh(new T.TorusGeometry(R_FENCE, 0.05, 10, 720).rotateX(PI / 2), new T.MeshPhysicalMaterial({ color: 0xE8501A, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.12 })); rope.position.y = 1.1; root.add(rope);
  }

  // ---------------------------------------------------------------- knockable props (the game owns their physics, like the circuit cones)
  const geoCone = bake([{ geo: new T.ConeGeometry(0.17, 0.55, 48), m: M4(0, 0.3, 0), color: [0.8, 0.08, 0.01] }, { geo: new T.CylinderGeometry(0.1, 0.125, 0.1, 48), m: M4(0, 0.3, 0), color: [0.88, 0.84, 0.74] }, { geo: new T.BoxGeometry(0.42, 0.04, 0.42), m: M4(0, 0.02, 0), color: [0.8, 0.08, 0.01] }]);
  const geoTyre = bake([0, 1, 2].map((i) => ({ geo: new T.TorusGeometry(0.33, 0.14, 20, 48), m: M4(0, 0.14 + i * 0.28, 0, PI / 2), color: i === 2 ? [2.6, 2.4, 2.2] : [0.1, 0.1, 0.11], vary: 0.1, seed: i })));
  const geoBale = bake([{ geo: new T.BoxGeometry(1.6, 0.75, 0.95), m: M4(0, 0.375, 0), color: [0.62, 0.52, 0.4], vary: 0.08 }, ...[-0.4, 0.4].map((x) => ({ geo: new T.BoxGeometry(0.05, 0.77, 0.97), m: M4(x, 0.375, 0), color: [0.03, 0.025, 0.02] }))]);
  const vcMat = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 });
  // straw: fibres along the bale (1024 x 512), rubber: grain + scuffs for the tyre stacks
  const strawTex = (() => { const c = mkCanvas(2048, 1024), x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = '#c9a04e'; x.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 9000; i++) { x.strokeStyle = `rgba(${rnd(0, 1) > 0.45 ? '240,205,120' : '120,84,30'},${rnd(0.15, 0.55)})`; x.lineWidth = rnd(0.7, 2); const px = rnd(0, 1024), py = rnd(0, 512), l = rnd(30, 150); x.beginPath(); x.moveTo(px, py); x.lineTo(px + l, py + rnd(-4, 4)); x.stroke(); }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = AN; return t; })();
  const rubberMap = (() => { const c = mkCanvas(1024, 1024), x = c.getContext('2d'); x.scale(4, 4); x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 4200; i++) { const g = Math.floor(rnd(110, 170)); x.fillStyle = `rgba(${g},${g},${g},${rnd(0.08, 0.26)})`; x.fillRect(rnd(0, 256), rnd(0, 256), rnd(1, 3), rnd(1, 3)); } for (let i = 0; i < 60; i++) { x.strokeStyle = 'rgba(40,40,40,0.35)'; x.lineWidth = rnd(1, 2); x.beginPath(); const px = rnd(0, 256), py = rnd(0, 256); x.moveTo(px, py); x.lineTo(px + rnd(-40, 40), py + rnd(-40, 40)); x.stroke(); }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = AN; return t; })();
  const baleMat = new T.MeshStandardMaterial({ vertexColors: true, map: strawTex, roughness: 0.95 }), tyreMat = new T.MeshPhysicalMaterial({ vertexColors: true, map: rubberMap, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.35 });
  const KIND = { cone: { geo: geoCone, rx: 2.9, rz: 1.2, rest: 0.17, drag: 0.985, vy: [3, 6] }, tyre: { geo: geoTyre, rx: 1.7, rz: 1.5, rest: 0.18, drag: 0.96, vy: [2, 4.5] }, bale: { geo: geoBale, rx: 2.0, rz: 1.7, rest: 0.38, drag: 0.93, vy: [1.5, 3.5] } };
  const props = [];
  const addProp = (kind, lx, lz, y0 = 0) => props.push({ kind, x: C.x + lx, z: C.z + lz, y0 });
  for (let i = 0; i < 14; i++) addProp('cone', -330 + i * 22, 62 + (i % 2 ? 3.4 : -3.4));                     // slalom beside the runway
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) addProp('cone', -310 + i * 9, 112 + j * 9);          // cone grid
  for (let i = 0; i < 7; i++) addProp('tyre', -220 + i * 20, -52 + (i % 2 ? 4 : -4));                         // tyre stack chicane
  { const rows = [5, 4, 3, 2]; rows.forEach((n, r) => { for (let i = 0; i < n; i++) addProp('bale', 250, 62 + (i - (n - 1) / 2) * 1.75 + 0, r * 0.75 + 0); }); }  // hay pyramid (stacked)
  for (let i = 0; i < 8; i++) addProp('cone', 668 + (i % 2) * 5, -28 + i * 8);                                  // pins on the landing hill
  function makePropMesh(kind) { const m = new T.Mesh(KIND[kind].geo, kind === 'bale' ? baleMat : kind === 'tyre' ? tyreMat : vcMat); m.castShadow = true; m.visible = false; root.parent.add(m); return m; }

  // ---------------------------------------------------------------- hot-air balloons
  const balloons = [];
  {
    const cols = [[0.8, 0.08, 0.01], [0.88, 0.84, 0.74], [0.17, 0.35, 0.04], [0.7, 0.55, 0.12]];
    const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)), css = (c, k = 1) => `rgb(${srgb(c[0] * k)},${srgb(c[1] * k)},${srgb(c[2] * k)})`;
    const envGeo = new T.SphereGeometry(1, 96, 56, 0, PI * 2, 0, PI * 0.82).scale(9, 11, 9).translate(0, 14, 0);   // smooth, indexed: the stripes come from a texture, not from vertex colours
    const basketGeo = bake([{ geo: new T.BoxGeometry(1.8, 1.2, 1.8), m: M4(0, 0.6, 0), color: [0.35, 0.2, 0.08] }, ...[[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map((p) => ({ geo: new T.CylinderGeometry(0.03, 0.03, 8, 8), m: M4(p[0] * 2.4 + 0, 4.2, p[1] * 2.4 + 0, 0.0, 0, 0), color: [0.05, 0.04, 0.03] }))]);
    const basketMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    for (let b = 0; b < 6; b++) {
      // envelope fabric 2048 x 1024: twelve gores, seam lines, a trim band at the mouth, a cap on top, light fabric weave, shaded towards the bottom
      const c0 = cols[b % 4], c1 = cols[(b + 2) % 4], cv = mkCanvas(2048, 1024), x = cv.getContext('2d');
      for (let i = 0; i < 12; i++) { x.fillStyle = css(i % 2 ? c0 : c1); x.fillRect((i * 2048) / 12, 0, 2048 / 12 + 1, 1024); }
      x.fillStyle = css(cols[(b + 1) % 4]); x.fillRect(0, 960, 2048, 64); x.fillStyle = css(c0, 0.8); x.fillRect(0, 936, 2048, 24);          // mouth trim
      x.fillStyle = 'rgba(0,0,0,0.28)'; for (let i = 0; i < 12; i++) x.fillRect((i * 2048) / 12 - 2, 0, 4, 1024);                              // seams
      x.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 1024; i += 8) x.fillRect(0, i, 2048, 1);                                       // horizontal fabric weave
      const sh = x.createLinearGradient(0, 0, 0, 1024); sh.addColorStop(0, 'rgba(0,0,0,0.05)'); sh.addColorStop(0.55, 'rgba(0,0,0,0.12)'); sh.addColorStop(1, 'rgba(0,0,0,0.5)'); x.fillStyle = sh; x.fillRect(0, 0, 2048, 1024);
      x.fillStyle = css(c0, 0.9); x.fillRect(0, 0, 2048, 36);                                                                                       // top cap
      const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding; tex.anisotropy = AN; tex.wrapS = T.RepeatWrapping;
      const g = new T.Group(), env = new T.Mesh(envGeo, new T.MeshPhysicalMaterial({ map: tex, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 1.1, side: T.DoubleSide })), bk = new T.Mesh(basketGeo, basketMat);
      const fl = new T.Mesh(new T.SphereGeometry(0.4, 14, 10).scale(1, 2.2, 1), new T.MeshBasicMaterial({ color: new T.Color(6, 3, 0.8) })); fl.position.set(0, 3.4, 0);   // burner flame
      g.add(env, bk, fl); const ang = (b / 6) * PI * 2 + 0.4, rad = 180 + (b % 3) * 120;
      g.userData = { ang, rad, h: 60 + (b % 4) * 22, sp: 0.01 + 0.004 * (b % 3), ph: b * 1.7, fl }; g.scale.setScalar(2.2 + (b % 3) * 0.5);
      root.add(g); balloons.push(g);
    }
  }


  // ---------------------------------------------------------------- windsocks (swaying), a ring of trees outside the rope, advertising boards on the fence
  const socks = [];
  [[-RW_LEN / 2 - 6, 30], [RW_LEN / 2 + 6, -30], [20, 100]].forEach((p, k) => {
    const pole = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, 7.5, 16), new T.MeshPhysicalMaterial({ color: 0xe8e4d8, roughness: 0.3, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.12 })); pole.position.set(p[0], 3.75, p[1]); pole.castShadow = true; root.add(pole);
    const sg = new T.CylinderGeometry(0.2, 0.6, 3.2, 32, 12, true).rotateZ(-PI / 2).translate(1.6, 0, 0).toNonIndexed(), pa = sg.attributes.position, col = [];
    for (let i = 0; i < pa.count; i++) { const on = Math.floor(pa.getX(i) / 0.53) % 2 === 0; col.push(on ? 0.8 : 0.9, on ? 0.12 : 0.88, on ? 0.02 : 0.8); }
    sg.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    const sock = new T.Mesh(sg, new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.3, side: T.DoubleSide })); const g = new T.Group(); g.position.set(p[0], 7.4, p[1]); g.add(sock); g.userData.ph = k * 2.1; root.add(g); socks.push(g);
  });
  {
    { // the ring of trees outside the rope: the same leaf-card trees as the circuit (world coordinates; shown only while the field is the active world)
      const list = []; for (let i = 0; i < 190; i++) { const a = rnd(0, PI * 2), r = rnd(742, 780), k = Math.random(); list.push({ kind: k < 0.45 ? 'oak' : k < 0.78 ? 'spruce' : k < 0.9 ? 'poplar' : 'bush', x: C.x + Math.cos(a) * r, z: C.z + Math.sin(a) * r, y: 0, s: rnd(0.9, 1.7), r: rnd(0, PI * 2), v: Math.floor(rnd(0, 3)) }); }
      if (E.trees) E.trees.plant(list, scene, 'field');
    }
    const mm = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), ps = new T.Vector3();   // scratch objects for the boards below
    // boards
    const bc = mkCanvas(2048, 512), bx = bc.getContext('2d'); bx.scale(2, 2); bx.fillStyle = '#16181d'; bx.fillRect(0, 0, 1024, 256); bx.fillStyle = '#E10600'; bx.fillRect(0, 0, 1024, 12); bx.fillRect(0, 244, 1024, 12);
    bx.fillStyle = '#F3EEE2'; bx.font = '800 118px "Montserrat", sans-serif'; bx.textAlign = 'left'; bx.textBaseline = 'middle'; bx.fillText('OPEN FIELD', 60, 118); bx.fillStyle = '#FFD23F'; bx.font = '800 50px "Fira Sans Extra Condensed", sans-serif'; bx.textAlign = 'right'; bx.fillText('GO FLAT OUT', 990, 118);
    for (let i = 0; i < 26; i++) { bx.strokeStyle = 'rgba(225,6,0,0.5)'; bx.lineWidth = 3; bx.beginPath(); bx.moveTo(60 + i * 5, 200); bx.lineTo(60 + i * 5, 200 - 6 - 30 * Math.abs(Math.sin(i * 0.7 + 1) * Math.pow(1 - i / 26, 1.2))); bx.stroke(); }
    const bt = new T.CanvasTexture(bc); bt.encoding = T.sRGBEncoding; bt.anisotropy = AN;
    const B = 22, boards = new T.InstancedMesh(new T.PlaneGeometry(14, 3.5), new T.MeshPhysicalMaterial({ map: bt, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.14, side: T.DoubleSide }), B), pd = new T.InstancedMesh(new T.BoxGeometry(0.2, 2.4, 0.2), gm0(), B * 2);
    function gm0() { return new T.MeshStandardMaterial({ color: 0x16181d, roughness: 0.6 }); }
    for (let i = 0; i < B; i++) {
      const a = (i / B) * PI * 2 + 0.07, th = Math.atan2(-Math.cos(a), -Math.sin(a)); ps.set(Math.cos(a) * (R_FENCE - 1.2), 2.2, Math.sin(a) * (R_FENCE - 1.2)); q.setFromEuler(new T.Euler(0, th, 0)); sc.set(1, 1, 1); boards.setMatrixAt(i, mm.compose(ps, q, sc));
      [-6.5, 6.5].forEach((o, j) => { const px = Math.cos(a) * (R_FENCE - 1.2) + Math.cos(th) * o, pz = Math.sin(a) * (R_FENCE - 1.2) - Math.sin(th) * o; ps.set(px, 1.2, pz); pd.setMatrixAt(i * 2 + j, mm.compose(ps, new T.Quaternion(), sc)); });
    }
    boards.frustumCulled = pd.frustumCulled = false; boards.castShadow = true; root.add(boards, pd);
  }

  // ---------------------------------------------------------------- coins: a line down the runway, an arc over the big jump, a ring on the skid pad, crests of the whoops, kicker lips
  const coins = [];
  for (let x = -440; x <= 440; x += 22) coins.push([x, 1.4, 0]);
  [[470, 4], [490, 6.8], [512, 8.6], [535, 10], [558, 10.4], [580, 9.8], [602, 7.8], [625, 4.6]].forEach((p) => coins.push([p[0], p[1], 0]));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * PI * 2, r = (SKID.r0 + SKID.r1) / 2; coins.push([SKID.x + Math.cos(a) * r, 1.3, SKID.z + Math.sin(a) * r]); }
  RAMPS.slice(1, 4).forEach((r) => coins.push([r.x + r.len + 7, r.hgt + 1.8, r.z]));
  for (let i = 0; i < 7; i++) coins.push([WHOOPS.x0 + WHOOPS.period / 2 + i * WHOOPS.period, WHOOPS.hgt + 1.6, WHOOPS.z]);
  const coinMesh = new T.InstancedMesh(new T.CylinderGeometry(0.85, 0.85, 0.16, 48).rotateX(PI / 2), new T.MeshBasicMaterial({ color: new T.Color(2.9, 1.55, 0.2) }), coins.length), coinAlive = coins.map(() => true), cm = new T.Matrix4(), cq = new T.Quaternion(), cp = new T.Vector3(), cs = new T.Vector3(1, 1, 1), ce = new T.Euler();
  coinMesh.frustumCulled = false; root.add(coinMesh);
  const placeCoins = (t) => { for (let i = 0; i < coins.length; i++) { const k = coinAlive[i] ? 1 : 0; cp.set(coins[i][0], coins[i][1] + Math.sin(t * 2 + i) * 0.15, coins[i][2]); ce.set(0, t * 2.2 + i * 0.5, 0); cq.setFromEuler(ce); cs.set(k, k, k); coinMesh.setMatrixAt(i, cm.compose(cp, cq, cs)); } coinMesh.instanceMatrix.needsUpdate = true; };
  placeCoins(0);

  // ---------------------------------------------------------------- edge lights: glowing studs along the runway edges (green at the start end, red at the far end), amber round the skid pad
  {
    const L = [], add = (x, z, r, g, b) => L.push([x, z, r, g, b]);
    for (let x = -RW_LEN / 2 + 10; x <= RW_LEN / 2 - 10; x += 20) for (const z of [-19.55, 19.55]) { if (x < -RW_LEN / 2 + 60) add(x, z, 0.5, 3.6, 0.7); else if (x > RW_LEN / 2 - 60) add(x, z, 3.8, 0.35, 0.25); else add(x, z, 3.4, 3.0, 2.2); }
    for (let i = 0; i < 48; i++) { const a = (i / 48) * PI * 2; add(SKID.x + Math.cos(a) * (SKID.r1 + 0.9), SKID.z + Math.sin(a) * (SKID.r1 + 0.9), 3.6, 1.8, 0.3); }
    const im = new T.InstancedMesh(new T.SphereGeometry(0.3, 16, 10), new T.MeshBasicMaterial({ color: 0xffffff }), L.length), mm2 = new T.Matrix4(), cc2 = new T.Color();
    L.forEach((p, i) => { im.setMatrixAt(i, mm2.makeTranslation(p[0], 0.18, p[1])); cc2.setRGB(p[2], p[3], p[4]); im.setColorAt(i, cc2); });
    im.frustumCulled = false; root.add(im);
  }

  // ---------------------------------------------------------------- minimap (drawn by the game each few frames)
  const MAP = { x0: -560, x1: 720, z0: -240, z1: 270 };
  function drawMap(c, w, h, car, alive) {
    const X = (lx) => ((lx - MAP.x0) / (MAP.x1 - MAP.x0)) * w, Z = (lz) => ((lz - MAP.z0) / (MAP.z1 - MAP.z0)) * h, S = w / (MAP.x1 - MAP.x0);
    c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(8,12,6,0.62)'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(225,6,0,0.5)'; c.lineWidth = 2; c.strokeRect(1, 1, w - 2, h - 2);
    c.fillStyle = '#4a4d52'; c.fillRect(X(-RW_LEN / 2), Z(-RW_W / 2), RW_LEN * S, RW_W * S * 1.4); c.beginPath(); c.arc(X(SKID.x), Z(SKID.z), SKID.r1 * S, 0, PI * 2); c.arc(X(SKID.x), Z(SKID.z), SKID.r0 * S, 0, PI * 2, true); c.fill('evenodd');
    c.fillStyle = '#ffd53a'; PADS.forEach((p) => c.fillRect(X(p.x - p.len / 2), Z(p.z - p.w / 2), Math.max(3, p.len * S), Math.max(3, p.w * S)));
    c.fillStyle = '#e8501a'; RAMPS.forEach((r) => c.fillRect(X(r.x) - 2, Z(r.z) - 2, 5, 5));
    c.fillStyle = '#7d5a2a'; c.fillRect(X(WHOOPS.x0), Z(WHOOPS.z - WHOOPS.half), (WHOOPS.x1 - WHOOPS.x0) * S, WHOOPS.half * 2 * S);
    c.beginPath(); c.arc(X(HILL.x), Z(HILL.z), HILL.r * S, 0, PI * 2); c.fillStyle = 'rgba(120,160,70,0.55)'; c.fill();
    c.fillStyle = '#ffd53a'; coins.forEach((p, i) => { if (coinAlive[i]) c.fillRect(X(p[0]) - 1, Z(p[2]) - 1, 2, 2); });
    c.fillStyle = '#ffffff'; props.forEach((p, i) => { if (alive[i]) c.fillRect(X(p.x - C.x) - 1, Z(p.z - C.z) - 1, 2, 2); });
    c.save(); c.translate(X(car.x - C.x), Z(car.z - C.z)); c.rotate(-car.h); c.fillStyle = '#E10600'; c.beginPath(); c.moveTo(7, 0); c.lineTo(-5, 4); c.lineTo(-3, 0); c.lineTo(-5, -4); c.closePath(); c.fill(); c.restore();
  }

  return {
    grassTexAt, grassNormalAt: (rep) => { const t = grassNrm.clone(); t.needsUpdate = true; t.repeat.set(rep, rep); return t; },
    root, C, R: R_FENCE, START: { x: C.x - RW_LEN / 2 + 14, z: C.z, h: 0 }, sample, trapCross, TRAPS, KIND, props, makePropMesh, SKID,
    setSign(txt) { drawSign(txt); },
    coins: coins.length, drawMap,
    collect(wx, wy, wz) { // returns how many coins this position picks up (3.4 m wide, 3.2 m high reach)
      const lx = wx - C.x, lz = wz - C.z; let n = 0;
      for (let i = 0; i < coins.length; i++) if (coinAlive[i]) { const p = coins[i]; if (Math.abs(p[0] - lx) < 3.4 && Math.abs(p[2] - lz) < 3.4 && Math.abs(p[1] - wy) < 3.2) { coinAlive[i] = false; n++; } }
      return n;
    },
    resetCoins() { coinAlive.fill(true); },
    update(dt, t) {
      placeCoins(t);
      socks.forEach((g) => { g.rotation.y = 0.5 + Math.sin(t * 0.35 + g.userData.ph) * 0.3; g.rotation.z = Math.sin(t * 2.6 + g.userData.ph) * 0.06 - 0.18; });
      padTex.offset.x = 0; padTex.offset.y = -((t * 1.4) % 1);
      balloons.forEach((b) => { const u = b.userData; u.ang += u.sp * dt; b.position.set(Math.cos(u.ang) * u.rad, u.h + Math.sin(t * 0.3 + u.ph) * 3, Math.sin(u.ang) * u.rad); b.rotation.y += dt * 0.03; const fl = u.fl; if (fl) { const f = 1 + 0.35 * Math.sin(t * 23 + u.ph) * Math.sin(t * 7.3 + u.ph * 2); fl.scale.set(f * 0.85, f, f * 0.85); } });
    },
  };
};
