// Occlusion culling: what is in view but hidden behind a hill, a building or a grandstand is not drawn.
// (What is outside the field of view is skipped before that: src/batch.js gives every piece of scenery real bounds, trees, flowers, wheels and the pit crew test their own.)
// After the solid world is drawn, the graphics card is asked whether the bounding box of each group of objects would show a single pixel against the depth buffer (WebGL2 occlusion
// queries). A group whose box is completely covered is left out of the next frames. The answers arrive two or three frames late, so:
//  - the boxes are a few metres larger than what they hold: something is switched on before it can come round the corner
//  - hidden groups are asked about every frame, visible ones every 8th
//  - a jump of the camera (restart, camera key, garage) forgets every answer: all is drawn until fresh ones are in
// Whatever can throw a shadow into the picture (near the car) is always drawn.
window.FRCull = function (c) {
  'use strict';
  const { T, scene, renderer } = c, gl = renderer.getContext(), ok = !!(gl.createQuery && gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
  const units = [], cars = [], ask = [], off = [], stats = { units: 0, tested: 0, hidden: 0, inView: 0 }, api = { on: ok, ok, stats, units };
  const frustum = new T.Frustum(), pv = new T.Matrix4(), box = new T.Box3(), last = new T.Vector3(1e9, 0, 0), MAXQ = 90;
  let gen = 0, tick = 0, armed = false;

  function unit(o) { units.push(Object.assign({ min: new T.Vector3(), max: new T.Vector3(), q: null, wait: false, gen: -1, hidden: false, next: units.length % 8 }, o)); stats.units = units.length; return units[units.length - 1]; }
  // scenery: neighbours share one question (a question costs about as much as a small draw)
  function addScenery(list) {
    const cells = new Map();
    list.forEach((m) => {
      const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld), g = m.geometry; if (s.radius > 420) return;
      if (g.boundingBox) box.copy(g.boundingBox).applyMatrix4(m.matrixWorld); else box.setFromCenterAndSize(s.center, last.set(s.radius * 2, s.radius * 2, s.radius * 2));
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1), k = s.radius > 110 ? 'm' + m.id : Math.floor(s.center.x / 100) + ',' + Math.floor(s.center.z / 100);
      let u = cells.get(k); if (!u) cells.set(k, (u = { objs: [], b: box.clone(), tris: 0, cast: false })); u.objs.push(m); u.b.union(box); u.tris += tris; u.cast = u.cast || m.castShadow;
    });
    cells.forEach((u) => { if (u.objs.length < 2 && u.tris < 600) return; unit({ objs: u.objs, cast: u.cast, min: u.b.min.addScalar(-2.5), max: u.b.max.addScalar(2.5) }); });
    last.set(1e9, 0, 0);
  }
  // a chunk of trees or flowers: gets a flag (occ) that its own update reads
  const addChunk = (ch, half, y0, y1, cast) => unit({ chunk: ch, cast, min: new T.Vector3(ch.cx - half, y0, ch.cz - half), max: new T.Vector3(ch.cx + half, y1, ch.cz + half) });
  const addCar = (car) => cars.push(unit({ car, cast: true }));

  // ---- the questions: one invisible object at the end of the main pass; its hook draws every box itself (three's per-object work would cost more than it saves)
  const mat = new T.ShaderMaterial({ uniforms: {}, vertexShader: 'uniform vec3 uC, uS; void main(){ gl_Position = projectionMatrix * viewMatrix * vec4(uC + position * uS, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }', side: T.DoubleSide, transparent: true, colorWrite: false, depthWrite: false, depthTest: true, fog: false, toneMapped: false });
  const probe = new T.Mesh(new T.BoxGeometry(1, 1, 1), mat); probe.frustumCulled = false; probe.matrixAutoUpdate = false; probe.renderOrder = -1000; probe.userData.dyn = true; probe.name = 'occlusion'; probe.visible = false; if (ok) scene.add(probe);
  let prog = null, uC = null, uS = null;
  probe.onAfterRender = () => {
    if (!armed) return; armed = false; const p = renderer.properties.get(mat).currentProgram.program; if (p !== prog) { prog = p; uC = gl.getUniformLocation(p, 'uC'); uS = gl.getUniformLocation(p, 'uS'); }
    for (const u of ask) {
      if (!u.q) u.q = gl.createQuery();
      gl.uniform3f(uC, (u.min.x + u.max.x) / 2, (u.min.y + u.max.y) / 2, (u.min.z + u.max.z) / 2); gl.uniform3f(uS, u.max.x - u.min.x, u.max.y - u.min.y, u.max.z - u.min.z);
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, u.q); gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0); gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE); u.wait = true; u.gen = gen;
    }
    ask.length = 0;
  };

  // once per frame, after the camera moved and before the trees, flowers and wheels pick what they draw
  let start = 0;
  api.update = (camera, S, shx) => {
    ask.length = 0; armed = false; probe.visible = false; tick++; stats.tested = stats.hidden = stats.inView = 0;
    const cp = camera.position, on = api.on && ok; if (cp.distanceToSquared(last) > 225) gen++; last.copy(cp);
    camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); const reach = (shx || 40) * 1.6;
    for (const u of cars) { const p = u.car.root.position; u.min.set(p.x - 7, p.y - 1.5, p.z - 7); u.max.set(p.x + 7, p.y + 3, p.z + 7); }
    const n = units.length; start = (start + 17) % (n || 1);
    for (let k = 0; k < n; k++) {
      const u = units[(start + k) % n];
      if (u.wait && gl.getQueryParameter(u.q, gl.QUERY_RESULT_AVAILABLE)) { u.wait = false; if (u.gen === gen) u.hidden = !gl.getQueryParameter(u.q, gl.QUERY_RESULT); }
      let can = on && u.gen === gen || on && !u.hidden; if (u.gen !== gen) u.hidden = false;
      const a = u.min, b = u.max;
      if (cp.x > a.x - 1 && cp.x < b.x + 1 && cp.y > a.y - 1 && cp.y < b.y + 1 && cp.z > a.z - 1 && cp.z < b.z + 1) can = false;   // the camera is in it
      if (can && u.cast) { const dx = Math.max(a.x - S.x, 0, S.x - b.x), dz = Math.max(a.z - S.z, 0, S.z - b.z); if (dx * dx + dz * dz < reach * reach) can = false; }
      if (can && u.car && !u.car.root.visible) can = false;
      if (can) { box.min.copy(a); box.max.copy(b); can = frustum.intersectsBox(box); if (can) stats.inView++; }
      if (!can) { u.hidden = false; if (u.chunk) u.chunk.occ = false; else if (u.car) u.car.occ = false; continue; }
      if (!u.wait && ask.length < MAXQ && (u.hidden || tick >= u.next)) { ask.push(u); u.next = tick + 8; }
      if (u.hidden) stats.hidden++; if (u.chunk) u.chunk.occ = u.hidden; else if (u.car) u.car.occ = u.hidden;
    }
    stats.tested = ask.length; if (ask.length) { probe.visible = armed = true; }
  };
  // around the drawing of the frame: hidden scenery and rivals off, then exactly what was visible back on (nobody else has to know)
  const hide = (o) => { if (o.visible) { o.visible = false; off.push(o); } };
  api.begin = () => { for (const u of units) if (u.hidden) { if (u.objs) u.objs.forEach(hide); else if (u.car) hide(u.car.root); } };
  api.end = () => { for (const o of off) o.visible = true; off.length = 0; probe.visible = false; armed = false; };
  return Object.assign(api, { addScenery, addChunk, addCar, nCars: () => cars.length });
};
