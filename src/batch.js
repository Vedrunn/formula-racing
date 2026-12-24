// Fewer, better-culled draws. Runs once, after the whole circuit is built and before the shaders are compiled.
//  - the scenery is assembled from hundreds of small meshes (stand steps, posts, signs, gantries). Each one is a separate draw the CPU has to issue every frame, and on a mid-range
//    PC that, not the graphics card, is what limits the frame rate. Meshes that never move and share a material are baked into one mesh here; plain untextured materials that differ
//    only in colour are merged too, the colour moves into the vertices (the shading maths is the same: three multiplies the two).
//  - very large meshes (the landscape, the walls round the lap) and the tyre stacks are cut into tiles, so whatever is behind the camera is skipped. The tiles share one vertex buffer.
//  - tyre stacks get a light version of the tyre in the distance.
// Left alone: anything marked userData.dyn (it moves or is switched on and off), anything see-through (its drawing order matters) and custom shaders that read object space.
window.FRBatch = function (c) {
  'use strict';
  const { T, scene, LITE } = c, skip = new Set((c.skip || []).filter(Boolean)), info = { before: 0, merged: 0, into: 0, tiles: 0, instTiles: 0 };
  const TILE = 170, lods = [], NOOP = T.Material.prototype.onBeforeCompile, custom = (m) => m.onBeforeCompile !== NOOP;
  scene.updateMatrixWorld(true);

  // ---- what stays still
  const plain = [], inst = [];
  (function walk(o) {
    if (skip.has(o) || o.userData.dyn || !o.visible) return;
    if (o.isInstancedMesh) inst.push(o); else if (o.isMesh && o.geometry && o.geometry.attributes.position) plain.push(o);
    for (const k of o.children) walk(k);
  })(scene);
  info.before = plain.length;
  const triCount = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

  // ---- 1. small opaque meshes -> one mesh per material
  const PROPS = ['type', 'roughness', 'metalness', 'clearcoat', 'clearcoatRoughness', 'envMapIntensity', 'side', 'emissiveIntensity', 'flatShading', 'fog', 'toneMapped', 'depthWrite', 'depthTest', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'alphaTest', 'shadowSide'];
  const mergeable = (m) => m && !m.transparent && !custom(m) && !m.userData.live && (m.isMeshStandardMaterial || m.isMeshBasicMaterial) && !m.alphaTest;
  const textured = (m) => !!(m.map || m.normalMap || m.roughnessMap || m.metalnessMap || m.emissiveMap || m.aoMap || m.alphaMap || m.bumpMap || m.clearcoatMap || m.clearcoatNormalMap || m.clearcoatRoughnessMap || m.lightMap);
  const canon = new Map();
  function shared(m) {   // untextured lit materials that differ only in colour -> one white material with vertex colours
    if (!m.isMeshStandardMaterial || textured(m)) return null;
    const k = PROPS.map((p) => m[p]).join('|') + '|' + m.emissive.getHex(); let s = canon.get(k);
    if (!s) { s = m.clone(); s.color.setRGB(1, 1, 1); s.vertexColors = true; canon.set(k, s); }
    return s;
  }
  const groups = new Map(), box = new T.Box3(), ctr = new T.Vector3();
  plain.forEach((o) => {
    const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
    if (o.renderOrder !== 0 || o.children.length || g.morphAttributes.position || !g.attributes.normal || !mats.every(mergeable) || triCount(g) > 6000 || o.customDepthMaterial) return;
    if (Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute)) return;
    const total = g.index ? g.index.count : g.attributes.position.count, parts = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
    if (parts.some((p) => !mats[p.materialIndex] || (textured(mats[p.materialIndex]) && !g.attributes.uv))) return;
    box.setFromObject(o).getCenter(ctr);
    parts.forEach((p) => {
      const src = mats[p.materialIndex], s = shared(src), mat = s || src, vc = s ? true : !!src.vertexColors, uv = !s && textured(src);
      const key = mat.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : ''); let G = groups.get(key); if (!G) groups.set(key, (G = { mat, vc, uv, cast: o.castShadow, recv: o.receiveShadow, items: [], tris: 0 }));
      const count = Math.min(p.count, total - p.start); G.items.push({ o, start: p.start, count, src, tint: s ? src.color : null, x: ctr.x, z: ctr.z }); G.tris += count / 3;
    });
    o.userData.batched = true;
  });
  const v = new T.Vector3(), nm = new T.Matrix3();
  function build(G, items) {
    let n = 0; items.forEach((i) => (n += i.count));
    const maps = [], pos = [], nor = [], col = [], uv = [], idx = new Uint32Array(n); let vb = 0, w = 0;
    items.forEach((it) => {   // vertices are copied only when used, so a part of a box brings only its own corners
      const g = it.o.geometry, A = g.attributes, ix = g.index, M = it.o.matrixWorld, flip = M.determinant() < 0, seen = new Map(); nm.getNormalMatrix(M);
      const own = it.src.vertexColors && A.color, t = it.tint;
      for (let k = 0; k < it.count; k += 3) for (let q = 0; q < 3; q++) {
        const e = it.start + k + (flip && q ? 3 - q : q), i = ix ? ix.getX(e) : e; let j = seen.get(i);
        if (j === undefined) {
          j = vb++; seen.set(i, j); v.fromBufferAttribute(A.position, i).applyMatrix4(M); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(A.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
          if (G.vc) { let r = 1, gg = 1, b = 1; if (own) { r = own.getX(i); gg = own.getY(i); b = own.getZ(i); } if (t) { r *= t.r; gg *= t.g; b *= t.b; } col.push(r, gg, b); }
          if (G.uv) uv.push(A.uv.getX(i), A.uv.getY(i));
        }
        idx[w++] = j;
      }
    });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    if (G.vc) g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); if (G.uv) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(new T.BufferAttribute(vb < 65536 ? new Uint16Array(idx) : idx, 1)); g.computeBoundingSphere();
    const m = new T.Mesh(g, G.mat); m.castShadow = G.cast; m.receiveShadow = G.recv; m.matrixAutoUpdate = false; m.name = 'batch'; scene.add(m); info.into++;
  }
  groups.forEach((G) => {
    if (G.tris < 5000) { build(G, G.items); return; }   // a small group is one draw; a heavy one is cut into tiles so it can be culled
    const cells = new Map(); G.items.forEach((i) => { const k = Math.floor(i.x / (TILE * 2)) + ',' + Math.floor(i.z / (TILE * 2)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }); cells.forEach((l) => build(G, l));
  });
  plain.forEach((o) => { if (o.userData.batched && o.parent) { o.parent.remove(o); info.merged++; } });

  // ---- 2. big meshes -> tiles that share the vertex buffers (only the index list is cut)
  function tile(o, size) {
    const g = o.geometry, P = g.attributes.position, ix = g.index, n = ix ? ix.count : P.count, cells = new Map(), M = o.matrixWorld;
    for (let k = 0; k < n; k += 3) {
      const a = ix ? ix.getX(k) : k, b = ix ? ix.getX(k + 1) : k + 1, d = ix ? ix.getX(k + 2) : k + 2; v.set((P.getX(a) + P.getX(b) + P.getX(d)) / 3, (P.getY(a) + P.getY(b) + P.getY(d)) / 3, (P.getZ(a) + P.getZ(b) + P.getZ(d)) / 3).applyMatrix4(M);
      const key = Math.floor(v.x / size) * 4096 + Math.floor(v.z / size); let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(a, b, d);
    }
    if (cells.size < 2) return;
    cells.forEach((l) => {
      const h = new T.BufferGeometry(); Object.keys(g.attributes).forEach((k) => h.setAttribute(k, g.attributes[k])); h.setIndex(new T.BufferAttribute(P.count < 65536 ? new Uint16Array(l) : new Uint32Array(l), 1));
      box.makeEmpty(); for (let k = 0; k < l.length; k++) box.expandByPoint(v.fromBufferAttribute(P, l[k])); h.boundingBox = box.clone(); h.boundingSphere = box.getBoundingSphere(new T.Sphere()); h.boundingSphere.radius += 1;
      const m = new T.Mesh(h, o.material); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.matrixAutoUpdate = false; m.matrix.copy(M); m.name = 'tile'; scene.add(m); m.updateMatrixWorld(true); info.tiles++;
    });
    o.parent.remove(o);
  }
  plain.forEach((o) => {
    if (o.userData.batched || Array.isArray(o.material) || o.children.length || o.geometry.morphAttributes.position) return; const t = triCount(o.geometry); if (t < 9000) return;
    box.setFromObject(o); const ext = Math.max(box.max.x - box.min.x, box.max.z - box.min.z); if (ext < TILE * 1.5) return;
    tile(o, ext > 3000 ? 1400 : t > 60000 ? 240 : 420);
  });

  // ---- 3. instanced rows: real bounds so they can be culled; heavy ones are cut into tiles, with a light far version when one is given (userData.far)
  const m4 = new T.Matrix4(), sph = new T.Sphere();
  const boundsOf = (g, mats) => { if (!g.boundingSphere) g.computeBoundingSphere(); box.makeEmpty(); mats.forEach((q) => { sph.copy(g.boundingSphere).applyMatrix4(q); box.expandByPoint(v.copy(sph.center).addScalar(sph.radius)); box.expandByPoint(v.copy(sph.center).addScalar(-sph.radius)); }); const s = box.getBoundingSphere(new T.Sphere()); s.radius += 0.5; s.box = box.clone(); return s; };
  const shell = (g, s) => { const h = new T.BufferGeometry(); Object.keys(g.attributes).forEach((k) => h.setAttribute(k, g.attributes[k])); if (g.index) h.setIndex(g.index); h.boundingSphere = s; h.boundingBox = s.box; return h; };   // of all the instances together
  inst.forEach((o) => {
    if (!o.count || o.children.length || Object.values(o.geometry.attributes).some((a) => a.isInstancedBufferAttribute)) return;
    const n = o.count, tris = n * triCount(o.geometry), mats = []; for (let i = 0; i < n; i++) { o.getMatrixAt(i, m4); mats.push(m4.clone()); }
    if (tris < 12000 || n < 24) { o.geometry = shell(o.geometry, boundsOf(o.geometry, mats)); o.frustumCulled = true; return; }
    const cells = new Map(); let size = o.userData.far ? 75 : TILE;
    for (;; size *= 1.5) {   // tiles big enough to be worth a draw of their own
      cells.clear(); mats.forEach((q, i) => { const k = Math.floor(q.elements[12] / size) * 4096 + Math.floor(q.elements[14] / size); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
      if (tris / cells.size > 4500 || cells.size < 3) break;
    }
    cells.forEach((l) => {
      const s = boundsOf(o.geometry, l.map((i) => mats[i])), mk = (g) => { const m = new T.InstancedMesh(shell(g, s), o.material, l.length); l.forEach((i, k) => m.setMatrixAt(k, mats[i])); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.name = 'itile'; return m; };
      const near = mk(o.geometry); if (o.instanceColor) { const a = o.instanceColor, arr = new Float32Array(l.length * 3); l.forEach((i, k) => { arr[k * 3] = a.getX(i); arr[k * 3 + 1] = a.getY(i); arr[k * 3 + 2] = a.getZ(i); }); near.instanceColor = new T.InstancedBufferAttribute(arr, 3); }
      near.matrixAutoUpdate = false; near.matrix.copy(o.matrixWorld); scene.add(near); near.updateMatrixWorld(true); info.instTiles++;
      if (o.userData.far !== undefined) {
        let far = null; if (o.userData.far) { far = new T.InstancedMesh(shell(o.userData.far, s), o.material, 0); far.count = l.length; far.instanceMatrix = near.instanceMatrix; far.instanceColor = near.instanceColor; far.castShadow = o.castShadow; far.receiveShadow = o.receiveShadow; far.name = 'itileFar'; far.matrixAutoUpdate = false; far.matrix.copy(near.matrix); scene.add(far); far.updateMatrixWorld(true); }
        lods.push({ near, far, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, d: (o.userData.farAt || 60) * (LITE ? 0.6 : 1), max: o.userData.farHide || 1e9 });
      }
    });
    o.parent.remove(o);
  });

  // ---- 4. what is left and still never moves: no matrix work per frame, and empty groups go
  plain.concat(inst).forEach((o) => { if (o.parent) o.matrixAutoUpdate = false; });
  (function prune(o) { if (o.userData.dyn || skip.has(o)) return; for (const k of o.children.slice()) prune(k); if (o.parent && o.type === 'Group' && !o.children.length) o.parent.remove(o); })(scene);   // an empty group inside something that moves is a joint (the mechanics' hips and shoulders): hands off

  // three walks the whole scene for every picture to refresh positions: whatever can never move is left out of that walk
  { const still = (o) => o.visible && !o.userData.dyn && !skip.has(o) && !o.isLight && !o.isCamera && o.children.every(still); scene.updateMatrixWorld(true); scene.children.forEach((o) => { if ((o.isMesh || o.isGroup) && still(o)) { o.matrixWorldAutoUpdate = false; info.still = (info.still || 0) + 1; } }); }

  const parts = scene.children.filter((o) => o.name === 'batch' || o.name === 'tile' || o.name === 'itile' || o.name === 'itileFar');
  return {
    info, parts,   // parts: what src/cull.js may hide
    update(camera) {
      const p = camera.position; for (let i = 0; i < lods.length; i++) { const l = lods[i], d = Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) - l.r, near = d < l.d; l.near.visible = near || (!l.far && d < l.max); if (l.far) l.far.visible = !near && d < l.max; }
    },
    showAll() { lods.forEach((l) => { l.near.visible = true; if (l.far) l.far.visible = true; }); },   // loading screen: both versions compiled
  };
};

// The rivals' wheels: 9 cars x 4 wheels x 3 parts would be 108 draws (and as many again for the shadows). All tyres of one size and compound are drawn together instead, likewise rims and
// brake ducts. The cars keep their own wheel meshes as invisible handles (the game turns those); their positions are copied here once per frame.
window.FRWheelPool = function (T, scene, max) {
  'use strict';
  const pools = new Map(), cars = [], frustum = new T.Frustum(), pv = new T.Matrix4(), sph = new T.Sphere(), M = new T.Matrix4(), FLIP = new T.Matrix4().makeScale(1, 1, -1), mirrored = new Map();
  const mirror = (g) => { let m = mirrored.get(g); if (!m) { m = g.clone().applyMatrix4(FLIP); const ix = m.index; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } mirrored.set(g, m); } return m; };
  function put(geo, mat, mtx, cast) {
    const k = geo.id + '_' + (mat.map ? mat.map.id : mat.id); let p = pools.get(k);
    if (!p) { const m = new T.InstancedMesh(geo, mat, max * 4); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = true; m.userData.dyn = true; scene.add(m); pools.set(k, (p = { m, n: 0 })); }
    if (p.n < max * 4) p.m.setMatrixAt(p.n++, mtx);
  }
  return {
    pools,
    add(car) { cars.push(car); car.root.matrixWorldAutoUpdate = false;   /* update() below does it, once */ car.wheels.forEach((w) => { w.ty.visible = w.rim.visible = w.duct.visible = false; }); const mm = car.meshes; car.small = ['dark', 'ti', 'exh', 'helmet', 'visor'].map((k) => mm[k]).filter(Boolean); ['dark', 'visor'].forEach((k) => { if (mm[k]) mm[k].castShadow = false; }); },
    update(camera, S, shx) {
      camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); pools.forEach((p) => { p.n = 0; });
      const cp = camera.position, reach = (shx || 40) * 1.6;
      for (const c of cars) {
        if (!c.root.visible) continue; c.root.updateMatrixWorld(); const r = c.root.position, d = Math.hypot(r.x - cp.x, r.y - cp.y, r.z - cp.z); sph.center.copy(r); sph.radius = 4;
        const near = Math.hypot(r.x - S.x, r.z - S.z) < reach; if (!near && (c.occ || !frustum.intersectsSphere(sph))) continue;
        const fine = d < 90; if (c.fine !== fine) { c.fine = fine; c.small.forEach((m) => { m.visible = fine || m === c.meshes.helmet && d < 160; }); }   // mirrors, halo and exhaust are smaller than a pixel or two out there
        for (const w of c.wheels) {
          if (!w.pivot.visible) continue; put(w.ty.geometry, w.ty.material, w.ty.matrixWorld, true); put(w.rim.geometry, w.rim.material, w.rim.matrixWorld, true);
          if (d < 60) { if (w.sd < 0) put(mirror(w.duct.geometry), w.duct.material, M.multiplyMatrices(w.duct.matrixWorld, FLIP), false); else put(w.duct.geometry, w.duct.material, w.duct.matrixWorld, false); }
        }
      }
      pools.forEach((p) => { p.m.count = p.n; p.m.visible = p.n > 0; if (p.n) { p.m.instanceMatrix.updateRange.count = p.n * 16; p.m.instanceMatrix.needsUpdate = true; } });
    },
  };
};
