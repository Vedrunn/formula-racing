// HDR post pipeline: scene -> half-float MSAA target -> bright-pass + 5-level gaussian bloom chain -> quarter-res sun-shaft march -> composite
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

  const compMat = mat(`
    varying vec2 vUv;
    uniform sampler2D tScene, tB0, tB1, tB2, tB3, tB4, tShaft;
    uniform float uBloom, uExposure, uBlur, uVig, uTime, uAspect, uSat, uSharp, uCA, uShaft, uFlare, uGrain, uGrade; uniform vec2 uTexel, uSun;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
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
      if (uBlur > 0.0005) { vec3 a = vec3(0.0); float wsum = 0.0; for (int i = 0; i < 10; i++) { float t = float(i) / 9.0; float w = 1.0 - t * 0.6; a += texture2D(tScene, vUv + dir * uBlur * t * length(dir) * 2.2).rgb * w; wsum += w; } col = a / wsum; }
      else {
        vec2 c0 = vUv - 0.5, off = c0 * uCA * dot(c0 * vec2(uAspect, 1.0), c0 * vec2(uAspect, 1.0));   // lens fringing grows toward the corners
        col = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
        if (uSharp > 0.0) { // contrast-adaptive-ish unsharp: the detail is clamped so bright highlights never ring
          vec3 b = (texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
          col += clamp(col - b, -0.12, 0.12) * uSharp * 2.0; col = max(col, 0.0);
        }
      }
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
      float g = hash(vUv / uTexel + uTime * 61.0) + hash(vUv / uTexel * 1.37 - uTime * 43.0) - 1.0;                       // film grain (triangular), heavier in the shadows
      col += g * uGrain * (0.45 + 0.9 * (1.0 - clamp(lum(col), 0.0, 1.0)));
      col += (hash(vUv * 1733.0 + uTime) + hash(vUv * 977.0 - uTime) - 1.0) / 255.0;             // triangular dither: no banding in the sky
      gl_FragColor = vec4(col, 1.0);
    }`, { tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null }, tShaft: { value: null },
      uBloom: { value: 0.35 }, uExposure: { value: 1.0 }, uBlur: { value: 0 }, uVig: { value: 0.4 }, uTime: { value: 0 }, uAspect: { value: 1.7 }, uSat: { value: 1.08 }, uSharp: { value: 0 }, uTexel: { value: new T.Vector2() },
      uCA: { value: 0 }, uShaft: { value: 0 }, uFlare: { value: 0 }, uGrain: { value: 0 }, uGrade: { value: 0 }, uSun: { value: new T.Vector2(0.5, 0.5) } });

  const LEVELS = 5; let W = 0, H = 0, hdr = null, lv = [], shaftRT = null; const size = new T.Vector2();
  const state = { samples: opts.samples == null ? 4 : opts.samples, bloom: true }; let warmedPasses = false;
  const rt = (w, h, extra) => new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), Object.assign({ type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: false }, extra));
  function alloc(w, h) {
    W = w; H = h; if (hdr) hdr.dispose(); if (shaftRT) shaftRT.dispose(); lv.forEach((l) => { l.a.dispose(); l.b.dispose(); }); lv = [];
    hdr = rt(w, h, { depthBuffer: true, samples: state.samples });
    shaftRT = rt(w >> 2, h >> 2);
    for (let i = 0; i < LEVELS; i++) { const lw = Math.max(2, w >> (i + 1)), lh = Math.max(2, h >> (i + 1)); lv.push({ w: lw, h: lh, a: rt(lw, lh), b: rt(lw, lh) }); }
  }
  return {
    state,
    // compile every material for the REAL render path (output into the linear HDR target: a different program key from the canvas), so nothing compiles mid-drive
    warm(scene, camera) {
      renderer.getDrawingBufferSize(size); const sw = Math.max(2, size.x), sh = Math.max(2, size.y); if (!hdr || sw !== W || sh !== H) alloc(sw, sh);
      // checkShaderErrors off: three then does not wait for each program to link, so the driver compiles them in parallel; the first draw of each program waits for it if needed
      const dbg = renderer.debug.checkShaderErrors; renderer.debug.checkShaderErrors = false;
      renderer.setRenderTarget(hdr);
      try {
        renderer.compile(scene, camera);
        if (!warmedPasses) { warmedPasses = true; [brightMat, blurMat, shaftMat, compMat].forEach((m) => { quad.material = m; renderer.setRenderTarget(null); renderer.compile(quadScene, quadCam); renderer.setRenderTarget(hdr); }); }   // the post passes themselves (the composite shader is the big one)
      } finally { renderer.setRenderTarget(null); renderer.debug.checkShaderErrors = dbg; }
    },
    setSamples(n) { if (n !== state.samples) { state.samples = n; W = 0; } },
    render(scene, camera, p) {
      p = p || {}; renderer.getDrawingBufferSize(size); const sw = Math.max(2, size.x), sh = Math.max(2, size.y); if (!hdr || sw !== W || sh !== H) alloc(sw, sh);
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
      const u = compMat.uniforms; u.tScene.value = hdr.texture; for (let i = 0; i < LEVELS; i++) u['tB' + i].value = lv[i].a.texture; u.tShaft.value = shaftRT.texture;
      u.uBloom.value = p.bloom == null ? 0.35 : p.bloom; u.uExposure.value = p.exposure == null ? 1 : p.exposure; u.uBlur.value = p.blur || 0; u.uVig.value = p.vig == null ? 0.4 : p.vig;
      u.uTime.value = (p.time || 0) % 100; u.uAspect.value = W / H; u.uSat.value = p.sat == null ? 1.0 : p.sat; u.uSharp.value = p.sharp || 0; u.uTexel.value.set(1 / W, 1 / H);
      u.uCA.value = p.ca || 0; u.uShaft.value = on ? p.shaft || 0 : 0; u.uFlare.value = on ? p.flare || 0 : 0; u.uGrain.value = p.grain || 0; u.uGrade.value = p.grade || 0; if (sun) u.uSun.value.set(sun.x, sun.y);
      pass(compMat, null);
    },
  };
};
