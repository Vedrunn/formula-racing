// Ground cover: instanced grass tufts and wildflower meadows. Three crossed, slightly bent cards per plant (alpha-to-coverage cut-outs from procedural blade / blossom textures),
// lit with an up-pointing normal so they match the ground they stand on, darker at the roots, wind-swept in world space, glowing when backlit by the low sun, and
// thinned + scaled away with distance. Plants live in 80 m chunks that are frustum / distance culled on the CPU; each chunk draws a random fraction of its instances
// (they are shuffled at plant time), so density falls smoothly toward the horizon.
window.FRFlora = function (c) {
  'use strict';
  const { T, scene, mkCanvas, AN, SUN_DIR } = c, rnd = (a, b) => a + Math.random() * (b - a), PI = Math.PI;
  const CH = 80, TIME = { value: 0 }, FAR = { value: 95 }, SUNW = { value: SUN_DIR.clone().normalize() };
  let densityK = 1;

  // ---- textures
  function tuftCanvas() {
    const S = 512, cv = mkCanvas(S, S), x = cv.getContext('2d'); x.clearRect(0, 0, S, S);
    const blades = []; for (let i = 0; i < 26; i++) blades.push({ bx: 256 + rnd(-70, 70), tipx: 256 + rnd(-200, 200), h: rnd(150, 470), w: rnd(11, 24), hue: rnd(-10, 14), lt: rnd(0.85, 1.15) });
    blades.sort((a, b) => a.h - b.h);
    blades.forEach((b) => {
      const by = S + 4, ty = S - b.h, cx = (b.bx + b.tipx) / 2 + (b.tipx - b.bx) * 0.18, cy = by - b.h * 0.55;
      const g = x.createLinearGradient(0, by, 0, ty); const L = b.lt;
      g.addColorStop(0, `hsl(${92 + b.hue},62%,${14 * L}%)`); g.addColorStop(0.4, `hsl(${88 + b.hue},58%,${30 * L}%)`); g.addColorStop(1, `hsl(${72 + b.hue},62%,${56 * L}%)`);
      x.fillStyle = g; x.beginPath(); x.moveTo(b.bx - b.w / 2, by); x.quadraticCurveTo(cx - b.w * 0.45, cy, b.tipx, ty); x.quadraticCurveTo(cx + b.w * 0.45, cy, b.bx + b.w / 2, by); x.closePath(); x.fill();
      x.strokeStyle = `rgba(210,235,120,${0.22 * L})`; x.lineWidth = 1.6; x.beginPath(); x.moveTo(b.bx, by); x.quadraticCurveTo(cx, cy, b.tipx, ty + 4); x.stroke();   // midrib highlight
    });
    return cv;
  }
  const FLOWERS = [   // petal colour, centre colour, petal count, head radius
    { petal: '#fbf7ec', centre: '#f0b422', n: 11, r: 15, shape: 'daisy' },
    { petal: '#ffd21c', centre: '#d98a10', n: 7, r: 13, shape: 'cup' },
    { petal: '#e0241b', centre: '#201210', n: 5, r: 19, shape: 'cup' },
    { petal: '#9a5fd0', centre: '#f0e08a', n: 6, r: 14, shape: 'daisy' },
  ];
  function flowerAtlas() {
    const S = 256, cv = mkCanvas(S * 2, S * 2), x = cv.getContext('2d'); x.clearRect(0, 0, S * 2, S * 2);
    FLOWERS.forEach((F, v) => {
      const ox = (v % 2) * S, oy = Math.floor(v / 2) * S; x.save(); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.translate(ox, oy);
      for (let k = 0; k < 8; k++) {   // stems with a leaf pair each, then the blossom
        const bx = 128 + rnd(-95, 95), hx = bx + rnd(-30, 30), hy = rnd(42, 150), sc = rnd(0.7, 1.15);
        x.strokeStyle = '#2f5a1c'; x.lineWidth = 2.6; x.beginPath(); x.moveTo(bx, S + 2); x.quadraticCurveTo(bx + (hx - bx) * 0.2, (S + hy) / 2, hx, hy); x.stroke();
        for (const sd of [-1, 1]) { const ly = S - (S - hy) * rnd(0.2, 0.45), lx = bx + (hx - bx) * 0.25; x.fillStyle = `hsl(${96 + rnd(-8, 8)},50%,${rnd(22, 34)}%)`; x.beginPath(); x.ellipse(lx + sd * 14, ly, 15, 4.5, sd * -0.5, 0, PI * 2); x.fill(); }
        const r = F.r * sc; x.save(); x.translate(hx, hy);
        for (let p = 0; p < F.n; p++) { const a = (p / F.n) * PI * 2 + k; x.save(); x.rotate(a); x.fillStyle = F.petal; x.beginPath(); if (F.shape === 'daisy') x.ellipse(r * 0.95, 0, r * 0.9, r * 0.27, 0, 0, PI * 2); else x.ellipse(r * 0.6, 0, r * 0.75, r * 0.62, 0, 0, PI * 2); x.fill(); x.restore(); }
        x.fillStyle = F.centre; x.beginPath(); x.arc(0, 0, r * (F.shape === 'daisy' ? 0.42 : 0.3), 0, PI * 2); x.fill(); x.fillStyle = 'rgba(0,0,0,0.18)'; x.beginPath(); x.arc(r * 0.08, r * 0.08, r * 0.2, 0, PI * 2); x.fill(); x.restore();
      }
      x.restore();
    });
    return cv;
  }
  // canvas -> DataTexture whose fully transparent texels carry a leaf green (a canvas stores them as black, which would fringe every card edge dark once mip-mapped)
  const mkTex = (cv, bleed) => {
    const w = cv.width, h = cv.height, src = cv.getContext('2d').getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, a = src[i + 3]; if (a < 10) { out[o] = bleed[0]; out[o + 1] = bleed[1]; out[o + 2] = bleed[2]; out[o + 3] = a; } else { out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2]; out[o + 3] = a; } }
    const t = new T.DataTexture(out, w, h, T.RGBAFormat); t.encoding = T.sRGBEncoding; t.anisotropy = Math.min(8, AN); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.needsUpdate = true; return t;
  };
  const TUFT_TEX = mkTex(tuftCanvas(), [74, 112, 36]), FLOWER_TEX = mkTex(flowerAtlas(), [62, 98, 36]);

  // ---- geometry: three cards 60 degrees apart, three rows each so the wind can bend them; uv.y = 0 at the root
  function cardGeo(w, h, uvx, uvy, uvs) {
    const pos = [], uv = [], nor = [], hh = [], idx = []; let vb = 0;
    for (let q = 0; q < 3; q++) {
      const a = (q * PI) / 3, cx = Math.cos(a), cz = Math.sin(a), nx = -cz, nz = cx;
      for (let r = 0; r < 3; r++) {
        const f = r / 2, bend = 0.16 * h * f * f;
        for (let s = 0; s < 2; s++) { const l = (s - 0.5) * w * (1 - 0.18 * f); pos.push(cx * l + nx * bend, h * f, cz * l + nz * bend); uv.push(uvx + s * uvs, uvy + f * uvs); nor.push(0, 1, 0); hh.push(f); }
      }
      for (let r = 0; r < 2; r++) { const a0 = vb + r * 2; idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2); }
      vb += 6;
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('aH', new T.Float32BufferAttribute(hh, 1)); g.setIndex(idx); return g;
  }
  const GEO = { tuft: cardGeo(0.62, 0.46, 0, 0, 1), flower: cardGeo(0.5, 0.5, 0, 0, 0.5) };   // the four flower colours share one mesh: aOff picks the quarter of the atlas

  // ---- materials (one per texture, shared by all chunks)
  function patch(mat, flower) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = TIME; sh.uniforms.uFar = FAR; sh.uniforms.uSunW = SUNW;
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>' + (flower ? '\n  vUv += aOff;' : '')).replace('#include <common>', `#include <common>\nuniform float uTime, uFar; attribute float aH; ${flower ? 'attribute vec2 aOff;' : ''} varying float vH; varying vec3 vWPos;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float dd = distance(ip, cameraPosition);
          float fade = 1.0 - smoothstep(uFar * 0.66, uFar, dd), h01 = aH;
          float ph = uTime * 1.6 + ip.x * 0.19 + ip.z * 0.15; vec3 wW = vec3(sin(ph) * 0.55 + sin(ph * 2.3 + 1.3) * 0.25 + 0.35, 0.0, cos(ph * 0.8) * 0.3 + 0.12) * 0.11 * h01 * h01;
          float s2 = dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz); transformed += vec3(dot(instanceMatrix[0].xyz, wW), dot(instanceMatrix[1].xyz, wW), dot(instanceMatrix[2].xyz, wW)) / s2;
          transformed *= fade; vH = h01; vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunW; varying float vH; varying vec3 vWPos;')
        .replace('#include <normal_fragment_begin>', T.ShaderChunk.normal_fragment_begin.replace('normal = normal * faceDirection;', ''))   // both faces of a card share the ground's up normal
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.rgb *= mix(0.4, 1.0, smoothstep(0.0, ${flower ? '0.55' : '0.75'}, vH));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 vd = normalize(vWPos - cameraPosition); float bl = pow(max(dot(vd, uSunW), 0.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.82, 0.42) * bl * ${flower ? '0.4' : '0.6'} * smoothstep(0.1, 0.9, vH); }`);
    };
    return mat;
  }
  const MAT = {
    tuft: patch(new T.MeshStandardMaterial({ map: TUFT_TEX, alphaTest: 0.42, alphaToCoverage: true, roughness: 0.9, metalness: 0, side: T.DoubleSide, envMapIntensity: 0.45 }), false),
    flower: patch(new T.MeshStandardMaterial({ map: FLOWER_TEX, alphaTest: 0.42, alphaToCoverage: true, roughness: 0.8, metalness: 0, side: T.DoubleSide, envMapIntensity: 0.45 }), true),
  };

  // ---- ground height: bilinear on the same 6 m lattice as the landscape mesh, so tufts sit on what is drawn (not on the analytic surface between the mesh's vertices)
  const ER = c.ER, NX = Math.round((ER.x1 - ER.x0) / 6), NZ = Math.round((ER.z1 - ER.z0) / 6), SX = (ER.x1 - ER.x0) / NX, SZ = (ER.z1 - ER.z0) / NZ;
  const LH = new Float32Array((NX + 1) * (NZ + 1)).fill(NaN);
  const node = (i, j) => { const k = j * (NX + 1) + i; let v = LH[k]; if (v !== v) { v = LH[k] = c.ground(ER.x0 + i * SX, ER.z0 + j * SZ); } return v; };
  function heightAt(x, z) {
    const fx = (x - ER.x0) / SX, fz = (z - ER.z0) / SZ, i = Math.max(0, Math.min(NX - 1, Math.floor(fx))), j = Math.max(0, Math.min(NZ - 1, Math.floor(fz))), u = fx - i, v = fz - j;
    return (node(i, j) * (1 - u) + node(i + 1, j) * u) * (1 - v) + (node(i, j + 1) * (1 - u) + node(i + 1, j + 1) * u) * v;
  }

  // ---- planting: `items` = [x, z, scale, tintR, tintG, tintB, variant] flat arrays per kind (variant -1 = grass tuft, 0..3 = flower colour)
  const chunks = new Map(), M4 = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S3 = new T.Vector3(), COL = new T.Color(), UP = new T.Vector3(0, 1, 0);
  let total = 0;
  function plant(items) {
    const buckets = new Map();
    for (let n = 0; n < items.length; n += 7) {
      const x = items[n], z = items[n + 1], key = Math.floor(x / CH) * 4096 + Math.floor(z / CH); let b = buckets.get(key); if (!b) buckets.set(key, (b = { cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH, lists: [[], []] }));
      b.lists[items[n + 6] < 0 ? 0 : 1].push(n);
    }
    buckets.forEach((b) => {
      const group = new T.Group(), meshes = []; let ymin = 1e9, ymax = -1e9;
      b.lists.forEach((list, kind) => {
        if (!list.length) return;
        for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }   // shuffled: drawing the first k of them is a uniform thinning
        let geo = GEO.tuft; if (kind) { geo = new T.BufferGeometry(); Object.keys(GEO.flower.attributes).forEach((k) => geo.setAttribute(k, GEO.flower.attributes[k])); geo.setIndex(GEO.flower.index); const off = new Float32Array(list.length * 2); list.forEach((n, i) => { const v = items[n + 6]; off[i * 2] = (v % 2) * 0.5; off[i * 2 + 1] = Math.floor(v / 2) * 0.5; }); geo.setAttribute('aOff', new T.InstancedBufferAttribute(off, 2)); }
        const m = new T.InstancedMesh(geo, kind === 0 ? MAT.tuft : MAT.flower, list.length);
        list.forEach((n, i) => {
          const x = items[n], z = items[n + 1], y = heightAt(x, z) - 0.2 - 0.02, s = items[n + 2];   // the landscape mesh sits 0.18 m under ground()
          if (y < ymin) ymin = y; if (y > ymax) ymax = y;
          Q.setFromAxisAngle(UP, Math.random() * PI * 2); P.set(x, y, z); S3.set(s, s * rnd(0.85, 1.2), s); M4.compose(P, Q, S3); m.setMatrixAt(i, M4);
          COL.setRGB(items[n + 3], items[n + 4], items[n + 5]); m.setColorAt(i, COL);
        });
        m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; m.userData.n = list.length; m.userData.flower = kind > 0; group.add(m); meshes.push(m); total += list.length;
      });
      group.userData.dyn = true; meshes.forEach((m) => { m.matrixAutoUpdate = false; }); scene.add(group); chunks.set(b.cx * 8192 + b.cz, { group, meshes, cx: b.cx, cz: b.cz, cy: (ymin + ymax) / 2 + 0.3, y0: ymin, y1: ymax, half: CH / 2 + 1, rad: CH * 0.72 + 3 });
    });
  }

  // ---- per frame
  const frustum = new T.Frustum(), pv = new T.Matrix4(), sph = new T.Sphere(), stats = { chunks: 0, instances: 0 };
  function update(camera, t, world) {
    TIME.value = t % 1000; camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); stats.chunks = stats.instances = 0;
    const far = FAR.value;
    chunks.forEach((ch) => {
      const d = Math.hypot(ch.cx - camera.position.x, ch.cz - camera.position.z); sph.center.set(ch.cx, ch.cy, ch.cz); sph.radius = ch.rad;
      const vis = (!world || world === 'circuit') && d < far + ch.rad && !ch.occ && (d < ch.rad + 6 || frustum.intersectsSphere(sph)); ch.group.visible = vis; if (!vis) return;
      stats.chunks++;
      const dn = Math.max(0, d - ch.rad * 0.6), k = (1 - 0.65 * Math.min(1, Math.max(0, (dn - 30) / Math.max(1, far - 30)))) * densityK;
      ch.meshes.forEach((m) => { m.count = Math.max(0, Math.min(m.userData.n, Math.ceil(m.userData.n * (m.userData.flower ? Math.min(1, k * 1.1) : k)))); stats.instances += m.count; });
    });
  }
  return { plant, update, stats, heightAt, get count() { return total; }, setQuality(far, density) { FAR.value = far; densityK = density; }, chunks };
};
