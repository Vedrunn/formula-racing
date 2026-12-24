// Formula Racing: a single-seater on fourteen circuits (src/circuits.js), an AI field (src/race.js), an open field to play in.
// Arcade driving model, chase / halo / TV cameras, WebAudio SFX (no audio files), particle VFX.
(function () {
  // wait for the web fonts first, so every canvas texture (livery, banners, gantry) is drawn with them from the start
  const fontJobs = [document.fonts.load('800 40px "Montserrat"', 'FORMULA 0123'), document.fonts.load('800 40px "Fira Sans Extra Condensed"', 'RACE 0123')];
  Promise.all(fontJobs).catch(() => {}).then(async function () {
  'use strict';
  const T = THREE, W = window.W, PI = Math.PI;
  const LITE = window.FR_LITE | 0;   // device profile (index.html): 0 desktop, 1 phone / tablet, 2 minimal (src/lite.js shrinks the textures)
  const $ = (id) => document.getElementById(id);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  // loading screen (index.html): every heavy stage reports here and then yields, so the bar repaints between stages
  const LOAD = window.FRLoad || { set() {}, done() {}, fail() {} };
  const tick = () => new Promise((res) => { let d = false; const go = () => { if (!d) { d = true; res(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 150); });
  const stage = async (p, label) => { LOAD.set(p, label); await tick(); };
  const angDiff = (a, b) => { let d = (b - a) % (PI * 2); if (d > PI) d -= PI * 2; if (d < -PI) d += PI * 2; return d; };

  // ------------------------------------------------------------------ tuning
  let VMAX = 62;                       // m/s  (~223 km/h at the default set-up): calmer than before (was 78)
  const GEAR_BASE = [0, 15, 24, 33, 41, 49, 56, 62], GEAR_TOP = GEAR_BASE.slice();
  // garage set-up: five stats (1..10, default 6 each, 30 points to spend) scale the driving model; 6/6/6/6/6 is exactly the old tuning
  // Tyre compounds, F1 colours (soft red, medium yellow, hard white): softs grip more and wear ~1.7x as fast, hards the opposite. The medium is the
  // reference the AI is calibrated on. In a race of 5+ laps you must run two different compounds (one pit stop), as in F1.
  const CMP = { S: { name: 'SOFT', col: '#E10600', grip: 1.025, wear: 1.7 }, M: { name: 'MEDIUM', col: '#FFD23F', grip: 1, wear: 1 }, H: { name: 'HARD', col: '#F3EEE2', grip: 0.978, wear: 0.6 } };
  const nextCmpFor = (c) => (c === 'M' ? 'H' : 'M');
  // Battery (2026-style hybrid): harvested under braking and lifting off, spent with BOOST (hold Shift). Overtake Mode (within 1 s of the car ahead at
  // the line) gives a lap of stronger, cheaper deployment and a top-up. Numbers are gameplay-scaled: a full battery is ~9 s of boost.
  const ERS = { harvestBrk: 0.17, harvestLift: 0.06, drain: 0.11, drainOT: 0.075, acc: 3.2, accOT: 4.6, vtop: 0.05 };
  const TU = { acc: 19, accR: 28, vmax: 62, brake: 48, grip: 7.5, gripTh: 4.2, steer: 0.42, yawMax: 1.35, steerRate: 3.2 };
  function tuneFrom(st) { const d = (i, k) => 1 + (st[i] - 6) * k; return { acc: 19 * d(0, 0.06), accR: 28 * d(0, 0.06), vmax: 62 * d(1, 0.035), steer: 0.42 * d(2, 0.05), yawMax: 1.35 * d(2, 0.04), steerRate: 3.2 * d(2, 0.04), grip: 7.5 * d(3, 0.07), gripTh: 4.2 * d(3, 0.07), brake: 48 * d(4, 0.06) }; }
  function applyStats(st) { Object.assign(TU, tuneFrom(st)); VMAX = TU.vmax; GEAR_BASE.forEach((g, i) => (GEAR_TOP[i] = g * (VMAX / 62))); if (ASSIST && ASSIST.rebuild) ASSIST.rebuild(); }
  // what a set-up means in numbers (straight-line integration of the same model the car uses): for the garage read-outs
  function calcStats(st) {
    const t = tuneFrom(st), dt = 1 / 120; let v = 0, tm = 0, t100 = 0;
    for (let i = 0; i < 12000; i++) { const a = t.acc * (1 - Math.pow(Math.min(1, v / t.vmax), 3)) - (0.0017 * v * v + 0.35); v += a * dt; tm += dt; if (!t100 && v >= 27.78) t100 = tm; if (a < 0.02) break; }
    let u = 27.78, dist = 0; while (u > 0) { u -= (t.brake + 0.0017 * u * u + 0.35) * dt; dist += Math.max(0, u) * dt; }
    return { top: v * 3.6, t100: t100 || 9.9, stop: dist, yaw: t.yawMax * 57.2958, grip: (t.grip / 7.5) * 100 };
  }
  const START = { x: 0, z: 0, h: 0 };   // filled in once the track exists
  const CONES = 15;

  await stage(0.01, 'Starting the renderer');
  // ------------------------------------------------------------------ renderer / scene
  const canvas = $('gl');
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });   // the scene is drawn into the HDR target: the canvas itself never needs MSAA
  // phones: if the browser takes the GL context away (out of graphics memory) say so on screen instead of a frozen / black page
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!document.body.classList.contains('ready')) LOAD.fail('The browser ran out of graphics memory. Close other tabs and reload: the game will start in a lighter mode.'); else toast('GRAPHICS RESET: RELOAD THE PAGE'); });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.NoToneMapping;   // tone-mapping happens in the HDR post pass (src/post.js)
  renderer.autoClear = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, 0.25, 2000); // near 0.25 keeps depth precision good enough that the road never z-fights with the grass


  // procedural golden-hour sky (HDR), also baked to a PMREM reflection environment; HDR post pipeline (bloom, ACES, dither)
  const CIR = window.FRCircuits.current, LOOK = CIR.look;   // the chosen circuit (src/circuits.js): layout, elevation, banking, bridge, scenery and mood
  const SUN_DIR = new T.Vector3(LOOK.sun[0], LOOK.sun[1], LOOK.sun[2]).normalize();
  const FOG_COL = new T.Color(LOOK.fog.col);
  scene.fog = new T.Fog(FOG_COL, LOOK.fog.near, LOOK.fog.far);
  const sky = window.FRSky(T, SUN_DIR, FOG_COL, renderer, LOOK.sky);
  scene.add(sky.dome); scene.environment = sky.envTexture;
  const post = window.FRPost(renderer, T, { samples: LITE ? 0 : 4, depth: !LITE });
  const AN = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  // soft shadows: three's fixed 3x3 PCFSoft kernel is swapped for a 16-tap Vogel-disc PCF, rotated per pixel (interleaved gradient noise): smooth penumbrae, no stair-stepped edges
  (function () {
    const c = T.ShaderChunk.shadowmap_pars_fragment, a = c.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), b = c.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', a);
    if (a < 0 || b < 0) return;
    const body = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
      vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
      float ang = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      float sa = sin( ang ), ca = cos( ang ); mat2 rot = mat2( ca, sa, -sa, ca );
      float acc = 0.0;
      for ( int i = 0; i < 16; i ++ ) {
        float fi = float( i ) + 0.5, rr = sqrt( fi / 16.0 ), th = fi * 2.399963;
        acc += texture2DCompare( shadowMap, shadowCoord.xy + rot * vec2( cos( th ), sin( th ) ) * ( rr * shadowRadius ) * texelSize, shadowCoord.z );
      }
      shadow = acc / 16.0;
    `;
    T.ShaderChunk.shadowmap_pars_fragment = c.slice(0, a) + body + c.slice(b);
  })();

  const hemi = new T.HemisphereLight(LOOK.hemi[0], LOOK.hemi[1], LOOK.hemi[2]); scene.add(hemi);
  const sun = new T.DirectionalLight(LOOK.sunCol, LOOK.sunI);
  sun.castShadow = true; sun.shadow.mapSize.set(LITE ? 1024 : 4096, LITE ? 768 : 3072);
  Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 33, bottom: -33, near: 1, far: 330 });
  sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.03; sun.shadow.radius = 1.5;
  scene.add(sun, sun.target);
  // one wide shadow box (light space: hx across, 0.75 hx up) centred ahead of the car, snapped to the shadow texel grid so edges never crawl while driving
  const SHX = { v: 44 };
  const _sX = new T.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), _sY = SUN_DIR.clone().cross(_sX), _sC = new T.Vector3(), _sD = new T.Vector3();
  function placeSun() {
    const cam = sun.shadow.camera, texel = (2 * SHX.v) / sun.shadow.mapSize.x;
    camera.getWorldDirection(_sD); _sD.y = 0; const dl = _sD.length(); if (dl > 0.01) _sD.multiplyScalar(1 / dl); else _sD.set(Math.cos(S.h), 0, -Math.sin(S.h));
    _sC.set(S.x + _sD.x * SHX.v * 0.3, S.y, S.z + _sD.z * SHX.v * 0.3);
    const a = _sC.dot(_sX), b = _sC.dot(_sY); _sC.addScaledVector(_sX, Math.round(a / texel) * texel - a).addScaledVector(_sY, Math.round(b / texel) * texel - b);
    sun.target.position.copy(_sC); sun.position.copy(_sC).addScaledVector(SUN_DIR, 150); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  }

  await stage(0.03, 'Surveying the circuit');
  // ------------------------------------------------------------------ track
  // A small closed circuit: hand-placed control points -> closed centripetal Catmull-Rom -> resampled every ~2 m.
  // Road 15 m wide, grass run-off, panel walls at +-12 m from the centre line. Little decoration, a good flow of corners.
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // Big pictures that are painted once and never again: warmUp() frees the canvas as soon as the graphics card has its copy (hundreds of MB; a full card makes Windows swap
  // textures in and out during the race, and the game stands still for up to a second).
  const PAINTED = new Set(), once = (t) => { PAINTED.add(t); return t; };
  function normalFromCanvas(src, strength) { // height (luminance) -> tangent-space normal map, wraps at the edges so it tiles
    if (LITE) window.FRLite.shrink(src);   // phones: the height source is cut to the texture budget first (fewer pixels to walk, smaller map)
    const w = src.width, h = src.height, px = src.getContext('2d').getImageData(0, 0, w, h).data, out = mkCanvas(w, h), ox = out.getContext('2d'), id = ox.createImageData(w, h), d = id.data;
    const g = (x, y) => { x = (x + w) % w; y = (y + h) % h; const i = (y * w + x) * 4; return (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (g(x + 1, y) - g(x - 1, y)) * strength, dy = (g(x, y + 1) - g(x, y - 1)) * strength, l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    ox.putImageData(id, 0, 0); const t = new T.CanvasTexture(out); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = AN; return once(t);
  }
  const finish = (c, srgb = true) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; if (srgb) t.encoding = T.sRGBEncoding; t.anisotropy = AN; return t; };
  function asphaltCanvas() { // 4096 px = 9 m (2.2 mm/px): soft blotches, three low-contrast grain tiles, aggregate chips, hairline cracks. Smooth and clean rather than noisy.
    const S2 = 4096, c = mkCanvas(S2, S2), x = c.getContext('2d'); x.fillStyle = '#2e3034'; x.fillRect(0, 0, S2, S2);
    const wrapped = (px, py, r, fn) => { for (const ox of [-S2, 0, S2]) for (const oy of [-S2, 0, S2]) { if (px + ox + r < 0 || px + ox - r > S2 || py + oy + r < 0 || py + oy - r > S2) continue; fn(px + ox, py + oy); } };
    for (let i = 0; i < 170; i++) {
      const px = rnd(0, S2), py = rnd(0, S2), r = rnd(260, 980), w = rnd(0, 1) > 0.5 ? '255,255,255' : '0,0,0', a = rnd(0.012, 0.03);
      wrapped(px, py, r, (qx, qy) => { const g = x.createRadialGradient(qx, qy, 0, qx, qy, r); g.addColorStop(0, `rgba(${w},${a})`); g.addColorStop(1, `rgba(${w},0)`); x.fillStyle = g; x.fillRect(qx - r, qy - r, r * 2, r * 2); });
    }
    const tile = (size, n, lo, hi, a0, a1, r0, r1, round) => { // a seamless speckle tile (specks that cross an edge are drawn again on the far side)
      const tc = mkCanvas(size, size), t = tc.getContext('2d');
      for (let i = 0; i < n; i++) {
        const g = Math.floor(rnd(lo, hi)), r = rnd(r0, r1), px = rnd(0, size), py = rnd(0, size); t.fillStyle = `rgba(${g},${g},${g + 3},${rnd(a0, a1)})`;
        for (const ox of [0, -size]) for (const oy of [0, -size]) { if ((ox && px + r < size) || (oy && py + r < size)) continue; if (round) { t.beginPath(); t.arc(px + ox, py + oy, r, 0, PI * 2); t.fill(); } else t.fillRect(px + ox, py + oy, r, r); }
      }
      return tc;
    };
    const lay = (tc, ox, oy) => { x.save(); x.translate(ox, oy); x.fillStyle = x.createPattern(tc, 'repeat'); x.fillRect(-ox, -oy, S2, S2); x.restore(); };
    lay(tile(1024, 9000, 14, 70, 0.1, 0.3, 2, 5), 0, 0); lay(tile(1024, 6500, 22, 84, 0.08, 0.24, 2, 4.4), 391, 617); lay(tile(2048, 6000, 56, 120, 0.1, 0.22, 3, 6.4, true), 1203, 311);
    x.strokeStyle = 'rgba(15,15,16,.45)'; x.lineWidth = 3.4; x.lineJoin = 'round'; for (let k = 0; k < 9; k++) { let px = rnd(300, S2 - 300), py = rnd(0, S2 - 400); x.beginPath(); x.moveTo(px, py); for (let st = 0; st < 16; st++) { px += rnd(-60, 60); py += rnd(24, 80); x.lineTo(px, py); } x.stroke(); }
    return c;
  }
  function paddyCanvas() {
    const S2 = 2048, c = mkCanvas(S2, S2), x = c.getContext('2d'); x.fillStyle = '#2b4320'; x.fillRect(0, 0, S2, S2);
    for (let i = 0; i < 128; i++) { x.fillStyle = i % 2 ? 'rgba(56,217,107,.12)' : 'rgba(0,0,0,.14)'; x.fillRect(i * 16, 0, 8, S2); }
    for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.5 ? '200,225,110' : '10,25,5'},${rnd(0.02, 0.06)})`; x.beginPath(); x.ellipse(rnd(0, S2), rnd(0, S2), rnd(80, 400), rnd(60, 240), rnd(0, PI), 0, PI * 2); x.fill(); }
    for (let i = 0; i < 90000; i++) { x.strokeStyle = `rgba(${rnd(0, 1) > 0.5 ? '170,205,90' : '12,30,6'},${rnd(0.15, 0.5)})`; x.lineWidth = rnd(0.7, 1.5); const px = rnd(0, S2), py = rnd(0, S2); x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd(-3, 3), py - rnd(4, 14)); x.stroke(); }
    return c;
  }
  // what the land is made of, per circuit (env.ground): sand, snow or city paving (none = the meadow grass). 2048 px = 9 m, seamless.
  function groundCanvas(kind) {
    const S2 = 2048, c = mkCanvas(S2, S2), x = c.getContext('2d'), wrap = (px, py, r, fn) => { for (const ox of [-S2, 0, S2]) for (const oy of [-S2, 0, S2]) if (px + ox + r > 0 && px + ox - r < S2 && py + oy + r > 0 && py + oy - r < S2) fn(px + ox, py + oy); };
    const blob = (cols, n, r0, r1, a0, a1) => { for (let i = 0; i < n; i++) { const px = rnd(0, S2), py = rnd(0, S2), r = rnd(r0, r1), col = cols[Math.floor(rnd(0, cols.length))], a = rnd(a0, a1); wrap(px, py, r, (qx, qy) => { const g = x.createRadialGradient(qx, qy, 0, qx, qy, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(qx - r, qy - r, r * 2, r * 2); }); } };
    const speck = (cols, n, r0, r1, a0, a1) => { for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${cols[Math.floor(rnd(0, cols.length))]},${rnd(a0, a1)})`; const r = rnd(r0, r1); x.fillRect(rnd(0, S2), rnd(0, S2), r, r * rnd(0.6, 1.4)); } };
    if (kind === 'sand') {
      x.fillStyle = '#a98a62'; x.fillRect(0, 0, S2, S2); blob(['214,180,132', '120,90,58', '190,150,104'], 90, 120, 560, 0.05, 0.16);
      for (let k = 0; k < 64; k++) { const y0 = k * 32, a = rnd(0.05, 0.13), p = rnd(0, 6.28); for (const [dy, col] of [[0, '255,232,190'], [9, '74,50,28']]) { x.strokeStyle = `rgba(${col},${a})`; x.lineWidth = rnd(5, 10); x.beginPath(); for (let u = 0; u <= S2; u += 32) { const f = u / S2 * PI * 2, y = y0 + dy + Math.sin(f * 2 + p) * 9 + Math.sin(f * 5 + p * 2) * 5; u ? x.lineTo(u, y) : x.moveTo(u, y); } x.stroke(); } }   // wind ripples
      speck(['255,236,200', '96,68,42', '150,112,74'], 90000, 1, 3, 0.12, 0.42); for (let i = 0; i < 900; i++) { const r = rnd(2, 7), g = rnd(70, 150); x.fillStyle = `rgba(${g + 22},${g},${g - 22},0.85)`; const px = rnd(8, S2 - 8), py = rnd(8, S2 - 8); x.beginPath(); x.ellipse(px, py, r, r * 0.7, rnd(0, PI), 0, PI * 2); x.fill(); x.fillStyle = 'rgba(40,26,14,0.3)'; x.fillRect(px - r * 0.5, py + r * 0.6, r * 1.4, 1.6); }
    } else if (kind === 'snow') {
      x.fillStyle = '#d5dde6'; x.fillRect(0, 0, S2, S2); blob(['250,253,255', '172,190,212', '235,242,250'], 130, 90, 520, 0.08, 0.26); blob(['150,172,200'], 60, 14, 60, 0.05, 0.14); speck(['255,255,255', '160,180,205'], 60000, 1, 2.6, 0.12, 0.5);
      for (let i = 0; i < 420; i++) { x.strokeStyle = `rgba(${rnd(0, 1) < 0.6 ? '116,98,68' : '72,74,58'},${rnd(0.25, 0.6)})`; x.lineWidth = rnd(1, 2.2); const px = rnd(20, S2 - 20), py = rnd(20, S2 - 20); x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd(-12, 12), py - rnd(8, 24)); x.stroke(); }   // dead grass poking through
    } else if (kind === 'paving') {
      x.fillStyle = '#77766f'; x.fillRect(0, 0, S2, S2); const q = 128; for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) { const g = Math.floor(rnd(104, 140)); x.fillStyle = `rgb(${g},${g - 2},${g - 8})`; x.fillRect((b * q + (a % 2) * 64) % S2 + 2, a * q + 2, q - 4, q - 4); if (a % 2 && b === 15) x.fillRect(2, a * q + 2, 62, q - 4); }
      blob(['30,30,30', '190,188,180'], 90, 60, 380, 0.04, 0.12); blob(['20,20,22'], 40, 8, 40, 0.1, 0.3); speck(['255,255,255', '30,30,30'], 60000, 1, 3, 0.04, 0.2);
    }
    return c;
  }
  let _paddyCv = null;
  function getPaddyCanvas() { return _paddyCv || (_paddyCv = paddyCanvas()); }
  function paddyTex() { return finish(getPaddyCanvas()); }
  function rubberTex() { // dark racing lines laid down by passing tyres (alpha texture, drawn black)
    const c = mkCanvas(512, 512), x = c.getContext('2d'); x.scale(2, 2);
    for (let u = 0; u < 256; u++) { const t = u / 255, a = 0.2 * Math.exp(-Math.pow((t - 0.27) / 0.08, 2)) + 0.2 * Math.exp(-Math.pow((t - 0.73) / 0.08, 2)) + 0.05 * Math.exp(-Math.pow((t - 0.5) / 0.3, 2)); x.fillStyle = `rgba(0,0,0,${a})`; x.fillRect(u, 0, 1, 256); }
    for (let i = 0; i < 1800; i++) { x.fillStyle = `rgba(0,0,0,${rnd(0.02, 0.07)})`; x.fillRect(rnd(0, 256), rnd(0, 256), rnd(1, 3), rnd(3, 14)); }   // dark only: light specks would read as streaks
    return finish(c);
  }
  function crowdTex() { // 1024x256: three rows of spectators with hair, shoulders, some with raised arms or flags
    const c = mkCanvas(2048, 512), x = c.getContext('2d'), pal = ['#F3EEE2', '#FFD23F', '#E10600', '#E8501A', '#16181d', '#ffffff', '#3b5f9a', '#c9c3b2', '#8c2f1d'], skin = ['#f0c8a0', '#d9a273', '#a9724a', '#7a4a2b'], hair = ['#1b130c', '#3a2814', '#6b4a22', '#b88a3c', '#222'];
    x.scale(2, 2); const bg = x.createLinearGradient(0, 0, 0, 256); bg.addColorStop(0, '#24271f'); bg.addColorStop(1, '#101208'); x.fillStyle = bg; x.fillRect(0, 0, 1024, 256);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 128; i++) {
      const px = i * 8 + rnd(-1.5, 1.5) + (row % 2) * 4, py = 36 + row * 76 + rnd(-4, 4), col = pal[Math.floor(rnd(0, pal.length))], sk = skin[Math.floor(rnd(0, skin.length))];
      x.fillStyle = col; x.beginPath(); x.moveTo(px - 7, py + 40); x.quadraticCurveTo(px - 8, py + 10, px, py + 9); x.quadraticCurveTo(px + 8, py + 10, px + 7, py + 40); x.closePath(); x.fill();
      x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(px + 1, py + 12, 6, 28);
      if (rnd(0, 1) < 0.16) { x.strokeStyle = sk; x.lineWidth = 2.6; x.lineCap = 'round'; x.beginPath(); x.moveTo(px + (i % 2 ? 6 : -6), py + 14); x.lineTo(px + (i % 2 ? 9 : -9), py - 12); x.stroke(); if (rnd(0, 1) < 0.5) { x.fillStyle = pal[Math.floor(rnd(2, 5))]; x.fillRect(px + (i % 2 ? 9 : -17), py - 20, 8, 6); } }
      x.fillStyle = sk; x.beginPath(); x.arc(px, py, 6.2, 0, PI * 2); x.fill();
      x.fillStyle = hair[Math.floor(rnd(0, hair.length))]; x.beginPath(); x.arc(px, py - 1.2, 6.3, PI * 1.02, PI * 1.98); x.fill();
    }
    return finish(c);
  }

  const FIELD_C = { x: 0, z: 1700 }; let TERR_MAT = null;
  const HALF = 7.5, BARRIER = 12;
  // the layout comes from the circuit catalogue (src/circuits.js): every circuit shares the start straight and the pit lane
  const CTRL = CIR.ctrl;
  const curve = new T.CatmullRomCurve3(CTRL.map((p) => new T.Vector3(p[0], 0, p[1])), true, 'centripetal'); curve.arcLengthDivisions = 8000;   // a fine arc-length table: samples come out evenly spaced (the default 200 divisions gave 0.7-3 m gaps)
  const NS = Math.round(curve.getLength() / 2), TLEN = curve.getLength();
  const TR = []; { // centre-line samples: position, tangent (tx,tz), right (rx,rz), distance s, signed curvature k (>0 = right-hand turn)
    const pts = curve.getSpacedPoints(NS);
    for (let i = 0; i < NS; i++) {
      const a = pts[(i - 1 + NS) % NS], b = pts[(i + 1) % NS], p = pts[i]; let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      TR.push({ x: p.x, z: p.z, tx, tz, rx: -tz, rz: tx, s: (i / NS) * TLEN, k: 0 });
    }
    for (let i = 0; i < NS; i++) { const a = TR[i], b = TR[(i + 1) % NS]; a.k = (a.tx * b.tz - a.tz * b.tx) / (TLEN / NS); }
  }
  const SUB = 3, NSV = NS * SUB, VR = []; { // finer visual resample (0.67 m) so kerbs, edge lines and walls are smooth even in the tightest corner
    const pts = curve.getSpacedPoints(NSV);
    for (let i = 0; i < NSV; i++) {
      const a = pts[(i - 1 + NSV) % NSV], b = pts[(i + 1) % NSV], p = pts[i]; let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const u = i / SUB, i0 = Math.floor(u) % NS, i1 = (i0 + 1) % NS, f = u - Math.floor(u);
      VR.push({ x: p.x, z: p.z, tx, tz, rx: -tz, rz: tx, s: (i / NSV) * TLEN, k: TR[i0].k * (1 - f) + TR[i1].k * f });
    }
  }
  await stage(0.06, 'Raising the hills');
  // ---- ELEVATION. A landscape of smooth hills G(x,z) (valley floor with knolls and ridges); the road follows it, low-passed along the line, plus one designed
  //      hump on the back straight. Result: a compression dip into a 15% climb through T1/T2 (blind crest), a long descent into a bowl where the T3 hairpin sits,
  //      a climb out, a rollercoaster back straight with a crest that lifts the car at full speed, and a crest on the flick before T7.
  const ELEVINFO = {}; let BRIDGE = null;
  const HILLS = CIR.hills, NEARH = CIR.near;   // x, z, amplitude (m), sigma x, sigma z; the first NEARH shape the road, the rest are the wooded hills around
  const ER = { x0: -640, x1: 880, z0: -460, z1: 840 };                     // the finely tessellated landscape patch; beyond it the coarse far terrain (flat here) takes over
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const vnz = (x, z) => { const hs = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz); return lerp(lerp(hs(ix, iz), hs(ix + 1, iz), u), lerp(hs(ix, iz + 1), hs(ix + 1, iz + 1), u), v); };
  const edgeK = (x, z) => sstep(0, 140, Math.min(x - ER.x0, ER.x1 - x, z - ER.z0, ER.z1 - z));
  // ---- BANKING (NASCAR-style turns). bk = cross-slope: height change per metre of lateral offset (+ = the right side is higher), so a right-hand turn banks with its inside (right)
  //      on the low side. It follows the smoothed curvature, easing in over ~100 m and out again. Everything that hugs the road adds bankOff(t, d); ground() does too.
  const BANKW = 9.4;   // the banked surface reaches the wall; beyond it the level stays at the wall's foot
  const bankOff = (t, d) => (t.bk ? t.bk * (d < -BANKW ? -BANKW : d > BANKW ? BANKW : d) : 0);
  const BANKINFO = { max: 0, deg: CIR.bank ? CIR.bank.max : 0 };
  { const B = CIR.bank, R = 40, ks = new Float32Array(NS);
    if (B) for (let i = 0; i < NS; i++) { let a = 0; for (let j = -R; j <= R; j++) a += TR[(i + j + NS) % NS].k; ks[i] = a / (2 * R + 1); }
    for (let i = 0; i < NS; i++) { const f = B ? sstep(B.k0, B.k1, Math.abs(ks[i])) : 0; TR[i].bk = B ? -Math.sign(ks[i]) * Math.tan(B.max * PI / 180) * f : 0; TR[i].bf = f; if (f > BANKINFO.max) BANKINFO.max = f; }
    for (let i = 0; i < NSV; i++) { const u = i / SUB, i0 = Math.floor(u) % NS, i1 = (i0 + 1) % NS, f = u - Math.floor(u); VR[i].bk = TR[i0].bk * (1 - f) + TR[i1].bk * f; } }
  // ---- WATER round the land (env.sea / env.lakes, dressed by src/scenes.js). seaD = metres past the shoreline (> 0 out at sea); the land slopes down to a beach and on under the water.
  const ENV = CIR.env || {}, SEA = ENV.sea || null, coastN = (a) => Math.sin(a * 0.013 + 1.3) * 9 + Math.sin(a * 0.031 + 0.4) * 5;
  const seaD = (x, z) => { if (!SEA) return -1e9; let d = -1e9; if (SEA.z != null) d = Math.max(d, SEA.z - z + coastN(x)); if (SEA.x != null) d = Math.max(d, x - SEA.x + coastN(z)); return d; };
  const seaDrop = (h, x, z) => { if (!SEA) return h; const d = seaD(x, z); if (d <= -36) return h; return lerp(h, SEA.y, sstep(-36, 0, d)) - Math.min(11, Math.max(0, d) * 0.24); };
  const LAKES = [], lakeE = (l, x, z) => Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz) + (vnz(x / 26 + 3, z / 26) - 0.5) * 0.16;
  const lakeDrop = (h, x, z) => { for (let k = 0; k < LAKES.length; k++) { const l = LAKES[k], e = lakeE(l, x, z); if (e < 1.35) h = lerp(h, l.y, 1 - sstep(1.0, 1.35, e)) - 2.4 * (1 - sstep(0.72, 1.02, e)); } return h; };
  const Gs = (x, z) => { let h = 0; for (let i = 0; i < HILLS.length; i++) { const H = HILLS[i], dx = (x - H[0]) / H[3], dz = (z - H[1]) / H[4]; h += H[2] * Math.exp(-0.5 * (dx * dx + dz * dz)); } return h * edgeK(x, z); };   // the big smooth shapes: the road rides these
  const Gh = (x, z) => Gs(x, z) + ((vnz(x / 75, z / 75) - 0.5) * 2.2 + (vnz(x / 28 + 9, z / 28 + 4) - 0.5) * 0.7) * edgeK(x, z);   // plus undulation, which only the land beside the road gets
  { // road height per centre-line sample: the landscape under the line, smoothed over ~±30 m, plus the hump
    const raw = TR.map((t) => Gs(t.x, t.z)), R = 8, w = []; let ws = 0; for (let j = -3 * R; j <= 3 * R; j++) { const v = Math.exp(-0.5 * (j / R) * (j / R)); w.push(v); ws += v; }
    for (let i = 0; i < NS; i++) { let a = 0; for (let j = -3 * R; j <= 3 * R; j++) a += w[j + 3 * R] * raw[(i + j + NS) % NS]; TR[i].h = a / ws; }
    CIR.humps.forEach(([s0, amp, sg]) => { for (let i = 0; i < NS; i++) { let d = Math.abs(TR[i].s - s0); d = Math.min(d, TLEN - d); TR[i].h += amp * Math.exp(-0.5 * (d / sg) * (d / sg)); } });
    for (let i = 0; i < NS; i++) TR[i].hg = TR[i].h;   // hg = the ground level under the road; it only differs from h on a bridge deck
    // ---- BRIDGE: where the lap crosses itself, one pass is raised onto a flyover (ramps either side) and the other sinks a little into an underpass. The ground under the deck
    //      follows the lower road (hg), so the terrain, the trees and the car on the lower road never see the upper one.
    if (CIR.bridge) {
      const Bc = CIR.bridge, ST = TLEN / NS; let bd = 1e9, bi = 0, bj = 0;
      for (let i = 0; i < NS; i++) for (let j = i + 60; j < NS - 59 + i && j < NS; j++) { const d = Math.hypot(TR[i].x - TR[j].x, TR[i].z - TR[j].z); if (d < bd) { bd = d; bi = i; bj = j; } }
      if (bd < 8) {
        const iu = Bc.upper === 2 ? bj : bi, il = Bc.upper === 2 ? bi : bj, HB = Math.round(Bc.half / ST), RL = Math.round(Bc.ramp / ST), TRN = Math.round(14 / ST), cd = (i, c) => { const d = Math.abs(i - c); return Math.min(d, NS - d); };
        for (let i = 0; i < NS; i++) TR[i].h += (Bc.rise - Bc.lowerDip) * (1 - sstep(HB, HB + RL, cd(i, iu))) - Bc.lowerDip * (1 - sstep(HB + 8, HB + 68, cd(i, il)));
        for (let i = 0; i < NS; i++) TR[i].hg = TR[i].h;   // the ramps are embankments (ground = road); only the deck itself stands over lower ground
        const Hu = TR[il].h; for (let i = 0; i < NS; i++) { const w = 1 - sstep(HB, HB + TRN, cd(i, iu)); if (w > 0) TR[i].hg = TR[i].h - (TR[i].h - Hu) * w; }
        const t = TR[iu], u = TR[il]; BRIDGE = { iu, il, HB, ST, deckY: t.h, under: Hu, x: t.x, z: t.z, tx: t.tx, tz: t.tz, rx: t.rx, rz: t.rz, half: HB * ST, miss: +bd.toFixed(2), angle: Math.round(Math.acos(Math.min(1, Math.abs(t.tx * u.tx + t.tz * u.tz))) * 180 / PI), clearance: +(t.h - Hu).toFixed(2) };
      }
    }
    const hc = (u) => { const i0 = Math.floor(u), f = u - i0, p0 = TR[(i0 - 1 + NS) % NS].h, p1 = TR[i0 % NS].h, p2 = TR[(i0 + 1) % NS].h, p3 = TR[(i0 + 2) % NS].h; return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0))); };
    for (let i = 0; i < NSV; i++) VR[i].h = hc(i / SUB);
  }
  // ground(x,z): the surface everything stands on. Within GD0 of the centre line it is the (inverse-distance weighted) road height, so the whole run-off corridor is level
  // across the road; out to GD1 it blends into the landscape. One function serves the terrain mesh, the props, the trees and the car, so they always agree.
  const GD0 = 28, GD1 = 60, GCELL = 64, GRID = new Map();
  TR.forEach((t, i) => { const k = Math.floor(t.x / GCELL) * 8192 + Math.floor(t.z / GCELL); let l = GRID.get(k); if (!l) GRID.set(k, (l = [])); l.push(i); });
  function groundBase(x, z) {
    const g = Gh(x, z), cx = Math.floor(x / GCELL), cz = Math.floor(z / GCELL); let ws = 0, hs = 0, dm = 1e18;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = GRID.get((cx + a) * 8192 + cz + b); if (!l) continue; for (let n = 0; n < l.length; n++) { const t = TR[l[n]], dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz; if (d2 < dm) dm = d2; if (d2 >= 3600) continue; const e = d2 + 36, w = 1 - d2 / 3600, q = w * w / (e * e), lat = dx * t.rx + dz * t.rz; ws += q; hs += q * (t.hg + (t.bk ? t.bk * (lat < -BANKW ? -BANKW : lat > BANKW ? BANKW : lat) : 0)); } }
    if (!ws) return g; const d = Math.sqrt(dm); if (d >= GD1) return g; return lerp(hs / ws, g, sstep(GD0, GD1, d));
  }
  // flooded paddies stand in level terraces: the ground is pulled to the field's water level inside its dykes and eases back to the landscape over 6 m
  const TERR = [], TBB = [1e9, -1e9, 1e9, -1e9];
  function ground(x, z) {
    const g = lakeDrop(seaDrop(groundBase(x, z), x, z), x, z); if (!TERR.length || x < TBB[0] || x > TBB[1] || z < TBB[2] || z > TBB[3]) return g;
    let r = g; for (let i = 0; i < TERR.length; i++) { const t = TERR[i], d = Math.max(Math.abs(x - t.x) - t.hw, Math.abs(z - t.z) - t.hh); if (d < 6) r = lerp(r, t.y, 1 - sstep(0, 6, Math.max(d, 0))); }
    return r;
  }
  (ENV.lakes || []).forEach(([x, z, rx, rz, kind]) => { let y = 1e9; for (let a = 0; a < 16; a++) y = Math.min(y, groundBase(x + Math.cos(a * PI / 8) * rx * 1.15, z + Math.sin(a * PI / 8) * rz * 1.15)); LAKES.push({ x, z, rx, rz, kind, y: y - 0.5 }); });
  const roadH = (i) => TR[((i % NS) + NS) % NS].h;
  { let lo = 1e9, hi = -1e9, gr = 0; for (let i = 0; i < NS; i++) { lo = Math.min(lo, TR[i].h); hi = Math.max(hi, TR[i].h); gr = Math.max(gr, Math.abs(TR[(i + 1) % NS].h - TR[i].h) / (TLEN / NS)); } ELEVINFO.low = lo; ELEVINFO.high = hi; ELEVINFO.maxGrade = gr; }
  // run-off: walls sit 12 m from the centre line, but on the OUTSIDE of the tight corners they step back (up to +11 m) to make room for a gravel trap and a tyre wall
  const BARL = new Float32Array(NS).fill(BARRIER), BARR = new Float32Array(NS).fill(BARRIER);   // wall distance on the left (d < 0) / right (d > 0) side per centre-line sample
  { const wl = new Float32Array(NS), wr = new Float32Array(NS);
    for (let i = 0; i < NS; i++) { const k = TR[i].k, w = 11 * clamp((Math.abs(k) - 0.011) / 0.014); if (k > 0) wl[i] = w; else wr[i] = w; }   // the outside of a right-hander (k > 0) is the left side
    const sm = (a) => { const out = new Float32Array(NS), R = 20; for (let i = 0; i < NS; i++) { let t = 0; for (let j = -R; j <= R; j++) t += a[(i + j + NS) % NS]; out[i] = t / (2 * R + 1); } return out; };
    const l2 = sm(wl), r2 = sm(wr); for (let i = 0; i < NS; i++) { BARL[i] = BARRIER + l2[i] * 1.25; BARR[i] = BARRIER + r2[i] * 1.25; }
  }
  // ---- PIT LANE geometry (samples along the start straight, right-hand side): the lane peels off the track between E0 and E1, runs behind the pit wall (E1..X0) in front of the garages,
  //      and merges back between X0 and X1. The outer barrier moves out to the garage fronts for that stretch (BARR), so cars can really drive in.
  if (CIR.bank) for (let i = 0; i < NS; i++) { const w = lerp(BARRIER, HALF + CIR.bank.wall, sstep(0.05, 0.6, TR[i].bf)); BARL[i] = Math.min(BARL[i], w); BARR[i] = Math.min(BARR[i], w); }   // a banked turn runs wall to wall: only a metre or two of apron
  if (BRIDGE) for (let i = 0; i < NS; i++) { const d = Math.abs(i - BRIDGE.iu), k = 1 - sstep(BRIDGE.HB + 1, BRIDGE.HB + 9, Math.min(d, NS - d)); if (k > 0) { const w = lerp(BARRIER, HALF + 1.35, k); BARL[i] = Math.min(BARL[i], w); BARR[i] = Math.min(BARR[i], w); } }   // parapets at the deck edge
  const PIT = { E0: 0, E1: 16, X0: 96, X1: 114, BOX: 56, IN: 13.4, WALL0: 12.35, WALL1: 13.05, BLD0: 31, BLD1: 81, LIM: 22 };
  const pitK = (i) => (i < PIT.E0 || i > PIT.X1 ? 0 : i < PIT.E1 ? sstep(PIT.E0, PIT.E1, i) : i > PIT.X0 ? 1 - sstep(PIT.X0, PIT.X1, i) : 1);   // 0 = no lane, 1 = full width
  const inPit = (i) => i >= PIT.E0 && i <= PIT.X1;
  for (let i = PIT.E0; i <= PIT.X1; i++) BARR[i] = Math.max(BARR[i], BARRIER + 9 * pitK(i));
  const barV = (v, sd) => { const arr = sd > 0 ? BARR : BARL, u = v / SUB, i0 = Math.floor(u) % NS, f = u - Math.floor(u); return arr[i0] * (1 - f) + arr[(i0 + 1) % NS] * f; };
  const barAt = (i, d) => (d > 0 ? BARR[i] : BARL[i]);
  const TRACKINFO = { length: Math.round(TLEN), samples: NS, minRadius: Math.round(1 / Math.max(...TR.map((t) => Math.abs(t.k)))), low: +ELEVINFO.low.toFixed(1), high: +ELEVINFO.high.toFixed(1), maxGrade: +(ELEVINFO.maxGrade * 100).toFixed(1), circuit: CIR.id, bankDeg: BANKINFO.deg, bridge: BRIDGE ? { x: Math.round(BRIDGE.x), z: Math.round(BRIDGE.z), angle: BRIDGE.angle, clearance: BRIDGE.clearance, miss: BRIDGE.miss, deckY: +BRIDGE.deckY.toFixed(1) } : null };

  await stage(0.08, 'Laying the asphalt');
  // ---- road, edge lines, kerbs
  function ribbonGeo(fn, y, uvFn, colorFn) { // fn(i) -> [x0,z0,x1,z1] left/right edge of sample i; closed loop
    const pos = [], uv = [], col = [], idx = [];
    for (let i = 0; i <= NSV; i++) { const e = fn(i % NSV), t = VR[i % NSV], s = (i / NSV) * TLEN, hh = t.h + y; pos.push(e[0], hh + bankOff(t, (e[0] - t.x) * t.rx + (e[1] - t.z) * t.rz), e[1], e[2], hh + bankOff(t, (e[2] - t.x) * t.rx + (e[3] - t.z) * t.rz), e[3]); const u = uvFn(s); uv.push(u[0], u[1], u[2], u[3]); if (colorFn) { const c = colorFn(i, s); col.push(...c, ...c); } }
    for (let i = 0; i < NSV; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); if (colorFn) g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
    return g;
  }
  const edge = (o0, o1) => (i) => { const t = VR[i]; return [t.x + t.rx * o0, t.z + t.rz * o0, t.x + t.rx * o1, t.z + t.rz * o1]; };

  // large-scale variation in world space (so nothing visibly tiles): value-noise fbm darkens/brightens the albedo and nudges roughness
  function macroVar(mat, scale, lo, hi, rough, det, nd) {
    det = det || 0; nd = nd || 0;
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; float gMacro = 0.5, gDetail = 0.5, gFade = 0.0, gFw = 0.0;
float mh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mh(i), mh(i + vec2(1.0, 0.0)), f.x), mix(mh(i + vec2(0.0, 1.0)), mh(i + vec2(1.0, 1.0)), f.x), f.y); }
float mfbm(vec2 p){ return 0.5 * mn(p) + 0.3 * mn(p * 2.13 + 7.0) + 0.2 * mn(p * 4.7 + 3.0); }`).replace('#include <map_fragment>', `#include <map_fragment>
  gMacro = mfbm(vWP.xz * ${scale.toFixed(4)}); diffuseColor.rgb *= mix(${lo.toFixed(3)}, ${hi.toFixed(3)}, gMacro);
  gFw = length(fwidth(vWP.xz)); gDetail = 0.5 + 0.5 * (mn(vWP.xz * 38.0) - 0.5) * (1.0 - smoothstep(0.009, 0.022, gFw)) + 0.3 * (mn(vWP.xz * 91.0 + 5.0) - 0.5) * (1.0 - smoothstep(0.0038, 0.0099, gFw)) + 0.2 * (mn(vWP.xz * 217.0 + 11.0) - 0.5) * (1.0 - smoothstep(0.0016, 0.0041, gFw)); gFade = 1.0 - smoothstep(4.0, 24.0, length(vViewPosition));
  diffuseColor.rgb *= 1.0 + (gDetail - 0.5) * ${det.toFixed(3)} * gFade;`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  normal = normalize(normal + vec3(mn(vWP.xz * 120.0) - 0.5, mn(vWP.xz * 120.0 + 31.0) - 0.5, 0.0) * ${nd.toFixed(3)} * gFade * (1.0 - smoothstep(0.003, 0.008, gFw)));`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * mix(${(1 + rough).toFixed(3)}, ${(1 - rough).toFixed(3)}, gMacro), 0.0, 1.0);`);
    };
    mat.customProgramCacheKey = () => 'macro' + scale + lo + hi + rough + det + nd;
  }
  const roadMat = new T.MeshPhysicalMaterial({ roughness: 0.84, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.46, envMapIntensity: 1.1 }); { const ac = asphaltCanvas(); roadMat.map = once(finish(ac)); const nc = mkCanvas(2048, 2048); nc.getContext('2d').drawImage(ac, 0, 0, 2048, 2048); roadMat.normalMap = normalFromCanvas(nc, 1.1); roadMat.normalScale.set(0.45, 0.45); macroVar(roadMat, 0.045, 0.83, 1.14, 0.08, 0.24, 0.05); }
  const road = new T.Mesh(ribbonGeo(edge(-HALF, HALF), 0.0, (s) => [0, s / 9, (HALF * 2) / 9, s / 9]), roadMat); road.receiveShadow = true; scene.add(road);
  const lineMat = new T.MeshPhysicalMaterial({ color: 0xF3EEE2, roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  [-1, 1].forEach((sd) => { const m = new T.Mesh(ribbonGeo(edge(sd * (HALF - 0.55), sd * (HALF - 0.25)), 0.012, () => [0, 0, 1, 1]), lineMat); m.receiveShadow = true; scene.add(m); });
  // kerbs on the inside of every corner (orange / cream)
  {
    const kerbGeo = (sd) => ribbonGeo((i) => { const t = VR[i], on = Math.abs(t.k) > 0.009 && Math.sign(t.k) === sd; const o0 = on ? HALF : HALF - 0.3, o1 = on ? HALF + 1.1 : HALF - 0.3; return [t.x + t.rx * sd * o0, t.z + t.rz * sd * o0, t.x + t.rx * sd * o1, t.z + t.rz * sd * o1]; }, 0.02, () => [0, 0, 1, 1], (i, s) => (Math.floor(s / 2.6) % 2 ? [0.8, 0.08, 0.01] : [0.88, 0.84, 0.74])); // linear-space colours (orange / cream)
    [-1, 1].forEach((sd) => { const m = new T.Mesh(kerbGeo(sd), new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.25, envMapIntensity: 1.0, side: T.DoubleSide })); m.receiveShadow = true; scene.add(m); });
  }
  await stage(0.12, 'Pouring the barriers');
  // ---- barriers: poured concrete (1.5 m: panel joints, formwork lines, stains, a red / cream block cap) under a 2.5 m catch fence (diamond mesh + a post every 3 m).
  //      wallGap(v, sd) cuts the barrier where the pit buildings stand.
  const wallGap = (v, sd) => sd > 0 && v >= PIT.BLD0 * SUB && v <= PIT.BLD1 * SUB;
  function wallRibbon(sd, y0, y1, ulen) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= NSV; i++) { const t = VR[i % NSV], s = (i / NSV) * TLEN, bw = barV(i % NSV, sd), x = t.x + t.rx * sd * bw, z = t.z + t.rz * sd * bw, bo = bankOff(t, sd * bw); pos.push(x, t.h + y0 + bo, z, x, t.h + y1 + bo, z); uv.push(s / ulen, 0, s / ulen, 1); }
    for (let i = 0; i < NSV; i++) { if (wallGap(i, sd) || wallGap(i + 1, sd)) continue; const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function concreteCanvas() { // 4 m x 1.8 m tile at 400 px / m: bottom 0.3 m is the buried foot, the top 0.28 m the red / cream capping blocks
    const W = 1600, H = 720, c = mkCanvas(W, H), x = c.getContext('2d'); x.fillStyle = '#b9b5aa'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.5 ? '255,250,238' : '60,55,48'},${rnd(0.03, 0.08)})`; x.beginPath(); x.ellipse(rnd(0, W), rnd(0, H), rnd(40, 260), rnd(20, 120), rnd(0, PI), 0, PI * 2); x.fill(); }
    for (let i = 0; i < 26000; i++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.45 ? '255,255,250' : '40,36,30'},${rnd(0.05, 0.22)})`; const r = rnd(0.6, 2.2); x.fillRect(rnd(0, W), rnd(0, H), r, r); }
    for (let i = 0; i < 90; i++) { const px = rnd(0, W), len = rnd(80, 360), g = x.createLinearGradient(0, 0, 0, len); g.addColorStop(0, `rgba(60,52,40,${rnd(0.1, 0.24)})`); g.addColorStop(1, 'rgba(60,52,40,0)'); x.fillStyle = g; x.fillRect(px, rnd(0, H * 0.6), rnd(3, 9), len); }   // rain streaks
    for (let k = 0; k < 4; k++) { const jx = k * 400; x.fillStyle = 'rgba(30,28,24,0.55)'; x.fillRect(jx, 0, 3, H); x.fillStyle = 'rgba(255,255,250,0.22)'; x.fillRect(jx + 3, 0, 2, H); }   // panel joints
    for (const fy of [150, 330, 510]) { x.fillStyle = 'rgba(30,28,24,0.2)'; x.fillRect(0, fy, W, 2); x.fillStyle = 'rgba(255,255,250,0.14)'; x.fillRect(0, fy + 2, W, 1.5); }   // formwork lines
    for (let k = 0; k < 4; k++) for (const [bx, by] of [[40, 90], [360, 90], [40, 420], [360, 420]]) { const px = k * 400 + bx, g = x.createRadialGradient(px, by, 0, px, by, 7); g.addColorStop(0, 'rgba(20,18,15,0.7)'); g.addColorStop(1, 'rgba(20,18,15,0)'); x.fillStyle = g; x.beginPath(); x.arc(px, by, 7, 0, PI * 2); x.fill(); }   // tie-rod holes
    x.fillStyle = 'rgba(52,40,26,0.55)'; x.fillRect(0, H - 120, W, 120); const gd = x.createLinearGradient(0, H - 150, 0, H - 100); gd.addColorStop(0, 'rgba(52,40,26,0)'); gd.addColorStop(1, 'rgba(52,40,26,0.45)'); x.fillStyle = gd; x.fillRect(0, H - 150, W, 50);   // buried foot + dirt splash
    for (let k = 0; k < 8; k++) { x.fillStyle = k % 2 ? '#e9e3d3' : '#c93a1b'; x.fillRect(k * 200, 0, 200, 112); x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(k * 200, 106, 200, 7); x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(k * 200, 0, 3, 112); for (let n = 0; n < 900; n++) { x.fillStyle = `rgba(${rnd(0, 1) > 0.5 ? '255,255,255' : '0,0,0'},${rnd(0.04, 0.14)})`; x.fillRect(k * 200 + rnd(0, 200), rnd(0, 112), rnd(1, 2.4), rnd(1, 2.4)); } }   // capping blocks
    return c;
  }
  function fenceCanvas() { // 3 m x 2.5 m tile: chain-link diamonds (alpha) and two posts
    const W = 768, H = 640, c = mkCanvas(W, H), x = c.getContext('2d'); x.clearRect(0, 0, W, H);
    const cell = 22; x.strokeStyle = 'rgba(70,74,78,0.95)'; x.lineWidth = 1.6;
    for (let k = -H; k < W + H; k += cell) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + H, H); x.stroke(); x.beginPath(); x.moveTo(k, H); x.lineTo(k + H, 0); x.stroke(); }
    x.strokeStyle = 'rgba(220,226,230,0.3)'; x.lineWidth = 0.7; for (let k = -H; k < W + H; k += cell) { x.beginPath(); x.moveTo(k + 1, 0); x.lineTo(k + 1 + H, H); x.stroke(); }
    for (const px of [0, W - 14]) { const g = x.createLinearGradient(px, 0, px + 14, 0); g.addColorStop(0, '#2c2f30'); g.addColorStop(0.45, '#8b9296'); g.addColorStop(1, '#25282a'); x.fillStyle = g; x.fillRect(px, 0, 14, H); }
    x.fillStyle = 'rgba(40,44,46,0.95)'; x.fillRect(0, 0, W, 9); x.fillRect(0, H - 9, W, 9);   // top / bottom rails
    return c;
  }
  const concC = concreteCanvas(), concMat = new T.MeshPhysicalMaterial({ map: finish(concC), normalMap: normalFromCanvas(concC, 1.6), normalScale: new T.Vector2(0.7, 0.7), roughness: 0.86, metalness: 0, clearcoat: 0.08, clearcoatRoughness: 0.6, envMapIntensity: 0.8, side: T.DoubleSide });
  const fenceTex = finish(fenceCanvas()), fenceMat = new T.MeshStandardMaterial({ map: fenceTex, transparent: true, depthWrite: false, roughness: 0.5, metalness: 0.6, envMapIntensity: 1.0, side: T.DoubleSide });
  [-1, 1].forEach((sd) => {
    const m = new T.Mesh(wallRibbon(sd, -0.3, 1.5, 4.0), concMat); m.castShadow = m.receiveShadow = true; scene.add(m);
    const f = new T.Mesh(wallRibbon(sd, 1.5, 4.0, 3.0), fenceMat); f.renderOrder = 3; scene.add(f);
  });

  await stage(0.16, 'Stacking tyre walls');
  // ---- gravel traps + tyre walls on the outside of the tight corners (only where the run-off has widened)
  {
    const gc = mkCanvas(1024, 1024), gx = gc.getContext('2d'); gx.fillStyle = '#8c8272'; gx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 16000; i++) { const g = Math.floor(rnd(70, 215)), w = rnd(0, 1); gx.fillStyle = `rgba(${g + (w > 0.6 ? 18 : 0)},${g + (w > 0.6 ? 6 : 0)},${g - (w > 0.6 ? 16 : 0)},${rnd(0.55, 0.95)})`; gx.beginPath(); gx.ellipse(rnd(0, 1024), rnd(0, 1024), rnd(2, 5.5), rnd(1.6, 4.2), rnd(0, PI), 0, PI * 2); gx.fill(); }
    for (let i = 0; i < 5200; i++) { gx.fillStyle = `rgba(255,255,255,${rnd(0.08, 0.2)})`; gx.beginPath(); gx.arc(rnd(0, 1024), rnd(0, 1024), rnd(0.8, 1.6), 0, PI * 2); gx.fill(); }
    const gravelMat = new T.MeshStandardMaterial({ map: finish(gc), normalMap: normalFromCanvas(gc, 2.6), normalScale: new T.Vector2(0.9, 0.9), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    macroVar(gravelMat, 0.05, 0.85, 1.12, 0.0, 0.2, 0.04);
    // generic side strip over the visual samples where `act(v)`: lat(v) -> [inner, outer] lateral offsets, y0 / y1 heights, uvf(point, sample, k, v) -> [u, v]
    function sideStrip(sd, lat, y0, y1, uvf, act) {
      const pos = [], uv = [], idx = []; let n = 0;
      for (let v = 0; v < NSV; v++) {
        const v1 = (v + 1) % NSV; if (!act(v) || !act(v1)) continue; const A = VR[v], B = VR[v1], la = lat(v), lb = lat(v1), q = (t, l, y) => [t.x + t.rx * sd * l, y + bankOff(t, sd * l), t.z + t.rz * sd * l];
        const c = [q(A, la[0], y0 + A.h), q(A, la[1], y1 + A.h), q(B, lb[0], y0 + B.h), q(B, lb[1], y1 + B.h)];
        c.forEach((p, k) => { pos.push(...p); uv.push(...uvf(p, k < 2 ? A : B, k % 2)); }); idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); n += 4;
      }
      if (!n) return null; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
    }
    // ---- 3D tyre barriers. Real standing tyres (lathe: bead, bulging sidewall, rounded tread), two staggered rows laid every 0.64 m of REAL wall length (on the outside of a
    //      bend the wall is longer than the centre line, so they are walked along the wall, not placed per sample). A third of them carry a painted ring, every one is tinted a
    //      slightly different rubber grey, and the run-off wall is where the cars hit them: the collision limit moves in front of the tyres (see tyreDepth below).
    const TY_STEP = 0.64, TY_W = 0.34;
    const pitSpan = (v, sd) => sd > 0 && v >= (PIT.E0 - 3) * SUB && v <= (PIT.X1 + 3) * SUB;   // the pit lane has no run-off furniture
    const tyreAct = (sd) => (v) => { if (pitSpan(v, sd)) return false; const b = barV(v, sd); return b - BARRIER > 2.5 || (Math.sign(VR[v].k) === -sd && Math.abs(VR[v].k) > 0.0095); };   // gravel zones, plus the outside of every tight bend
    const tyreGeo = (() => {
      const prof = (LITE ? [[0.15, -0.17], [0.285, -0.16], [0.318, 0], [0.285, 0.16], [0.15, 0.17], [0.14, 0], [0.15, -0.17]] : [[0.15, -0.17], [0.22, -0.175], [0.285, -0.16], [0.312, -0.1], [0.318, 0], [0.312, 0.1], [0.285, 0.16], [0.22, 0.175], [0.15, 0.17], [0.14, 0], [0.15, -0.17]]).map((p) => new T.Vector2(p[0], p[1]));   // phones: ~100 triangles a tyre instead of 240 (there are thousands in one draw)
      const g = new T.LatheGeometry(prof, LITE ? 8 : 12), pa = g.attributes.position, col = [];
      for (let i = 0; i < pa.count; i++) { const r = Math.hypot(pa.getX(i), pa.getZ(i)), y = Math.abs(pa.getY(i)), inner = clamp((0.19 - r) / 0.05), tread = clamp((r - 0.285) / 0.03) * (1 - clamp((y - 0.1) / 0.05)); col.push(0.95 - 0.55 * inner - 0.1 * tread, 0.95 - 0.55 * inner - 0.1 * tread, 0.98 - 0.55 * inner - 0.1 * tread); }
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); return g;
    })();
    const ringGeo = new T.RingGeometry(0.2, 0.275, 22).rotateX(PI / 2).translate(0, -0.178, 0);
    const tyreMat = new T.MeshStandardMaterial({ color: 0x2a2a2f, vertexColors: true, roughness: 0.8, metalness: 0.0, envMapIntensity: 0.6 });
    const ringMat = new T.MeshStandardMaterial({ roughness: 0.55, metalness: 0.0 });
    const tyreShadeMat = (() => { const c = mkCanvas(64, 4), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)'); x.fillStyle = g; x.fillRect(0, 0, 64, 4); const tx = new T.CanvasTexture(c); tx.encoding = T.sRGBEncoding; return new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); })();
    const wallAOMat = (() => { let mm = null; return () => { if (mm) return mm; const c = mkCanvas(128, 4), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 128, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.45, 'rgba(0,0,0,0.07)'); g.addColorStop(0.8, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0.42)'); x.fillStyle = g; x.fillRect(0, 0, 128, 4); const tx = new T.CanvasTexture(c); tx.encoding = T.sRGBEncoding; mm = new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); return mm; }; })();
    const TYRE_MAX = 7000, tyreList = [{ m: new T.InstancedMesh(tyreGeo, tyreMat, TYRE_MAX), n: 0 }, { m: new T.InstancedMesh(ringGeo, ringMat, TYRE_MAX), n: 0 }];
    const tyM = new T.Matrix4(), tyQ = new T.Quaternion(), tyQ2 = new T.Quaternion(), tyP = new T.Vector3(), tyS = new T.Vector3(1, 1, 1), tyC = new T.Color(), UPV = new T.Vector3(0, 1, 0), paints = [0xf3eee2, 0xd0301a, 0x2a60c8, 0xe8501a, 0xE10600, 0xf3eee2];
    function layTyres(sd) {
      const act = tyreAct(sd), runs = []; let cur = null;
      for (let v = 0; v < NSV; v++) { if (act(v)) { if (!cur) runs.push((cur = [])); cur.push(v); } else cur = null; }
      runs.forEach((run) => {
        if (run.length < 4) return; const pts = run.map((v) => { const t = VR[v], l = barV(v, sd) - 0.04 - TY_W / 2; return { x: t.x + t.rx * sd * l, z: t.z + t.rz * sd * l, h: t.h + bankOff(t, sd * l), lx: t.rx * sd, lz: t.rz * sd }; });
        const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
        const total = cum[cum.length - 1];
        for (let row = 0; row < 2; row++) for (let d = (row ? 0.64 : 0.32); d < total - 0.2; d += TY_STEP) {
          let k = 1; while (k < pts.length - 1 && cum[k] < d) k++; const a = pts[k - 1], b = pts[k], f = clamp((d - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1])), n = tyreList[0].n; if (n >= TYRE_MAX) return;
          const x = a.x + (b.x - a.x) * f + rnd(-0.015, 0.015), z = a.z + (b.z - a.z) * f + rnd(-0.015, 0.015), y = a.h + (b.h - a.h) * f + (row ? 0.31 + 0.54 : 0.31) + rnd(-0.012, 0.012);
          tyP.set(x, y, z); tyQ.setFromUnitVectors(UPV, tyP.set(a.lx + (b.lx - a.lx) * f, 0, a.lz + (b.lz - a.lz) * f).normalize()); tyQ2.setFromAxisAngle(UPV, rnd(0, PI * 2)); tyQ.multiply(tyQ2); tyP.set(x, y, z);
          tyM.compose(tyP, tyQ, tyS); tyreList[0].m.setMatrixAt(n, tyM); const g = rnd(0.62, 1.12); tyC.setRGB(g, g, g * 1.02); tyreList[0].m.setColorAt(n, tyC);
          if (Math.random() < 0.34) { const m2 = tyreList[1].n++; tyreList[1].m.setMatrixAt(m2, tyM); tyC.setHex(paints[Math.floor(rnd(0, paints.length))]); tyreList[1].m.setColorAt(m2, tyC); }
          tyreList[0].n++;
        }
      });
    }
    TRACKINFO.gravel = 0;
    [-1, 1].forEach((sd) => {
      const act = (v) => !pitSpan(v, sd) && barV(v, sd) - BARRIER > 2.5;
      const gg = sideStrip(sd, (v) => [HALF + 0.25, barV(v, sd) - 0.7], -0.18, -0.18, (p) => [p[0] / 6, p[2] / 6], act); if (gg) { const m = new T.Mesh(gg, gravelMat); m.receiveShadow = true; scene.add(m); }
      if (gg) TRACKINFO.gravel++;
      const sh = sideStrip(sd, (v) => [barV(v, sd) - 1.5, barV(v, sd) - 0.35], 0.0, 0.0, (p, t, k) => [k, 0], tyreAct(sd)); if (sh) { const m = new T.Mesh(sh, tyreShadeMat); m.renderOrder = 2; scene.add(m); }   // contact shadow at the foot of the barrier
      { // ambient occlusion at the foot of the concrete: outside the wall, and inside wherever no tyre wall already stands
        const aoMat = wallAOMat(), tAct = tyreAct(sd), ao = (lat, actf) => { const g = sideStrip(sd, lat, -0.165, -0.165, (p, t, k) => [k, 0], actf); if (g) { const m = new T.Mesh(g, aoMat); m.renderOrder = 2; scene.add(m); } };
        ao((v) => [barV(v, sd) + 2.2, barV(v, sd) + 0.04], (v) => !wallGap(v, sd));
        ao((v) => [barV(v, sd) - 1.7, barV(v, sd) - 0.04], (v) => !wallGap(v, sd) && !tAct(v) && !pitSpan(v, sd));
      }
      layTyres(sd);
    });
    const finishTyres = () => {
      tyreList.forEach((o) => { o.m.count = o.n; o.m.instanceMatrix.needsUpdate = true; if (o.m.instanceColor) o.m.instanceColor.needsUpdate = true; o.m.frustumCulled = false; scene.add(o.m); });
      { const g = new T.LatheGeometry([[0.15, -0.17], [0.3, -0.13], [0.3, 0.13], [0.15, 0.17]].map((p) => new T.Vector2(p[0], p[1])), 8), n = g.attributes.position.count; g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(n * 3).fill(0.88), 3)); Object.assign(tyreList[0].m.userData, { far: g, farAt: 45 }); Object.assign(tyreList[1].m.userData, { far: null, farHide: 190 }); }   // src/batch.js: stacks far away use a 48-triangle tyre
      TRACKINFO.tyres = tyreList[0].n; TRACKINFO.tyrePaint = tyreList[1].n;
    };
    finishTyres();
  }
  await stage(0.2, 'Marking the braking zones');
  // ---- braking boards (150 / 100 / 50 m before every tight corner) and the start grid
  {
    const ks = new Float32Array(NS); for (let i = 0; i < NS; i++) { let t = 0; for (let j = -5; j <= 5; j++) t += Math.abs(TR[(i + j + NS) % NS].k); ks[i] = t / 11; }
    const apex = []; for (let i = 0; i < NS; i++) { let top = true; for (let j = -30; j <= 30; j++) if (ks[(i + j + NS) % NS] > ks[i]) { top = false; break; } if (top && ks[i] > 0.018) apex.push(i); }
    const boardTex = (m) => { const c = mkCanvas(256, 256), x = c.getContext('2d'); x.fillStyle = '#0e130c'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#f3eee2'; x.fillRect(10, 10, 236, 236); x.fillStyle = '#0e130c'; x.fillRect(20, 20, 216, 216);
      x.fillStyle = '#e8501a'; const n = m === 150 ? 3 : m === 100 ? 2 : 1; for (let i = 0; i < n; i++) { x.save(); x.beginPath(); x.rect(20, 20, 216, 216); x.clip(); x.translate(60 + i * 62, 0); x.rotate(0.45); x.fillRect(-12, -60, 24, 420); x.restore(); }
      x.fillStyle = '#f3eee2'; x.font = '800 96px "Montserrat", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(m), 128, 142); return finish(c); };
    const bm = { 150: new T.MeshStandardMaterial({ map: boardTex(150), roughness: 0.5 }), 100: new T.MeshStandardMaterial({ map: boardTex(100), roughness: 0.5 }), 50: new T.MeshStandardMaterial({ map: boardTex(50), roughness: 0.5 }) }, postM = new T.MeshStandardMaterial({ color: 0x20231c, roughness: 0.5, metalness: 0.5 });
    apex.forEach((ai) => { const sd = TR[ai].k > 0 ? -1 : 1;   // on the outside of the turn, level with the road edge
      [150, 100, 50].forEach((m) => { const t = TR[(ai - Math.round(m / 2) + NS) % NS], l = HALF + 2.4, bx = t.x + t.rx * sd * l, bz = t.z + t.rz * sd * l, hdg = Math.atan2(-t.tz, t.tx);
        const gy = ground(bx, bz), b = new T.Mesh(new T.PlaneGeometry(1.6, 1.6), bm[m]); b.position.set(bx, gy + 2.1, bz); b.rotation.y = hdg + PI / 2; b.castShadow = true; const p = new T.Mesh(new T.BoxGeometry(0.1, 2.4, 0.1), postM); p.position.set(bx, gy + 0.9, bz); scene.add(b, p); }); });
    // F1 flexible orange/black apex marker bollards on the inside of every tight corner
    {
      const bolM = new T.MeshStandardMaterial({ color: 0xff5a12, roughness: 0.4, emissive: 0x331000, emissiveIntensity: 0.3 }), capM = new T.MeshStandardMaterial({ color: 0x15171c, roughness: 0.5 });
      const bg = new T.CylinderGeometry(0.085, 0.11, 0.85, 12), cg = new T.CylinderGeometry(0.09, 0.09, 0.14, 12);
      apex.forEach((ai) => {
        const t = TR[ai], sdIn = t.k > 0 ? 1 : -1, l = HALF + 1.35, bx = t.x + t.rx * sdIn * l, bz = t.z + t.rz * sdIn * l, y = t.h + bankOff(t, sdIn * l);
        const b = new T.Mesh(bg, bolM); b.position.set(bx, y + 0.42, bz); b.castShadow = true;
        const c2 = new T.Mesh(cg, capM); c2.position.set(bx, y + 0.68, bz); scene.add(b, c2);
      });
    }
    TRACKINFO.corners = apex.length;
    // grid: ten boxes on the straight before the line, staggered left / right
    const gc = mkCanvas(256, 128), gx = gc.getContext('2d'); gx.strokeStyle = '#f3eee2'; gx.lineWidth = 7; gx.strokeRect(6, 6, 244, 116); gx.fillStyle = '#f3eee2'; gx.fillRect(6, 56, 26, 16);
    const gt = new T.CanvasTexture(gc); gt.encoding = T.sRGBEncoding; gt.anisotropy = AN;
    const slots = new T.InstancedMesh(new T.PlaneGeometry(5.8, 3.0).rotateX(-PI / 2), new T.MeshStandardMaterial({ map: gt, transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 10), m4 = new T.Matrix4(), qq = new T.Quaternion(), pp = new T.Vector3(), one = new T.Vector3(1, 1, 1);
    for (let j = 0; j < 10; j++) { const t = TR[(NS - 4 - j * 4) % NS], l = (j % 2 ? 2.7 : -2.7), hdg = Math.atan2(-t.tz, t.tx); pp.set(t.x + t.rx * l + t.tx * (j % 2 ? 0 : 3), t.h + 0.016, t.z + t.rz * l + t.tz * (j % 2 ? 0 : 3)); qq.setFromEuler(new T.Euler(0, hdg, 0)); slots.setMatrixAt(j, m4.compose(pp, qq, one)); }
    slots.receiveShadow = true; scene.add(slots);
  }

  // ---- start / finish: checkered line + a small gantry
  {
    const t0 = TR[0], hdg = Math.atan2(-t0.tz, t0.tx), g = new T.Group(); g.position.set(t0.x, t0.h, t0.z); g.rotation.y = hdg; // local x = forward, local z = right
    const c = mkCanvas(16, 120), x = c.getContext('2d'); for (let i = 0; i < 2; i++) for (let j = 0; j < 15; j++) { x.fillStyle = (i + j) % 2 ? '#F3EEE2' : '#101210'; x.fillRect(i * 8, j * 8, 8, 8); }
    const ct = new T.CanvasTexture(c); ct.magFilter = ct.minFilter = T.NearestFilter; ct.generateMipmaps = false; ct.encoding = T.sRGBEncoding;
    const line = new T.Mesh(new T.PlaneGeometry(2, HALF * 2), new T.MeshStandardMaterial({ map: ct, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    line.rotation.x = -PI / 2; line.position.y = 0.014; line.receiveShadow = true; g.add(line);
    const dark = new T.MeshPhysicalMaterial({ color: 0x14170f, roughness: 0.34, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.2 });
    [-(HALF + 1.4), HALF + 1.4].forEach((z) => { const p = new T.Mesh(new T.BoxGeometry(0.7, 6.4, 0.7), dark); p.position.set(0, 3.2, z); p.castShadow = true; g.add(p); });
    const bc = mkCanvas(2048, 320), bx = bc.getContext('2d'); bx.setTransform(2, 0, 0, 2, 0, 0); bx.fillStyle = '#16181d'; bx.fillRect(0, 0, 1024, 160); bx.fillStyle = '#E10600'; bx.fillRect(0, 0, 1024, 10); bx.fillRect(0, 150, 1024, 10);
    bx.fillStyle = '#F3EEE2'; bx.font = '800 112px "Montserrat"'; bx.textAlign = 'center'; bx.textBaseline = 'middle'; bx.letterSpacing = '4px'; bx.fillText('START  ·  FINISH', 512, 86);
    const bt = new T.CanvasTexture(bc); bt.encoding = T.sRGBEncoding; bt.anisotropy = 8; const face = new T.MeshPhysicalMaterial({ map: bt, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    const beam = new T.Mesh(new T.BoxGeometry(0.8, 1.4, (HALF + 1.4) * 2 + 0.7), [face, face, dark, dark, dark, dark]); // +x, -x faces carry the banner
    beam.position.set(0, 6.4, 0); beam.castShadow = true; g.add(beam);
    const ledM = new T.MeshBasicMaterial({ color: new T.Color(3.4, 0.3, 0.22) }), strip = new T.Mesh(new T.BoxGeometry(0.9, 0.1, (HALF + 1.4) * 2 - 0.3), ledM); strip.position.set(0, 5.63, 0); g.add(strip);   // glowing red strip under the beam
    [-(HALF + 1.4), HALF + 1.4].forEach((z) => { const b = new T.Mesh(new T.SphereGeometry(0.26, 24, 16), new T.MeshBasicMaterial({ color: new T.Color(3.6, 3.4, 2.6) })); b.position.set(0, 7.45, z); g.add(b); });
    scene.add(g);
  }

  // ---- track queries: nearest centre-line sample (windowed around a hint) and signed lateral offset (> 0 = right of the line)
  function trackQuery(px, pz, hint, range, py) {
    let best = 1e18, bi = hint;
    for (let o = -range; o <= range; o++) { const i = (hint + o + NS) % NS, dx = px - TR[i].x, dz = pz - TR[i].z, d2 = dx * dx + dz * dz; if (d2 < best) { best = d2; bi = i; } }
    if (best > 900) {
      for (let i = 0; i < NS; i++) {
        const dx = px - TR[i].x, dz = pz - TR[i].z;
        let d2 = dx * dx + dz * dz;
        if (BRIDGE && py != null) { const dy = TR[i].h - py; d2 += dy * dy * 16; }
        if (d2 < best) { best = d2; bi = i; }
      }
    }
    const t = TR[bi], dx = px - t.x, dz = pz - t.z; return { i: bi, d: dx * t.rx + dz * t.rz };
  }
  // surfH: the height the car stands on. It is ground(), except around a bridge: there the ground is bent by the deck (hg) and the car must follow the road surface itself, so within
  // ~100 m of the crossing (and ~3 m of the centre line) the road height, interpolated along the line, takes over. Eased in and out, so the car never sees a step.
  const surfH = (x, z, i) => {
    const g = ground(x, z); if (!BRIDGE) return g;
    const dc = (a, c) => { const d = Math.abs(a - c); return Math.min(d, NS - d); }, dz = Math.min(dc(i, BRIDGE.iu), dc(i, BRIDGE.il)), wz = 1 - sstep(BRIDGE.HB + 26, BRIDGE.HB + 40, dz); if (wz <= 0) return g;
    const t = TR[i], px = x - t.x, pz = z - t.z, wl = 1 - sstep(HALF + 0.5, HALF + 3, Math.abs(px * t.rx + pz * t.rz)); if (wl <= 0) return g;
    const f = clamp((px * t.tx + pz * t.tz) / BRIDGE.ST, -1, 1), kn = TR[(i + (f < 0 ? NS - 1 : 1)) % NS];
    return lerp(g, lerp(t.h, kn.h, Math.abs(f)), wz * wl);
  };
  const START_IDX = NS - 8; // eight samples (~16 m) before the line
  START.x = TR[START_IDX].x; START.z = TR[START_IDX].z; START.h = Math.atan2(-TR[START_IDX].tz, TR[START_IDX].tx);

  // ------------------------------------------------------------------ scenery: rubbered line, terrain + mountains, rice paddies, trees, ad boards, grandstand, pit building, pennants

  { // rubbered racing line
    const m = new T.Mesh(ribbonGeo(edge(-HALF + 1.2, HALF - 1.2), 0.006, (s) => [0, s / 14, 1, s / 14]), new T.MeshBasicMaterial({ map: rubberTex(), transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.renderOrder = 1; scene.add(m);
  }
  // The groove: rubber laid where the cars really run. A band along the racing line (race.js LD), black into the braking zones and through the corners, faint on the
  // straights, plus single lock-up streaks before the heavy stops. Built once the line and the speed profile exist (end of the boot).
  function layGroove(LD, P) {
    const c = mkCanvas(256, 512), x = c.getContext('2d'), N = TR.length, A = new Float32Array(N), B = new Float32Array(N);
    for (let u = 0; u < 256; u++) { const t = u / 255, a = 0.5 * Math.exp(-Math.pow((t - 0.3) / 0.085, 2)) + 0.5 * Math.exp(-Math.pow((t - 0.7) / 0.085, 2)) + 0.24 * Math.exp(-Math.pow((t - 0.5) / 0.24, 4)); x.fillStyle = `rgba(6,6,8,${a})`; x.fillRect(u, 0, 1, 512); }
    x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${rnd(0.03, 0.16)})`; x.fillRect(rnd(0, 256), rnd(-60, 512), rnd(1, 5), rnd(20, 160)); }
    const tex = finish(c), W = 2.1;
    for (let i = 0; i < N; i++) { const br = clamp((P[(i - 4 + N) % N] - P[(i + 8) % N]) / 7), cv = clamp(Math.abs(TR[i].k) * 26); B[i] = br; A[i] = 0.2 + 0.62 * Math.max(br, cv * 0.75); }
    for (let n = 0; n < 6; n++) { const q = A.slice(); for (let i = 0; i < N; i++) A[i] = (q[(i - 2 + N) % N] + q[i] + q[(i + 2) % N]) / 3; }
    const pos = [], uv = [], col = [], idx = [], strip = (a, b, off, w, al, u0, u1) => {   // from sample a to b, centred off the line by off(i), half width w
      const v0 = pos.length / 3, n = b - a;
      for (let k = 0; k <= n; k++) { const i = (a + k) % N, t = TR[i], d = clamp(LD[i] + off, -HALF + w, HALF - w); for (const e of [-1, 1]) { const l = d + e * w; pos.push(t.x + t.rx * l, t.h + bankOff(t, l) + 0.009, t.z + t.rz * l); uv.push(e < 0 ? u0 : u1, (a + k) * 0.14); col.push(1, 1, 1, al(i, k / n)); } }
      for (let k = 0; k < n; k++) { const q = v0 + k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    };
    strip(0, N, 0, W, (i) => A[i], 0, 1);
    for (let i = 0, last = -99; i < N; i++) if (B[i] > 0.75 && i - last > 1) { last = i; if (rnd(0, 1) < (LITE ? 0.25 : 0.6)) { const o = rnd(-1.5, 1.5), n = Math.floor(rnd(5, 17)), al = rnd(0.35, 0.85), one = rnd(0, 1) < 0.5; for (const e of one ? [-0.82] : [-0.82, 0.82]) strip(i, i + n, o + e, 0.15, (j, f) => al * Math.min(1, f * 5) * Math.min(1, (1 - f) * 2.5), 0.27, 0.33); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(col, 4)); g.setIndex(idx);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.renderOrder = 1; scene.add(m);
  }
  // rice paddies: which fields go where (chosen before the terrain is built, because the flooded ones terrace the ground)
  const inClear = (x, z, m = 0) => seaD(x, z) > -10 - m || LAKES.some((l) => Math.hypot((x - l.x) / (l.rx * 1.12 + m), (z - l.z) / (l.rz * 1.12 + m)) < 1) || !!CIR.clear && CIR.clear.some((r) => x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m);   // kept free of paddies, trees and the village (the speedway infield)
  const PATCHES = [], PW = 62, PH = 42, PCELLS = { flood: [], young0: [], young1: [], ripe0: [], ripe1: [] };
  {
    const CELL_X = 74, CELL_Z = 54, cells = PCELLS;
    const nearTrack = (x, z) => { let d2 = 1e18; for (let i = 0; i < NS; i += 2) { const dx = x - TR[i].x, dz = z - TR[i].z; d2 = Math.min(d2, dx * dx + dz * dz); } return Math.sqrt(d2); };
    for (let cx = -400; cx <= 420; cx += CELL_X) for (let cz = -240; cz <= 560; cz += CELL_Z) {
      const x = cx + rnd(-3, 3), z = cz + rnd(-3, 3);
      if (Math.random() > CIR.paddy.keep || inClear(x, z, 45) || nearTrack(x, z) < 62 || nearTrack(x - PW / 2, z - PH / 2) < 36 || nearTrack(x + PW / 2, z - PH / 2) < 36 || nearTrack(x - PW / 2, z + PH / 2) < 36 || nearTrack(x + PW / 2, z + PH / 2) < 36) continue;
      const r = Math.random(), gs = [ground(x, z), ground(x - PW / 2, z - PH / 2), ground(x + PW / 2, z - PH / 2), ground(x - PW / 2, z + PH / 2), ground(x + PW / 2, z + PH / 2)], flat = Math.max(...gs) - Math.min(...gs);
      let base = r < CIR.paddy.a ? 'flood' : r < CIR.paddy.b ? 'young' : 'ripe'; const farK = [[-PW / 2, -PH / 2], [PW / 2, -PH / 2], [-PW / 2, PH / 2], [PW / 2, PH / 2]].every(([ox, oz]) => nearTrack(x + ox, z + oz) > 64);
      if (base === 'flood' && (flat > 2.2 || !farK)) base = 'young';   // standing water goes where the field can be terraced level without cutting into the road's surroundings
      const kind = base === 'flood' ? base : base + (Math.random() < 0.5 ? 0 : 1);   // 0 / 1 = row direction (texture rotation, so every field keeps the same footprint)
      if (kind === 'flood') { const y = gs.reduce((p, q) => p + q, 0) / gs.length; TERR.push({ x, z, hw: PW / 2 + 0.9, hh: PH / 2 + 0.9, y }); TBB[0] = Math.min(TBB[0], x - PW / 2 - 8); TBB[1] = Math.max(TBB[1], x + PW / 2 + 8); TBB[2] = Math.min(TBB[2], z - PH / 2 - 8); TBB[3] = Math.max(TBB[3], z + PH / 2 + 8); cells.flood.push({ x, z, rot: 0, top: y }); }
      else cells[kind].push({ x, z, rot: 0, top: Math.max(...gs) });
      PATCHES.push({ x, z, hw: PW / 2 + 4, hh: PH / 2 + 4 });
    }
  }
  await stage(0.23, 'Shaping the valley floor');
  let coarseH = null;   // height of the coarse far terrain at a world point (used to stand turbines on the ridges)
  // terrain: biome-tinted valley & hills, rocky scree on steep slopes, granite & snow peaks far out
  {
    const BIOME = Object.assign({ tint: [1, 1, 1], slopeCol: [0.74, 0.66, 0.52], snow: 270, alp: [0.72, 0.76, 0.82], hills: 1, rock: [0.62, 0.6, 0.58] }, CIR.terrain || {});
    const n2 = (x, z) => { const hs = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz); return lerp(lerp(hs(ix, iz), hs(ix + 1, iz), u), lerp(hs(ix, iz + 1), hs(ix + 1, iz + 1), u), v); };
    coarseH = (xw, zw) => { const x = xw, z = zw - 100, r = Math.hypot(x, z - 100), k = clamp((r - 750) / 1700), hill = k * k * (3 - 2 * k), f = n2(x * 0.0011, z * 0.0011) * 0.55 + n2(x * 0.0035, z * 0.0035) * 0.3 + n2(x * 0.011, z * 0.011) * 0.15; let h = BIOME.hills * hill * (30 + 470 * Math.pow(f, 1.5)); const fk = clamp((Math.hypot(x - FIELD_C.x, z + 100 - FIELD_C.z) - 780) / 330); h = h * fk * fk * (3 - 2 * fk) - 0.2; return SEA ? lerp(h, -22, sstep(-60, 40, seaD(xw, zw))) : h; };
    const TSEG = LITE ? 180 : 360;   // the distant hills: a 19 m grid on desktop, 39 m on phones (a quarter of the triangles; the landscape patch round the circuit is unchanged)
    const geo = new T.PlaneGeometry(7000, 7000, TSEG, TSEG); geo.rotateX(-PI / 2); const p = geo.attributes.position, cols = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z - 100), k = clamp((r - 750) / 1700), hill = k * k * (3 - 2 * k);
      const f = n2(x * 0.0011, z * 0.0011) * 0.55 + n2(x * 0.0035, z * 0.0035) * 0.3 + n2(x * 0.011, z * 0.011) * 0.15;
      let hgt = BIOME.hills * hill * (30 + 470 * Math.pow(f, 1.5)); { const fk = clamp((Math.hypot(x - FIELD_C.x, z + 100 - FIELD_C.z) - 780) / 330); hgt *= fk * fk * (3 - 2 * fk); } if (x > ER.x0 + 25 && x < ER.x1 - 25 && z + 100 > ER.z0 + 25 && z + 100 < ER.z1 - 25) hgt = -40; else if (SEA) hgt = lerp(hgt, -22, sstep(-60, 40, seaD(x, z + 100))); p.setY(i, hgt);
      const strata = 0.92 + 0.16 * n2(x * 0.018, z * 0.018);
      let cr = BIOME.tint[0] * strata, cg = BIOME.tint[1] * strata, cb = BIOME.tint[2] * strata;
      if (hgt > 95) { const a = clamp((hgt - 95) / 145); cr = lerp(cr, BIOME.alp[0] * strata, a); cg = lerp(cg, BIOME.alp[1] * strata, a); cb = lerp(cb, BIOME.alp[2] * strata, a); }      // green/biome lower slopes -> alpine granite
      if (hgt > BIOME.snow) { const a = clamp((hgt - BIOME.snow) / 75); cr = lerp(cr, 1.42, a); cg = lerp(cg, 1.44, a); cb = lerp(cb, 1.48, a); }              // crisp snow peaks
      cols.push(cr, cg, cb);
    }
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const gcv = ENV.ground ? groundCanvas(ENV.ground) : getPaddyCanvas(), gnm = ENV.ground ? normalFromCanvas(gcv, ENV.ground === 'snow' ? 1.4 : 1.0) : null, tm = new T.MeshStandardMaterial({ map: once(finish(gcv)), normalMap: gnm, roughness: ENV.ground === 'snow' ? 0.72 : 1, metalness: 0, vertexColors: true }); tm.map.repeat.set(780, 780); if (gnm) gnm.repeat.set(780, 780); TERR_MAT = tm; macroVar(tm, 0.011, 0.8, 1.18, 0.0, 0.18, 0.03);
    const terr = new T.Mesh(geo, tm); terr.position.set(0, -0.2, 100); terr.receiveShadow = true; scene.add(terr);
    { // the landscape patch: 6 m grid following ground(); biome-tinted grass, earthy/rocky cliff slopes, compacted gravel verge near barriers
      const ST = 6, nx = Math.round((ER.x1 - ER.x0) / ST), nz = Math.round((ER.z1 - ER.z0) / ST), fg = new T.PlaneGeometry(ER.x1 - ER.x0, ER.z1 - ER.z0, nx, nz); fg.rotateX(-PI / 2); fg.translate((ER.x0 + ER.x1) / 2, 0, (ER.z0 + ER.z1) / 2);
      const fp = fg.attributes.position, fuv = fg.attributes.uv; for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), z = fp.getZ(i); fp.setY(i, ground(x, z)); fuv.setXY(i, (x + 3500) / 7000, (3500 - (z - 100)) / 7000); }
      fg.computeVertexNormals(); const fn = fg.attributes.normal, fc = [];
      for (let i = 0; i < fp.count; i++) {
        const x = fp.getX(i), z = fp.getZ(i), sl = 1 - fn.getY(i), a = sstep(0.022, 0.115, sl), rock = sstep(0.11, 0.24, sl);
        const hh = fp.getY(i), patch = 0.94 + 0.12 * vnz(x / 52, z / 52), v = (1 + 0.04 * clamp(hh / 16) - 0.06 * clamp(-hh / 5)) * patch;
        let r = lerp(v * BIOME.tint[0], BIOME.slopeCol[0], a), g = lerp(v * BIOME.tint[1], BIOME.slopeCol[1], a), b = lerp(v * BIOME.tint[2], BIOME.slopeCol[2], a);
        r = lerp(r, BIOME.rock[0], rock); g = lerp(g, BIOME.rock[1], rock); b = lerp(b, BIOME.rock[2], rock);
        if (SEA) { const sd = seaD(x, z), be = BIOME.beach || [1.9, 1.62, 1.3], w = sstep(-24, -8, sd) * (1 - 0.45 * sstep(-3, 6, sd)); r = lerp(r, be[0], w); g = lerp(g, be[1], w); b = lerp(b, be[2], w); }   // the beach, darker where the water wets it
        fc.push(r, g, b);
      }
      fg.setAttribute('color', new T.Float32BufferAttribute(fc, 3));
      const land = new T.Mesh(fg, tm); land.position.set(0, -0.18, 0); land.receiveShadow = true; scene.add(land); TRACKINFO.landVerts = fp.count;
    }
  }
  await stage(0.3, 'Flooding the rice paddies');
  // standing water: four crossing wave trains (world space, so neighbouring fields line up) tilt the normal each frame, fading out with distance so nothing shimmers;
  // the sky reflection and the sun's glitter then break into moving ripples
  const WATER_T = { value: 0 };
  function waterRipples(mat) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = WATER_T;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform float uTime;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec2 p = vWP.xz; float t = uTime, fd = 1.0 - smoothstep(60.0, 320.0, length(vViewPosition));
            vec2 d0 = vec2(0.8, 0.6), d1 = vec2(-0.5, 0.85), d2 = vec2(0.95, -0.3), d3 = vec2(-0.2, -0.98);
            vec2 g = d0 * (0.085 * cos(dot(p, d0) * 3.1 + t * 1.1)) + d1 * (0.085 * cos(dot(p, d1) * 5.3 - t * 1.5)) + d2 * (0.07 * cos(dot(p, d2) * 8.7 + t * 2.1)) + d3 * (0.055 * cos(dot(p, d3) * 13.0 - t * 2.7));
            float gust = 0.55 + 0.45 * sin(dot(p, vec2(0.021, 0.013)) + t * 0.18) * sin(dot(p, vec2(-0.011, 0.024)) - t * 0.11);
            g *= fd * gust; normal = normalize((viewMatrix * vec4(-g.x, 1.0, -g.y, 0.0)).xyz); }`);
    };
    return mat;
  }
  // ---- PLACES (src/scenes.js): the city, the desert, the coast, tunnels, lakes. Built here so the village, the trees and the meadows keep out of them.
  const SCN = window.FRScenes({ T, scene, CIR, mkCanvas, finish, ground, TR, NS, TLEN, BARL, BARR, HALF, PIT, PATCHES, ER, LITE, waterMat: waterRipples, ribbonGeo, edge, macroVar, bankOff, seaD, LAKES, camera, normalFromCanvas }).build(); TRACKINFO.scene = SCN.info;
  // rice paddies: a patchwork of flooded (reflective), young (bright green) and ripening (gold) fields with dykes: the valley
  {
    const cells = PCELLS; if (Object.values(cells).some((l) => l.length)) {
    const planeG = new T.PlaneGeometry(PW, PH); planeG.rotateX(-PI / 2);
    const pc = getPaddyCanvas(), rowTex0 = finish(pc), rowTex1 = finish(pc); rowTex0.repeat.set(10, 7); rowTex1.repeat.set(7, 10); rowTex1.center.set(0.5, 0.5); rowTex1.rotation = PI / 2; _paddyCv = null;
    // every field is its own grid draped over the landscape (flooded ones are one level sheet), merged per kind into a single mesh
    const mk = (kind, mat) => {
      const list = cells[kind]; if (!list.length) return; const SX = 8, SZ = 6, pos = [], uv = [], idx = []; let vb = 0;
      list.forEach((c) => {
        for (let j = 0; j <= SZ; j++) for (let i = 0; i <= SX; i++) { const x = c.x + (i / SX - 0.5) * PW, z = c.z + (j / SZ - 0.5) * PH; pos.push(x, kind === 'flood' ? c.top - 0.03 : ground(x, z) - 0.04, z); uv.push(i / SX, 1 - j / SZ); }
        for (let j = 0; j < SZ; j++) for (let i = 0; i < SX; i++) { const a = vb + j * (SX + 1) + i, b = a + SX + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
        vb += (SX + 1) * (SZ + 1);
      });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new T.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
    };
    const po = { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
    mk('flood', waterRipples(new T.MeshStandardMaterial(Object.assign({ color: 0x1b2a22, roughness: 0.05, metalness: 0.0, envMapIntensity: 1.1 }, po))));
    [0, 1].forEach((v) => {
      mk('young' + v, new T.MeshStandardMaterial(Object.assign({ map: v ? rowTex1 : rowTex0, color: new T.Color(0.8, 1.3, 0.5), roughness: 1 }, po)));
      mk('ripe' + v, new T.MeshStandardMaterial(Object.assign({ map: v ? rowTex1 : rowTex0, color: new T.Color(1.6, 1.3, 0.55), roughness: 1 }, po)));
    });
    // dykes (earth banks) round every field, one instanced mesh
    // each side is a low three-point bank profile (foot, crest, foot) laid every 3 m along the ground, so it follows slopes without stepping
    const all = [].concat(cells.flood, cells.young0, cells.young1, cells.ripe0, cells.ripe1), dpos = [], didx = []; let dvb = 0;
    all.forEach((c) => [[-PW / 2 - 0.7, -PH / 2, PW / 2 + 0.7, -PH / 2], [-PW / 2 - 0.7, PH / 2, PW / 2 + 0.7, PH / 2], [-PW / 2, -PH / 2, -PW / 2, PH / 2], [PW / 2, -PH / 2, PW / 2, PH / 2]].forEach(([x0, z0, x1, z1]) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(len / 3)), nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
      for (let i = 0; i <= n; i++) {
        const f = i / n, x = c.x + x0 + (x1 - x0) * f, z = c.z + z0 + (z1 - z0) * f;
        [[-0.8, -0.14], [0, 0.13], [0.8, -0.14]].forEach(([o, dy]) => { const px = x + nx * o, pz = z + nz * o; dpos.push(px, ground(px, pz) + dy, pz); });
        if (i < n) { const a = dvb + i * 3; didx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
      }
      dvb += (n + 1) * 3;
    }));
    { const dgm = new T.BufferGeometry(); dgm.setAttribute('position', new T.Float32BufferAttribute(dpos, 3)); dgm.setIndex(didx); dgm.computeVertexNormals();
      const dm = new T.Mesh(dgm, new T.MeshStandardMaterial({ color: 0x6a573a, roughness: 1, side: T.DoubleSide })); dm.receiveShadow = true; dm.frustumCulled = false; scene.add(dm); }
  } }
  await stage(0.34, 'Building the village');
  // ---- VALLEY (src/valley.js): village + church, wind turbines on the far ridges, a pylon line, birds. Built before the trees so the village footprint keeps them out.
  const VALLEY = window.FRValley({ T, scene, mkCanvas, finish, AN, ground, coarseH, TR, NS, PATCHES, ER, rnd, SUN_DIR, inClear, env: ENV }); TRACKINFO.valley = VALLEY.info;
  await stage(0.37, 'Planting the trees');
  // ---- TREES (src/trees.js: leaf-card crowns, branched trunks, wind). Copses of mixed broadleaf along the circuit, spruce stands, poplar avenues, bushes at the verge,
  //      wooded hills in the distance and a scatter of singles; everything stands on ground().
  const TREES = window.FRTrees({ T, scene, mkCanvas, finish, normalFromCanvas, AN, env: ENV, lite: LITE });
  {
    const list = [], inPatch = (x, z) => PATCHES.some((c) => Math.abs(x - c.x) < c.hw && Math.abs(z - c.z) < c.hh);
    const distTrack = (x, z) => { let d2 = 1e18; for (let i = 0; i < NS; i += 2) { const dx = x - TR[i].x, dz = z - TR[i].z; d2 = Math.min(d2, dx * dx + dz * dz); } return Math.sqrt(d2); };
    const blocked = (x, z, minD) => {   // keeps clear of the run-off corridor, the paddies, the pit complex and the grandstand
      if (inPatch(x, z) || inClear(x, z, 12) || distTrack(x, z) < minD) return true;
      const q = trackQuery(x, z, 0, NS), t = TR[q.i];
      if (q.d > 0 && q.i >= PIT.E0 - 14 && q.i <= PIT.X1 + 14 && q.d < 50) return true;
      if (q.d < 0 && q.i >= 40 && q.i <= 104 && q.d > -46) return true;
      return false;
    };
    const add = (kind, x, z, s) => list.push({ kind, x, z, y: ground(x, z), s: s || rnd(0.8, 1.3), r: rnd(0, PI * 2), v: Math.floor(rnd(0, 3)) });
    const pickMix = (mix) => { let r = Math.random(), acc = 0; for (const [k, p] of mix) { acc += p; if (r < acc) return k; } return mix[0][0]; };
    const MIX = ENV.mix || { grove: [['oak', 0.55], ['poplar', 0.2], ['bush', 0.15], ['spruce', 0.1]], stand: [['spruce', 0.72], ['oak', 0.14], ['bush', 0.14]], mixed: [['oak', 0.35], ['spruce', 0.3], ['poplar', 0.15], ['bush', 0.2]] };
    for (let i = 4; i < NS; i += Math.max(8, Math.round(rnd(30, 64) / CIR.trees.k))) {
      const t = TR[i];
      for (const sd of [-1, 1]) {
        if (Math.random() < 0.18) continue;
        const L0 = rnd(30, 58), cx = t.x + t.rx * sd * L0, cz = t.z + t.rz * sd * L0, type = Math.random(), tx = t.tx, tz = t.tz;
        if (type < CIR.trees.avenue) { // poplar avenue parallel to the track
          const n = Math.round(rnd(5, 9)), step = rnd(7, 10); for (let k = 0; k < n; k++) { const f = (k - n / 2) * step, x = cx + tx * f, z = cz + tz * f; if (!blocked(x, z, 29)) add(ENV.avenue || 'poplar', x, z, rnd(0.95, 1.3)); }
        } else { // a copse: gaussian cloud, loose spacing
          const mix = type < CIR.trees.grove ? MIX.grove : type < CIR.trees.stand ? MIX.stand : MIX.mixed, n = Math.round(rnd(5, 11)), pts = [];
          for (let tries = 0, k = 0; k < n && tries < 60; tries++) { const a = rnd(0, PI * 2), d = Math.sqrt(Math.random()) * rnd(6, 17), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (blocked(x, z, 29) || pts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 4.2)) continue; pts.push([x, z]); add(pickMix(mix), x, z); k++; }
        }
      }
    }
    // bushes and small trees hugging the fence line, 29-36 m out: soften the edge of the run-off
    for (let i = 2; i < NS; i += Math.round(rnd(9, 20))) { const t = TR[i], sd = Math.random() < 0.5 ? -1 : 1, L = rnd(29, 37), x = t.x + t.rx * sd * L, z = t.z + t.rz * sd * L; if (blocked(x, z, 28.5)) continue; const n = Math.round(rnd(1, 3)); for (let k = 0; k < n; k++) add(ENV.verge ? pickMix(ENV.verge) : Math.random() < 0.8 ? 'bush' : 'oak', x + rnd(-3, 3) + t.tx * k * 3, z + rnd(-3, 3) + t.tz * k * 3, rnd(0.8, 1.4)); }
    // wooded hills: groves on the big outer hills
    HILLS.slice(NEARH).forEach((H) => { const n = Math.round((70 + Math.floor(H[2] * 4)) * (ENV.woods == null ? 1 : ENV.woods)); for (let k = 0, tries = 0; k < n && tries < 400; tries++) { const a = rnd(0, PI * 2), d = Math.sqrt(Math.random()) * H[3] * 1.15, x = H[0] + Math.cos(a) * d, z = H[1] + Math.sin(a) * d * (H[4] / H[3]); if (blocked(x, z, 70)) continue; add(pickMix(Math.random() < 0.55 ? MIX.stand : MIX.mixed), x, z, rnd(0.9, 1.7)); k++; } });
    // singles scattered across the valley
    for (let n = 0, tries = 0; n < CIR.trees.singles && tries < 3000; tries++) { const x = rnd(-560, 800), z = rnd(-380, 760); if (blocked(x, z, 70)) continue; add(pickMix(MIX.mixed), x, z, rnd(0.8, 1.5)); n++; }
    TREES.plant(list); TRACKINFO.trees = TREES.count;
    { // contact shadow under every tree: a dark core at the trunk, a wide faint pool under the crown; each decal lies on the local slope
      const RAD = { oak: 3.6, poplar: 1.5, spruce: 2.4, bush: 1.3 }, g = new T.PlaneGeometry(1, 1); g.rotateX(-PI / 2);
      const cv = mkCanvas(128, 128), x = cv.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.2, 'rgba(0,0,0,0.4)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.15)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      const tx = new T.CanvasTexture(cv); tx.encoding = T.sRGBEncoding;
      const m = new T.InstancedMesh(g, new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), list.length);
      const mt = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), nv = new T.Vector3(), UPA = new T.Vector3(0, 1, 0);
      list.forEach((o, i) => {
        const r = (RAD[o.kind] || 2) * o.s * 1.15, e = 1.5, dx = ground(o.x + e, o.z) - ground(o.x - e, o.z), dz = ground(o.x, o.z + e) - ground(o.x, o.z - e);
        nv.set(-dx / (2 * e), 1, -dz / (2 * e)).normalize(); q.setFromUnitVectors(UPA, nv); p.set(o.x, o.y - 0.14, o.z); sc.set(r * 2, 1, r * 2); mt.compose(p, q, sc); m.setMatrixAt(i, mt);
      });
      m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; m.renderOrder = 1; scene.add(m);
    }
  }
  await stage(0.42, 'Sowing the meadows');
  // ---- FLORA (src/flora.js): grass tufts and wildflower meadows from the catch fence outward, denser near the circuit, thinning with distance (and dry patches / flower beds by noise)
  const FLORA = window.FRFlora({ T, scene, mkCanvas, AN, SUN_DIR, ground, ER });
  {
    const items = [], PS = PATCHES;
    const nearD = (x, z) => { const cx = Math.floor(x / GCELL), cz = Math.floor(z / GCELL); let dm = 1e18; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = GRID.get((cx + a) * 8192 + cz + b); if (!l) continue; for (let n = 0; n < l.length; n++) { const t = TR[l[n]], dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz; if (d2 < dm) dm = d2; } } return Math.sqrt(dm); };
    const inPatch = (x, z) => { for (let k = 0; k < PS.length; k++) { const c = PS[k]; if (Math.abs(x - c.x) < c.hw && Math.abs(z - c.z) < c.hh) return true; } return false; };
    const FE = ENV.flora || {}, FT = FE.tint || [1, 1, 1], DENS = ENV.flora === false ? 0 : 1.7 * (FE.dens || 1), STEP = (2 * TLEN) / NS;
    for (let i = 0; i < NS; i += 2) {
      const t = TR[i];
      for (const sd of [-1, 1]) {
        if (sd > 0 && i >= PIT.E0 - 14 && i <= PIT.X1 + 14) continue;   // pit lane, garages, paddock
        const b0 = (sd > 0 ? BARR[i] : BARL[i]) + 1.3, l0 = sd < 0 && i >= 36 && i <= 108 ? Math.max(b0, 46) : b0, l1 = b0 + 54; if (l1 <= l0) continue;
        const n = Math.round(STEP * (l1 - l0) * DENS);
        for (let k = 0; k < n; k++) {
          const l = l0 + (l1 - l0) * Math.pow(Math.random(), 1.7), al = rnd(-STEP / 2, STEP / 2), x = t.x + t.rx * sd * l + t.tx * al, z = t.z + t.rz * sd * l + t.tz * al;
          const dn = vnz(x / 13, z / 13), keep = 0.35 + 0.65 * sstep(0.25, 0.6, dn); if (Math.random() > keep) continue;
          if (nearD(x, z) < 14.5 || inPatch(x, z)) continue;
          const fn = vnz(x / 10 + 7, z / 10 - 3), pf = (FE.flowers == null ? 1 : FE.flowers) * sstep(0.62, 0.78, fn) * 0.85; if (seaD(x, z) > -9) continue;
          if (Math.random() < pf) {   // a meadow flower (one colour per bed, with the odd stray), over a tuft of grass
            const vv = Math.random() < 0.82 ? Math.min(3, Math.floor(vnz(x / 45 + 2, z / 45) * 4.2)) : Math.floor(rnd(0, 4)), br = rnd(0.9, 1.1);
            items.push(x, z, rnd(0.75, 1.35), br, br, br, vv);
            if (Math.random() < 0.6) items.push(x + rnd(-0.3, 0.3), z + rnd(-0.3, 0.3), rnd(0.8, 1.4), rnd(0.8, 1.05), rnd(0.9, 1.1), rnd(0.7, 0.95), -1);
          } else {
            const dry = sstep(0.6, 0.72, vnz(x / 31 + 5, z / 31)), sz = rnd(0.7, 1.5) * (0.85 + 0.35 * dn), lb = rnd(0.78, 1.12);
            items.push(x, z, sz, lerp(rnd(0.8, 1.05), 1.3, dry) * lb * FT[0], rnd(0.92, 1.08) * lb * FT[1], lerp(rnd(0.7, 1.0), 0.5, dry) * lb * FT[2], -1);
          }
        }
      }
    }
    FLORA.plant(items); TRACKINFO.flora = FLORA.count;
  }
  await stage(0.46, 'Painting the sponsor boards');
  // ---- SPONSORS. Nine invented brands painted as proper vector boards: gradients, logos, wordmarks, gloss and LED dot panels. One 896 x 280 design unit per board;
  //      the same designs are tiled onto the pit wall and the overhead gantries. Repainted once the web fonts are in.
  const SPONS = ['NORDA', 'ZENITH', 'APEX', 'PULSE', 'KESTREL', 'VOLTRA', 'STRELA', 'MERIDIAN', 'TITAN'], BOARD_W = 896, BOARD_H = 280;
  const NB = renderer.capabilities.maxTextureSize >= 8192 ? 8 : 4, BOARD_LEN = 3.4;
  function sponsorBoard(x, id) {   // paints sponsor `id` into the box (0,0)-(896,280) of the current transform
    const W = BOARD_W, H = BOARD_H, fnt = (w, sz, fam) => `${w} ${sz}px "${fam || 'Montserrat'}", sans-serif`, rr = (a, b, w, h, r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); };
    const grad = (c0, c1, ang) => { const g = x.createLinearGradient(W / 2 - Math.cos(ang) * W / 2, H / 2 - Math.sin(ang) * H / 2, W / 2 + Math.cos(ang) * W / 2, H / 2 + Math.sin(ang) * H / 2); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };
    const dots = (col, step, rad) => { x.fillStyle = col; for (let py = step / 2; py < H; py += step) for (let px = step / 2; px < W; px += step) { x.beginPath(); x.arc(px, py, rad, 0, PI * 2); x.fill(); } };
    const spaced = (t, px, py, sp) => { for (const ch of t) { x.fillText(ch, px, py); px += x.measureText(ch).width + sp; } return px; };
    x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip(); x.lineCap = 'butt';
    if (id === 'NORDA') {
      x.fillStyle = grad('#06343c', '#0b6f78', 0.4); x.fillRect(0, 0, W, H); dots('rgba(255,255,255,0.06)', 12, 2.2);
      x.strokeStyle = '#ffffff'; x.lineWidth = 16; x.beginPath(); x.arc(170, 140, 86, 0, PI * 2); x.stroke(); x.strokeStyle = '#48e5d2'; x.lineWidth = 8; x.beginPath(); x.arc(170, 140, 58, -PI * 0.75, PI * 0.25); x.stroke();
      x.fillStyle = '#ffffff'; x.font = fnt(800, 100, 'Montserrat'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', 170, 146);
      x.fillStyle = '#fff'; x.font = fnt(800, 120, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; spaced('NORDA', 300, 160, 6); x.fillStyle = '#48e5d2'; x.font = fnt(700, 32, 'Montserrat'); spaced('TELECOM NETWORKS', 304, 214, 8);
    } else if (id === 'ZENITH') {
      x.fillStyle = grad('#0a1230', '#22407c', 0.9); x.fillRect(0, 0, W, H);
      x.save(); x.beginPath(); x.arc(176, 150, 104, 0, PI * 2); x.clip(); const sg = x.createLinearGradient(0, 46, 0, 254); sg.addColorStop(0, '#ffe36a'); sg.addColorStop(0.55, '#ff9a2e'); sg.addColorStop(1, '#e8402a'); x.fillStyle = sg; x.fillRect(60, 40, 240, 220); x.fillStyle = '#12224d'; for (let k = 0; k < 7; k++) x.fillRect(60, 150 + k * 18 + k * k * 0.9, 240, 3 + k * 1.6); x.restore();
      x.fillStyle = '#fff'; x.font = fnt(800, 110, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.save(); x.transform(1, 0, -0.18, 1, 0, 0); spaced('ZENITH', 372 + 34, 152, 4); x.restore(); x.fillStyle = '#ffb53a'; x.font = fnt(700, 31, 'Montserrat'); spaced('OIL · POWER · RACING', 380, 208, 7);
    } else if (id === 'APEX') {
      x.fillStyle = grad('#ffd21f', '#f0a800', 0.3); x.fillRect(0, 0, W, H); x.fillStyle = '#101010'; for (let k = 0; k < 4; k++) { x.beginPath(); x.moveTo(30 + k * 52, 0); x.lineTo(104 + k * 52, H / 2); x.lineTo(30 + k * 52, H); x.lineTo(58 + k * 52, H); x.lineTo(132 + k * 52, H / 2); x.lineTo(58 + k * 52, 0); x.closePath(); x.fill(); }
      x.fillStyle = '#101010'; x.font = fnt(800, 148, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.save(); x.transform(1, 0, -0.16, 1, 0, 0); x.fillText('APEX', 290, 170); x.restore(); x.font = fnt(700, 30, 'Montserrat'); spaced('HIGH PERFORMANCE TYRES', 300, 222, 5);
      x.strokeStyle = '#101010'; x.lineWidth = 6; x.beginPath(); for (let k = 0; k < 24; k++) { const px = 300 + k * 24; x.lineTo(px, k % 2 ? 248 : 262); } x.stroke();
    } else if (id === 'PULSE') {
      x.fillStyle = grad('#5b0b7a', '#e0127a', 0.2); x.fillRect(0, 0, W, H); dots('rgba(255,255,255,0.08)', 10, 2.0);
      x.save(); x.shadowColor = '#ff7ad9'; x.shadowBlur = 24; x.strokeStyle = '#ffffff'; x.lineWidth = 10; x.lineJoin = 'round'; x.beginPath(); x.moveTo(40, 150); x.lineTo(110, 150); x.lineTo(136, 70); x.lineTo(170, 230); x.lineTo(200, 110); x.lineTo(222, 150); x.lineTo(270, 150); x.stroke(); x.restore();
      x.fillStyle = '#fff'; x.font = fnt(800, 126, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.save(); x.transform(1, 0, -0.14, 1, 0, 0); spaced('PULSE', 318, 160, 6); x.restore(); x.fillStyle = '#ffd1f0'; x.font = fnt(800, 40, 'Montserrat'); spaced('ENERGY DRINK', 322, 218, 12);
    } else if (id === 'KESTREL') {
      x.fillStyle = grad('#f7f7f5', '#e4e5e8', 0.5); x.fillRect(0, 0, W, H); x.fillStyle = '#ff6a00';
      for (let k = 0; k < 3; k++) { x.beginPath(); x.moveTo(60 + k * 46, 70); x.lineTo(150 + k * 46, 140); x.lineTo(60 + k * 46, 210); x.lineTo(84 + k * 46, 210); x.lineTo(174 + k * 46, 140); x.lineTo(84 + k * 46, 70); x.closePath(); x.globalAlpha = 1 - k * 0.25; x.fill(); } x.globalAlpha = 1;
      x.fillStyle = '#121418'; x.font = fnt(800, 116, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.save(); x.transform(1, 0, -0.18, 1, 0, 0); spaced('KESTREL', 300, 158, 2); x.restore(); x.fillStyle = '#ff6a00'; x.fillRect(296, 180, 540, 6); x.fillStyle = '#121418'; x.font = fnt(700, 32, 'Montserrat'); spaced('GLOBAL LOGISTICS', 300, 228, 10);
    } else if (id === 'VOLTRA') {
      x.fillStyle = '#08090b'; x.fillRect(0, 0, W, H); dots('rgba(181,255,60,0.09)', 9, 2.0);
      x.save(); x.shadowColor = '#b5ff3c'; x.shadowBlur = 26; x.fillStyle = '#c4ff4a'; x.beginPath(); x.moveTo(64, 40); x.lineTo(124, 40); x.lineTo(164, 190); x.lineTo(204, 40); x.lineTo(264, 40); x.lineTo(190, 240); x.lineTo(138, 240); x.closePath(); x.fill(); x.restore();
      x.fillStyle = '#f4f6ee'; x.font = fnt(800, 100, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; spaced('OLTRA', 296, 156, 6); x.fillStyle = '#c4ff4a'; x.fillRect(298, 182, 120, 5); x.fillStyle = '#9aa0a8'; x.font = fnt(700, 27, 'Montserrat'); spaced('ELECTRIC DRIVE SYSTEMS', 298, 226, 6);
    } else if (id === 'STRELA') {
      x.fillStyle = grad('#0f5fc0', '#69b9ff', 0.4); x.fillRect(0, 0, W, H); x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 5; x.setLineDash([26, 14]); for (const yy of [190, 214, 238]) { x.beginPath(); x.moveTo(0, yy); x.lineTo(240 - (yy - 190) * 2, yy); x.stroke(); } x.setLineDash([]);
      x.fillStyle = '#fff'; x.beginPath(); x.moveTo(250, 128); x.lineTo(112, 40); x.lineTo(170, 150); x.lineTo(112, 214); x.closePath(); x.fill(); x.fillStyle = '#b6dcff'; x.beginPath(); x.moveTo(250, 128); x.lineTo(170, 150); x.lineTo(112, 214); x.closePath(); x.fill();
      x.fillStyle = '#fff'; x.font = fnt(800, 118, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.save(); x.transform(1, 0, -0.16, 1, 0, 0); spaced('STRELA', 318, 166, 4); x.restore(); x.fillStyle = '#0b3d86'; x.font = fnt(800, 44, 'Montserrat'); spaced('AIRLINES', 340, 222, 20);
    } else if (id === 'MERIDIAN') {
      x.fillStyle = grad('#0b1530', '#1b2c5c', 0.7); x.fillRect(0, 0, W, H);
      x.save(); x.translate(170, 140); x.strokeStyle = '#e8c15a'; x.lineWidth = 7; x.beginPath(); x.arc(0, 0, 92, 0, PI * 2); x.stroke(); x.lineWidth = 4;
      for (const e of [0.25, 0.6]) { x.beginPath(); x.ellipse(0, 0, 92 * e, 92, 0, 0, PI * 2); x.stroke(); } for (const yy of [-46, 0, 46]) { const hw = Math.sqrt(92 * 92 - yy * yy); x.beginPath(); x.moveTo(-hw, yy); x.lineTo(hw, yy); x.stroke(); } x.restore();
      x.fillStyle = '#f4f1e8'; x.font = fnt(800, 100, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; spaced('MERIDIAN', 296, 156, 3); x.fillStyle = '#e8c15a'; x.font = fnt(700, 32, 'Montserrat'); spaced('DATA  ·  CLOUD  ·  TIMING', 300, 214, 6);
    } else if (id === 'TITAN') {
      x.fillStyle = grad('#d42430', '#8e1219', 0.8); x.fillRect(0, 0, W, H); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(110, 36); x.lineTo(236, 36); x.lineTo(236, 150); x.quadraticCurveTo(236, 220, 173, 252); x.quadraticCurveTo(110, 220, 110, 150); x.closePath(); x.fill();
      x.fillStyle = '#b01a24'; x.fillRect(138, 66, 70, 22); x.fillRect(162, 66, 22, 128);
      x.fillStyle = '#fff'; x.font = fnt(800, 128, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; spaced('TITAN', 290, 156, 5); x.font = fnt(700, 36, 'Montserrat'); spaced('LUBRICANTS', 294, 214, 12);
    }
    // finish: sheen, bottom shadow, rim and screws
    const gl = x.createLinearGradient(0, 0, W, H); gl.addColorStop(0, 'rgba(255,255,255,0.13)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.12)'); x.fillStyle = gl; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(0, H - 7, W, 7); x.fillRect(0, 0, 4, H); x.fillRect(W - 4, 0, 4, H); x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(4, 0, 2, H);
    for (const [px, py] of [[16, 16], [W - 16, 16], [16, H - 18], [W - 16, H - 18]]) { x.fillStyle = 'rgba(20,20,20,0.5)'; x.beginPath(); x.arc(px, py, 4.5, 0, PI * 2); x.fill(); x.fillStyle = 'rgba(255,255,255,0.45)'; x.beginPath(); x.arc(px - 1, py - 1, 1.6, 0, PI * 2); x.fill(); }
    x.restore();
  }
  function sponsorFill(x, id, w, h) { const n = Math.max(1, Math.round(w / (BOARD_W * h / BOARD_H))), tw = w / n; for (let i = 0; i < n; i++) { x.save(); x.translate(i * tw, 0); x.scale(tw / BOARD_W, h / BOARD_H); sponsorBoard(x, Array.isArray(id) ? id[i % id.length] : id); x.restore(); } }
  const bannerCv = mkCanvas(BOARD_W * NB, BOARD_H), bannerTex = finish(bannerCv), ORDER = ['NORDA', 'ZENITH', 'APEX', 'PULSE', 'KESTREL', 'VOLTRA', 'STRELA', 'MERIDIAN'];
  function paintBanner() {
    const x = bannerCv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, bannerCv.width, BOARD_H);
    for (let i = 0; i < NB; i++) { x.save(); x.translate(i * BOARD_W, 0); sponsorBoard(x, ORDER[i % ORDER.length]); x.restore(); }
    bannerTex.needsUpdate = true;
  }
  paintBanner(); SCN.dress(sponsorBoard, ORDER);
  // boards stand on the concrete foot (0.15 - 1.21 m), clear of the red / cream cap; the pit lane stretch has its own panels
  const adGap = (v, sd) => sd > 0 && v >= (PIT.E0 - 2) * SUB && v <= (PIT.X1 + 2) * SUB;
  function adRibbon(sd) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= NSV; i++) { const t = VR[i % NSV], s = (i / NSV) * TLEN, off = barV(i % NSV, sd) - 0.05, x = t.x + t.rx * sd * off, z = t.z + t.rz * sd * off, u = (sd < 0 ? 1 : -1) * s / (BOARD_LEN * NB), bo = bankOff(t, sd * off); pos.push(x, t.h + 0.15 + bo, z, x, t.h + 1.21 + bo, z); uv.push(u, 0, u, 1); }
    for (let i = 0; i < NSV; i++) { if (adGap(i, sd) || adGap(i + 1, sd)) continue; const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  const adMat = new T.MeshPhysicalMaterial({ map: bannerTex, roughness: 0.34, metalness: 0.0, clearcoat: 0.9, clearcoatRoughness: 0.1, envMapIntensity: 1.1, emissive: 0xffffff, emissiveMap: bannerTex, emissiveIntensity: 0.16, side: T.DoubleSide });
  [-1, 1].forEach((sd) => { const m = new T.Mesh(adRibbon(sd), adMat); m.receiveShadow = true; scene.add(m); });

  // ---- BRIDGE deck: a concrete slab under the road across the crossing (the road ribbon and the parapet walls are already drawn along it), columns beyond the lower road's walls,
  //      and a retaining wall at each end where the ramp's embankment starts.
  if (BRIDGE) {
    const b = BRIDGE, W = HALF + 1.4, TH = 1.5, va = (b.iu - b.HB - 1) * SUB, vb = (b.iu + b.HB + 1) * SUB, V = (v) => VR[((v % NSV) + NSV) % NSV];
    const strip = (p0, p1, vv) => { const pos = [], uv = [], idx = []; let n = 0;
      for (let v = va; v <= vb; v++) { const t = V(v), s = v * TLEN / NSV, a = p0(t), c = p1(t); pos.push(a[0], a[1], a[2], c[0], c[1], c[2]); uv.push(s / 4, vv[0], s / 4, vv[1]); if (v < vb) { idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); n += 2; } }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    const P = (t, l, dy) => [t.x + t.rx * l, t.h + dy, t.z + t.rz * l];
    [strip((t) => P(t, -W, -0.03), (t) => P(t, W, -0.03), [0.5, 0.5]), strip((t) => P(t, -W, -TH), (t) => P(t, W, -TH), [0.5, 0.5]), strip((t) => P(t, -W, -0.03), (t) => P(t, -W, -TH), [0.62, 0.2]), strip((t) => P(t, W, -0.03), (t) => P(t, W, -TH), [0.62, 0.2])]
      .forEach((g) => { const m = new T.Mesh(g, concMat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); });
    const g = new T.Group(); g.position.set(b.x, 0, b.z); g.rotation.y = Math.atan2(-b.tz, b.tx);   // local x = along the upper road, local z = to its right
    const top = b.deckY - TH, foot = b.under - 2.5, col = (a, l, wA, wL) => { const m = new T.Mesh(new T.BoxGeometry(wA, top - foot, wL), concMat); m.position.set(a, (top + foot) / 2, l); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    [-1, 1].forEach((sa) => { [-5.4, 0, 5.4].forEach((l) => { col(sa * (b.half * 0.64), l, 1.7, 1.9); const cap = new T.Mesh(new T.BoxGeometry(2.3, 0.5, 2.6), concMat); cap.position.set(sa * (b.half * 0.64), top - 0.25, l); cap.castShadow = true; g.add(cap); }); });
    [-1, 1].forEach((sa) => { const m = col(sa * (b.half + 0.9), 0, 1.8, W * 2 + 0.8); m.scale.y = (b.deckY - 0.35 - foot) / (top - foot); m.position.y = (b.deckY - 0.35 + foot) / 2; });   // retaining walls, up to the deck
    scene.add(g);
  }

  await stage(0.5, 'Raising the grandstand');
  // grandstand beside the first straight (and, where a circuit asks for them, more of them round the outside of the turns: CIR.stands = [[sample, side], ...])
  {
    const L = 84, crowd = crowdTex(); crowd.repeat.set(L / 8, 1);
    const side = new T.MeshStandardMaterial({ map: crowd, roughness: 0.9 }), body = new T.MeshPhysicalMaterial({ color: 0x2a2d28, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.3 });
    const roofM = new T.MeshPhysicalMaterial({ color: 0x16181d, roughness: 0.3, metalness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 1.2 }), lipM = new T.MeshPhysicalMaterial({ color: 0xE10600, roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.12 });
    const stepG = [0, 1, 2, 3, 4, 5].map((i) => new T.BoxGeometry(L, 0.9 * (i + 1), 1.8)), plinthG = new T.BoxGeometry(L, 6, 11), roofG = new T.BoxGeometry(L + 3, 0.35, 12.5), lipG = new T.BoxGeometry(L + 3, 0.5, 0.25), postG = new T.BoxGeometry(0.5, 9, 0.5);
    const bc = mkCanvas(4096, 320), bt = finish(bc), paint = () => { const bx = bc.getContext('2d'); bx.setTransform(2, 0, 0, 2, 0, 0); bx.fillStyle = '#16181d'; bx.fillRect(0, 0, 2048, 160); bx.fillStyle = '#F3EEE2'; bx.font = '800 118px "Fira Sans Extra Condensed"'; bx.textAlign = 'center'; bx.textBaseline = 'middle'; bx.letterSpacing = '10px'; bx.fillText('GRANDSTAND  ·  FORMULA RACING', 1024, 88); bt.needsUpdate = true; };
    paint();
    const bannerG = new T.PlaneGeometry(L, 4.1), bannerM = new T.MeshPhysicalMaterial({ map: bt, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.14 });
    const place = (si, sg) => {
      const t = TR[si], dist = (sg < 0 ? BARL[si] : BARR[si]) + 8, hdg = Math.atan2(-t.tz, t.tx), g = new T.Group(), px = t.x + t.rx * sg * dist, pz = t.z + t.rz * sg * dist;
      g.position.set(px, ground(px, pz), pz); g.rotation.y = hdg;
      for (let i = 0; i < 6; i++) { const b = new T.Mesh(stepG[i], [body, body, side, body, side, body]); b.position.set(0, 0.45 * (i + 1), -i * 1.8); b.castShadow = b.receiveShadow = true; g.add(b); }
      const gplinth = new T.Mesh(plinthG, body); gplinth.position.set(0, -2.9, -4.5); g.add(gplinth);   // foundation under the stand
      const roof = new T.Mesh(roofG, roofM); roof.position.set(0, 9.2, -5.2); roof.rotation.x = 0.07; roof.castShadow = true; g.add(roof);
      const lip = new T.Mesh(lipG, lipM); lip.position.set(0, 8.95, 0.95); g.add(lip);
      for (let i = 0; i <= 6; i++) { const post = new T.Mesh(postG, body); post.position.set(-L / 2 + (i * L) / 6, 4.5, -10); post.castShadow = true; g.add(post); }
      const banner = new T.Mesh(bannerG, bannerM); banner.position.set(0, 6.9, 1.0); g.add(banner);
      scene.add(g);
    };
    place(70, -1); (CIR.stands || []).forEach(([si, sg]) => place(si, sg));
  }
  await stage(0.53, 'Building the pit complex');
  // pit building opposite the grandstand: glass strip, gold garage doors, wordmark band
  {
    const si = PIT.BOX, t = TR[si], sg = 1, dist = BARRIER + 9 + 7, hdg = Math.atan2(-t.tz, t.tx), g = new T.Group();
    g.position.set(t.x + t.rx * sg * dist, ground(t.x + t.rx * sg * dist, t.z + t.rz * sg * dist), t.z + t.rz * sg * dist); g.rotation.y = hdg;
    const L = 100, fc = mkCanvas(4096, 512), ft = finish(fc), paint = () => {
      const x = fc.getContext('2d'); x.setTransform(2, 0, 0, 2, 0, 0); x.fillStyle = '#d8d1bf'; x.fillRect(0, 0, 2048, 256); x.fillStyle = '#16181d'; x.fillRect(0, 0, 2048, 74); x.fillStyle = '#F3EEE2'; x.font = '800 54px "Montserrat"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.letterSpacing = '12px'; x.fillText('PIT LANE', 1024, 40); x.letterSpacing = '0px';
      for (let i = 0; i < 10; i++) { const bx = 40 + i * 200; x.fillStyle = '#d9dade'; x.fillRect(bx, 118, 150, 130); x.fillStyle = 'rgba(0,0,0,.18)'; for (let k = 0; k < 7; k++) x.fillRect(bx, 124 + k * 18, 150, 3); x.fillStyle = '#16181d'; x.font = '800 40px "Montserrat"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(i + 1), bx + 75, 100); }
      const gl = x.createLinearGradient(0, 80, 0, 110); gl.addColorStop(0, '#2c4046'); gl.addColorStop(1, '#101a1d'); x.fillStyle = gl; x.fillRect(0, 80, 2048, 24); ft.needsUpdate = true;
    };
    paint();
    const wall = new T.MeshPhysicalMaterial({ color: 0xcfc8b6, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.3 }), face = new T.MeshPhysicalMaterial({ map: ft, roughness: 0.35, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.12 });
    const b = new T.Mesh(new T.BoxGeometry(L, 9, 14), [wall, wall, wall, wall, wall, face]); b.position.set(0, 4.5, 0); b.castShadow = b.receiveShadow = true; g.add(b);
    const plinth = new T.Mesh(new T.BoxGeometry(L, 6, 14), wall); plinth.position.set(0, -2.9, 0); g.add(plinth);   // foundation: the building stands on a slope, this hides the gap under it   // -z face (index 5) looks at the track
    const roof = new T.Mesh(new T.BoxGeometry(L + 1, 0.4, 15), new T.MeshPhysicalMaterial({ color: 0x16181d, roughness: 0.3, metalness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 1.2 })); roof.position.set(0, 9.2, 0); roof.castShadow = true; g.add(roof);
    scene.add(g);
  }
  await stage(0.56, 'Flying the pennants');
  // sponsor pennants on poles along both straights (with subtle vertex-shader wind ripple)
  const FLAG_T = { value: 0 };
  {
    const idxs = []; for (let i = 8; i < NS; i += 36) idxs.push(i);
    const pairs = []; idxs.forEach((i) => [-1, 1].forEach((sd) => { if (!(sd > 0 && inPit(i))) pairs.push([i, sd]); }));   // no pennants in front of the pit buildings
    const poleG = new T.CylinderGeometry(0.07, 0.09, 10, 14), flagG = new T.PlaneGeometry(3.4, 1.06, 10, 3), n = pairs.length, FLAGS = ['NORDA', 'ZENITH', 'APEX', 'PULSE'];
    const poles = new T.InstancedMesh(poleG, new T.MeshStandardMaterial({ color: 0xb4b4ac, roughness: 0.25, metalness: 0.85, envMapIntensity: 1.3 }), n);
    const caps = new T.InstancedMesh(new T.SphereGeometry(0.17, 16, 12), new T.MeshBasicMaterial({ color: new T.Color(3.2, 0.35, 0.25) }), n);
    const addFlutter = (mat) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = FLAG_T;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
          { float u = clamp((position.x + 1.7) / 3.4, 0.0, 1.0); float ph = instanceMatrix[3].x * 0.17 + instanceMatrix[3].z * 0.23;
            transformed.z += (sin(uTime * 5.2 - u * 4.5 + ph) * 0.14 + sin(uTime * 8.4 - u * 7.2 + ph) * 0.04) * u * u; }`);
      };
      mat.customProgramCacheKey = () => 'flagFlutter';
      return mat;
    };
    // one sponsor per flag set: four instanced meshes, each with its own painted board texture
    const fl = FLAGS.map((id, f) => { const cv = mkCanvas(BOARD_W, BOARD_H), tex = finish(cv), cnt = pairs.filter((_, k) => k % FLAGS.length === f).length, x = cv.getContext('2d'); x.clearRect(0, 0, BOARD_W, BOARD_H); sponsorBoard(x, id); tex.needsUpdate = true;
      const m = new T.InstancedMesh(flagG, addFlutter(new T.MeshPhysicalMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.14, roughness: 0.6, clearcoat: 0.1, clearcoatRoughness: 0.4, side: T.DoubleSide })), Math.max(cnt, 1)); m.count = cnt; m.n = 0; m.frustumCulled = false; scene.add(m); return m; });
    const m4 = new T.Matrix4(), q = new T.Quaternion(), s1 = new T.Vector3(1, 1, 1), pos = new T.Vector3();
    pairs.forEach(([i, sd], k) => { const t = TR[i], hdg = Math.atan2(-t.tz, t.tx);
      const bw = (sd > 0 ? BARR[i] : BARL[i]) + 2, px = t.x + t.rx * sd * bw, pz = t.z + t.rz * sd * bw, gy = ground(px, pz); q.setFromEuler(new T.Euler(0, 0, 0)); pos.set(px, gy + 5, pz); poles.setMatrixAt(k, m4.compose(pos, q, s1)); pos.set(px, gy + 10.2, pz); caps.setMatrixAt(k, m4.compose(pos, q, s1));
      const fm = fl[k % FLAGS.length]; q.setFromEuler(new T.Euler(0, hdg + (sd > 0 ? PI : 0), 0));
      pos.set(px + t.tx * (sd > 0 ? -1.75 : 1.75), gy + 9.45, pz + t.tz * (sd > 0 ? -1.75 : 1.75)); fm.setMatrixAt(fm.n++, m4.compose(pos, q, s1));
    });
    fl.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    poles.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
    poles.frustumCulled = caps.frustumCulled = false; scene.add(poles, caps);
  }
  // ---- overhead track sponsor bridges (at ~34% and ~68% of the lap, avoiding flyover crossings) + FIA digital marshal flag panels
  const flagPanelMat = new T.MeshBasicMaterial({ color: new T.Color(0.08, 0.12, 0.09) });
  let flagMode = 'off';
  function setFlagLights(m) { flagMode = m || 'off'; }
  {
    const dark = new T.MeshPhysicalMaterial({ color: 0x161920, roughness: 0.35, metalness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const nearBridge = (idx) => { if (!BRIDGE) return false; const dc = (a, c) => { const d = Math.abs(a - c); return Math.min(d, NS - d); }; return dc(idx, BRIDGE.iu) < 42 || dc(idx, BRIDGE.il) < 42; };
    [[Math.round(NS * 0.34), 'APEX'], [Math.round(NS * 0.68), 'ZENITH']].forEach(([si, brand]) => {
      if (nearBridge(si) || inPit(si)) return;
      const t = TR[si], hdg = Math.atan2(-t.tz, t.tx), g = new T.Group(); g.position.set(t.x, t.h, t.z); g.rotation.y = hdg;
      const wL = BARL[si] + 1.2, wR = BARR[si] + 1.2, spanW = wL + wR, midZ = (wR - wL) / 2;
      [-wL, wR].forEach((z) => { const p = new T.Mesh(new T.BoxGeometry(0.9, 6.8, 0.9), dark); p.position.set(0, 3.2, z); p.castShadow = true; g.add(p); });
      const cv = mkCanvas(1024, 256), x = cv.getContext('2d'); x.save(); x.scale(1024 / BOARD_W, 256 / BOARD_H); sponsorBoard(x, brand); x.restore();
      const tx = finish(cv), fm = new T.MeshPhysicalMaterial({ map: tx, roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.15, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 0.15 });
      const beam = new T.Mesh(new T.BoxGeometry(1.1, 1.85, spanW + 1.0), [fm, fm, dark, dark, dark, dark]); beam.position.set(0, 6.6, midZ); beam.castShadow = true; g.add(beam);
      scene.add(g);
    });
    // FIA digital LED marshal flag boards every ~140 samples along the outside barriers
    const mIdxs = []; for (let i = 130; i < NS - 40; i += 95) if (!inPit(i)) mIdxs.push(i);
    const mpG = new T.BoxGeometry(0.12, 3.2, 0.12), mbG = new T.BoxGeometry(0.18, 0.95, 1.35), mlG = new T.PlaneGeometry(1.2, 0.8);
    const mpM = new T.InstancedMesh(mpG, dark, mIdxs.length), mbM = new T.InstancedMesh(mbG, dark, mIdxs.length), mlM = new T.InstancedMesh(mlG, flagPanelMat, mIdxs.length * 2);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s1 = new T.Vector3(1, 1, 1);
    mIdxs.forEach((si, k) => {
      const t = TR[si], sd = t.k >= 0 ? -1 : 1, l = (sd > 0 ? BARR[si] : BARL[si]) + 0.6, px = t.x + t.rx * sd * l, pz = t.z + t.rz * sd * l, gy = ground(px, pz), hdg = Math.atan2(-t.tz, t.tx);
      q.setFromEuler(new T.Euler(0, hdg, 0));
      p.set(px, gy + 1.6, pz); mpM.setMatrixAt(k, m4.compose(p, q, s1));
      p.set(px, gy + 3.1, pz); mbM.setMatrixAt(k, m4.compose(p, q, s1));
      q.setFromEuler(new T.Euler(0, hdg - PI / 2, 0)); p.set(px - t.tx * 0.11, gy + 3.1, pz - t.tz * 0.11); mlM.setMatrixAt(k * 2, m4.compose(p, q, s1));
      q.setFromEuler(new T.Euler(0, hdg + PI / 2, 0)); p.set(px + t.tx * 0.11, gy + 3.1, pz + t.tz * 0.11); mlM.setMatrixAt(k * 2 + 1, m4.compose(p, q, s1));
    });
    mpM.instanceMatrix.needsUpdate = mbM.instanceMatrix.needsUpdate = mlM.instanceMatrix.needsUpdate = true;
    mpM.frustumCulled = mbM.frustumCulled = mlM.frustumCulled = false; scene.add(mpM, mbM, mlM);
  }

  // ---- SPEEDWAY dressing (data-driven: CIR.towers / CIR.scoreboard): floodlight masts round the outside of the oval and a leaderboard pylon on the infield
  if (CIR.towers) {
    const step = CIR.towers, list = []; let acc = 0;
    for (let i = 0; i < NS; i++) { acc += TLEN / NS; if (acc >= step) { acc = 0; const t = TR[i], l = BARL[i] + 14; list.push([t.x - t.rx * l, t.z - t.rz * l, Math.atan2(-t.tz, t.tx)]); } }
    const n = list.length, mast = new T.CylinderGeometry(0.35, 0.6, 32, 10), head = new T.BoxGeometry(0.9, 2.4, 7.5); mast.translate(0, 16, 0); head.translate(0, 33, 0);
    const m1 = new T.InstancedMesh(mast, new T.MeshStandardMaterial({ color: 0x9a9d98, roughness: 0.4, metalness: 0.7 }), n), m2 = new T.InstancedMesh(head, new T.MeshBasicMaterial({ color: new T.Color(5.2, 4.8, 3.6) }), n), mt = new T.Matrix4(), mq = new T.Quaternion(), mp = new T.Vector3(), one = new T.Vector3(1, 1, 1);
    list.forEach((p, k) => { mq.setFromEuler(new T.Euler(0, p[2], 0)); mp.set(p[0], ground(p[0], p[1]), p[1]); mt.compose(mp, mq, one); m1.setMatrixAt(k, mt); m2.setMatrixAt(k, mt); });
    m1.castShadow = true; m1.frustumCulled = m2.frustumCulled = false; scene.add(m1, m2); TRACKINFO.towers = n;
  }
  // the leaderboard pylon shows the live race order (src/race.js calls setScoreboard); a quiet default before the start
  const SCORE = { rows: [], lap: 'PRACTICE' }; let scorePaint = null;
  const setScoreboard = (rows, lap) => { SCORE.rows = rows.slice(0, 10); SCORE.lap = lap; if (scorePaint) scorePaint(); };
  if (CIR.scoreboard) {
    const [si, off] = CIR.scoreboard, t = TR[si], px = t.x + t.rx * off, pz = t.z + t.rz * off, g = new T.Group(); g.position.set(px, ground(px, pz), pz); g.rotation.y = Math.atan2(-t.tz, t.tx);
    const cv = mkCanvas(512, 1024), tex = finish(cv), paint = () => {
      const x = cv.getContext('2d'); x.fillStyle = '#0b110a'; x.fillRect(0, 0, 512, 1024); x.fillStyle = '#16181d'; x.fillRect(0, 0, 512, 120); x.fillStyle = '#E10600'; x.fillRect(0, 112, 512, 8);
      x.fillStyle = '#F3EEE2'; x.font = '800 78px "Fira Sans Extra Condensed"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.letterSpacing = '8px'; x.fillText('LEADERS', 256, 62);
      const rows = SCORE.rows;
      rows.forEach((r, i) => { const y = 190 + i * 76; x.fillStyle = i % 2 ? 'rgba(243,238,226,.05)' : 'rgba(243,238,226,.12)'; x.fillRect(16, y - 34, 480, 68); x.textAlign = 'left'; x.fillStyle = r[3] ? '#FFD23F' : '#F3EEE2'; x.font = '800 50px "Fira Sans Extra Condensed"'; x.fillText(r[0], 34, y); x.fillText(r[1], 98, y); x.textAlign = 'right'; x.fillStyle = r[3] ? '#FFD23F' : '#9fb0c8'; x.fillText(r[2], 486, y); });
      x.textAlign = 'center'; x.fillStyle = 'rgba(243,238,226,.55)'; x.font = '800 32px "Fira Sans Extra Condensed"'; x.fillText(SCORE.lap, 256, 990); tex.needsUpdate = true;
    };
    scorePaint = paint; paint();
    const frame = new T.MeshStandardMaterial({ color: 0x1a1d18, roughness: 0.4, metalness: 0.6 }), face = new T.MeshBasicMaterial({ map: tex, toneMapped: false });
    const post = new T.Mesh(new T.BoxGeometry(2.6, 22, 2.6), frame); post.position.set(0, 11, 0); post.castShadow = true; g.add(post);
    const board = new T.Mesh(new T.BoxGeometry(0.9, 33, 15.5), frame); board.position.set(0, 38.5, 0); board.castShadow = true; g.add(board);
    [-1, 1].forEach((sg) => { const f = new T.Mesh(new T.PlaneGeometry(15, 32), face); f.position.set(sg * 0.47, 38.5, 0); f.rotation.y = sg > 0 ? PI / 2 : -PI / 2; g.add(f); });
    scene.add(g);
  }

  // ------------------------------------------------------------------ cones (slalom on the first straight)
  const cones = [];
  const coneMat = new T.MeshPhysicalMaterial({ color: 0xE8501A, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 }), bandMat = new T.MeshPhysicalMaterial({ color: 0xF3EEE2, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
  function makeCone() {
    const g = new T.Group();
    const body = new T.Mesh(new T.ConeGeometry(0.17, 0.55, 48), coneMat); body.position.y = 0.3; body.castShadow = true;
    const band = new T.Mesh(new T.CylinderGeometry(0.1, 0.125, 0.1, 48), bandMat); band.position.y = 0.3; band.castShadow = true;
    const base = new T.Mesh(new T.BoxGeometry(0.42, 0.04, 0.42), coneMat); base.position.y = 0.02; base.castShadow = true;
    g.add(body, band, base); g.userData.dyn = true; scene.add(g); return g;
  }
  const CONE_K = { rx: 2.9, rz: 1.2, rest: 0.17, drag: 0.985, vy: [3, 6], kind: 'cone' };
  for (let i = 0; i < CONES; i++) {
    const t = TR[28 + i * 8], lat = (i % 2 ? 1 : -1) * 2.6, hx = t.x + t.rx * lat, hz = t.z + t.rz * lat;
    cones.push({ mesh: makeCone(), K: CONE_K, world: 'circuit', hx, hz, hy: t.h, x: hx, y: t.h, z: hz, vx: 0, vy: 0, vz: 0, state: 'up', av: new T.Vector3(), lieQ: new T.Quaternion(), t: 0 });
  }
  $('coneMax').textContent = CONES;

  // ------------------------------------------------------------------ the open field (src/field.js): its props join the same knock-over physics
  // built lazily (about 1-2 s of canvas painting): shortly after the menu appears, or on the first F press, whichever is first
  let field = null, world = 'circuit';
  function ensureField() {
    if (field) return field;
    field = window.FRField({ trees: TREES, T, scene, rnd, clamp, lerp, mkCanvas, finish, once, roadMat, macroVar, normalFromCanvas, AN, maxTex: renderer.capabilities.maxTextureSize, center: FIELD_C });
    field.props.forEach((p) => {
      const K = Object.assign({ kind: p.kind }, field.KIND[p.kind]), m = field.makePropMesh(p.kind); m.position.set(p.x, p.y0, p.z);
      cones.push({ mesh: m, K, world: 'field', hx: p.x, hz: p.z, hy: p.y0, x: p.x, y: p.y0, z: p.z, vx: 0, vy: 0, vz: 0, state: 'up', av: new T.Vector3(), lieQ: new T.Quaternion(), t: 0 });
    });
    // the distant hills re-use the field's meadow tile (no mown rows to alias into a moire) once it exists
    if (!ENV.ground) { if (TERR_MAT.map) TERR_MAT.map.dispose();
    TERR_MAT.map = field.grassTexAt(780); TERR_MAT.normalMap = field.grassNormalAt(780); TERR_MAT.normalScale.set(0.5, 0.5); TERR_MAT.needsUpdate = true; }
    return field;
  }
  const coneTotal = () => cones.reduce((n, c) => n + (c.world === world && !c.hidden ? 1 : 0), 0);

  // ------------------------------------------------------------------ the car
  let car = null;
  const ledGlow = [];
  function buildCar() {
    car = W.makeCar(W.CAR_LIV.F);
    Object.values(car.mats).forEach((m) => { if (m.isMeshBasicMaterial) return; m.envMapIntensity = (m.userData.env == null ? 1 : m.userData.env) * 0.72; });
    scene.add(car.root);
    { // soft contact occlusion under the car: the shadow map handles the sun, this grounds the tyres and floor
      const ac = mkCanvas(256, 128), ax = ac.getContext('2d'); ax.scale(1, 0.5); const ag = ax.createRadialGradient(128, 128, 10, 128, 128, 128); ag.addColorStop(0, 'rgba(0,0,0,0.85)'); ag.addColorStop(0.55, 'rgba(0,0,0,0.45)'); ag.addColorStop(1, 'rgba(0,0,0,0)'); ax.fillStyle = ag; ax.fillRect(0, 0, 256, 256);
      const at = new T.CanvasTexture(ac); at.encoding = T.sRGBEncoding; const am = new T.Mesh(new T.PlaneGeometry(7.4, 3.6), new T.MeshBasicMaterial({ map: at, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      am.rotation.x = -PI / 2; am.position.set(0.05, 0.02, 0); am.renderOrder = 1; car.root.add(am); car.blob = am; }
    // rear light glow sprites, placed from the LED mesh bounds
    const gc = mkCanvas(64, 64), gx = gc.getContext('2d'), gg = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gg.addColorStop(0, 'rgba(255,60,30,1)'); gg.addColorStop(0.25, 'rgba(255,40,20,.55)'); gg.addColorStop(1, 'rgba(255,40,20,0)'); gx.fillStyle = gg; gx.fillRect(0, 0, 64, 64);
    const gt = new T.CanvasTexture(gc); gt.encoding = T.sRGBEncoding;
    // three glows: the centre LED panel and both endplate strips; sizes are the braking maximum
    [[-2.49, 0.47, 0, 1.0], [-2.80, 0.85, 0.488, 0.55], [-2.80, 0.85, -0.488, 0.55]].forEach((p) => {
      const glow = new T.Sprite(new T.SpriteMaterial({ map: gt, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0, color: new T.Color(3, 0.6, 0.4) }));
      glow.position.set(p[0], p[1], p[2]); glow.userData.k = p[3]; car.body.add(glow); ledGlow.push(glow);
    });
    // red wash on the asphalt behind the car while braking
    brakeLamp = new T.PointLight(0xff2210, 0, 7, 2); brakeLamp.position.set(-3.3, 0.35, 0); car.body.add(brakeLamp);
    car.ledBase = { led: car.mats.led.color.clone(), ledp: car.mats.ledp.color.clone(), exh: car.mats.exh.color.clone() };
  }
  let brakeLamp = null, ledClock = 0;
  // brake light intensity: running light always on, full on braking, 8 Hz strobe under hard braking, authentic 5 Hz F1 ERS harvest flash on high-speed lift
  function updateRearLights(dt) {
    ledClock += dt;
    const b = S.brakeLight, hard = b > 0.6 && S.vf > 30;
    const harvesting = !b && world === 'circuit' && S.vf > 22 && S.thrOut < 0.1 && S.bat < 0.97 && !S.inPit;
    const fl = hard ? (Math.sin(ledClock * 50.3) > 0 ? 1 : 0.45) : harvesting ? (Math.sin(ledClock * 31.4) > 0 ? 1.85 : 0.25) : 1;
    const lvl = (0.55 + b * 3.2) * fl;
    car.mats.led.color.copy(car.ledBase.led).multiplyScalar(lvl * 0.9);
    car.mats.ledp.color.copy(car.ledBase.ledp).multiplyScalar(lvl);
    ledGlow.forEach((g) => { const k = g.userData.k; g.material.opacity = clamp((0.10 + b * 0.8 + (harvesting ? 0.35 : 0)) * (fl > 1 ? 1.2 : fl)); g.scale.setScalar(k * (0.32 + b * 0.75 + (harvesting && fl > 1 ? 0.28 : 0))); });
    if (brakeLamp) brakeLamp.intensity = (b * (hard ? 1.6 * fl : 1.2) + (harvesting && fl > 1 ? 0.45 : 0)) * clamp(0.4 + S.speed / 30, 0, 1);
    if (car.mats.exh && car.ledBase.exh) {
      if (S.deploy || S.boostT > 0.05) car.mats.exh.color.setRGB(S.otm ? 4.8 : 2.2, S.otm ? 1.8 : 4.2, 6.2);
      else car.mats.exh.color.copy(car.ledBase.exh).multiplyScalar(0.75 + 0.7 * clamp((S.rpm - 6000) / 8500));
    }
    if (car.setBrakeHeat) car.setBrakeHeat(S.brakeHeat);
  }

  // ------------------------------------------------------------------ state
  const S = {
    x: START.x, z: START.z, h: START.h, vx: 0, vz: 0, yaw: 0, steer: 0, ang: 0,
    coins: 0, y: 0, vy: 0, gvy: 0, ghp: 0, gLoad: 0, slope: 0, cy: 0, tyres: 1, tyreTemp: 74, brakeHeat: 0, inPit: false, air: false, airT: 0, airX: 0, airZ: 0, gh: 0, boostT: 0, dirt: false, onPad: false, bestJump: 0, pitch: 0, roll: 0, ax: 0, rpm: 3800, gear: 1, shiftT: 0, shiftDur: 0, shiftUp: true, kick: 0, kickAmt: 0, top: 0, cones: 0,
    shake: 0, slip: 0, brakeLight: 0, vf: 0, vl: 0, speed: 0, lastThr: 0, wheelSpin: 0, scrape: 0, thrOut: 0, brkOut: 0, pitPicked: false, delta: null,
  };
  const keys = { up: 0, down: 0, left: 0, right: 0, hb: 0, boost: 0 };
  Object.assign(S, { cmp: 'M', used: 'M', nextCmp: 'H', bat: 1, deploy: 0, otm: false, offLap: false });
  function syncCompound() { if (car && car.setCompound) car.setCompound(world === 'circuit' ? S.cmp : null); }
  S.fit = () => { S.cmp = S.nextCmp; if (!S.used.includes(S.cmp)) S.used += S.cmp; S.nextCmp = nextCmpFor(S.cmp); S.tyreTemp = 76; S.pitPicked = false; syncCompound(); return CMP[S.cmp].name + 'S'; };   // the pit crew fits the chosen set
  let PITSTOP = null, PITOUT = null;   // the pit lane / crew / stop (src/pit.js, built at boot) and its last per-step result
  let RACE = null, ASSIST = null, paused = false;     // the AI field + race logic (src/race.js); P pauses
  let loaded = false;   // input stays dead behind the loading screen until the warm-up is done
  let mode = 'menu', camMode = 0, camYaw = 0, menuT = 0, flashA = 0, toastT = 0;

  // ------------------------------------------------------------------ audio (synthesised, no files): src/audio.js
  const AUD = window.FRAudio({ rnd, clamp });

  // ------------------------------------------------------------------ particles (smoke, sparks)
  let PUFF_TEX = null;
  function puffAtlas() {
    if (PUFF_TEX) return PUFF_TEX; const S = 256, cv = mkCanvas(S * 2, S * 2), x = cv.getContext('2d');
    for (let v = 0; v < 4; v++) {
      const ox = (v % 2) * S, oy = Math.floor(v / 2) * S, lobes = []; const sr = (n) => { let a = (v + 1) * 7919 + n * 104729; a = Math.sin(a) * 43758.5453; return a - Math.floor(a); };
      for (let k = 0; k < 15; k++) { const ang = sr(k) * 6.283, d = Math.sqrt(sr(k + 40)) * 0.34, r = 0.13 + sr(k + 80) * 0.15; lobes.push([0.5 + Math.cos(ang) * d, 0.5 + Math.sin(ang) * d, r]); }
      lobes.push([0.5, 0.5, 0.32]);
      x.save(); x.beginPath(); x.rect(ox, oy, S, S); x.clip();
      lobes.forEach(([cx, cy, r]) => { const g = x.createRadialGradient(ox + cx * S - r * S * 0.2, oy + cy * S - r * S * 0.25, 0, ox + cx * S, oy + cy * S, r * S); const lit = 0.72 + 0.28 * (1 - cy); g.addColorStop(0, `rgba(${Math.round(255 * lit)},${Math.round(255 * lit)},${Math.round(255 * lit)},0.72)`); g.addColorStop(0.55, `rgba(${Math.round(225 * lit)},${Math.round(225 * lit)},${Math.round(228 * lit)},0.46)`); g.addColorStop(1, 'rgba(200,200,205,0)'); x.fillStyle = g; x.beginPath(); x.arc(ox + cx * S, oy + cy * S, r * S, 0, 6.283); x.fill(); });
      x.restore();
    }
    PUFF_TEX = new T.CanvasTexture(cv); PUFF_TEX.encoding = T.sRGBEncoding; PUFF_TEX.generateMipmaps = true; PUFF_TEX.minFilter = T.LinearMipmapLinearFilter; PUFF_TEX.anisotropy = 4; return PUFF_TEX;
  }
  class Particles {
    constructor(max, { additive, hard, fade, puff }) {
      this.max = max; this.i = 0; this.fade = fade; this.puff = !!puff;
      const f = (n) => new Float32Array(max * n);
      this.rot = f(1); this.spin = f(1); this.vari = f(1); this.pos = f(3); this.vel = f(3); this.age = f(1); this.life = f(1); this.s0 = f(1); this.s1 = f(1); this.a0 = f(1); this.size = f(1); this.alpha = f(1); this.col = f(3); this.grav = f(1); this.drag = f(1); this.gnd = f(1);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(this.pos, 3)); g.setAttribute('aSize', new T.BufferAttribute(this.size, 1)); g.setAttribute('aAlpha', new T.BufferAttribute(this.alpha, 1)); g.setAttribute('aColor', new T.BufferAttribute(this.col, 3)); g.setAttribute('aRot', new T.BufferAttribute(this.rot, 1)); g.setAttribute('aVar', new T.BufferAttribute(this.vari, 1)); g.setAttribute('aGnd', new T.BufferAttribute(this.gnd, 1));
      this.uniforms = { uScale: { value: 800 }, uHard: { value: hard }, uTex: { value: puff ? puffAtlas() : null } };
      const mat = new T.ShaderMaterial({
        uniforms: this.uniforms, transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
        defines: puff ? { PUFF: 1 } : {},
        vertexShader: 'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; attribute float aRot; attribute float aVar; attribute float aGnd; varying vec4 vG; uniform float uScale; varying float vA; varying vec3 vC; varying float vR; varying float vV; void main(){ vA=aAlpha; vC=aColor; vR=aRot; vV=aVar; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(aSize*uScale/max(0.1,-mv.z),700.0); vG=vec4(viewMatrix[1].xy, position.y-aGnd, gl_PointSize*max(0.1,-mv.z)/uScale); gl_Position=projectionMatrix*mv; }',
        // a puff is a flat picture facing the camera: it thins out towards the ground (vG: height of this pixel above the road), or the road would cut it off in a straight line
        fragmentShader: 'varying vec4 vG; varying float vA; varying vec3 vC; varying float vR; varying float vV; uniform float uHard; uniform sampler2D uTex; void main(){ vec2 pc=gl_PointCoord-0.5; float d=length(pc)*2.0; float a=(1.0-smoothstep(uHard,1.0,d))*vA; vec3 col=vC;\n#ifdef PUFF\n float cr=cos(vR), sr=sin(vR); vec2 q=vec2(cr*pc.x-sr*pc.y, sr*pc.x+cr*pc.y)+0.5; vec2 cell=vec2(mod(vV,2.0), floor(vV*0.5)); vec4 t=texture2D(uTex,(clamp(q,0.01,0.99)+cell)*0.5); a=t.a*vA*(1.0-smoothstep(0.82,1.0,d))*smoothstep(0.0,0.05+0.26*vG.w,vG.z+vG.w*(pc.x*vG.x-pc.y*vG.y)); col=vC*(0.62+0.5*t.r);\n#endif\n if(a<0.004) discard; gl_FragColor=vec4(col,a); }',
      });
      this.mesh = new T.Points(g, mat); this.mesh.frustumCulled = false; scene.add(this.mesh); this.geo = g;
    }
    clear() { this.life.fill(0); this.alpha.fill(0); this.size.fill(0); }
    emit(x, y, z, vx, vy, vz, life, s0, s1, a0, r, g, b, grav = 0, drag = 0) {
      const i = this.i; this.i = (this.i + 1) % this.max; const p = i * 3;
      this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z; this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz;
      this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() - 0.5) * 1.4; this.vari[i] = Math.floor(Math.random() * 4); this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0; this.col[p] = r; this.col[p + 1] = g; this.col[p + 2] = b; this.grav[i] = grav; this.drag[i] = drag; this.gnd[i] = y - 0.14;
    }
    update(dt, pxScale) {
      this.uniforms.uScale.value = pxScale;
      for (let i = 0; i < this.max; i++) {
        const L = this.life[i]; if (L <= 0) { this.alpha[i] = 0; continue; }
        const a = (this.age[i] += dt); if (a >= L) { this.life[i] = 0; this.alpha[i] = 0; this.size[i] = 0; continue; }
        const t = a / L, p = i * 3, k = Math.exp(-this.drag[i] * dt);
        this.vel[p] *= k; this.vel[p + 1] = this.vel[p + 1] * k - this.grav[i] * dt; this.vel[p + 2] *= k;
        this.pos[p] += this.vel[p] * dt; this.pos[p + 1] += this.vel[p + 1] * dt; this.pos[p + 2] += this.vel[p + 2] * dt;
        this.size[i] = lerp(this.s0[i], this.s1[i], t); this.alpha[i] = this.a0[i] * this.fade(t); this.rot[i] += this.spin[i] * dt;
      }
      const g = this.geo.attributes; g.position.needsUpdate = g.aSize.needsUpdate = g.aAlpha.needsUpdate = g.aColor.needsUpdate = g.aRot.needsUpdate = g.aVar.needsUpdate = g.aGnd.needsUpdate = true;
    }
  }
  const smoke = new Particles(900, { puff: true, additive: false, hard: 0.0, fade: (t) => Math.min(1, t * 9) * (1 - t) * (1 - t * 0.3) });
  const sparks = new Particles(500, { additive: true, hard: 0.35, fade: (t) => (1 - t) * (1 - t) });
  const WEATHER = window.FRWeather ? window.FRWeather({ T, scene, sky, roadMat, sun, hemi, renderer, LOOK, rnd, clamp, smoke, sparks, ground }) : null;

  // ------------------------------------------------------------------ skid marks
  const SK_MAX = 3000;
  const skPos = new Float32Array(SK_MAX * 4 * 3), skCol = new Float32Array(SK_MAX * 4 * 4), skIdx = new Uint32Array(SK_MAX * 6);
  for (let i = 0; i < SK_MAX; i++) { const v = i * 4; skIdx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6); }
  const skGeo = new T.BufferGeometry();
  skGeo.setAttribute('position', new T.BufferAttribute(skPos, 3)); skGeo.setAttribute('color', new T.BufferAttribute(skCol, 4)); skGeo.setIndex(new T.BufferAttribute(skIdx, 1));
  const skMesh = new T.Mesh(skGeo, new T.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  skMesh.frustumCulled = false; skMesh.userData.dyn = true; scene.add(skMesh);
  let skN = 0; const skLast = [null, null, null, null];
  function skid(w, x, z, a, wy) {
    const last = skLast[w];
    if (a < 0.08) { skLast[w] = null; return; }
    const yCur = (wy != null ? wy : S.gh) + 0.016;
    if (last) {
      const dx = x - last.x, dz = z - last.z, L = Math.hypot(dx, dz);
      if (L < 0.12) return;
      const nx = (-dz / L) * 0.14, nz = (dx / L) * 0.14, i = skN % SK_MAX, p = i * 12, c = i * 16, y1 = yCur, y0 = last.y == null ? y1 : last.y; skN++;
      skPos.set([last.x + last.nx, y0, last.z + last.nz, last.x - last.nx, y0, last.z - last.nz, x + nx, y1, z + nz, x - nx, y1, z - nz], p);
      const a0 = last.a * 0.62, a1 = a * 0.62;
      skCol.set([0, 0, 0, a0, 0, 0, 0, a0, 0, 0, 0, a1, 0, 0, 0, a1], c);
      skGeo.attributes.position.needsUpdate = skGeo.attributes.color.needsUpdate = true;
      skLast[w] = { x, z, nx, nz, a, y: y1 };
    } else skLast[w] = { x, z, nx: 0, nz: 0, a, y: yCur };
  }

  // ------------------------------------------------------------------ physics
  const cornerPts = [[2.7, 0.95], [2.7, -0.95], [-2.7, 0.95], [-2.7, -0.95]];
  const cornerHint = [0, 0, 0, 0];
  let tunK = 0; const DUST = ENV.dust || [0.5, 0.52, 0.3];
  let smokeAcc = 0, sparkAcc = 0, plankSparkT = 0, lastPopT = 0, dustAcc = 0;
  const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
  const fmt3 = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };
  const BEST_KEY = 'fr.best.' + CIR.id, TRACE_KEY = 'fr.trace.' + CIR.id;
  let BEST0 = 0, bestTrace = null;
  const curTrace = new Float32Array(NS); curTrace.fill(-1);
  try { BEST0 = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* storage blocked */ }
  try { const raw = JSON.parse(localStorage.getItem(TRACE_KEY)); if (Array.isArray(raw) && raw.length === NS) bestTrace = Float32Array.from(raw); } catch (e) { /* none */ }
  function commitBestTrace() {
    let last = 0;
    for (let i = 0; i < NS; i++) { if (curTrace[i] >= 0) last = curTrace[i]; else curTrace[i] = last; }
    bestTrace = curTrace.slice();
    try { localStorage.setItem(TRACE_KEY, JSON.stringify(Array.from(bestTrace, (v) => +v.toFixed(3)))); } catch (e) { /* quota */ }
  }
  function onRaceLap(lt) {
    const asst = !!S.asst, isBest = !asst && (!S.best || lt < S.best);
    if (isBest) { S.best = lt; BEST0 = lt; $('best').textContent = fmt3(lt); commitBestTrace(); try { localStorage.setItem(BEST_KEY, lt.toFixed(3)); } catch (e) {} }
  }

  function resetCar() {
    const sp = world === 'field' ? field.START : START;
    Object.assign(S, { x: sp.x, z: sp.z, h: sp.h, vx: 0, vz: 0, yaw: 0, steer: 0, rpm: 3800, gear: 1, cones: 0, shake: 0, slip: 0, scrape: 0, top: 0, hint: START_IDX, prevIdx: START_IDX, onGrass: false, gravel: false, pastLimit: false, offT: 0, dirt: false, timing: false, lapT: 0, lap: 0, best: world === 'field' ? 0 : BEST0, y: 0, vy: 0, gvy: 0, air: false, boostT: 0, bestJump: 0, coins: 0, brakeHeat: 0, tyreTemp: 74, pitPicked: false, delta: null });
    curTrace.fill(-1);
    if (world === 'field') { field.resetCoins(); $('coinMax').textContent = field.coins; } else { S.y = S.gh = S.ghp = S.cy = ground(S.x, S.z); S.slope = 0; S.gLoad = 0; } $('coins').textContent = 0;
    S.tyres = 1; S.cmp = (RACE && RACE.SET.tyre) || 'M'; S.used = S.cmp; S.nextCmp = nextCmpFor(S.cmp); S.bat = 1; S.deploy = 0; S.otm = false; S.offLap = false; if (PITSTOP) PITSTOP.reset(); PITOUT = null; syncCompound();
    cornerHint.fill(START_IDX); $('lapT').textContent = world === 'field' ? '-' : '0:00.0'; $('best').textContent = world !== 'field' && BEST0 ? fmt3(BEST0) : '-';
    camYaw = S.h; skLast.fill(null);
    cones.forEach((c) => { c.state = 'up'; c.x = c.hx; c.z = c.hz; c.y = c.hy; c.vx = c.vy = c.vz = 0; c.mesh.position.set(c.x, c.hy, c.z); c.mesh.quaternion.identity(); });
    $('cones').textContent = 0; $('top').textContent = 0; $('coneMax').textContent = coneTotal();
  }

  // CIRCUIT <-> OPEN FIELD: parks the car at the other world's start line
  let fieldBusy = false;
  function setWorld(w) {
    if (w === world) return;
    if (w === 'field' && !field && LITE) {   // phones build the open field on first use (about a second of painting): say so, let the message paint, then go
      if (fieldBusy) return; fieldBusy = true; document.body.classList.add('busy'); $('busyMsg').textContent = 'Building the open field';
      requestAnimationFrame(() => setTimeout(() => { try { ensureField(); } finally { fieldBusy = false; document.body.classList.remove('busy'); } setWorld(w); }, 60)); return;
    }
    ensureField(); world = w; field.root.visible = w === 'field';
    cones.forEach((c) => { c.mesh.visible = c.world === w && !c.hidden; });
    $('lapLbl').textContent = w === 'field' ? 'TRAP' : 'LAP'; $('bestLbl').textContent = w === 'field' ? 'JUMP' : 'BEST'; $('coneLbl').textContent = w === 'field' ? 'PROPS' : 'CONES';
    document.body.classList.toggle('field', w === 'field'); resetCar();
    if (RACE) { if (w === 'field') RACE.stop(); else RACE.setupGrid(); }
    toast(w === 'field' ? 'OPEN FIELD  (F: back to circuit)' : 'CIRCUIT');
  }
  const mapCv = $('minimap'), mapCx = mapCv.getContext('2d'); let mapT = 0; const mapAlive = [];
  function drawMiniMap(nowMs) {
    if (nowMs - mapT < 60) return; mapT = nowMs; let k = 0; mapAlive.length = 0;
    for (const c of cones) if (c.world === 'field') mapAlive.push(c.state === 'up');
    field.drawMap(mapCx, mapCv.width, mapCv.height, S, mapAlive);
  }
  // put the player on the circuit at sample u, lateral offset d, facing along the track (race grid, recovery)
  function placePlayer(u, d, keep) {
    if (!keep) resetCar();
    const i0 = Math.floor(u) % NS, f = u - Math.floor(u), a = TR[i0], b = TR[(i0 + 1) % NS], x = lerp(a.x, b.x, f) + a.rx * d, z = lerp(a.z, b.z, f) + a.rz * d;
    Object.assign(S, { x, z, h: Math.atan2(-a.tz, a.tx), vx: 0, vz: 0, vf: 0, vl: 0, speed: 0, yaw: 0, steer: 0, hint: i0, prevIdx: i0, air: false, vy: 0, gvy: 0, gLoad: 0 });
    S.y = S.gh = S.ghp = S.cy = surfH(x, z, i0); cornerHint.fill(i0); camYaw = S.h; skLast.fill(null);
  }
  function setCones(on) { cones.forEach((c) => { if (c.world !== 'circuit') return; c.hidden = !on; c.mesh.visible = on && world === 'circuit'; }); $('coneMax').textContent = coneTotal(); }
  function contact(x, z, nx, nz, impact, quiet) {   // car-to-car contact: sparks, a knock or a crash, a jolt for the player
    sparkBurst(x, z, nx, nz, impact, Math.round(4 + impact * (quiet ? 0.6 : 1.2)));
    if (quiet) { AUD.knock(impact); return; }
    if (impact > 9) AUD.crash(impact * 0.8); else AUD.knock(impact * 3); S.shake = Math.min(1, S.shake + impact / 30); flashA = Math.max(flashA, clamp(impact / 80, 0, 0.35));
  }
  // tyre smoke from a rival that has locked up (only near the camera: the particle pool is shared)
  function tyrePuff(ai) {
    const dx = ai.x - camera.position.x, dz = ai.z - camera.position.z; if (dx * dx + dz * dz > 14400 || Math.random() > 0.55) return;
    const fx = Math.cos(ai.h), fz = -Math.sin(ai.h), sd = Math.random() < 0.5 ? 1 : -1;
    smoke.emit(ai.x + fx * 1.6 - fz * sd * 0.8, ai.y + 0.12, ai.z + fz * 1.6 + fx * sd * 0.8, ai.vx * 0.25 + rnd(-1, 1), rnd(0.4, 1.4), ai.vz * 0.25 + rnd(-1, 1), rnd(0.6, 1.1), rnd(0.35, 0.6), rnd(1.6, 2.8), 0.34, 0.86, 0.86, 0.88, -0.2, 0.9);
  }
  function sparkBurst(x, z, nx, nz, speed, n) {
    for (let i = 0; i < n; i++) {
      const s = rnd(0.2, 0.6) * speed, tx = -nz, tz = nx, along = rnd(-1, 1) * s;
      sparks.emit(x, S.gh + rnd(0.2, 1.0), z, tx * along + nx * rnd(1, 4), rnd(1, 5), tz * along + nz * rnd(1, 4), rnd(0.25, 0.7), 0.12, 0.05, 1.0, 5.0, rnd(2.6, 4.2), rnd(0.6, 1.8), 9, 0.4);
    }
  }
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.toggle('low', !!document.querySelector('#rLights.on')); el.classList.add('show'); toastT = 1.3; }   // below the start lights while they are up

  // crowd loudness: grows within ~170 m of the grandstand (it stands 20 m off the track at sample 70)
  const STAND = (() => { const t = TR[70]; return { x: t.x - t.rx * (BARRIER + 8), z: t.z - t.rz * (BARRIER + 8) }; })();
  const crowdLevel = () => { if (world === 'field') return 0; const k = clamp(1 - Math.hypot(S.x - STAND.x, S.z - STAND.z) / 170); return k * k; };
  function tyreTempGrip() { const tp = S.tyreTemp || 90; return tp < 82 ? 1 - 0.045 * clamp((82 - tp) / 28) : tp > 108 ? 1 - 0.055 * clamp((tp - 108) / 22) : 1; }
  function tyreGrip() { const w = S.tyres; return (WEATHER && WEATHER.wet ? 0.9 : 1) * (CMP[S.cmp] || CMP.M).grip * tyreTempGrip() * (0.93 + 0.07 * w) * (w < 0.18 ? 0.9 + 0.1 * w / 0.18 : 1); }   // optimal 82-108 C; below ~18% life the tyre falls off the cliff
  let STEPHOOK = null;   // test hook: called at the start of every physics step (scripted drivers)
  function step(dt) {
    if (STEPHOOK) STEPHOOK(dt);
    const gridHold = !!(RACE && RACE.hold && world === 'circuit');   // on the grid until the lights go out: rev it, but the car stays put
    const held = !!(PITOUT && PITOUT.hold) || gridHold;   // pit stop in progress: brakes on, hands off
    const thrE = gridHold ? keys.up : 0;
    let thr = held ? 0 : keys.up, brkA = held ? 1 : keys.down;   // brkA: how hard the brakes are on, 0..1 (the keyboard is all or nothing, the driving aid / gamepad is proportional)
    const hb = held ? 0 : keys.hb; let tgt = held ? 0 : keys.right - keys.left;
    const AS = ASSIST && !held && world === 'circuit' && !S.inPit ? ASSIST.step(tgt) : null;   // driving aids (src/assist.js): steer toward the racing line, brake / lift before corners
    if (AS) { tgt += (AS.steer - tgt) * AS.w; if (AS.brake > brkA) brkA = AS.brake; if (AS.brake > 0.05) thr = 0; S.asst = S.asstTot = true; }
    S.thrOut = Math.max(thr, thrE); S.brkOut = brkA;
    const brk = brkA > 0.25;
    S.steer = damp(S.steer, tgt, tgt === 0 ? 8 : TU.steerRate, dt);   // slower turn-in, smooth return: no more twitchy left/right

    const FLD0 = world === 'field';
    // 1. heading from steering (bicycle model, softened with speed)
    let fwx = Math.cos(S.h), fwz = -Math.sin(S.h), rtx = Math.sin(S.h), rtz = Math.cos(S.h);
    let vf = S.vx * fwx + S.vz * fwz;
    const tg = world === 'circuit' ? tyreGrip() : 1;   // compound + thermal window + wear: how hard the front tyres can turn the car
    const dirtyAir = RACE && !FLD0 ? RACE.dirty : 0;
    const df = (1 - 0.035 * dirtyAir) * (1 + 0.12 * Math.pow(clamp(vf / VMAX), 2) * (1 - 0.12 * (RACE ? RACE.draft : 0)));   // aero downforce builds front bite at high speed; the wake of a car just ahead takes some of it away
    S.ang = (S.steer * TU.steer * tg * df) / (1 + Math.abs(vf) / 17);
    let yawT = (vf * Math.tan(S.ang)) / 3.4; if (hb) yawT *= 1.3;
    yawT = clamp(yawT, -TU.yawMax, TU.yawMax);
    S.yaw = damp(S.yaw, yawT, hb ? 5 : 9, dt);
    S.h -= S.yaw * dt;
    fwx = Math.cos(S.h); fwz = -Math.sin(S.h); rtx = Math.sin(S.h); rtz = Math.cos(S.h);

    // 2. split world velocity into forward / lateral for the new heading
    vf = S.vx * fwx + S.vz * fwz; let vl = S.vx * rtx + S.vz * rtz; const f0 = vf;
    // where are we on the circuit? (grass drag, gravel traps, kerbs, lap timing)
    const FLD = world === 'field';
    const qc = FLD ? { i: S.hint, d: 0 } : trackQuery(S.x, S.z, S.hint, 30, S.y); S.hint = qc.i;
    const inLaneZ = !FLD && PITSTOP && inPit(qc.i) && qc.d > PITSTOP.laneIn(qc.i) - 0.3 && qc.d < PITSTOP.laneOut(qc.i) + 0.3;
    S.onGrass = FLD ? false : !inLaneZ && Math.abs(qc.d) > HALF + 1.0;
    S.pastLimit = !FLD && S.onGrass && Math.abs(qc.d) > HALF + 2.2;
    S.gravel = !FLD && S.onGrass && (qc.d > 0 ? BARR[qc.i] : BARL[qc.i]) - BARRIER > 2.5;
    if (FLD) { const sm = field.sample(S.x, S.z); S.dirt = !sm.asphalt; S.onKerb = false; } else { S.dirt = false; }
    if (!FLD) { const kt = TR[qc.i]; S.onKerb = !S.onGrass && Math.abs(kt.k) > 0.009 && Math.sign(kt.k) === Math.sign(qc.d) && Math.abs(qc.d) > HALF - 0.8; }   // wheels on the corner kerb (feeds the rumble)
    if (S.timing) {
      S.lapT += dt;
      if (!FLD) {
        if (curTrace[qc.i] < 0) curTrace[qc.i] = S.lapT;
        S.delta = bestTrace && bestTrace[qc.i] > 0 ? S.lapT - bestTrace[qc.i] : null;
      }
    }
    if (!FLD && S.prevIdx > NS * 0.75 && qc.i < NS * 0.25 && vf > 0) {
      const inRace = !!(RACE && RACE.racing);
      if (!inRace) {
        if (S.timing && S.offLap) { toast('LAP DELETED  ·  TRACK LIMITS'); AUD.beep(440, 0.2); }
        else if (S.timing) {
          const t = S.lapT, asst = !!S.asst, isBest = !asst && (!S.best || t < S.best);
          if (isBest) { S.best = t; BEST0 = t; $('best').textContent = fmt3(t); commitBestTrace(); try { localStorage.setItem(BEST_KEY, t.toFixed(3)); } catch (e) {} }
          toast('LAP ' + fmt3(t) + (asst ? '  ASSISTED' : isBest ? '  BEST' : '')); AUD.beep(isBest ? 1320 : 880, 0.2); AUD.cheer(isBest ? 1 : 0.65);
        }
      }
      curTrace.fill(-1); S.delta = null;
      S.timing = true; S.lapT = 0; S.lap++; S.offLap = false; S.asst = !!(ASSIST && ASSIST.level);
    }
    if (!FLD) S.prevIdx = qc.i;
    S.offT = !FLD && S.pastLimit && Math.abs(vf) > 12 ? (S.offT || 0) + dt : 0; if (S.offT > 0.8) S.offLap = true;   // all four wheels past the white line for most of a second: the lap won't count (practice; same forgiving limit as the race)
    let a = 0; const air = S.air; S.boostT = Math.max(0, S.boostT - dt);
    if (thr) {
      let tq = 1;
      if (vf >= -1) {
        // the engine pulls harder the more it is revved (0.8x near idle, 1.1x at the top), so high revs feel urgent
        tq = 0.8 + 0.3 * clamp((S.rpm - 4200) / 9500);
        // during a shift the drive is cut for most of it, then comes back in a ramp
        if (S.shiftT > 0 && S.shiftDur > 0) { const p = 1 - S.shiftT / S.shiftDur; tq *= p < 0.65 ? 0.12 : lerp(0.12, 1, (p - 0.65) / 0.35); }
        // and re-engagement kicks: stronger the higher the revs were when you shifted
        tq *= 1 + S.kickAmt * S.kick;
        if (WEATHER && WEATHER.wet && !FLD && vf < 26) tq *= 0.9;   // wet traction off the slow corners
      }
      const ers = S.deploy ? ERS.vtop : 0;
      if (!air) a += (vf < -1 ? TU.accR : TU.acc) * tq * (1 - Math.pow(clamp(vf / (VMAX * (1 + ers + 0.32 * clamp(S.boostT / 0.8)))), 3));
    }
    if (S.boostT > 0 && !air) a += 24 * clamp(S.boostT / 0.6);
    // battery: deploy while BOOST is held on throttle, harvest under braking / lifting off (circuit only)
    if (!FLD) {
      S.deploy = keys.boost && thr && vf > 4 && S.bat > 0.004 && !held && !(PITOUT && PITOUT.over) ? 1 : 0;
      if (S.deploy) { if (!air) a += S.otm ? ERS.accOT : ERS.acc; S.bat = Math.max(0, S.bat - dt * (S.otm ? ERS.drainOT : ERS.drain)); }
      else if (brk && vf > 8) S.bat = Math.min(1, S.bat + dt * ERS.harvestBrk);
      else if (!thr && vf > 18) S.bat = Math.min(1, S.bat + dt * ERS.harvestLift);
    } else S.deploy = 0;
    if (RACE && thr && !air && !FLD) a += 2.6 * RACE.draft;   // slipstream: the tow behind a rival
    if (S.onGrass) a -= Math.sign(vf) * (6 + Math.abs(vf) * 0.25);
    if (S.gravel) a -= Math.sign(vf) * (9 + Math.abs(vf) * 0.45);   // gravel trap: it bogs the car down hard
    if (PITOUT && PITOUT.over && !FLD) a -= Math.sign(vf) * clamp((S.speed - PIT.LIM) * 0.9, 0, 1) * 22;   // pit lane: 80 km/h
    if (RACE && RACE.vsc > 0 && !FLD && !S.inPit && S.speed > 37.5) a -= Math.sign(vf) * clamp((S.speed - 37.5) * 0.6, 0, 1) * 18;   // Virtual Safety Car: ~135 km/h delta
    if (!FLD && !air) a -= 12.5 * Math.sin(S.slope);                 // gravity along the road: climbs bleed speed, descents add it
    if (S.dirt && !air) a -= Math.sign(vf) * (1.0 + Math.abs(vf) * 0.02);   // hard-packed field: a little drag, nothing like the run-off grass
    const isWet = !!(WEATHER && WEATHER.wet);
    if (brkA > 0.02 && !air) { if (vf > 0.8) a -= TU.brake * brkA * (isWet ? 0.9 : 1) * (1 + 0.14 * Math.pow(clamp(vf / VMAX), 2)); else if (held) { a = 0; vf = 0; } else if (vf > -16) a -= 10; }   // aero downforce assists high-speed braking; held = brakes locked
    if (hb && !air) a -= Math.sign(vf) * 6;
    if (Math.abs(vf) > 0.15) a -= Math.sign(vf) * (0.0017 * vf * vf + 0.35); else if (!thr && !brk) vf *= Math.exp(-6.5 * dt);
    vf += a * dt;
    if (brk && f0 > 0.8 && vf < 0.2) vf = 0;
    S.ax = damp(S.ax, (vf - f0) / Math.max(dt, 1e-4), 10, dt);

    // lateral grip (with speed-linked aero downforce + thermal tyre window)
    let k = TU.grip; if (hb) k = 0.9; else if (thr && vf < 30) k = lerp(TU.grip, TU.gripTh, clamp(Math.abs(S.steer) * 1.2)); if (brk && vf > 25) k *= 0.75;
    k *= 1 + 0.24 * Math.pow(clamp(vf / VMAX), 2) * (1 - 0.1 * (RACE ? RACE.draft : 0));
    if (!FLD) k *= (0.84 + 0.16 * S.tyres) * (CMP[S.cmp] || CMP.M).grip * tyreTempGrip();   // worn or cold/overheated tyres slide earlier
    if (dirtyAir) k *= 1 - 0.09 * dirtyAir * clamp(vf / 40);   // following closely through a corner: understeer and a looser rear
    if (isWet) k *= 0.85;   // wet asphalt reduces peak lateral grip (rewards smoother inputs)
    if (S.onGrass) k *= 0.6;
    if (S.gravel) k *= 0.6;
    if (S.dirt) k *= 0.8;
    if (BANKINFO.max > 0 && !FLD && !S.onGrass) k *= 1 + 2.4 * TR[qc.i].bf;   // the banking holds the car: it only has to steer
    if (air) k = 0.2;
    vl *= Math.exp(-k * dt);
    let slip = clamp((Math.abs(vl) - 2.2) / 5);
    if (thr && vf < 14 && vf > -2) slip = Math.max(slip, 0.55 * (1 - Math.max(0, vf) / 14));
    if (brk && f0 > 28) slip = Math.max(slip, 0.3 + 0.3 * clamp((f0 - 28) / 40));
    if (hb && Math.abs(vf) > 8) slip = Math.max(slip, 0.9);
    S.slip = damp(S.slip, slip, slip > S.slip ? 18 : 6, dt);
    S.wheelSpin = (thr && vf < 14) ? 30 * (1 - Math.max(0, vf) / 14) : 0;
    // carbon brake disc temperature (glows cherry-orange under heavy braking, cools with airflow)
    const heatIn = brkA > 0.15 && vf > 12 && !held && !air ? brkA * clamp(vf / 36) : 0;
    S.brakeHeat = clamp(S.brakeHeat + (heatIn * 2.1 - (0.3 + S.speed * 0.013) * S.brakeHeat) * dt, 0, 1);

    S.vx = fwx * vf + rtx * vl; S.vz = fwz * vf + rtz * vl;
    const px0 = S.x, pz0 = S.z;
    S.x += S.vx * dt; S.z += S.vz * dt; S.vf = vf; S.vl = vl; S.speed = Math.hypot(S.vx, S.vz);
    if (FLD) {
      // vertical motion: stick to the ground height (ramps, whoops, hill); leave it at a lip or crest and fly until we land
      const sm = field.sample(S.x, S.z), gh = sm.h; S.gh = gh;
      if (S.air) {
        S.vy -= 14 * dt; S.y += S.vy * dt; S.airT += dt;
        if (S.y <= gh) {
          const hit = -S.vy; S.y = gh; S.air = false; S.vy = 0;
          if (S.airT > 0.45) { const dist = Math.hypot(S.x - S.airX, S.z - S.airZ); toast('AIR ' + dist.toFixed(0) + ' M  ' + S.airT.toFixed(1) + ' S'); if (dist > S.bestJump) { S.bestJump = dist; $('best').textContent = dist.toFixed(0) + ' M'; } }
          if (hit > 3) { if (hit > 8) AUD.crash(hit * 0.9); else AUD.knock(hit * 4); S.shake = Math.min(1, S.shake + hit / 16); S.vx *= 0.995; S.vz *= 0.995; for (let n = 0; n < 14; n++) smoke.emit(S.x + rnd(-1.2, 1.2), gh + 0.15, S.z + rnd(-1.2, 1.2), rnd(-3, 3), rnd(0.5, 2), rnd(-3, 3), rnd(0.8, 1.6), rnd(0.5, 0.9), rnd(2, 4), 0.4, 0.5, 0.52, 0.3, -0.2, 0.8); }
        }
      } else if (gh < S.y - 0.06) { S.air = true; S.vy = Math.max(S.gvy, 0); S.airT = 0; S.airX = S.x; S.airZ = S.z; }
      else { S.gvy = (gh - S.y) / dt; S.y = gh; }
      { const n = field.collect(S.x, S.y + 0.6, S.z); if (n) { S.coins += n; $('coins').textContent = S.coins; AUD.coin(); } }
      if (sm.pad && !S.air) { if (S.boostT < 0.3) { toast('BOOST'); AUD.boost(); S.shake = Math.min(1, S.shake + 0.25); } S.boostT = 1.4; }
      const ti = field.trapCross(px0, pz0, S.x, S.z); if (ti >= 0) { const kmh = Math.round(S.speed * 3.6); field.setSign(String(kmh)); $('lapT').textContent = kmh; toast(field.TRAPS[ti].name + '  ' + kmh + ' KM/H'); AUD.beep(1320, 0.2); }
    }

    if (!FLD) {
      // tyre temperature: warms with cornering load, braking, and slip; cools toward ambient (~58 C) on straights
      const latLoad = Math.abs(S.yaw * S.speed) * 0.085, slipHeat = S.slip * clamp(S.speed / 28) * 16, brkHeat = brkA * clamp(S.speed / 30) * 5;
      const targetTemp = clamp(62 + S.speed * 0.44 + latLoad * 18 + slipHeat * 1.4 + brkHeat, 56, 126);
      S.tyreTemp = clamp(S.tyreTemp + (targetTemp - S.tyreTemp) * (targetTemp > S.tyreTemp ? 0.11 : 0.045) * dt, 55, 126);
      const hotWear = S.tyreTemp > 108 ? 1 + (S.tyreTemp - 108) * 0.045 : 1;
      S.tyres = Math.max(0, S.tyres - dt * hotWear * (RACE && RACE.racing ? 0.45 : 1) * (CMP[S.cmp] || CMP.M).wear * (0.0011 + 0.012 * S.slip * clamp(S.speed / 45) + (S.onGrass ? 0.002 : 0) + (S.onKerb ? 0.0015 : 0)));
      const wasInPit = S.inPit;
      if (PITSTOP) PITOUT = PITSTOP.update(dt, S, qc, keys.up);
      if (S.inPit && !wasInPit) {
        if (!S.pitPicked && S.nextCmp === S.cmp && S.used.length < 2 && RACE && RACE.twoCompounds) S.nextCmp = nextCmpFor(S.cmp);
      } else if (!S.inPit && wasInPit) S.pitPicked = false;
    }
    if (!FLD) {
      // circuit elevation: the car follows ground(). Where the road falls away faster than gravity + downforce can pull the car after it (a sharp crest at speed) it leaves the
      // surface and flies until it lands; slopes add / take away speed (see the gravity term above) and compressions load the suspension.
      const gh = surfH(S.x, S.z, qc.i);
      const gv = (gh - S.ghp) / dt; S.gh = gh;
      if (S.air) {
        S.vy -= 14 * dt; S.y += S.vy * dt; S.airT += dt;
        if (S.y <= gh) {
          const hit = Math.max(0, -S.vy + gv); S.y = gh; S.air = false; S.vy = 0; S.gvy = gv;
          if (S.airT > 0.3) toast('AIR ' + Math.hypot(S.x - S.airX, S.z - S.airZ).toFixed(0) + ' M');
          if (hit > 3) { if (hit > 8) AUD.crash(hit * 0.9); else AUD.knock(hit * 4); S.shake = Math.min(1, S.shake + hit / 16); for (let n = 0; n < 10; n++) smoke.emit(S.x + rnd(-1.2, 1.2), gh + 0.15, S.z + rnd(-1.2, 1.2), rnd(-3, 3), rnd(0.5, 2), rnd(-3, 3), rnd(0.8, 1.6), rnd(0.5, 0.9), rnd(2, 4), 0.35, 0.5, 0.52, 0.3, -0.2, 0.8); }
        }
      } else {
        const ag = (gv - S.gvy) / dt, lim = 14 + 0.0042 * S.speed * S.speed;   // ground vertical acceleration under the car; below -lim the road drops away
        S.ag = ag; S.gLoad = damp(S.gLoad, clamp(ag / 45, -1, 1), 9, dt);
        if (ag < -lim && S.speed > 28) { S.air = true; S.vy = S.gvy; S.airT = 0; S.airX = S.x; S.airZ = S.z; S.y += S.vy * dt; }
        else { S.gvy = gv; S.y = gh; }
      }
      S.ghp = gh;
    }

    // 3. track edges: the four car corners against the panel walls (12 m either side of the centre line)
    let scrape = 0;
    if (FLD) {
      const dx = S.x - FIELD_C.x, dz = S.z - FIELD_C.z, dr = Math.hypot(dx, dz), lim = field.R - 1.5;
      if (dr > lim) {
        const nx = -dx / dr, nz = -dz / dr, pen = dr - lim; S.x += nx * pen; S.z += nz * pen; const vn = S.vx * nx + S.vz * nz;
        if (vn < 0) { const impact = -vn; S.vx -= 1.25 * vn * nx; S.vz -= 1.25 * vn * nz; if (impact > 2.5) { sparkBurst(S.x - nx * 1.5, S.z - nz * 1.5, nx, nz, impact, Math.round(6 + impact)); AUD.crash(impact * 0.7); S.shake = Math.min(1, S.shake + impact / 26); } }
      }
    }
    for (let n = 0; n < 4 && !FLD; n++) {
      const c = cornerPts[n]; let px = S.x + fwx * c[0] + rtx * c[1], pz = S.z + fwz * c[0] + rtz * c[1];
      const q = trackQuery(px, pz, cornerHint[n], 24); cornerHint[n] = q.i;
      const ad = Math.abs(q.d), bw0 = barAt(q.i, q.d), tk = TR[q.i].k, bw = bw0 - (!(q.d > 0 && q.i >= PIT.E0 - 3 && q.i <= PIT.X1 + 3) && (bw0 - BARRIER > 2.5 || (Math.sign(tk) === -Math.sign(q.d) && Math.abs(tk) > 0.0095)) ? 0.42 : 0);   // cars meet the face of the tyre barrier, not the panel wall behind it
      const t = TR[q.i]; let nx = 0, nz = 0, pen = 0;
      if (ad > bw) { const sg = q.d > 0 ? -1 : 1; nx = t.rx * sg; nz = t.rz * sg; pen = ad - bw; }
      else if (q.i >= PIT.E1 && q.i <= PIT.X0 && q.d > PIT.WALL0 && q.d < PIT.WALL1) { const toTrack = q.d - PIT.WALL0 < PIT.WALL1 - q.d; nx = t.rx * (toTrack ? -1 : 1); nz = t.rz * (toTrack ? -1 : 1); pen = toTrack ? q.d - PIT.WALL0 : PIT.WALL1 - q.d; }   // the pit wall between track and lane
      if (pen <= 0) continue;
      S.x += nx * pen; S.z += nz * pen; px += nx * pen; pz += nz * pen;
      const vn = S.vx * nx + S.vz * nz;
      if (vn < 0) {
        const impact = -vn, jx = 1.25 * impact * nx, jz = 1.25 * impact * nz;
        S.vx -= 1.25 * vn * nx; S.vz -= 1.25 * vn * nz;
        const tx = -nz, tz = nx, vt = S.vx * tx + S.vz * tz; S.vx -= tx * vt * 0.08; S.vz -= tz * vt * 0.08;
        const rx = px - S.x, rz = pz - S.z; S.h += clamp(0.0035 * (rz * jx - rx * jz), -0.45, 0.45); S.yaw *= 0.5;
        if (impact > 2.5) { sparkBurst(px, pz, nx, nz, impact, Math.round(8 + impact * 1.6)); AUD.crash(impact); S.shake = Math.min(1, S.shake + impact / 22); flashA = Math.max(flashA, clamp(impact / 60, 0, 0.5)); }
      }
      const tx = -nz, tz = nx, vt = Math.abs(S.vx * tx + S.vz * tz);
      if (vt > 4) { scrape = Math.max(scrape, clamp(vt / 40)); sparkAcc += dt * vt * 2.2; if (sparkAcc > 1) { const m = Math.floor(sparkAcc); sparkAcc -= m; sparkBurst(px, pz, nx, nz, vt * 0.6, m); } }
    }
    S.scrape = damp(S.scrape, scrape, 20, dt);

    // 4. cones
    for (const c of cones) {
      if (c.world !== world || c.hidden) continue; const K = c.K, fy = c.world === 'circuit' ? c.hy : 0;   // the circuit's cones rest on the road height where they stand
      if (c.state === 'up' || c.state === 'down') {
        const dx = c.x - S.x, dz = c.z - S.z, lx = dx * fwx + dz * fwz, lz = dx * rtx + dz * rtz;
        if (Math.abs(lx) < K.rx && Math.abs(lz) < K.rz && S.speed > 1.2 && S.y < 1.5 + c.hy) {
          if (c.state === 'up') { S.cones++; $('cones').textContent = S.cones; if (S.cones === coneTotal()) { toast(world === 'field' ? 'FIELD CLEARED' : 'ALL CONES DOWN'); AUD.beep(880, 0.25); setTimeout(() => AUD.beep(1320, 0.3), 160); } }
          c.state = 'fly'; c.t = 0; const sp = Math.max(S.speed, 4);
          c.vx = S.vx * 1.05 + rtx * lz * 2.2 + rnd(-1.5, 1.5); c.vz = S.vz * 1.05 + rtz * lz * 2.2 + rnd(-1.5, 1.5); c.vy = rnd(K.vy[0], K.vy[1] + sp * 0.16);
          c.av.set(rnd(-14, 14), rnd(-6, 6), rnd(-14, 14));
          if (K.kind === 'cone') c.lieQ.setFromEuler(new T.Euler(0, rnd(0, PI * 2), (Math.random() < 0.5 ? 1 : -1) * (PI / 2 + rnd(-0.12, 0.12)), 'YXZ')); else c.lieQ.setFromEuler(new T.Euler(rnd(-0.25, 0.25), rnd(0, PI * 2), rnd(-0.25, 0.25), 'YXZ'));
          vf *= K.drag; S.vx *= 1 - (1 - K.drag) * 0.6; S.vz *= 1 - (1 - K.drag) * 0.6; AUD.knock(sp); S.shake = Math.min(1, S.shake + sp / 160);
        }
      } else {
        c.t += dt;
        if (c.state === 'fly') {
          c.vy -= 9.8 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
          const q = new T.Quaternion().setFromEuler(new T.Euler(c.av.x * dt, c.av.y * dt, c.av.z * dt)); c.mesh.quaternion.premultiply(q);
          if (c.y <= fy) { c.y = fy; c.vy = -c.vy * 0.35; c.vx *= 0.75; c.vz *= 0.75; c.av.multiplyScalar(0.55); if (Math.abs(c.vy) < 1.3) { c.vy = 0; c.state = 'slide'; c.t = 0; } else if (c.vy > 1.8) AUD.knock(c.vy * 4); }
        } else if (c.state === 'slide') {
          const f = Math.exp(-2.4 * dt); c.vx *= f; c.vz *= f; c.x += c.vx * dt; c.z += c.vz * dt;
          c.mesh.quaternion.slerp(c.lieQ, 1 - Math.exp(-9 * dt)); c.y = lerp(c.y, K.rest + fy, 1 - Math.exp(-9 * dt));
          if (c.t > 0.7 && Math.hypot(c.vx, c.vz) < 0.2) c.state = 'down';
        }
        c.mesh.position.set(c.x, c.y, c.z);
      }
    }

    // 5. gearbox / rpm. A shift takes time: slow and heavy in the low gears (or at low revs), snappy up high. The drive is cut while it
    // happens (see the torque above), the revs sag, then the car lunges on re-engagement; downshifts blip the throttle.
    const spd = Math.max(0, S.vf);
    if (S.shiftT > 0) S.shiftT -= dt;
    S.kick = Math.max(0, S.kick - dt * 3.2);
    let rpmT = 4200 + 10300 * clamp(spd / GEAR_TOP[S.gear], 0, 1.05);
    if (spd < 12) rpmT = Math.max(rpmT, 4200 + Math.max(thr, thrE) * 6500 * (1 - spd / 12));
    if (!thr && !thrE && spd < 3) rpmT = 3800;
    if (S.shiftT > 0) rpmT += S.shiftUp ? -2200 : 1500;
    S.rpm = damp(S.rpm, rpmT, S.shiftT > 0 ? 9 : 16, dt);
    const startShift = (up) => {
      const hi = clamp((S.rpm - 8000) / 6000);                          // 0 = low revs, 1 = screaming
      S.shiftUp = up; S.shiftDur = up ? (0.34 - S.gear * 0.03) * (1.5 - 0.5 * hi) : 0.26 * (1.3 - 0.3 * hi); S.shiftT = S.shiftDur;
      S.kickAmt = up ? 0.12 + 0.32 * hi : 0.06; if (up) S.kick = 1;     // up-shift kick: 12% at low revs up to 44% at the limit
      if (up) S.shake = Math.min(1, S.shake + 0.1 + 0.25 * hi);
      if (up && hi > 0.32) S.flame = Math.max(S.flame || 0, 0.55 + 0.45 * hi);
      else if (!up && S.rpm > 6200) S.flame = Math.max(S.flame || 0, 0.48);
      AUD.shift(up, S.rpm, hi); gearPulse();
    };
    if (S.rpm > 13900 && S.gear < 7 && S.shiftT <= 0 && thr) { startShift(true); S.gear++; }
    else if (S.rpm < 6500 && S.gear > 1 && S.shiftT <= 0 && spd < GEAR_TOP[S.gear - 1] * 0.96) { startShift(false); S.gear--; if (!thr) AUD.pop(); }
    if (S.lastThr > 0.5 && !thr && S.rpm > 10500 && performance.now() - lastPopT > 350) { lastPopT = performance.now(); S.flame = Math.max(S.flame || 0, 0.72); AUD.pop(); if (AUD.wastegate && S.rpm > 11800) AUD.wastegate(); if (Math.random() < 0.6) setTimeout(() => { if (!paused && !AUD.muted) { S.flame = Math.max(S.flame || 0, 0.45); AUD.pop(0.7); } }, 90); }
    S.flame = Math.max(0, (S.flame || 0) - dt * 7.5);
    S.lastThr = thr;
    if (spd * 3.6 > S.top) { S.top = spd * 3.6; }

    // 6. brake lights (fast rise under braking, smooth fall; proportional to deceleration G)
    const brkTarget = (brk && S.vf > 1) ? clamp(0.35 + (-S.ax / 14) * 0.65, 0.35, 1) : (S.vf < -0.5 && brk) ? 0.8 : 0;
    S.brakeLight = damp(S.brakeLight, brkTarget, brkTarget > S.brakeLight ? 24 : 9, dt);

    // 7. visuals on the car
    car.root.position.set(S.x, S.y + (PITOUT ? PITOUT.lift : 0), S.z); car.root.rotation.y = S.h;
    let slopeAng = 0;
    if (FLD) { if (S.air) slopeAng = Math.atan2(S.vy, Math.max(S.vf, 6)) * 0.9; else { const hf = field.sample(S.x + fwx * 1.8, S.z + fwz * 1.8).h, hr = field.sample(S.x - fwx * 1.8, S.z - fwz * 1.8).h; slopeAng = Math.atan2(hf - hr, 3.6); } }
    else { const hf = surfH(S.x + fwx * 1.8, S.z + fwz * 1.8, qc.i), hr = surfH(S.x - fwx * 1.8, S.z - fwz * 1.8, qc.i); S.slope = Math.atan2(hf - hr, 3.6); slopeAng = S.air ? Math.atan2(S.vy, Math.max(S.vf, 6)) * 0.9 : S.slope; }
    car.blob.position.y = 0.02 + (S.gh - S.y); car.blob.material.opacity = clamp(1 - (S.y - S.gh) / 7);
    S.pitch = damp(S.pitch, clamp(S.ax * 0.0022 + S.kick * S.kickAmt * 0.05, -0.07, 0.06) + slopeAng, 8, dt);
    let rollG = 0; if (BANKINFO.max > 0 && !FLD && !S.air) { rollG = Math.atan2(ground(S.x - rtx * 1.1, S.z - rtz * 1.1) - ground(S.x + rtx * 1.1, S.z + rtz * 1.1), 2.2); }   // the car leans with the banked road
    S.roll = damp(S.roll, clamp(-S.yaw * S.vf * 0.0022 - S.vl * 0.004, -0.07, 0.07) + rollG, 8, dt);
    car.body.rotation.z = S.pitch; car.body.rotation.x = S.roll;
    car.body.position.y = Math.sin(performance.now() * 0.05) * 0.003 * clamp(S.speed / 60) - (FLD ? 0 : S.gLoad * 0.05);   // compressions squat the car on its springs, crests unload it
    const steerVis = -S.ang * 1.25;
    car.wheels.forEach((w) => { w.spin.rotation.z -= ((S.vf / w.r) + (w.front ? 0 : S.wheelSpin)) * dt; if (w.front) w.pivot.rotation.y = steerVis; });
    S.drs = damp(S.drs || 0, (S.deploy || S.boostT > 0.1) && !brk ? 1 : 0, 14, dt);
    if (car.setDrs) car.setDrs(S.drs);
    if (car.setExhaustFlame) car.setExhaustFlame(S.flame || 0);
    if (car.setBrakeHalo) car.setBrakeHalo(camMode === 1 ? 0 : S.brakeLight);
    updateRearLights(dt);

    // 8. smoke + banked skid marks + titanium skid-block sparks
    const wheels = [[-1.85, 0.8, 1], [-1.85, -0.8, 1], [1.55, 0.83, 0], [1.55, -0.83, 0]];
    const frontSlip = (brk && f0 > 28) ? S.slip * 0.7 : 0, rearSlip = S.slip;
    smokeAcc += (rearSlip * 150 + frontSlip * 60) * dt * clamp(0.35 + S.speed / 40, 0, 1.2);
    wheels.forEach((w, i) => {
      const wx = S.x + fwx * w[0] + rtx * w[1], wz = S.z + fwz * w[0] + rtz * w[1], inten = w[2] ? rearSlip : frontSlip;
      const wy = FLD ? S.gh : (BANKINFO.max > 0 ? surfH(wx, wz, qc.i) : S.gh);
      skid(i, wx, wz, S.onGrass || S.air || (FLD && !field.sample(wx, wz).asphalt) ? 0 : inten * clamp(0.5 + S.speed / 30, 0, 1), wy); // rubber only goes down on asphalt
    });
    let guard = 0;
    while (smokeAcc >= 1 && guard++ < 12) {
      smokeAcc -= 1; const w = wheels[Math.random() < 0.75 ? Math.floor(rnd(0, 2)) : Math.floor(rnd(2, 4))];
      const wx = S.x + fwx * w[0] + rtx * w[1] + rnd(-0.2, 0.2), wz = S.z + fwz * w[0] + rtz * w[1] + rnd(-0.2, 0.2);
      smoke.emit(wx, S.gh + 0.12, wz, S.vx * 0.15 + rnd(-0.7, 0.7), rnd(0.5, 1.5), S.vz * 0.15 + rnd(-0.7, 0.7), rnd(1.3, 2.4), rnd(0.8, 1.2), rnd(2.8, 4.4), 0.5, 0.92, 0.92, 0.9, -0.2, 0.7);
    }

    // 8b. grass / gravel dust kicked up by the rear wheels
    if ((S.onGrass || S.dirt) && !S.air && S.speed > 6) {
      dustAcc += S.speed * dt * (S.gravel ? 1.8 : 0.9); let g2 = 0;
      while (dustAcc >= 1 && g2++ < 8) { dustAcc -= 1; const w = wheels[Math.floor(rnd(0, 2))]; smoke.emit(S.x + fwx * w[0] + rtx * w[1], S.gh + 0.15, S.z + fwz * w[0] + rtz * w[1], S.vx * 0.1 + rnd(-1.2, 1.2), rnd(0.8, 2.2), S.vz * 0.1 + rnd(-1.2, 1.2), rnd(0.8, 1.5), rnd(0.4, 0.7), rnd(1.6, 2.8) * (S.gravel ? 1.35 : 1), S.gravel ? 0.52 : 0.4, S.gravel ? 0.68 : DUST[0], S.gravel ? 0.6 : DUST[1], S.gravel ? 0.44 : DUST[2], -0.2, 0.8); }
    }
    // 8c. underfloor titanium skid-block sparks over compressions, high-speed kerbs & high-G corners
    plankSparkT = Math.max(0, plankSparkT - dt);
    const latG = Math.abs(S.yaw * S.vf);
    const bottoming = !FLD && !S.air && !S.onGrass && S.speed > 38 && (S.gLoad > 0.28 || (S.onKerb && S.speed > 42) || (S.speed > 46 && latG > 14.5));
    if (bottoming && Math.random() < (S.gLoad > 0.28 ? 0.85 : 0.48)) {
      const sx = S.x - fwx * 1.4 + rtx * rnd(-0.45, 0.45), sz = S.z - fwz * 1.4 + rtz * rnd(-0.45, 0.45);
      for (let k = 0; k < 2; k++) sparks.emit(sx, S.y + 0.08, sz, -fwx * rnd(4, 12) + S.vx * 0.35 + rnd(-1.5, 1.5), rnd(0.6, 2.4), -fwz * rnd(4, 12) + S.vz * 0.35 + rnd(-1.5, 1.5), rnd(0.18, 0.45), 0.11, 0.04, 1.0, 6.2, rnd(3.2, 4.8), rnd(0.9, 2.0), 8, 0.45);
      if (plankSparkT <= 0 && AUD.plankSpark) { plankSparkT = 0.22; AUD.plankSpark(); }
    }
    if ((S.flame || 0) > 0.25 && Math.random() < 0.75) {
      const ex = S.x - fwx * 2.5, ez = S.z - fwz * 2.5;
      sparks.emit(ex, S.y + 0.46, ez, -fwx * rnd(9, 18) + rnd(-0.5, 0.5), rnd(-0.2, 0.7), -fwz * rnd(9, 18) + rnd(-0.5, 0.5), rnd(0.08, 0.16), 0.22, 0.06, 0.95, 5.5, rnd(1.8, 3.0), 0.25, 0, 0.4);
    }
    if ((S.boostT > 0.1 || S.deploy) && Math.random() < (S.boostT > 0.1 ? 0.9 : 0.42)) {
      const bx = S.x - fwx * 2.55, bz = S.z - fwz * 2.55;
      const ot = S.otm && S.deploy;
      sparks.emit(bx, S.y + 0.48, bz, -fwx * rnd(8, 16) + rnd(-0.8, 0.8), rnd(-0.3, 1.2), -fwz * rnd(8, 16) + rnd(-0.8, 0.8), rnd(0.12, 0.28), 0.16, 0.05, 0.9, ot ? 5.2 : S.deploy ? 2.2 : rnd(4.5, 7), ot ? 1.8 : S.deploy ? 4.4 : rnd(1.6, 3.2), ot ? 6.5 : S.deploy ? 6.8 : rnd(0.2, 0.7), 0, 0.5);
    }
    // 9. wall-contact / audio feed
    const harvesting = !FLD && !S.deploy && ((brk && vf > 8) || (!thr && vf > 18)) && S.bat < 0.99;
    AUD.update({ rpm: S.rpm, thr: Math.max(thr, thrE), sp: clamp(S.speed / VMAX), slip: S.slip * clamp(0.3 + S.speed / 25), shiftT: S.shiftT, scrape: S.scrape, grass: S.onGrass || S.dirt, gravel: S.gravel, gear: S.gear, deploy: S.deploy, otm: S.otm, harvest: harvesting, draft: RACE ? RACE.draft : 0, cam: camMode, menu: false, spd: S.speed, kerb: S.onKerb ? 1 : 0, crowd: crowdLevel(), wet: isWet });
  }

  // ------------------------------------------------------------------ camera
  const tmpV = new T.Vector3(), tmpL = new T.Vector3(), pitLook = new T.Vector3();
  // garage / showroom camera: orbit the (paused) car, offset so it sits right of the panel; fixed views glide to their angle
  const G_VIEWS = { front: [0.55, 1.4, 7.2, 1.1], side: [PI / 2, 1.15, 9.4, 0], rear: [PI - 0.5, 1.5, 7.0, -1.3], top: [0, 9.5, 0, 0], wheel: [PI / 2 + 0.3, 0.55, 2.7, 1.55, -0.83] };
  let gSaved = null, garageOpen = false, gView = 'auto', gAng = 0.9, gR = 7.2, gH = 1.9;
  function garageCamera(dt) {
    const v = G_VIEWS[gView];
    if (gView === 'auto') { gAng += dt * 0.22; gR = damp(gR, 7.0, 3, dt); gH = damp(gH, 1.9, 3, dt); }
    else if (v) { gAng += angDiff(gAng, v[0]) * (1 - Math.exp(-4 * dt)); gR = damp(gR, v[2] || 0.001, 4, dt); gH = damp(gH, v[1], 4, dt); }
    const a = S.h + gAng, lo = v ? v[3] : 0, la = v && v[4] ? v[4] : 0, lx = S.x + Math.cos(S.h) * lo + Math.sin(S.h) * la, lz = S.z - Math.sin(S.h) * lo + Math.cos(S.h) * la;
    camera.up.set(0, 1, 0);
    if (gView === 'top') { camera.up.set(Math.cos(S.h), 0, -Math.sin(S.h)); camera.position.set(S.x, S.y + gH, S.z); camera.lookAt(S.x, S.y, S.z); }
    else { camera.position.set(S.x + Math.cos(a) * gR, S.y + gH, S.z - Math.sin(a) * gR); camera.lookAt(lx, S.y + 0.5, lz); }
    camera.fov = gView === 'top' ? 34 : 36; const W = window.innerWidth, Hh = window.innerHeight;
    camera.setViewOffset(W, Hh, -W * (W > 900 ? 0.14 : 0), 0, W, Hh); camera.updateProjectionMatrix();
  }
  function setGarage(open) {
    if (open === garageOpen) return; garageOpen = open; document.body.classList.toggle('garage', open);
    keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = 0;
    if (open) {
      // the showroom stands the car on the centre line (the walls would block the orbit camera); the real pose comes back on close
      gSaved = { x: S.x, z: S.z, h: S.h, y: S.y, gh: S.gh, ghp: S.ghp, air: S.air, vy: S.vy }; if (world === 'circuit') { const t = TR[trackQuery(S.x, S.z, S.hint, 60, S.y).i]; S.x = t.x; S.z = t.z; S.h = Math.atan2(-t.tz, t.tx); S.y = S.cy = S.gh = S.ghp = t.h; S.air = false; }
      if (car && car.setCompound) car.setCompound(null);
      gView = 'auto'; gAng = 2.6;
    } else { if (gSaved) { S.x = gSaved.x; S.z = gSaved.z; S.h = gSaved.h; if (world === 'circuit') { S.y = S.cy = gSaved.y; S.gh = gSaved.gh; S.ghp = gSaved.ghp; S.air = gSaved.air; S.vy = gSaved.vy; } gSaved = null; } syncCompound(); camera.clearViewOffset(); camera.up.set(0, 1, 0); camera.updateProjectionMatrix(); }
  }
  function updateCamera(dt, t) {
    if (garageOpen) { garageCamera(dt); return; }
    if (mode === 'menu') {
      menuT += dt; const a = menuT * 0.22 + 0.7, r = 7.2;
      camera.position.set(S.x + Math.cos(a) * r, S.y + 1.9 + Math.sin(menuT * 0.3) * 0.25, S.z + Math.sin(a) * r); camera.lookAt(S.x, S.y + 0.55, S.z); camera.fov = 38; camera.updateProjectionMatrix(); return;
    }
    if (PITOUT && PITOUT.active && world === 'circuit') {   // pit stop: low three-quarter view from the pit-wall side
      const c = PITSTOP.cam(), k = 1 - Math.exp(-4.5 * dt); tmpV.set(c.pos.x, c.pos.y, c.pos.z); camera.position.lerp(tmpV, k); pitLook.lerp(tmpL.set(c.look.x, c.look.y, c.look.z), k); camera.lookAt(pitLook); camera.fov = damp(camera.fov, c.fov, 5, dt); camera.updateProjectionMatrix(); return;
    } else if (PITOUT) pitLook.set(S.x, S.y + 0.7, S.z);
    const FLDC = world === 'field'; if (!FLDC) S.cy = damp(S.cy, S.y, 8, dt); const cyA = FLDC ? S.y * 0.7 : S.cy - S.gLoad * 0.18, cyB = FLDC ? S.y * 0.85 : S.cy;   // the circuit's camera rides a smoothed copy of the car height; compressions dip it a touch
    const spf = clamp(S.speed / VMAX), travel = S.speed > 5 ? Math.atan2(-S.vz, S.vx) : S.h;
    const aim = S.h + angDiff(S.h, travel) * 0.2;
    camYaw += angDiff(camYaw, aim) * (1 - Math.exp(-(S.speed > 3 ? 2.2 : 1.0) * dt));   // lazier follow: the view no longer whips sideways
    const dir = tmpV.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
    let fov = 58 + 24 * Math.pow(spf, 1.4) + S.shake * 3 + S.kick * S.kickAmt * 5 + clamp(S.boostT / 0.8) * 9;   // the lunge after an up-shift punches the view out a little
    if (camMode === 0) {
      const aLat = clamp(S.yaw * S.vf, -32, 32);
      S.camRoll = damp(S.camRoll || 0, clamp(-aLat * 0.0025, -0.075, 0.075), 5.5, dt);
      const dist = 8.4 + spf * 2.6 + Math.abs(aLat) * 0.025, hgt = 2.5 - spf * 0.35;
      camera.position.set(S.x - dir.x * dist, hgt + cyA, S.z - dir.z * dist);
      tmpL.set(S.x + dir.x * 7, 1.0 + cyB, S.z + dir.z * 7);
      camera.up.set(Math.sin(S.camRoll) * dir.z, Math.cos(S.camRoll), -Math.sin(S.camRoll) * dir.x);
    } else if (camMode === 1) { // halo cam, rides with the body (pitch/roll included)
      camera.up.set(0, 1, 0);
      car.body.updateMatrixWorld(true); camera.position.copy(car.body.localToWorld(new T.Vector3(0.35, 1.22, 0)));
      tmpL.copy(car.body.localToWorld(new T.Vector3(14, 1.0, 0))); fov = 78 + 14 * spf;
    } else { // TV cam: higher, longer
      camera.up.set(0, 1, 0);
      camera.position.set(S.x - dir.x * 15, 6.5 + cyA, S.z - dir.z * 15); tmpL.set(S.x + dir.x * 5, 0.9 + cyB, S.z + dir.z * 5); fov = 46 + 10 * spf;
    }
    if (camMode !== 1 && !FLDC) { const gy = ground(camera.position.x, camera.position.z) + 0.7; if (camera.position.y < gy) camera.position.y = gy; }   // never dip into a hillside
    if (BRIDGE && camMode !== 1 && world === 'circuit' && S.y < BRIDGE.deckY - 3.2) {   // under the flyover: the camera stays below the deck
      const b = BRIDGE, dx = camera.position.x - b.x, dz = camera.position.z - b.z, al = dx * b.tx + dz * b.tz, la = dx * b.rx + dz * b.rz, lim = b.deckY - 1.5 - 0.45;
      if (Math.abs(al) < b.half + 1.5 && Math.abs(la) < HALF + 2 && camera.position.y > lim) camera.position.y = lim;
    }
    if (camMode !== 1 && world === 'circuit') { // keep the camera on the track side of the walls
      const q = trackQuery(camera.position.x, camera.position.z, S.hint, 40), lim = barAt(q.i, q.d) - 0.7, over = Math.abs(q.d) - lim;
      if (over > 0) { const t = TR[q.i], sg = q.d > 0 ? 1 : -1; camera.position.x -= t.rx * sg * over; camera.position.z -= t.rz * sg * over; }
    }
    const sh = S.shake * 0.35 + spf * 0.012; camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh; camera.position.z += (Math.random() - 0.5) * sh;
    camera.lookAt(tmpL); camera.fov = damp(camera.fov, fov, 6, dt); camera.updateProjectionMatrix();
    S.shake = Math.max(0, S.shake - dt * 2.2);
  }

  // ------------------------------------------------------------------ HUD (15-LED F1 shift bar, pedal telemetry, tyre thermal, live delta, track limits)
  const lightsEl = $('lights'); const lightEls = [];
  for (let i = 0; i < 15; i++) { const b = document.createElement('b'); b.className = i < 5 ? 'g' : i < 10 ? 'r' : 'b'; lightsEl.appendChild(b); lightEls.push(b); }
  let pulseT = 0; function gearPulse() { const g = $('gear'); g.classList.remove('pulse'); void g.offsetWidth; g.classList.add('pulse'); clearTimeout(pulseT); pulseT = setTimeout(() => g.classList.remove('pulse'), 300); }
  const spdEl = $('spd'), gearEl = $('gear'), topEl = $('top'), lapEl = $('lapT'), deltaEl = $('delta'), tlWarnEl = $('tlWarn'), tlWarnBar = $('tlWarnBar');
  const thrBarEl = $('thrBar'), brkBarEl = $('brkBar'), ersPctEl = $('ersPct'), tyreTempEl = $('tyreTemp');
  let lastLap = '', lastDelta = '', lastTemp = -1;
  let lastSpd = -1, lastGear = '', lastLit = -1, lastTyre = -1, lastCmp = '', lastBat = -1, lastTyreMsg = ''; const tyreEl = $('tyres'), tyreV = $('tyreV'), tyreI = $('tyreI'), tyreS = $('tyreS'), tyreC = $('tyreC'), ersEl = $('ers'), ersI = $('ersI');
  let lastTop = -1, deltaAt = 0;
  function hud() {
    const kmh = Math.round(Math.abs(S.vf) * 3.6); if (kmh !== lastSpd) { spdEl.textContent = kmh; lastSpd = kmh; }
    const g = S.vf < -0.5 ? 'R' : S.speed < 0.5 && !keys.up ? 'N' : String(S.gear); if (g !== lastGear) { gearEl.textContent = g; lastGear = g; }
    const lit = Math.floor(clamp((S.rpm - 9200) / 5000) * 15);
    lightsEl.classList.toggle('flash', S.rpm > 14100 && Math.floor(performance.now() / 80) % 2 === 0);
    if (lit !== lastLit) { lightEls.forEach((b, i) => b.classList.toggle('on', i < lit)); lastLit = lit; }
    if (thrBarEl) thrBarEl.style.transform = 'scaleY(' + clamp(S.thrOut).toFixed(3) + ')';
    if (brkBarEl) brkBarEl.style.transform = 'scaleY(' + clamp(S.brkOut).toFixed(3) + ')';
    { const v = Math.round(S.top); if (v !== lastTop) { lastTop = v; topEl.textContent = v; } }   // writing a text again, even the same one, makes the browser lay the panel out again
    if (world === 'circuit') {
      const tv = Math.round(S.tyres * 100);
      if (tv !== lastTyre) { lastTyre = tv; tyreV.textContent = tv; tyreI.style.transform = 'scaleX(' + (S.tyres).toFixed(3) + ')'; tyreEl.classList.toggle('warn', tv < 55 && tv >= 30); tyreEl.classList.toggle('bad', tv < 30); }
      const tp = Math.round(S.tyreTemp || 90);
      if (tyreTempEl && tp !== lastTemp) { lastTemp = tp; tyreTempEl.textContent = tp + '°C'; tyreTempEl.className = tp < 78 ? 'cold' : tp > 108 ? 'hot' : 'opt'; }
      if (S.cmp !== lastCmp) { lastCmp = S.cmp; tyreC.textContent = S.cmp; tyreC.style.borderColor = CMP[S.cmp].col; }
      const rule = RACE && RACE.state !== 'off' && RACE.twoCompounds, need = rule && S.used.length < 2;
      const msg = (S.inPit ? 'NEXT SET ' + CMP[S.nextCmp].name + '  ·  1 SOFT  2 MED  3 HARD' : tv < 30 ? 'CRITICAL WEAR — BOX THIS LAP' : tv < 55 ? 'TYRES FADING — PIT RIGHT' : need ? '2-COMPOUND RULE · STOP REQUIRED' : rule ? '2-COMPOUND RULE · COMPLETE' : 'PIT LANE · RIGHT OF START STRAIGHT');
      if (msg !== lastTyreMsg) { lastTyreMsg = msg; tyreS.textContent = msg; tyreS.classList.toggle('need', !!need && !S.inPit && tv >= 55); }
      const bt = Math.round(S.bat * 100); if (bt !== lastBat) { lastBat = bt; ersI.style.transform = 'scaleX(' + S.bat.toFixed(3) + ')'; if (ersPctEl) ersPctEl.textContent = bt + '%'; }
      ersEl.classList.toggle('on', !!S.deploy); ersEl.classList.toggle('ot', !!S.otm); ersEl.classList.toggle('low', S.bat < 0.12);
      const lt = S.timing ? fmt(S.lapT) : '0:00.0'; if (lt !== lastLap) { lapEl.textContent = lt; lastLap = lt; }
      if (deltaEl && performance.now() - deltaAt > 90) { deltaAt = performance.now();
        const dTxt = S.delta != null && S.timing && S.lapT > 1.5 ? (S.delta >= 0 ? '+' : '') + S.delta.toFixed(3) : '';
        if (dTxt !== lastDelta) { lastDelta = dTxt; deltaEl.textContent = dTxt; deltaEl.className = !dTxt ? '' : S.delta <= 0 ? 'fast' : 'slow'; }
      }
      if (tlWarnEl) {
        const frac = clamp((S.offT || 0) / 0.8);
        const showTl = !S.inPit && S.pastLimit && S.vf > 12 && frac > 0.04;
        tlWarnEl.classList.toggle('show', showTl);
        if (showTl && tlWarnBar) tlWarnBar.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
      }
    } else if (tlWarnEl) tlWarnEl.classList.remove('show');
  }

  // speed lines + flash overlay
  function drawFx(dt) {
    flashA = Math.max(0, flashA - dt * 3.2); $('flash').style.opacity = flashA.toFixed(3);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
  }

  // ------------------------------------------------------------------ main loop
  // quality presets: a pixel budget (render resolution scales to fit it) + MSAA samples. Q cycles them.
  const QUALITY = { ULTRA: { px: 4.8e6, ao: 1, ss: 1.5, samples: 4, bloom: 1.0, shadow: 6144, shx: 50, fx: 1, ff: 105, fk: 1, sharp: 0.2 }, HIGH: { px: 2.6e6, ao: 1, samples: 4, bloom: 1.0, shadow: 4096, shx: 44, fx: 1, ff: 90, fk: 0.8, sharp: 0.2 }, MEDIUM: { px: 1.5e6, ao: 1, samples: 2, bloom: 0.85, shadow: 2048, shx: 36, fx: 0.6, ff: 70, fk: 0.5, sharp: 0.1 }, LOW: { px: 0.85e6, samples: 0, bloom: 0.7, shadow: 1024, shx: 28, fx: 0, ff: 50, fk: 0.3, sharp: 0 } };
  // phones / tablets: smaller render budget, shadow map and plant density than the desktop MEDIUM / LOW, and ULTRA / HIGH are never offered
  if (LITE) { Object.assign(QUALITY.MEDIUM, { px: 1.1e6, samples: 2, bloom: 0.8, shadow: 2048, shx: 34, fx: 0.5, ff: 52, fk: 0.4, sharp: 0.1 }); Object.assign(QUALITY.LOW, { px: 0.7e6, samples: 0, bloom: 0.6, shadow: 1024, shx: 26, fx: 0, ff: 38, fk: 0.25, sharp: 0 }); }
  const Q_ORDER = LITE >= 2 ? ['LOW'] : LITE ? ['MEDIUM', 'LOW'] : ['ULTRA', 'HIGH', 'MEDIUM', 'LOW'];
  const Q_ASK = (/[?&]q=(\w+)/.exec(location.search) || [])[1], Q_FIX = Q_ASK && Q_ORDER.includes(Q_ASK.toUpperCase()) ? Q_ASK.toUpperCase() : null;   // ?q=high: this preset and no other
  let qLevel = Q_FIX || (LITE ? Q_ORDER[0] : 'HIGH');   // the start-up measurement and then AUTOQ (below) move it to what this machine holds
  function resize() {
    const w = window.innerWidth, h = window.innerHeight, q = QUALITY[qLevel];
    const pr = clamp(Math.min(Math.max(window.devicePixelRatio || 1, q.ss || 1), 2, Math.sqrt(q.px / (w * h))), 0.5, 2);   // ULTRA supersamples (1.5x) even on a 1x screen
    const out = clamp(Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((LITE ? 1.6e6 : 5e6) / (w * h))), 0.5, 2);   // the canvas keeps the resolution of the screen; only the 3D scene behind it is drawn larger or smaller
    renderer.setPixelRatio(out); post.setScale(pr / out); post.setSamples(q.samples); post.setAO(q.ao);
    if (sun.shadow.mapSize.x !== q.shadow || SHX.v !== q.shx) {
      const hy = q.shx * 0.75; SHX.v = q.shx; sun.shadow.mapSize.set(q.shadow, Math.round((q.shadow * 0.75) / 8) * 8);
      Object.assign(sun.shadow.camera, { left: -q.shx, right: q.shx, top: hy, bottom: -hy }); sun.shadow.camera.updateProjectionMatrix();
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    FLORA.setQuality(q.ff, q.fk);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();

  }
  window.addEventListener('resize', resize);
  // sky follows the camera; the composite adds bloom, speed blur and the grade
  const _sp = new T.Vector3(), _sf = new T.Vector3(), FX = { shaft: 0.15, flare: 0.4, ca: 0.0022, grain: 0.016, grade: LOOK.grade, ao: 0.85 };   // post-FX strengths (tunable at runtime through FR.FX)
  function renderFrame(t) {
    sky.dome.position.copy(camera.position); sky.update(t); WATER_T.value = t % 1000; FLAG_T.value = t % 1000;
    { const blink = Math.sin(t * 14) > 0 ? 1 : 0.22;
      if (flagMode === 'yellow') flagPanelMat.color.setRGB(4.6 * blink, 3.4 * blink, 0.12);
      else if (flagMode === 'green') flagPanelMat.color.setRGB(0.25, 4.4, 0.95);
      else if (flagMode === 'blue') flagPanelMat.color.setRGB(0.25, 1.8 * blink, 5.2 * blink);
      else flagPanelMat.color.setRGB(0.08, 0.11, 0.09); }
    const spf = clamp(S.speed / VMAX), q = QUALITY[qLevel];
    _sp.copy(camera.position).addScaledVector(SUN_DIR, 1000).project(camera); camera.getWorldDirection(_sf);
    const boostBlur = S.deploy ? 0.055 : S.boostT > 0.1 ? 0.09 : 0;
    if (CULL) CULL.begin();
    post.render(scene, camera, { bloom: 0.44 * q.bloom, thr: 2.8, exposure: LOOK.exposure, blur: mode === 'drive' ? Math.max(0, spf - 0.5) * 0.2 + boostBlur : 0, lines: mode === 'drive' ? clamp((S.speed - 38) / 38) : 0, vig: LOOK.vig, time: t, sharp: q.sharp, ao: FX.ao,
      sun: { x: _sp.x * 0.5 + 0.5, y: _sp.y * 0.5 + 0.5, front: _sf.dot(SUN_DIR) > 0.05 }, shaft: FX.shaft * q.fx * (LOOK.flare == null ? 1 : LOOK.flare), flare: FX.flare * q.fx * (LOOK.flare == null ? 1 : LOOK.flare), ca: (FX.ca + (S.deploy ? 0.0014 : 0)) * (q.fx > 0 ? 1 : 0), grain: FX.grain * (q.fx > 0 ? 1 : 0), grade: FX.grade });
    if (CULL) CULL.end();
  }

  // Automatic quality. The time the graphics card needs is measured (timer query, where the browser has one). Too slow because of the card: one preset down. Too slow because of the
  // processor: the picture stays, a smaller one would not be any faster. Plenty of room for a while: one preset up. A preset that had to be left is not tried again, and one picked with Q stays.
  const AUTOQ = (() => {
    const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), st = { gpu: 0, hz: 60, ema: 1 / 60, picked: !!Q_FIX, slow: 0, idle: 0, ceil: 0 }; let sum = 0, cnt = 0, q = null, state = 0;   // 0 free, 1 measuring, 2 waiting for the result
    const need = (from, to) => { const px = (l) => { const w = innerWidth, h = innerHeight, k = QUALITY[l]; return Math.min(k.px, w * h * Math.pow(Math.min(2, Math.max(devicePixelRatio || 1, k.ss || 1)), 2)) * (1 + 0.12 * k.samples); }; return px(to) / px(from); };
    st.reset = () => { st.ema = 1 / 60; st.slow = st.idle = 0; st.gpu = 0; };
    st.begin = () => { if (ext && state === 0) { if (!q) q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); state = 1; } };
    st.end = () => { if (state === 1) { gl.endQuery(ext.TIME_ELAPSED_EXT); state = 2; } };
    const go = (l, why) => { const down = Q_ORDER.indexOf(l) > Q_ORDER.indexOf(qLevel); if (down) st.ceil = Q_ORDER.indexOf(l); qLevel = l; resize(); st.reset(); if (mode === 'drive') toast('AUTO QUALITY ' + l); st.why = why; };
    st.tick = (raw) => {
      if (state === 2 && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { state = 0; if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; st.gpu += (ms - st.gpu) * (st.gpu ? 0.08 : 1); } }
      if (raw > 0.25 || document.hidden || garageOpen) return;
      sum += raw; if (++cnt === 12) { const h = 12 / sum; if (h > st.hz * 1.08 && h < 400) st.hz = h; sum = cnt = 0; }   // the best the screen has shown so far: 60, 120, 144 Hz ...
      const fast = !LITE && st.hz > 80;   // a fast screen: smoothness first, so step down earlier and step up only with room for ~100 pictures a second
      const i = Q_ORDER.indexOf(qLevel); st.ema += (raw - st.ema) * 0.06; const limit = st.picked ? 0.04 : LITE ? 0.03 : fast ? 0.0145 : 0.0185, card = ext ? st.gpu > st.ema * 1000 * 0.68 : st.ema > 0.027;
      st.slow = st.ema > limit && card ? st.slow + raw : Math.max(0, st.slow - raw * 2);
      if (st.slow > 2 && i < Q_ORDER.length - 1 && !Q_FIX) { go(Q_ORDER[i + 1], 'gpu ' + st.gpu.toFixed(1)); return; }
      const room = ext && !st.picked && i > st.ceil && st.gpu > 0 && st.gpu * need(qLevel, Q_ORDER[i - 1]) * 1.15 < (LITE ? 17 : fast ? 8 : 11.5); st.idle = room ? st.idle + raw : 0; if (st.idle > 5) go(Q_ORDER[i - 1], 'room');
    };
    return st;
  })();

  // Gamepad polling (analog left stick steer, RT gas, LT brake, A/RB boost, B handbrake, Y cam, Start pause)
  let gpPrevCam = false, gpPrevPause = false, gpWrote = false;
  function pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads(), gp = pads && Array.from(pads).find((p) => p && p.connected);
    if (!gp) { if (gpWrote) { keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = 0; gpWrote = false; } return; }
    const b = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
    const camNow = b(3) > 0.5, pauseNow = b(9) > 0.5;
    if (camNow && !gpPrevCam && mode === 'drive' && !paused && !garageOpen) ACT.cam();
    if (pauseNow && !gpPrevPause && mode === 'drive' && !garageOpen) setPaused(!paused);
    gpPrevCam = camNow; gpPrevPause = pauseNow;
    if (mode === 'menu' && (b(0) > 0.5 || b(7) > 0.5 || b(9) > 0.5)) { startDrive(); return; }
    if (mode !== 'drive' || paused || garageOpen) return;
    const rawX = gp.axes[0] || 0, ax = Math.abs(rawX) < 0.08 ? 0 : Math.sign(rawX) * Math.pow((Math.abs(rawX) - 0.08) / 0.92, 1.45);
    const gas = Math.max(b(7), b(0) * 0.0), brk = b(6), bst = b(0) > 0.5 || b(5) > 0.5 ? 1 : 0, drf = b(1) > 0.5 || b(2) > 0.5 ? 1 : 0;
    const active = Math.abs(ax) > 0 || gas > 0.02 || brk > 0.02 || bst || drf;
    if (active || gpWrote) {
      keys.right = ax > 0 ? ax : 0; keys.left = ax < 0 ? -ax : 0;
      keys.up = gas; keys.down = brk; keys.boost = bst; keys.hb = drf;
      gpWrote = active;
    }
  }

  let last = performance.now(), physAcc = 0;
  const FIXED_DT = 1 / 120;
  function frame(nowMs) {
    const raw = (nowMs - last) / 1000, dt = Math.min(0.05, Math.max(0.001, raw)); last = nowMs;
    pollGamepad();
    AUTOQ.tick(raw);
    const stepped = mode === 'drive' && !garageOpen && !paused;
    if (stepped) {
      physAcc = Math.min(physAcc + dt, FIXED_DT * 6);
      while (physAcc >= FIXED_DT) { step(FIXED_DT); if (RACE) RACE.update(FIXED_DT); physAcc -= FIXED_DT; }
    } else {
      physAcc = 0;
      car.root.position.set(S.x, S.y, S.z); car.root.rotation.y = S.h; AUD.update({ rpm: 3800, thr: 0, sp: 0, slip: 0, shiftT: 0, scrape: 0, menu: true });
      car.wheels.forEach((w) => { if (w.front) w.pivot.rotation.y = 0; });
      S.brakeLight = 0; S.brakeHeat = Math.max(0, S.brakeHeat - dt * 0.5); updateRearLights(dt);
    }
    if (RACE) RACE.frameIdle(dt, stepped);
    if (world === 'field') { field.update(dt, nowMs / 1000); drawMiniMap(nowMs); }
    updateCamera(dt, nowMs / 1000);
    placeSun();
    const pxScale = renderer.domElement.height * post.state.scale / (2 * Math.tan((camera.fov * PI) / 360));
    smoke.update(dt, pxScale); sparks.update(dt, pxScale);
    if (WEATHER) WEATHER.update(dt, nowMs / 1000, camera, S, world, RACE && world === 'circuit' ? RACE.ais : null);
    syncDraws(nowMs / 1000, world); FLORA.update(camera, nowMs / 1000, world); VALLEY.update(nowMs / 1000, world); SCN.update(nowMs / 1000);
    { const k = world === 'circuit' ? SCN.tunnelAt(S.hint) : 0; tunK = damp(tunK, k, 6, dt); if (SCN.TUN.length) hemi.intensity = LOOK.hemi[2] * (WEATHER && WEATHER.wet ? 1.55 : 1) * (1 - 0.62 * tunK); }   // under a tunnel roof the sky's light is gone
    if (ASSIST) ASSIST.draw(world === 'circuit' && mode === 'drive' && !garageOpen);
    AUTOQ.begin(); renderFrame(nowMs / 1000); AUTOQ.end();
    if (mode === 'drive') hud();
    drawFx(dt);
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ input
  const setKey = (e, v) => {
    switch (e.code) {
      case 'ArrowUp': case 'KeyW': keys.up = v; break;
      case 'ArrowDown': case 'KeyS': keys.down = v; break;
      case 'ArrowLeft': case 'KeyA': keys.left = v; break;
      case 'ArrowRight': case 'KeyD': keys.right = v; break;
      case 'Space': keys.hb = v; e.preventDefault(); break;
      case 'ShiftLeft': case 'ShiftRight': keys.boost = v; break;
    }
  };
  function startDrive() {
    if (mode !== 'menu' || !loaded) return; AUD.init(); mode = 'drive'; document.body.classList.add('driving'); flashA = 0.6;
    AUD.pause(false); if (RACE && world === 'circuit') RACE.setupGrid();
    AUD.beep(660, 0.1, 0.18); setTimeout(() => AUD.beep(990, 0.18, 0.18), 120);
    toast(AUD.muted ? 'SOUND OFF  (M)' : 'SOUND ' + Math.round(AUD.vol * 100) + '%   (- / + volume)');
  }
  const volToast = () => toast(AUD.muted ? 'SOUND OFF' : 'VOLUME ' + Math.round(AUD.vol * 100) + '%');
  window.addEventListener('keydown', (e) => {
    if (!loaded) return;
    if (garageOpen && /INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return;
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') { AUD.init(); AUD.volume(-0.05); volToast(); return; }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') { AUD.init(); AUD.volume(0.05); volToast(); return; }
    if (garageOpen) { if (e.code === 'Escape' || (e.code === 'KeyG' && !/INPUT|TEXTAREA/.test((e.target && e.target.tagName) || ''))) setGarage(false); return; }
    if (RACE && mode === 'drive' && RACE.key(e.code)) { e.preventDefault(); return; }
    if (e.repeat) { setKey(e, 1); return; }
    if (window.FRCircuits && window.FRCircuits.isOpen) return;   // the circuit picker has the keyboard
    if (mode === 'drive' && (e.code === 'KeyP' || e.code === 'Escape')) { setPaused(!paused); return; }
    if (paused) return;
    if (e.code === 'KeyG') { setGarage(true); return; }
    if (e.code === 'KeyT') { window.FRCircuits.open(); return; }
    if (e.code === 'KeyF') { if (mode === 'menu') startDrive(); setWorld(world === 'field' ? 'circuit' : 'field'); return; }
    if (mode === 'menu') { if (e.code === 'KeyM' || /^(Alt|Control|Meta|Shift|Tab|CapsLock|Escape|F\d+|PrintScreen|Pause)/.test(e.code)) return; startDrive(); }
    setKey(e, 1);
    if (e.code === 'KeyC') ACT.cam();
    if (e.code === 'KeyM') ACT.mute();
    if (e.code === 'KeyR') { if (RACE && RACE.racing && world === 'circuit') RACE.recover(); else { resetCar(); toast('RESET'); } }
    if (e.code === 'KeyE') ACT.voice();
    if (e.code === 'KeyL') ACT.line();
    if (e.code === 'KeyH') ACT.assist();
    if (e.code === 'KeyN') ACT.weather();
    if (e.code === 'KeyQ') ACT.quality();
    if (world === 'circuit' && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3')) { S.nextCmp = 'SMH'[+e.code.slice(-1) - 1]; S.pitPicked = true; toast('NEXT TYRES  ·  ' + CMP[S.nextCmp].name); }
  });
  window.addEventListener('keyup', (e) => setKey(e, 0));
  window.addEventListener('blur', () => { keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = 0; });
  $('menu').addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('#openGarage, #openField, #openCircuit, #openChamp')) return; startDrive(); });
  $('openGarage').addEventListener('click', () => setGarage(true));
  $('openField').addEventListener('click', () => { startDrive(); setWorld('field'); });

  // PAUSE / SETTINGS: P or Esc, or the MENU button on the HUD. Resume, restart, race setup, circuit, garage, open field, sound, camera, quality, quit.
  const CAMS = ['CHASE', 'HALO', 'TV'];
  const ACT = {
    cam() { camMode = (camMode + 1) % 3; toast(CAMS[camMode] + ' CAM'); },
    mute() { AUD.init(); AUD.toggle(); volToast(); },
    vol(d) { AUD.init(); AUD.volume(d); volToast(); },
    voice() { AUD.init(); const v = AUD.cycleVoice(); toast('ENGINE: ' + AUD.voices[v].name); },
    line() { if (ASSIST) toast('RACING LINE ' + (ASSIST.setLine(!ASSIST.lineOn) ? 'ON' : 'OFF')); },
    assist() { if (ASSIST) { ASSIST.setLevel(ASSIST.level + 1); toast('DRIVING AIDS: ' + ASSIST.name()); } },
    quality() { const ks = Q_ORDER; qLevel = ks[(ks.indexOf(qLevel) + 1) % ks.length]; AUTOQ.picked = true; AUTOQ.reset(); resize(); toast('QUALITY ' + qLevel); },
    weather() { if (!WEATHER) return; const w = WEATHER.toggle(); toast(w ? 'WEATHER: WET RAIN' : 'WEATHER: DRY'); },
  };
  {
    const css = document.createElement('style');
    css.textContent = `
    #pauseBtn{position:fixed;right:24px;top:172px;z-index:15;display:none;padding:7px 14px 6px;font:800 14px var(--font);letter-spacing:.18em;color:var(--cream);background:rgba(10,12,16,.84);border:1px solid rgba(255,255,255,.16);border-radius:4px;cursor:pointer;transition:background .15s,border-color .15s}
    #pauseBtn:hover{background:var(--hot);border-color:var(--hot)}
    body.driving #pauseBtn{display:block} body.garage #pauseBtn,body.paused #pauseBtn{display:none}
    #pause{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(5,7,10,.76);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-family:var(--font);font-weight:800;color:var(--cream)}
    body.paused #pause{display:flex}
    #pause .box{background:linear-gradient(180deg,rgba(18,21,28,.96),rgba(10,12,17,.97));border:1px solid rgba(255,255,255,.12);border-top:5px solid var(--hot);border-radius:6px;padding:24px 32px 22px;min-width:620px;max-width:94vw;max-height:94vh;overflow:auto;box-shadow:0 28px 70px rgba(0,0,0,.72)}
    #pause h2{margin:0 0 14px;font-size:44px;letter-spacing:.01em} #pause h2 em{font-style:normal;color:var(--gold)}
    #pause h3{margin:16px 0 8px;font-size:12px;letter-spacing:.26em;color:rgba(244,244,242,.48);font-weight:800}
    #pause .row{display:flex;flex-wrap:wrap;gap:7px;align-items:center}
    #pause .row button{padding:8px 15px 7px;font:800 16px var(--font);letter-spacing:.11em;color:var(--cream);background:rgba(244,244,242,.06);border:1px solid rgba(244,244,242,.18);border-radius:3px;cursor:pointer;transition:background .12s,border-color .12s}
    #pause .row button:hover{background:rgba(244,244,242,.16);border-color:rgba(244,244,242,.36)} #pause .row button.main{background:var(--hot);border-color:var(--hot);color:#fff;box-shadow:0 0 16px rgba(225,6,0,.35)}
    #pause .row span{min-width:60px;text-align:center;font-size:17px;letter-spacing:.1em;font-variant-numeric:tabular-nums}
    #pause .rset{margin:0;border-left:none;background:rgba(255,255,255,.03);padding:10px 12px} #pause .note{font-size:13px;letter-spacing:.14em;color:var(--gold);min-height:18px;margin-top:8px}
    #pause .keys{font-size:13px;letter-spacing:.1em;line-height:1.75;color:rgba(244,244,242,.58)} #pause .keys b{color:var(--cream)}
    `;
    document.head.appendChild(css);
    const btn = document.createElement('button'); btn.id = 'pauseBtn'; btn.type = 'button'; btn.textContent = 'MENU  (ESC)'; document.body.appendChild(btn);
    const el = document.createElement('div'); el.id = 'pause';
    el.innerHTML = `<div class="box"><h2>Paused<em>.</em></h2>
      <div class="row"><button class="main" data-a="resume">RESUME</button><button data-a="restart" id="pRestart">RESTART RACE</button><button data-a="quit">QUIT TO MENU</button></div>
      <h3>RACE SETUP</h3><div id="pSetup"></div><div class="note" id="pNote"></div>
      <h3>GO TO</h3><div class="row"><button data-a="circuit">CHANGE CIRCUIT</button><button data-a="garage">GARAGE / COLOURS</button><button data-a="champ">SEASON STANDINGS</button><button data-a="field" id="pField">OPEN FIELD</button></div>
      <h3>SOUND</h3><div class="row"><button data-a="mute" id="pMute"></button><button data-a="voldn">VOLUME -</button><span id="pVol"></span><button data-a="volup">VOLUME +</button><button data-a="voice" id="pVoice"></button></div>
      <h3>VIEW</h3><div class="row"><button data-a="cam" id="pCam"></button><button data-a="weather" id="pWeather"></button><button data-a="quality" id="pQual"></button></div>
      <h3>DRIVING HELP</h3><div class="row"><button data-a="line" id="pLine"></button><button data-a="assist" id="pAssist"></button></div>
      <h3>CONTROLS</h3><div class="keys"><b>W S</b> throttle, brake &nbsp; <b>A D</b> steer &nbsp; <b>SPACE</b> handbrake &nbsp; <b>R</b> back on track &nbsp; <b>C</b> camera &nbsp; <b>ESC / P</b> this menu<br><b>G</b> garage &nbsp; <b>T</b> circuits &nbsp; <b>F</b> open field &nbsp; <b>N</b> rain/dry &nbsp; <b>M</b> mute &nbsp; <b>- +</b> volume &nbsp; <b>Q</b> quality &nbsp; <b>L</b> racing line &nbsp; <b>H</b> driving aids</div></div>`;
    document.body.appendChild(el);
    const note = el.querySelector('#pNote'), restartB = el.querySelector('#pRestart');
    let dirty = false;
    let attached = false;   // the race module is built at boot, after this menu: its setup panel joins on first open
    const sync = () => {
      if (!attached && RACE) { attached = true; el.querySelector('#pSetup').appendChild(RACE.setupPanel(() => { dirty = true; note.textContent = 'Applies when you restart the race'; restartB.classList.add('main'); restartB.textContent = 'START NEW RACE'; })); }
      el.querySelector('#pMute').textContent = AUD.muted ? 'SOUND: OFF' : 'SOUND: ON';
      el.querySelector('#pVol').textContent = Math.round(AUD.vol * 100) + '%';
      el.querySelector('#pVoice').textContent = 'ENGINE: ' + (AUD.voices[AUD.voice] ? AUD.voices[AUD.voice].name : '-');
      el.querySelector('#pCam').textContent = 'CAMERA: ' + CAMS[camMode];
      if (WEATHER) el.querySelector('#pWeather').textContent = 'WEATHER: ' + (WEATHER.wet ? 'WET RAIN' : 'DRY');
      el.querySelector('#pQual').textContent = 'QUALITY: ' + qLevel;
      if (ASSIST) { el.querySelector('#pLine').textContent = 'RACING LINE: ' + (ASSIST.lineOn ? 'ON' : 'OFF'); el.querySelector('#pAssist').textContent = 'DRIVING AIDS: ' + ASSIST.name(); }
      el.querySelector('#pField').textContent = world === 'field' ? 'BACK TO THE CIRCUIT' : 'OPEN FIELD';
      if (!dirty) { restartB.textContent = world === 'field' ? 'RESET CAR' : RACE && RACE.racing ? 'RESTART RACE' : 'RESET CAR'; restartB.classList.remove('main'); note.textContent = ''; }
    };
    window.FRPause = { sync };
    const restart = () => { dirty = false; if (world === 'circuit' && RACE) { RACE.setupGrid(); if (!RACE.racing) resetCar(); } else resetCar(); setPaused(false); };
    const quit = () => { setPaused(false); dirty = false; mode = 'menu'; document.body.classList.remove('driving'); if (world !== 'circuit') setWorld('circuit'); else if (RACE) RACE.setupGrid(); else resetCar(); AUD.pause(true); };
    const DO = {
      resume: () => setPaused(false), restart, quit,
      circuit: () => window.FRCircuits.open(),
      garage: () => { setPaused(false); setGarage(true); },
      champ: () => { if (RACE && RACE.openChamp) RACE.openChamp(); },
      field: () => { dirty = false; setPaused(false); setWorld(world === 'field' ? 'circuit' : 'field'); },
      mute: ACT.mute, voldn: () => ACT.vol(-0.05), volup: () => ACT.vol(0.05), voice: ACT.voice, cam: ACT.cam, weather: ACT.weather, quality: ACT.quality, line: ACT.line, assist: ACT.assist,
    };
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b && DO[b.dataset.a]) { DO[b.dataset.a](); sync(); } else if (e.target === el) setPaused(false); });
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.stopPropagation(); btn.blur(); setPaused(true); });
  }
  function setPaused(on) {
    on = !!on && mode === 'drive'; if (on === paused) return;
    paused = on; AUD.pause(paused); keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = 0;
    document.body.classList.toggle('paused', paused); if (paused) window.FRPause.sync();
  }

  // test hook: fast-forward the simulation in fixed 1/60 s steps and render once (independent of browser frame rate)
  function advance(sec) {
    const n = Math.round(sec * 60), dt = 1 / 60;
    for (let i = 0; i < n; i++) {
      if (mode === 'drive' && !garageOpen) { step(dt); if (RACE) RACE.update(dt); } else { car.root.position.set(S.x, S.y, S.z); car.root.rotation.y = S.h; }
      if (world === 'field') field.update(dt, performance.now() / 1000);
      updateCamera(dt, 0);
      const px = renderer.domElement.height * post.state.scale / (2 * Math.tan((camera.fov * PI) / 360)); smoke.update(dt, px); sparks.update(dt, px);
    }
    if (RACE) RACE.frameIdle(dt, true);
    placeSun(); syncDraws(performance.now() / 1000, world); FLORA.update(camera, performance.now() / 1000, world); VALLEY.update(performance.now() / 1000, world);
    if (ASSIST) ASSIST.draw(world === 'circuit' && mode === 'drive' && !garageOpen);
    renderFrame(performance.now() / 1000); hud();
  }

  // ------------------------------------------------------------------ boot
  // The loading screen stays up until everything the first lap could need is built, compiled and on the GPU, so dropping in never hitches. Order: build the car / pit / field,
  // prepare the audio graph (suspended: silent until the first key press), compile every shader for the real HDR render path, push every texture to the GPU, draw warm-up frames
  // (circuit, a tree chunk with shadows, the open field) and drive the sim for a moment (JIT), then pick the graphics preset this machine can hold.
  async function warmUp() {
    const WT = (TRACKINFO.warm = {}), t0 = performance.now(), lap = (k) => { WT[k] = Math.round(performance.now() - t0); };
    await stage(0.75, 'Compiling shaders'); post.warm(scene, camera); lap('compile');
    // every texture onto the GPU, a few per slice so the bar keeps moving
    const texs = new Set(), slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'lightMap'];
    scene.traverse((o) => { (o.material ? [].concat(o.material) : []).forEach((m) => { slots.forEach((k) => { if (m[k] && m[k].isTexture) texs.add(m[k]); }); if (m.uniforms) Object.keys(m.uniforms).forEach((k) => { const u = m.uniforms[k]; if (u && u.value && u.value.isTexture) texs.add(u.value); }); }); });
    const list = Array.from(texs); for (let i = 0; i < list.length; i += 6) { list.slice(i, i + 6).forEach((t) => { try { renderer.initTexture(t); } catch (e) { /* a texture without data yet */ } }); await stage(0.80 + 0.07 * (i / list.length), 'Uploading textures'); }
    lap('textures');
    // warm frames: one render per place that has its own geometry / shadow casters
    await stage(0.88, 'Warming up the track');
    const prevWorld = world, warmAt = (w, x, z) => { world = w; if (field) field.root.visible = w === 'field'; cones.forEach((c) => { c.mesh.visible = c.world === w; }); resetCar(); camYaw = S.h; if (x != null) { S.x = x; S.z = z; S.y = S.gh = S.cy = ground(x, z); } updateCamera(1, 0); updateCamera(1, 0); placeSun(); return w; };
    const frameAt = (w, force) => { syncDraws(0, w, force); FLORA.update(camera, 0, w); VALLEY.update(0, w); renderFrame(0); };
    warmAt('circuit'); lap('warmAt'); frameAt('circuit'); lap('frame1'); frameAt('circuit'); lap('frame2');
    const tc = Array.from(TREES.chunks.values()).find((c) => !c.world);   // a tree chunk in the shadow box: compiles the leaf / bark depth programs
    if (tc) { warmAt('circuit', tc.cx, tc.cz); frameAt('circuit', 2); }
    lap('treeChunk');
    // The driver finishes a shader (and uploads a shape) only at its first real draw. Whatever first came into view during a race stopped the game for up to a second, so everything
    // there is gets drawn once here: hidden things too, wherever they stand, instanced sets and particle buffers that are still empty with one entry.
    if (!LITE) {
      await stage(0.90, 'Warming up the scenery'); warmAt('circuit'); syncDraws(0, 'circuit', 2); const undo = [];
      scene.traverse((o) => {
        if (!o.visible) { o.visible = true; undo.push(() => { o.visible = false; }); }
        if (!o.geometry) return; const g = o.geometry;
        if (o.frustumCulled) { o.frustumCulled = false; undo.push(() => { o.frustumCulled = true; }); }
        if (o.isInstancedMesh && o.count === 0 && o.instanceMatrix.count) { o.count = 1; undo.push(() => { o.count = 0; }); }
        if (g.drawRange.count === 0) { g.drawRange.count = 3; undo.push(() => { g.drawRange.count = 0; }); }
      });
      try { renderFrame(0); } finally { undo.reverse().forEach((f) => f()); }
      lap('everything');
      // then once round the lap as the player will see it, so the graphics driver has met every corner before the lights go out
      for (let k = 0; k < 12; k++) { placePlayer(Math.floor(k / 12 * TR.length), 0, false); camYaw = S.h; updateCamera(1, 0); updateCamera(1, 0); placeSun(); frameAt('circuit'); }
      lap('lap');
    }
    await stage(0.91, 'Warming up the open field');
    if (field) { warmAt('field'); frameAt('field', 1); }
    // (uploaded by name first: a picture that only a custom shader uses, like the meadow's mowing pattern, is not in the list above)
    if (!LITE) { let mb = 0; PAINTED.forEach((t) => renderer.initTexture(t)); PAINTED.forEach((t) => { const c = t.image; mb += c.width * c.height * 4 / 1048576; c.width = c.height = 1; }); PAINTED.clear(); WT.freedMB = Math.round(mb); }
    lap('field');
    // JIT: the real per-step code (physics, tyres, particles, HUD) runs a little before the first lap
    await stage(0.94, 'Warming up the car');
    mode = 'drive'; warmAt('circuit'); keys.up = 1; advance(1.0); keys.right = 0.4; advance(0.4); keys.up = 0; keys.right = 0; mode = 'menu';
    lap('drive'); smoke.clear(); sparks.clear(); Object.assign(S, { speed: 0, vf: 0, vl: 0, ax: 0, pitch: 0, roll: 0, lastThr: 0, wheelSpin: 0, brakeLight: 0, kick: 0, kickAmt: 0, shiftT: 0, shiftDur: 0, vy: 0, gLoad: 0, air: false, airT: 0 }); keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = 0; world = prevWorld; warmAt(prevWorld); S.hint = START_IDX; AUD.update({ rpm: 3800, thr: 0, sp: 0, slip: 0, shiftT: 0, scrape: 0, menu: true });
    // the frame rate this machine really gets decides the starting preset (a quick measurement: a few frames, GPU-synchronised)
    await stage(0.97, 'Calibrating graphics');
    // what counts is throughput: the processor prepares the next frame while the graphics card draws this one, so several frames are timed with one wait at the end
    const gl = renderer.getContext(), px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const measure = () => { let best = 1e9; for (let r = 0; r < 3; r++) { sync(); const a = performance.now(); for (let i = 0; i < 5; i++) renderFrame(i * 0.016); sync(); best = Math.min(best, (performance.now() - a) / 5); } return best; };
    const use = async (l) => { qLevel = l; resize(); renderFrame(0); await tick(); return measure(); };
    for (let i = 0; i < 6; i++) renderFrame(i * 0.016);   // let the GPU clock up before timing
    let ms = measure(); const first = qLevel, target = LITE ? 24 : 12.5, log = [qLevel + ' ' + ms.toFixed(1)];   // desktop aims at 60+ fps, phones at ~38
    if (!Q_FIX && ms < target * 0.42 && Q_ORDER.indexOf(qLevel) > 0) { const up = await use(Q_ORDER[0]); log.push(qLevel + ' ' + up.toFixed(1)); if (up < target) ms = up; else ms = await use(first); }
    else while (!Q_FIX && ms > target && qLevel !== 'LOW') {   // a smaller picture only helps when the graphics card is the slow part: no gain, no step down
      const was = qLevel, m2 = await use(Q_ORDER[Q_ORDER.indexOf(qLevel) + 1]); log.push(qLevel + ' ' + m2.toFixed(1)); if (m2 > ms * 0.88) { ms = await use(was); break; } ms = m2;
    }
    lap('calib'); TRACKINFO.calib = { ms: +ms.toFixed(1), preset: qLevel, from: first, log }; AUTOQ.reset();
    if (qLevel !== first) LOAD.set(0.99, 'Graphics: ' + qLevel);
  }
  let BATCH = null, CULL = null;
  // what is in view this frame: trees, tyre stacks, rivals' wheels, the pit crew (call it after the camera and the cars have moved)
  function syncDraws(t, w, force) { if (CULL && !force) { while (CULL.nCars() < RACE.ais.length) CULL.addCar(RACE.ais[CULL.nCars()].car); CULL.update(camera, S, SHX.v); } TREES.update(camera, t, S, w, SHX.v, force || 0); if (BATCH) BATCH.update(camera); if (RACE) RACE.wheels.update(camera, S, SHX.v); if (PITSTOP) PITSTOP.drawCrew(camera); }
  async function boot() {
    await stage(0.58, 'Painting the livery');
    const gar = window.FRGarage.preload();                    // saved set-up + livery are applied before the car is built: one paint, no repaint
    applyStats(gar.stats); buildCar(); car.setFinish(gar.finish); resize();
    await stage(0.64, 'Building the pit lane');
    PITSTOP = window.FRPit({ T, scene, PIT, TR, VR, NS, SUB, HALF, BARR, barV, pitK, ground, sstep, clamp, lerp, rnd, mkCanvas, finish, roadMat, sponsorBoard, adMat, concMat, toast, AUD, getCar: () => car, angDiff, NB, CMP });
    await stage(0.645, 'Building the AI field');
    RACE = window.FRRace({ T, scene, TR, NS, TLEN, HALF, BARL, BARR, bankOff, clamp, lerp, damp, angDiff, rnd, W, S, AUD, toast, camera, trackQuery, placePlayer, setCones, contact, setScoreboard, syncCompound, onRaceLap, setFlagLights, wet: () => !!(WEATHER && WEATHER.wet), puff: tyrePuff, onCircuit: () => world === 'circuit', assist: () => ASSIST, circuitName: () => CIR.name, circuitId: () => CIR.id, circuitRef: () => CIR.ref, ERS, CMP, PIT, pitLane: (u) => [PITSTOP.laneIn(u), PITSTOP.laneOut(u)] });
    const nBoot = RACE.bootCount;   // desktop: all nine rivals; phones: just the ones this race uses (race.js builds more when the setup asks for them)
    for (let k = 0; k < nBoot; k++) { RACE.buildCar(k); await stage(0.645 + (0.034 * (k + 1)) / nBoot, 'Painting rival cars  ' + (k + 1) + ' / ' + nBoot); }
    ASSIST = window.FRAssist({ T, scene, TR, NS, TLEN, HALF, bankOff, clamp, RACE, S, TU, tyreGrip, ref: CIR.ref });   // racing line + driving aids
    layGroove(RACE.LD, ASSIST.P);
    { const tag = $('asstTag'), upd = () => { tag.textContent = ASSIST.level ? 'AIDS · ' + ASSIST.name() : ''; if (window.FRPause) window.FRPause.sync(); if (RACE) RACE.refreshSetup(); }; ASSIST.onChange = upd; upd(); }
    window.FRGarage.init({ car, audio: AUD, calc: calcStats, applyStats, setView: (v) => { gView = v; }, close: () => setGarage(false), drag: (d) => { gView = 'free'; gAng += d; }, toast }); resetCar(); camYaw = S.h; car.root.position.set(S.x, 0, S.z); car.root.rotation.y = S.h;
    window.FR = { RACE: () => RACE, placePlayer, setStepHook: (f) => { STEPHOOK = f; }, CIR, BRIDGE: () => BRIDGE, BANKINFO, bankOff, VALLEY, FLORA, FX, sun, SHX, TREES, PITSTOP: () => PITSTOP, PIT, ground, Gs, Gh, cones, setWorld, ensureField, getWorld: () => world, setGarage, applyStats, calcStats, TU, S, car, keys, scene, camera, renderer, startDrive, AUD, advance, resetCar, TRACKINFO, TR, trackQuery, post, renderFrame, QUALITY, setQuality: (l) => { if (QUALITY[l]) { qLevel = l; AUTOQ.picked = true; AUTOQ.reset(); resize(); } return qLevel; }, AUTOQ, THREE: T, ASSIST: () => ASSIST };
    { const w0 = performance.now(); BATCH = window.FRBatch({ T, scene, LITE, skip: [car.root, sky.dome, field && field.root].concat(RACE.ais.map((a) => a.car.root), W.carList.map((k) => k.root)) }); TRACKINFO.batch = Object.assign({ ms: Math.round(performance.now() - w0) }, BATCH.info);
      CULL = window.FRCull({ T, scene, renderer }); CULL.addScenery(BATCH.parts); TREES.chunks.forEach((ch) => CULL.addChunk(ch, 40 + 7, ch.y0 - 1, ch.top + 1.5, true)); FLORA.chunks.forEach((ch) => CULL.addChunk(ch, ch.half, ch.y0 - 0.5, ch.y1 + 1.6, false)); FR.CULL = CULL; }   // one draw per material instead of one per post, step and sign
    post.warm(scene, camera);   // start compiling the world's shaders now: with error checks off the driver links them in parallel while the open field is built below
    if (!LITE) { await stage(0.68, 'Building the open field'); ensureField(); }   // phones: built on the first visit (setWorld)
    await stage(0.72, 'Tuning the engine'); try { await AUD.prepare(); } catch (e) { /* the synth still starts on the first key press */ }
    if (RACE) { RACE.configure(); RACE.ais.forEach((ai) => { ai.car.root.visible = true; }); }   // every rival in the scene for the warm-up (shaders, textures)
    await warmUp();
    if (RACE) RACE.setupGrid();
    loaded = true; LOAD.done(); last = performance.now(); requestAnimationFrame(frame);
  }
  boot();
  });
})();
