// Dynamic Wet Weather (wet asphalt puddle sheen, toroidal 3D rain streaks, ground splashes, F1 rooster-tail wheel spray),
// 360° distant atmospheric Horizon Mountain Panorama ring, and toroidal sunlit Meadow Dust Motes.
// Inspired by josazar/skill-endless-scene (wet-asphalt-rain, endless-scene/horizon, meadow).
window.FRWeather = function (O) {
  'use strict';
  const { T, scene, sky, roadMat, sun, hemi, renderer, LOOK, rnd, clamp, smoke, sparks, ground } = O;
  const PI = Math.PI;
  const KEY = 'fr.weather';
  let wet = false;
  try { wet = localStorage.getItem(KEY) === 'wet'; } catch (e) {}
  if (/[?&]wet\b/i.test(location.search)) wet = true;
  else if (/[?&]dry\b/i.test(location.search)) wet = false;

  // Save dry baseline lighting & road material values so DRY <-> WET toggles cleanly live
  const dryState = {
    roadRough: roadMat.roughness,
    roadCoat: roadMat.clearcoat,
    roadCoatRough: roadMat.clearcoatRoughness,
    roadEnv: roadMat.envMapIntensity,
    roadColor: roadMat.color.clone(),
    sunI: sun.intensity,
    sunCol: sun.color.clone(),
    hemiI: hemi.intensity,
    hemiSky: hemi.color.clone(),
    hemiGnd: hemi.groundColor.clone(),
    fogCol: scene.fog ? scene.fog.color.clone() : new T.Color(0xc8d4e0),
    fogNear: scene.fog ? scene.fog.near : 300,
    fogFar: scene.fog ? scene.fog.far : 2800,
    exposure: renderer.toneMappingExposure || 1.0,
  };

  // ---- 1. Procedural standing-water puddle roughness map (skills/wet-asphalt-rain/references/water-model.md)
  //      Stretched along the driving axis (v) with wheel-rut puddle bias: dark = mirror water (rough 0.06), mid = damp satin film (0.36)
  function makePuddleMap() {
    const W = 512, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), img = g.createImageData(W, H), d = img.data;
    const h2 = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
    const vnoise = (x, y, px, py) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      const x0 = ((ix % px) + px) % px, x1 = (x0 + 1) % px;
      const y0 = ((iy % py) + py) % py, y1 = (y0 + 1) % py;
      const a = h2(x0, y0), b = h2(x1, y0), c = h2(x0, y1), e = h2(x1, y1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
    };
    const fbm = (u, v, sx, sy) => {
      let s = 0, a = 0.52, fx = sx, fy = sy;
      for (let k = 0; k < 4; k++) { s += a * vnoise(u * fx, v * fy, fx, fy); fx *= 2; fy *= 2; a *= 0.5; }
      return s;
    };
    for (let y = 0; y < H; y++) {
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const wx = fbm(u, v, 4, 2) - 0.5, wy = fbm(u + 0.37, v + 0.19, 4, 2) - 0.5;
        const field = fbm(u + wx * 0.24, v + wy * 0.18, 6, 3);
        // Subtle wheel-rut water bias along twin racing tracks
        const rut = Math.exp(-Math.pow((u - 0.28) * 6.5, 2)) + Math.exp(-Math.pow((u - 0.72) * 6.5, 2));
        const water = clamp((field + rut * 0.14 - 0.50) * 4.5, 0, 1);
        // Puddle = very smooth (0.06), soaked damp halo = satin (0.34..0.52)
        const rough = Math.round((0.46 - water * 0.40) * 255);
        const idx = (y * W + x) * 4;
        d[idx] = d[idx + 1] = d[idx + 2] = rough; d[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new T.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  }
  const puddleTex = makePuddleMap();

  // ---- 2. 360° Atmospheric Horizon Mountain Panorama Ring (skills/endless-scene/subskills/horizon)
  function buildHorizon() {
    const W = 2048, H = 320, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const fogC = dryState.fogCol, sunC = dryState.sunCol;
    const mixRGB = (c1, c2, k, a) => `rgba(${Math.round((c1.r * (1 - k) + c2.r * k) * 255)},${Math.round((c1.g * (1 - k) + c2.g * k) * 255)},${Math.round((c1.b * (1 - k) + c2.b * k) * 255)},${a})`;
    const ridge = (seed, amp, baseH, freq, colTop, colBot) => {
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) {
        const a = (x / W) * PI * 2;
        const h = baseH
          + Math.sin(a * freq + seed) * amp * 0.48
          + Math.sin(a * (freq * 2 + 1) + seed * 1.9) * amp * 0.28
          + Math.sin(a * (freq * 4 + 3) + seed * 3.1) * amp * 0.14
          + Math.cos(a * (freq * 7 + 2) - seed * 2.4) * amp * 0.08;
        g.lineTo(x, H - Math.max(12, h));
      }
      g.lineTo(W, H); g.closePath();
      const grad = g.createLinearGradient(0, H - baseH - amp, 0, H);
      grad.addColorStop(0, colTop); grad.addColorStop(0.7, colBot); grad.addColorStop(1, mixRGB(fogC, fogC, 0, 0.92));
      g.fillStyle = grad; g.fill();
    };
    const deep = fogC.clone().multiplyScalar(0.55);
    const mid = fogC.clone().multiplyScalar(0.68);
    const near = fogC.clone().multiplyScalar(0.45);
    // 3 distant mountain ridge silhouettes with baked aerial perspective
    ridge(1.2, 115, 130, 5, mixRGB(deep, sunC, 0.22, 0.58), mixRGB(fogC, deep, 0.25, 0.72));
    ridge(3.8, 88, 95, 8, mixRGB(mid, sunC, 0.14, 0.72), mixRGB(fogC, mid, 0.35, 0.84));
    ridge(6.4, 58, 62, 11, mixRGB(near, fogC, 0.3, 0.85), mixRGB(fogC, near, 0.25, 0.94));
    const tex = new T.CanvasTexture(cv);
    tex.encoding = T.sRGBEncoding; tex.wrapS = T.RepeatWrapping; tex.wrapT = T.ClampToEdgeWrapping;
    const cyl = new T.CylinderGeometry(2350, 2350, 520, 72, 1, true);
    const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.78, side: T.BackSide, fog: false, depthWrite: false });
    const mesh = new T.Mesh(cyl, mat);
    mesh.position.y = 140;
    mesh.renderOrder = -2;
    mesh.userData.dyn = true; scene.add(mesh);
    return { mesh, mat };
  }
  const horizon = buildHorizon(), NIGHT = window.FRCircuits && window.FRCircuits.current.look.night ? 0.2 : 1;   // rain at night: the grey stays dark
  if (window.FRCircuits && window.FRCircuits.current.env && window.FRCircuits.current.env.horizon === 0) horizon.mesh.visible = false;   // open sea, a skyline or mesas close the view instead

  // ---- 3. Toroidal 3D Rain Streaks Volume (skills/wet-asphalt-rain/references/rain.md)
  const RAIN_N = 1200, R_BOX_XZ = 44, R_BOX_Y = 20;
  const rainSeeds = new Float32Array(RAIN_N * 4); // x0, y0, z0, speedMul
  for (let i = 0; i < RAIN_N; i++) {
    rainSeeds[i * 4] = (Math.random() - 0.5) * R_BOX_XZ;
    rainSeeds[i * 4 + 1] = Math.random() * R_BOX_Y;
    rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * R_BOX_XZ;
    rainSeeds[i * 4 + 3] = 0.82 + Math.random() * 0.38;
  }
  const rainPos = new Float32Array(RAIN_N * 6);
  const rainGeo = new T.BufferGeometry();
  rainGeo.setAttribute('position', new T.BufferAttribute(rainPos, 3));
  const rainMat = new T.LineBasicMaterial({ color: 0xcbe0f5, transparent: true, opacity: 0.34, depthWrite: false });
  const rainLines = new T.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);

  // ---- 4. Ground Rain Splashes (short-lived splash ticks on wet asphalt ahead of camera)
  const SPL_N = 96;
  const splPos = new Float32Array(SPL_N * 3), splAge = new Float32Array(SPL_N);
  for (let i = 0; i < SPL_N; i++) splAge[i] = Math.random();
  const splGeo = new T.BufferGeometry();
  splGeo.setAttribute('position', new T.BufferAttribute(splPos, 3));
  const splCv = document.createElement('canvas'); splCv.width = 64; splCv.height = 64;
  {
    const g = splCv.getContext('2d');
    g.strokeStyle = 'rgba(220,238,255,0.75)'; g.lineWidth = 3;
    g.beginPath(); g.arc(32, 32, 22, 0, PI * 2); g.stroke();
    g.fillStyle = 'rgba(235,245,255,0.6)'; g.beginPath(); g.arc(32, 32, 5, 0, PI * 2); g.fill();
  }
  const splTex = new T.CanvasTexture(splCv);
  const splMat = new T.PointsMaterial({ map: splTex, size: 0.38, transparent: true, opacity: 0.45, depthWrite: false, color: 0xd8ecff });
  const splPoints = new T.Points(splGeo, splMat);
  splPoints.frustumCulled = false;
  splPoints.visible = false;
  scene.add(splPoints);

  // ---- 5. Toroidal Sunlit Meadow Dust Motes (skills/meadow/references/design.md)
  const MOTE_N = 200, M_BOX_XZ = 36, M_BOX_Y = 10;
  const moteSeeds = new Float32Array(MOTE_N * 4);
  for (let i = 0; i < MOTE_N; i++) {
    moteSeeds[i * 4] = (Math.random() - 0.5) * M_BOX_XZ;
    moteSeeds[i * 4 + 1] = Math.random() * M_BOX_Y;
    moteSeeds[i * 4 + 2] = (Math.random() - 0.5) * M_BOX_XZ;
    moteSeeds[i * 4 + 3] = Math.random() * PI * 2;
  }
  const motePos = new Float32Array(MOTE_N * 3);
  const moteGeo = new T.BufferGeometry();
  moteGeo.setAttribute('position', new T.BufferAttribute(motePos, 3));
  const moteCv = document.createElement('canvas'); moteCv.width = 64; moteCv.height = 64;
  {
    const g = moteCv.getContext('2d'), gr = g.createRadialGradient(32, 32, 1, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,246,214,0.95)'); gr.addColorStop(0.45, 'rgba(255,228,164,0.45)'); gr.addColorStop(1, 'rgba(255,220,140,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  const moteTex = new T.CanvasTexture(moteCv);
  const moteMat = new T.PointsMaterial({ map: moteTex, size: 0.24, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, color: dryState.sunCol });
  const motePoints = new T.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  scene.add(motePoints);

  // Apply DRY or WET appearance live
  const HEMI_WET = 1.55;
  // under a closed sky the wet road mirrors the clouds, never the sun: in the wet version of its shader the lamp-like highlight of direct light is dropped
  { const compile = roadMat.onBeforeCompile, key = roadMat.customProgramCacheKey;
    roadMat.onBeforeCompile = function (sh, r) {
      compile.call(this, sh, r);
      if (wet) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.directSpecular *= 0.0;\n#ifdef USE_CLEARCOAT\nclearcoatSpecular *= 0.0;\n#endif');
    };
    roadMat.customProgramCacheKey = function () { return key.call(this) + (wet ? 'wet' : ''); }; }
  function applyLook() {
    if (wet) {
      roadMat.color.copy(dryState.roadColor).multiplyScalar(0.62);   // soaked asphalt is darker than dry, the shine comes from the sky on it
      roadMat.roughness = 0.22;
      roadMat.roughnessMap = puddleTex;
      roadMat.clearcoat = 1.0;
      roadMat.clearcoatRoughness = 0.1;
      roadMat.envMapIntensity = 1.25;
      roadMat.needsUpdate = true;

      sun.intensity = dryState.sunI * 0.12;   // behind the clouds: soft, almost shadowless
      sun.color.copy(dryState.sunCol).lerp(new T.Color(0x9ab4d2), 0.58);
      hemi.intensity = dryState.hemiI * HEMI_WET;
      hemi.color.copy(dryState.hemiSky).lerp(new T.Color(0x7c90a8), NIGHT < 1 ? 0 : 0.65);
      hemi.groundColor.copy(dryState.hemiGnd).lerp(new T.Color(0x28303b), 0.55);
      if (scene.fog) {
        scene.fog.color.copy(dryState.fogCol).lerp(new T.Color(0x6e7d8f).multiplyScalar(NIGHT), 0.62);
        scene.fog.near = Math.min(dryState.fogNear, 95);
        scene.fog.far = Math.min(dryState.fogFar, 1350);
      }
      renderer.toneMappingExposure = dryState.exposure * 0.94;
      horizon.mat.opacity = 0.48;
      horizon.mat.color.setHex(0x8899ad);
    } else {
      roadMat.color.copy(dryState.roadColor);
      roadMat.roughness = dryState.roadRough;
      roadMat.roughnessMap = null;
      roadMat.clearcoat = dryState.roadCoat;
      roadMat.clearcoatRoughness = dryState.roadCoatRough;
      roadMat.envMapIntensity = dryState.roadEnv;
      roadMat.needsUpdate = true;

      sun.intensity = dryState.sunI;
      sun.color.copy(dryState.sunCol);
      hemi.intensity = dryState.hemiI;
      hemi.color.copy(dryState.hemiSky);
      hemi.groundColor.copy(dryState.hemiGnd);
      if (scene.fog) {
        scene.fog.color.copy(dryState.fogCol);
        scene.fog.near = dryState.fogNear;
        scene.fog.far = dryState.fogFar;
      }
      renderer.toneMappingExposure = dryState.exposure;
      horizon.mat.opacity = 0.78;
      horizon.mat.color.setHex(0xffffff);
    }
    if (sky) scene.environment = sky.setRain(wet, scene.fog ? scene.fog.color : null);
    rainLines.visible = wet;
    splPoints.visible = wet;
    motePoints.visible = !wet;
  }

  function setWet(on) {
    wet = !!on;
    try { localStorage.setItem(KEY, wet ? 'wet' : 'dry'); } catch (e) {}
    applyLook();
    return wet;
  }

  applyLook();

  let sprayAcc = 0, rainClock = 0;
  const wrap = (v, size) => ((v % size) + size) % size - size * 0.5;

  let aiAcc = 0;
  function update(dt, nowSec, camera, S, world, cars) {
    // Keep 360° horizon panorama anchored around the camera so it never moves closer
    horizon.mesh.position.x = camera.position.x;
    horizon.mesh.position.z = camera.position.z;
    horizon.mesh.position.y = Math.max(90, S.y + 115);

    if (wet) {
      rainClock += dt;
      // 1. Toroidal 3D rain streaks stretched along fall + wind - car velocity
      const cx = camera.position.x + S.vx * 0.25, cy = camera.position.y, cz = camera.position.z + S.vz * 0.25;
      const windX = 3.2, windZ = -2.4, fallBase = -26, shutter = 0.042;
      const dxStreak = (windX - S.vx * 0.45) * shutter;
      const dzStreak = (windZ - S.vz * 0.45) * shutter;
      for (let i = 0; i < RAIN_N; i++) {
        const s0 = i * 4, spdM = rainSeeds[s0 + 3];
        const rx = wrap(rainSeeds[s0] + windX * rainClock - cx, R_BOX_XZ) + cx;
        const ry = ((rainSeeds[s0 + 1] + fallBase * spdM * rainClock - (cy - 4)) % R_BOX_Y + R_BOX_Y) % R_BOX_Y + (cy - 4);
        const rz = wrap(rainSeeds[s0 + 2] + windZ * rainClock - cz, R_BOX_XZ) + cz;
        const dyStreak = fallBase * spdM * shutter;
        const p = i * 6;
        rainPos[p] = rx; rainPos[p + 1] = ry; rainPos[p + 2] = rz;
        rainPos[p + 3] = rx + dxStreak; rainPos[p + 4] = ry + dyStreak; rainPos[p + 5] = rz + dzStreak;
      }
      rainGeo.attributes.position.needsUpdate = true;

      // 2. Ground splashes ahead of the car
      const fwx = Math.cos(S.h), fwz = -Math.sin(S.h), rtx = Math.sin(S.h), rtz = Math.cos(S.h);
      for (let i = 0; i < SPL_N; i++) {
        splAge[i] += dt * (2.6 + (i % 5) * 0.45);
        if (splAge[i] >= 1) {
          splAge[i] -= 1;
          const ahead = rnd(4, 34), across = rnd(-14, 14);
          const sx = S.x + fwx * ahead + rtx * across, sz = S.z + fwz * ahead + rtz * across;
          splPos[i * 3] = sx;
          splPos[i * 3 + 1] = (world === 'circuit' ? S.gh : ground(sx, sz)) + 0.08;
          splPos[i * 3 + 2] = sz;
        }
      }
      splGeo.attributes.position.needsUpdate = true;

      // 3. F1 Rooster-Tail Wheel Water Spray (rear tyres + lighter front mist)
      if (!S.air && S.speed > 10 && smoke) {
        const sp01 = clamp((S.speed - 10) / 55, 0, 1);
        sprayAcc += dt * (18 + sp01 * 56);
        let guard = 0;
        while (sprayAcc >= 1 && guard++ < 8) {
          sprayAcc -= 1;
          const side = Math.random() < 0.5 ? 1 : -1;
          const rear = Math.random() < 0.78;
          const wx = S.x + fwx * (rear ? -2.05 : 1.25) + rtx * side * (rear ? 0.82 : 0.86);
          const wz = S.z + fwz * (rear ? -2.05 : 1.25) + rtz * side * (rear ? 0.82 : 0.86);
          const lift = (rear ? 1.6 : 0.9) + sp01 * (rear ? 4.2 : 1.9);
          smoke.emit(
            wx + rnd(-0.15, 0.15), S.gh + (rear ? 0.25 : 0.16), wz + rnd(-0.15, 0.15),
            S.vx * 0.32 - fwx * rnd(3, 9) + rtx * side * rnd(0.4, 2.2),
            lift + rnd(0.2, 1.3),
            S.vz * 0.32 - fwz * rnd(3, 9) + rtz * side * rnd(0.4, 2.2),
            rnd(0.45, 0.95),
            rear ? rnd(0.55, 0.95) : rnd(0.32, 0.55),
            rear ? rnd(2.2, 3.8) : rnd(1.2, 2.0),
            (rear ? 0.34 : 0.2) * (0.45 + 0.55 * sp01),
            0.84, 0.90, 0.96, 1.2, 0.65
          );
          // Occasional bright water droplet streak
          if (rear && sp01 > 0.35 && sparks && Math.random() < 0.35) {
            sparks.emit(wx, S.gh + 0.3, wz, S.vx * 0.45 - fwx * rnd(6, 14) + rtx * side * rnd(0.6, 2.6), rnd(1.4, 3.8) * sp01, S.vz * 0.45 - fwz * rnd(6, 14) + rtz * side * rnd(0.6, 2.6), rnd(0.14, 0.32), 0.08, 0.03, 0.55, 0.85, 0.94, 1.0, 9, 0.4);
          }
        }
      }
      // 4. the same plume behind every rival near the camera: following a car in the rain means driving into its spray
      if (cars && smoke) {
        aiAcc = Math.min(aiAcc + dt * 26, 3);
        while (aiAcc >= 1) {
          aiAcc -= 1;
          for (const c of cars) {
            if (!c.on || c.v < 12 || c.ps >= 2) continue;
            const dx = c.x - camera.position.x, dz = c.z - camera.position.z, d2 = dx * dx + dz * dz; if (d2 > 19600 || Math.random() < d2 / 26000) continue;
            const sp = clamp((c.v - 10) / 45, 0, 1), fx = Math.cos(c.h), fz = -Math.sin(c.h), sd = Math.random() < 0.5 ? 1 : -1;
            smoke.emit(c.x - fx * 2.2 - fz * sd * 0.8, c.y + 0.3, c.z - fz * 2.2 + fx * sd * 0.8, c.vx * 0.42 + rnd(-1.4, 1.4), rnd(1.4, 3.2) + sp * 3.2, c.vz * 0.42 + rnd(-1.4, 1.4), rnd(0.7, 1.25), rnd(0.7, 1.1), rnd(3.2, 5.2), 0.3 * (0.4 + 0.6 * sp), 0.84, 0.9, 0.96, 1.1, 0.55);
          }
        }
      }
    } else {
      // Dry weather: toroidal sunlit Meadow Dust Motes anchored in world space
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      for (let i = 0; i < MOTE_N; i++) {
        const s0 = i * 4, ph = moteSeeds[s0 + 3];
        const mx = wrap(moteSeeds[s0] + Math.sin(nowSec * 0.35 + ph) * 1.4 - cx, M_BOX_XZ) + cx;
        const my = ((moteSeeds[s0 + 1] + Math.cos(nowSec * 0.45 + ph * 1.3) * 0.6 - (cy - 2.5)) % M_BOX_Y + M_BOX_Y) % M_BOX_Y + (cy - 2.5);
        const mz = wrap(moteSeeds[s0 + 2] + Math.cos(nowSec * 0.3 + ph * 0.8) * 1.4 - cz, M_BOX_XZ) + cz;
        motePos[i * 3] = mx; motePos[i * 3 + 1] = my; motePos[i * 3 + 2] = mz;
      }
      moteGeo.attributes.position.needsUpdate = true;
    }
  }

  return {
    get wet() { return wet; },
    setWet,
    toggle() { return setWet(!wet); },
    update,
  };
};
