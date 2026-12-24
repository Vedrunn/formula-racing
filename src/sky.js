// Procedural HDR sky dome (gradient into the fog colour at the horizon, HDR sun, fbm clouds, warm haze). The palette is per circuit (`look`, see src/circuits.js): golden hour,
// sunrise mist, high noon, dusk. Defaults are the original golden-hour sky.
// The same shader renders the scene background AND (through PMREM) the HDR reflection environment, so the clear-coat picks up a real sun highlight.
window.FRSky = function (T, sunDir, fogColor, renderer, look) {
  'use strict';
  look = look || {};
  const v3 = (a, d) => { const r = a || d; return new T.Vector3(r[0], r[1], r[2]); };
  const cl = look.cloud || [0.5, 0.86, 0.85];
  const uniforms = {
    uSun: { value: sunDir.clone().normalize() }, uFog: { value: fogColor.clone() }, uTime: { value: 0 },
    uMid: { value: v3(look.mid, [0.30, 0.46, 0.80]) }, uZen: { value: v3(look.zen, [0.045, 0.14, 0.42]) },
    uGlow: { value: v3(look.glow, [1.0, 0.50, 0.20]) }, uGlow2: { value: v3(look.glow2, [1.0, 0.68, 0.36]) }, uGlowK: { value: look.glowK == null ? 1 : look.glowK },
    uCloud: { value: new T.Vector3(cl[0], cl[1], cl[2]) }, uCDark: { value: v3(look.cloudDark, [0.62, 0.48, 0.42]) }, uCLit: { value: v3(look.cloudLit, [1.5, 1.05, 0.7]) }, uStars: { value: look.stars || 0 }, uDisc: { value: look.disc == null ? 1 : look.disc }, uRain: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms, side: T.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uSun, uFog, uMid, uZen, uGlow, uGlow2, uCloud, uCDark, uCLit; uniform float uTime, uGlowK, uStars, uDisc, uRain;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float h = d.y, sd = max(dot(d, uSun), 0.0);
        vec3 col = mix(uFog, uMid, smoothstep(0.0, 0.32, h)); col = mix(col, uZen, smoothstep(0.22, 0.95, h));
        col += uGlow * pow(sd, 5.0) * 0.55 * uGlowK + uGlow2 * pow(sd, 36.0) * 0.9 * uGlowK;               // warm glow around the sun
        col += vec3(1.0, 0.86, 0.62) * pow(sd, 1800.0) * 9.0 * uDisc;
        if (uStars > 0.0 && h > 0.0) { vec3 q = floor(d * 230.0); float r = fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453); vec3 f = fract(d * 230.0) - 0.5; col += vec3(0.8, 0.88, 1.0) * step(0.9965, r) * smoothstep(0.42, 0.05, length(f)) * (0.4 + 1.6 * fract(r * 913.0)) * uStars * smoothstep(0.04, 0.4, h); }                                              // the disc (HDR: blooms)
        if (h > -0.02) {
          vec2 p = d.xz / (max(h, 0.0) + 0.14) * 0.85 + vec2(uTime * 0.012, 3.1);
          float c = smoothstep(uCloud.x, uCloud.y, fbm(p * 1.4)) * smoothstep(0.0, 0.22, h);
          float lit = 0.35 + 0.9 * pow(sd, 2.5);
          vec3 cc = mix(uCDark, uCLit, lit);
          col = mix(col, cc, c * uCloud.z);
        }
        if (uRain > 0.0) {   // rain: a closed grey ceiling, darker overhead, with slow heavy patches; only a dull glow where the sun is
          vec2 p = d.xz / (max(h, 0.0) + 0.22) * 0.8 + vec2(uTime * 0.02, 1.7);
          float n = fbm(p * 1.1), m = fbm(p * 2.6 + 4.0);
          vec3 g = uFog * mix(1.0, 0.60 + 0.42 * n + 0.18 * m, smoothstep(0.0, 0.30, h)) * mix(1.0, 0.86, smoothstep(0.3, 1.0, h));
          g += uFog * 0.22 * pow(sd, 4.0);
          col = mix(col, g, uRain);
        }
        float below = smoothstep(0.0, -0.18, h); col = mix(col, uFog * vec3(0.55, 0.5, 0.38), below);              // darker ground tone for reflections
        gl_FragColor = vec4(col, uRain);   // alpha 0 = open sky: the post pass marches through this mask for the sun shafts
      }`,
  });
  const geo = new T.SphereGeometry(1000, 48, 28);
  // drawn after everything solid, at the far end of the depth range: only where the sky really shows (the cloud shader is the most expensive one on the screen)
  const domeMat = material.clone(); domeMat.uniforms = uniforms; domeMat.depthTest = true; domeMat.vertexShader = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999999; }';
  const dome = new T.Mesh(geo, domeMat); dome.renderOrder = 1000; dome.frustumCulled = false;
  const envScene = new T.Scene(); envScene.add(new T.Mesh(geo, material));
  const bake = () => { const pmrem = new T.PMREMGenerator(renderer), env = pmrem.fromScene(envScene, 0.02, 0.5, 1500); pmrem.dispose(); return env.texture; };
  const dryEnv = bake(), dryFog = uniforms.uFog.value.clone(); let rainEnv = null;
  // rain on / off: the overcast sky and the reflections that go with it (baked once, the first time it rains); returns the environment texture to use
  function setRain(on, fog) {
    uniforms.uRain.value = on ? 1 : 0; uniforms.uFog.value.copy(on && fog ? fog : dryFog);
    if (on && !rainEnv) rainEnv = bake();
    return on ? rainEnv : dryEnv;
  }
  return { dome, material, uniforms, envTexture: dryEnv, setRain, update(t) { uniforms.uTime.value = t; } };
};
