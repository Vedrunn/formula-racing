// HDR post pipeline: scene -> half-float MSAA target -> bright-pass + 5-level gaussian bloom chain -> quarter-res sun-shaft march -> half-res contact shading -> composite
// The scene has its own resolution (setScale); the composite always runs at the resolution of the canvas and brings it there: smooth reduction above 1, sharp enlargement below 1.
// (radial speed blur, chromatic aberration, shafts + lens flare, exposure, ACES filmic tone-map, split-tone grade, vignette, sRGB, film grain + dithering).
// Three r149's min build has no EffectComposer, so this is self-contained. Materials render LINEAR HDR into the target (three skips tone-mapping / sRGB
// for render targets). The sky dome writes alpha 0, everything else alpha 1: that alpha is the sky mask the shaft pass marches through.
window.FRPost = function (renderer, T, opts) {
  'use strict';
  opts = opts || {};
  const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadScene = new T.Scene();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), null); quad.frustumCulled = false; quadScene.add(quad);
  const mat = (frag, uniforms) => new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };

  const brightMat = mat(`
    varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr, uKnee;
    vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
    void main(){
      vec3 c = (s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.))) * 0.25;
      float br = max(c.r, max(c.g, c.b)); c *= min(1.0, 7.0 / max(br, 1e-4)); br = min(br, 7.0); float soft = clamp(br - uThr + uKnee, 0.0, 2.0 * uKnee); soft = soft * soft / (4.0 * uKnee + 1e-4);
      float w = max(soft, br - uThr) / max(br, 1e-4); gl_FragColor = vec4(c * w, 1.0);
    }`, { tSrc: { value: null }, uTexel: { value: new T.Vector2() }, uThr: { value: 1.0 }, uKnee: { value: 0.6 } });
  const blurMat = mat(`
    varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uDir;
    void main(){
      vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
      c += (texture2D(tSrc, vUv + uDir * 1.3846153846).rgb + texture2D(tSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
      c += (texture2D(tSrc, vUv + uDir * 3.2307692308).rgb + texture2D(tSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
      gl_FragColor = vec4(c, 1.0);
    }`, { tSrc: { value: null }, uDir: { value: new T.Vector2() } });

  // sun shafts: march every pixel toward the sun through the sky mask (alpha 0 = open sky) and gather the glow of the sky it crosses; trunks, leaves, the grandstand and
  // the car leave dark streaks. The alpha of the result carries how much of the sun disc is visible (drives the lens flare).
  const shaftMat = mat(`
    varying vec2 vUv; uniform sampler2D tScene; uniform vec2 uSun; uniform float uAspect, uOn;
    float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    float sky(vec2 p){ vec4 c = texture2D(tScene, p); float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); return (1.0 - c.a) * clamp(l - 0.8, 0.0, 5.0); }
    void main(){
      float acc = 0.0, w = 1.0, wsum = 0.0; vec2 d = (uSun - vUv) * (0.9 / 40.0); vec2 p = vUv + d * ign(gl_FragCoord.xy);
      if (uOn > 0.001) { for (int i = 0; i < 40; i++) { p += d; acc += sky(p) * w; wsum += w; w *= 0.962; } }
      float dist = length((uSun - vUv) * vec2(uAspect, 1.0));
      float k = acc / max(wsum, 1e-3) * (0.35 + 0.65 * exp(-dist * 0.9));
      float vis = 0.0; if (uOn > 0.001) { for (int j = 0; j < 8; j++) { float a = float(j) * 0.785398; vec2 o = vec2(cos(a) / uAspect, sin(a)) * 0.012; vis += step(0.5, 1.0 - texture2D(tScene, clamp(uSun + o, 0.001, 0.999)).a); } vis = vis / 8.0 * step(0.0, uSun.x) * step(uSun.x, 1.0) * step(0.0, uSun.y) * step(uSun.y, 1.0); }
      gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * k * uOn, vis);
    }`, { tScene: { value: null }, uSun: { value: new T.Vector2(0.5, 0.5) }, uAspect: { value: 1.7 }, uOn: { value: 0 } });

  // contact shading (ambient occlusion): how closed-in is each point? Read from the depth buffer in world metres, so the ground darkens under a car, along a barrier, below a tree.
  const DEPTH = `uniform sampler2D tDepth; uniform vec2 uNF;
    float viewZ(vec2 p){ float d = texture2D(tDepth, p).r; return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }`;
  const aoMat = mat(`
    varying vec2 vUv; ${DEPTH} uniform vec2 uTan, uTexel; uniform float uRad;
    vec3 at(vec2 p){ float z = viewZ(p); return vec3((p * 2.0 - 1.0) * uTan * z, z); }
    void main(){
      vec3 P = at(vUv); if (P.z > 160.0) { gl_FragColor = vec4(1.0, P.z / 200.0, 0.0, 1.0); return; }
      vec3 r = at(vUv + vec2(uTexel.x, 0.0)) - P, l = P - at(vUv - vec2(uTexel.x, 0.0)), u = at(vUv + vec2(0.0, uTexel.y)) - P, d = P - at(vUv - vec2(0.0, uTexel.y));
      vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d)); if (N.z > 0.0) N = -N;   // the shorter side of each edge: no false rims
      float a0 = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), acc = 0.0, R = uRad * (1.0 + P.z * 0.02); vec2 k = min(R / (P.z * uTan) * 0.5, vec2(0.12));
      for (int i = 0; i < 12; i++) {
        float f = (float(i) + 0.5) / 12.0, a = a0 + float(i) * 2.3999632; vec3 v = at(vUv + vec2(cos(a), sin(a)) * k * f) - P; float vv = dot(v, v);
        acc += max(0.0, dot(v, N) - 0.012 * P.z * 0.35 - 0.015) / (vv + 0.06) * R * (1.0 - smoothstep(0.35, 1.0, vv / (R * R)));
      }
      gl_FragColor = vec4(clamp(1.0 - acc / 12.0 * 2.3, 0.0, 1.0), P.z / 200.0, 0.0, 1.0);
    }`, { tDepth: { value: null }, uNF: { value: new T.Vector2(0.25, 2000) }, uTan: { value: new T.Vector2(1, 1) }, uTexel: { value: new T.Vector2() }, uRad: { value: 1.1 } });
  // the pattern of the 4 x 4 random directions is averaged away, but not across an edge
  const aoBlurMat = mat(`
    varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
    void main(){ vec2 c = texture2D(tSrc, vUv).rg; float a = 0.0, w = 0.0;
      for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) { vec2 s = texture2D(tSrc, vUv + (vec2(float(x), float(y)) - 1.0) * uTexel).rg; float k = 1.0 / (1.0 + abs(s.g - c.g) / (c.g * 0.03 + 0.0004)); a += s.r * k; w += k; }
      gl_FragColor = vec4(a / w, c.g, 0.0, 1.0); }`, { tSrc: { value: null }, uTexel: { value: new T.Vector2() } });

  const compMat = mat(`
    varying vec2 vUv;
    uniform sampler2D tScene, tB0, tB1, tB2, tB3, tB4, tShaft, tAO;
    uniform float uLines, uMode, uAO, uBloom, uExposure, uBlur, uVig, uTime, uAspect, uSat, uSharp, uCA, uShaft, uFlare, uGrain, uGrade; uniform vec2 uTexel, uOut, uSun;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    vec3 tap(vec2 p){ return texture2DLodEXT(tScene, p, 0.0).rgb; }
    float tl(vec3 c){ float l = lum(c) * uExposure; return l / (0.6 + l); }   // brightness as the eye will see it, before the real tone curve
    // the scene brought to the pixels of the canvas. 1: the scene is larger (4 taps, highlights weighed down so edges against the sky stay smooth); 2: smaller (Catmull-Rom,
    // sharper than plain stretching); 3: like 2 or 1:1, but drawn without hardware edge smoothing: smooth the edges here (FXAA)
    vec3 scn(vec2 uv){
      if (uMode < 0.5) return tap(uv);
      if (uMode < 1.5) { vec2 o = uOut * 0.25; vec3 a = tap(uv + o), b = tap(uv - o), c = tap(uv + vec2(o.x, -o.y)), d = tap(uv + vec2(-o.x, o.y)); vec4 w = 1.0 / (1.0 + vec4(lum(a), lum(b), lum(c), lum(d)) * uExposure); return (a * w.x + b * w.y + c * w.z + d * w.w) / dot(w, vec4(1.0)); }
      if (uMode > 2.5) {
        vec3 m = tap(uv); float lm = tl(m), nw = tl(tap(uv + vec2(-0.5, 0.5) * uTexel)), ne = tl(tap(uv + vec2(0.5, 0.5) * uTexel)), sw = tl(tap(uv + vec2(-0.5, -0.5) * uTexel)), se = tl(tap(uv + vec2(0.5, -0.5) * uTexel));
        float mn = min(lm, min(min(nw, ne), min(sw, se))), mx = max(lm, max(max(nw, ne), max(sw, se)));
        if (mx - mn > max(0.04, mx * 0.14)) {
          vec2 d = vec2((nw + ne) - (sw + se), -((ne + se) - (nw + sw)));
          d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -5.0, 5.0) * uTexel;
          vec3 a = 0.5 * (tap(uv - d * 0.1667) + tap(uv + d * 0.1667)), b = a * 0.5 + 0.25 * (tap(uv - d * 0.5) + tap(uv + d * 0.5)); float lb = tl(b); return lb < mn || lb > mx ? a : b;
        }
      }
      vec2 px = uv / uTexel, c = floor(px - 0.5) + 0.5, f = px - c; vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
      vec2 p0 = (c - 1.0) * uTexel, p12 = (c + w2 / w12) * uTexel, p3 = (c + 2.0) * uTexel;
      vec3 m = tap(p12), s = m * w12.x * w12.y + tap(vec2(p12.x, p0.y)) * w12.x * w0.y + tap(vec2(p0.x, p12.y)) * w0.x * w12.y + tap(vec2(p3.x, p12.y)) * w3.x * w12.y + tap(vec2(p12.x, p3.y)) * w12.x * w3.y;
      return clamp(s / (w12.x * w12.y + w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y), m * 0.6, m * 1.6);
    }
    // lens flare: ghosts mirrored through the screen centre, an anamorphic streak and a faint halo ring; only while the sun disc itself is in view
    vec3 flare(vec2 uv, float vis){
      vec2 q = (uv - 0.5) * vec2(uAspect, 1.0), sq = (uSun - 0.5) * vec2(uAspect, 1.0); vec3 f = vec3(0.0);
      for (int i = 0; i < 4; i++) {
        float k = -0.28 - 0.34 * float(i), rad = 0.05 + 0.028 * float(i); vec2 gp = sq * k; float r = length(q - gp);
        vec3 tint = i == 0 ? vec3(1.0, 0.62, 0.30) : i == 1 ? vec3(0.45, 0.78, 1.0) : i == 2 ? vec3(0.7, 1.0, 0.55) : vec3(1.0, 0.45, 0.75);
        float disc = smoothstep(rad, rad * 0.1, r) * 0.1, ring = smoothstep(rad * 0.5, 0.0, abs(r - rad * 0.8)) * 0.14;
        f += tint * (disc + ring) * (1.0 - smoothstep(0.0, 1.5, length(gp)));
      }
      float dy = abs(q.y - sq.y), dx = abs(q.x - sq.x); f += vec3(0.35, 0.55, 1.0) * exp(-dy * 70.0) * exp(-dx * 2.6) * 0.55;
      float hr = length(q - sq); f += vec3(1.0, 0.8, 0.5) * smoothstep(0.012, 0.0, abs(hr - 0.34)) * 0.12 + vec3(1.0, 0.7, 0.4) * exp(-hr * 6.0) * 0.1;
      float edge = max(abs(uSun.x - 0.5), abs(uSun.y - 0.5)) * 2.0;
      return f * vis * (1.0 - smoothstep(0.8, 1.15, edge));
    }
    void main(){
      vec3 col;
      vec2 dir = (vec2(0.5, 0.47) - vUv);
      {
        vec2 c0 = vUv - 0.5, off = c0 * uCA * dot(c0 * vec2(uAspect, 1.0), c0 * vec2(uAspect, 1.0));   // lens fringing grows toward the corners
        col = scn(vUv); if (dot(off, off) > 4e-8) { col.r += tap(vUv + off).r - tap(vUv).r; col.b += tap(vUv - off).b - tap(vUv).b; col = max(col, 0.0); }
        if (uSharp > 0.0) { // contrast-adaptive-ish unsharp: the detail is clamped so bright highlights never ring
          vec3 b = (texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
          col += clamp(col - b, -0.12, 0.12) * uSharp * 2.0; col = max(col, 0.0);
        }
      }
      if (uBlur > 0.0005) {   // speed: smooth streaks (the samples start at a different point in every pixel, or the edges would repeat ten times) toward the edge of the picture; the middle, where a streak is shorter than a pixel or two, keeps its full sharpness
        vec2 sv = dir * uBlur * length(dir) * 2.2; float len = length(sv / uTexel);
        if (len > 0.6) { vec3 a = vec3(0.0); float wsum = 0.0, n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); for (int i = 0; i < 10; i++) { float t = (float(i) + n) / 10.0; float w = 1.0 - t * 0.6; a += tap(vUv + sv * t) * w; wsum += w; } col = mix(col, a / wsum, smoothstep(0.6, 3.0, len)); }
      }
      if (uAO > 0.001) { float ao = texture2D(tAO, vUv).r; col *= mix(vec3(1.0), mix(vec3(0.05, 0.055, 0.075), vec3(1.0), ao), uAO * (1.0 - 0.7 * smoothstep(1.0, 4.0, lum(col) * uExposure))); }   // lamps and the sun side stay bright
      vec3 bloom = texture2D(tB0, vUv).rgb * 0.5 + texture2D(tB1, vUv).rgb * 0.6 + texture2D(tB2, vUv).rgb * 0.7 + texture2D(tB3, vUv).rgb * 0.8 + texture2D(tB4, vUv).rgb * 0.9;
      vec4 sh = texture2D(tShaft, vUv);
      col = col + bloom * uBloom + sh.rgb * uShaft * mix(0.1, 1.0, texture2D(tScene, vUv).a);   // the haze lights up geometry; the open sky keeps its own cloud detail
      if (uFlare > 0.001) col += flare(vUv, sh.a) * uFlare;
      col *= uExposure;
      col = aces(col);
      { float gr = max(0.0, col.g - max(col.r, col.b)); col.g -= gr * 0.46; col.r += gr * 0.1; col.b += gr * 0.05; }      // foliage on film: greens fall back toward olive instead of glowing
      float l = lum(col); col = mix(vec3(l), col, uSat);                                         // saturation
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);                                        // gentle S-curve
      l = lum(col);
      col = mix(col, col * vec3(0.99, 1.0, 0.99) + vec3(0.0, 0.0, 0.002), (1.0 - smoothstep(0.0, 0.38, l)) * uGrade);   // cool, slightly lifted shadows
      col = mix(col, col * vec3(1.07, 1.0, 0.89), smoothstep(0.42, 0.95, l) * uGrade);                                    // warm highlights
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0); col *= mix(1.0, smoothstep(1.05, 0.28, length(q)), uVig);
      col = toSRGB(col);
      if (uLines > 0.02) {   // speed lines: a few thin strokes toward the edge, new ones in every picture
        vec2 p = (vUv - vec2(0.5, 0.54)) * vec2(uAspect, 1.0); float r = length(p), rr = r / (0.5 * length(vec2(uAspect, 1.0)));
        if (rr > 0.42) { float a = (atan(p.y, p.x) / 6.2831853 + 0.5) * 120.0, id = floor(a); vec2 sd = vec2(id * 0.0137 + 0.11, uTime * 7.31 + 0.37);
          if (hash(sd) < (14.0 + 60.0 * uLines) / 120.0) { float h1 = hash(sd + 1.7), h2 = hash(sd + 3.1), h3 = hash(sd + 5.9), r0 = mix(0.42, 0.78, h1), r1 = r0 + mix(0.08, 0.3, h2) * (0.4 + uLines);
            float px = abs(a - id - 0.15 - 0.7 * h3) * 6.2831853 / 120.0 * r / uOut.y, hw = mix(0.5, 1.3, h2) / (1400.0 * uOut.x);
            col = mix(col, vec3(0.953, 0.933, 0.886), clamp(hw + 0.5 - px, 0.0, 1.0) * step(r0, rr) * step(rr, r1) * mix(0.04, 0.16, h1) * uLines); } } }
      float g = hash(gl_FragCoord.xy + uTime * 61.0) + hash(gl_FragCoord.xy * 1.37 - uTime * 43.0) - 1.0;                       // film grain (triangular), heavier in the shadows
      col += g * uGrain * (0.45 + 0.9 * (1.0 - clamp(lum(col), 0.0, 1.0)));
      col += (hash(vUv * 1733.0 + uTime) + hash(vUv * 977.0 - uTime) - 1.0) / 255.0;             // triangular dither: no banding in the sky
      gl_FragColor = vec4(col, 1.0);
    }`, { tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null }, tShaft: { value: null }, tAO: { value: null }, uMode: { value: 0 }, uLines: { value: 0 }, uOut: { value: new T.Vector2() }, uAO: { value: 0 },
      uBloom: { value: 0.35 }, uExposure: { value: 1.0 }, uBlur: { value: 0 }, uVig: { value: 0.4 }, uTime: { value: 0 }, uAspect: { value: 1.7 }, uSat: { value: 1.08 }, uSharp: { value: 0 }, uTexel: { value: new T.Vector2() },
      uCA: { value: 0 }, uShaft: { value: 0 }, uFlare: { value: 0 }, uGrain: { value: 0 }, uGrade: { value: 0 }, uSun: { value: new T.Vector2(0.5, 0.5) } });

  const LEVELS = 5; let W = 0, H = 0, hdr = null, lv = [], shaftRT = null, aoA = null, aoB = null; const size = new T.Vector2();
  const state = { samples: opts.samples == null ? 4 : opts.samples, scale: 1, ao: !!opts.ao }; let warmedPasses = false;
  const rt = (w, h, extra) => new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), Object.assign({ type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: false }, extra));
  function alloc(w, h) {
    W = w; H = h; if (hdr) hdr.dispose(); if (shaftRT) shaftRT.dispose(); if (aoA) { aoA.dispose(); aoB.dispose(); aoA = aoB = null; } lv.forEach((l) => { l.a.dispose(); l.b.dispose(); }); lv = [];
    hdr = rt(w, h, { depthBuffer: true, samples: state.samples });
    if (opts.depth) { hdr.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); hdr.depthTexture.minFilter = hdr.depthTexture.magFilter = T.NearestFilter; aoA = rt(w >> 1, h >> 1); aoB = rt(w >> 1, h >> 1); aoA.texture.minFilter = aoA.texture.magFilter = T.NearestFilter; }   // also 24 bits of depth instead of 16
    shaftRT = rt(w >> 2, h >> 2);
    for (let i = 0; i < LEVELS; i++) { const lw = Math.max(2, w >> (i + 1)), lh = Math.max(2, h >> (i + 1)); lv.push({ w: lw, h: lh, a: rt(lw, lh), b: rt(lw, lh) }); }
  }
  const measure = () => { renderer.getDrawingBufferSize(size); const sw = Math.max(2, Math.round(size.x * state.scale)), sh = Math.max(2, Math.round(size.y * state.scale)); if (!hdr || sw !== W || sh !== H) alloc(sw, sh); };
  return {
    state, setScale(k) { state.scale = k; }, setAO(on) { state.ao = !!on && !!opts.depth; },
    // compile every material for the REAL render path (output into the linear HDR target: a different program key from the canvas), so nothing compiles mid-drive
    warm(scene, camera) {
      measure();
      // checkShaderErrors off: three then does not wait for each program to link, so the driver compiles them in parallel; the first draw of each program waits for it if needed
      const dbg = renderer.debug.checkShaderErrors; renderer.debug.checkShaderErrors = false;
      renderer.setRenderTarget(hdr);
      try {
        renderer.compile(scene, camera);
        if (!warmedPasses) { warmedPasses = true; [brightMat, blurMat, shaftMat].concat(opts.depth ? [aoMat, aoBlurMat] : [], compMat).forEach((m) => { quad.material = m; renderer.setRenderTarget(null); renderer.compile(quadScene, quadCam); renderer.setRenderTarget(hdr); }); }   // the post passes themselves (the composite shader is the big one)
      } finally { renderer.setRenderTarget(null); renderer.debug.checkShaderErrors = dbg; }
    },
    setSamples(n) { if (n !== state.samples) { state.samples = n; W = 0; } },
    render(scene, camera, p) {
      p = p || {}; measure();
      renderer.setRenderTarget(hdr); renderer.clear(); renderer.render(scene, camera);
      // bloom chain
      brightMat.uniforms.tSrc.value = hdr.texture; brightMat.uniforms.uTexel.value.set(1 / W, 1 / H); brightMat.uniforms.uThr.value = p.thr == null ? 2.6 : p.thr; brightMat.uniforms.uKnee.value = 1.2; pass(brightMat, lv[0].a);
      for (let i = 0; i < LEVELS; i++) {
        const l = lv[i];
        blurMat.uniforms.tSrc.value = l.a.texture; blurMat.uniforms.uDir.value.set(1 / l.w, 0); pass(blurMat, l.b);
        blurMat.uniforms.tSrc.value = l.b.texture; blurMat.uniforms.uDir.value.set(0, 1 / l.h); pass(blurMat, l.a);
        if (i < LEVELS - 1) { brightMat.uniforms.tSrc.value = l.a.texture; brightMat.uniforms.uTexel.value.set(1 / l.w, 1 / l.h); brightMat.uniforms.uThr.value = 0; brightMat.uniforms.uKnee.value = 0; pass(brightMat, lv[i + 1].a); }
      }
      // sun shafts (only while the sun is in front of the camera)
      const sun = p.sun, on = sun && sun.front && (p.shaft > 0 || p.flare > 0) ? 1 : 0, su = shaftMat.uniforms;
      su.tScene.value = hdr.texture; su.uAspect.value = W / H; su.uOn.value = on; if (sun) su.uSun.value.set(sun.x, sun.y);
      pass(shaftMat, shaftRT);
      const ao = state.ao && aoA && p.ao > 0;
      if (ao) {
        const a = aoMat.uniforms, t = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom; a.tDepth.value = hdr.depthTexture; a.uNF.value.set(camera.near, camera.far); a.uTan.value.set(t * camera.aspect, t); a.uTexel.value.set(1 / W, 1 / H); pass(aoMat, aoA);
        aoBlurMat.uniforms.tSrc.value = aoA.texture; aoBlurMat.uniforms.uTexel.value.set(1 / (W >> 1), 1 / (H >> 1)); pass(aoBlurMat, aoB);
      }
      const u = compMat.uniforms; u.tAO.value = ao ? aoB.texture : null; u.uAO.value = ao ? p.ao : 0; u.uOut.value.set(1 / size.x, 1 / size.y); u.uMode.value = state.samples ? (state.scale > 1.02 ? 1 : state.scale < 0.98 ? 2 : 0) : 3; u.tScene.value = hdr.texture; for (let i = 0; i < LEVELS; i++) u['tB' + i].value = lv[i].a.texture; u.tShaft.value = shaftRT.texture;
      u.uLines.value = p.lines || 0; u.uBloom.value = p.bloom == null ? 0.35 : p.bloom; u.uExposure.value = p.exposure == null ? 1 : p.exposure; u.uBlur.value = p.blur || 0; u.uVig.value = p.vig == null ? 0.4 : p.vig;
      u.uTime.value = (p.time || 0) % 100; u.uAspect.value = W / H; u.uSat.value = p.sat == null ? 1.0 : p.sat; u.uSharp.value = p.sharp || 0; u.uTexel.value.set(1 / W, 1 / H);
      u.uCA.value = p.ca || 0; u.uShaft.value = on ? p.shaft || 0 : 0; u.uFlare.value = on ? p.flare || 0 : 0; u.uGrain.value = p.grain || 0; u.uGrade.value = p.grade || 0; if (sun) u.uSun.value.set(sun.x, sun.y);
      pass(compMat, null);
    },
  };
};
