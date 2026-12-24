// Pit lane for the circuit: asphalt lane that peels off the start straight, pit wall with sponsor panels and a timing screen, a painted box, signage, exit lights,
// a twelve-man crew and the stop itself (stop in the box -> jacks, wheel guns, fresh tyres -> lollipop green). Built from game.js with a context object.
//
// Frames: the "lane frame" is (f, l): f along the track tangent at the box, l along the right vector. worldAt(f, l) is relative to the car's box centre (l = 0 is the lane centre);
// P(f, lateral) is relative to the track centre line. A three.js yaw y turns local +x towards (cos y, -sin y); laneYaw(a, b) gives the yaw that faces the lane-frame direction (a, b).
(function () {
  window.FRPit = function (c) {
    const { T, scene, PIT, TR, VR, NS, SUB, HALF, BARR, barV, pitK, ground, sstep, clamp, lerp, rnd, mkCanvas, finish, roadMat, sponsorBoard, adMat, concMat, toast, AUD, getCar, angDiff, NB, CMP } = c;
    const PI = Math.PI, NSV = NS * SUB, root = new T.Group(); scene.add(root);
    const BOX = TR[PIT.BOX], HDG = Math.atan2(-BOX.tz, BOX.tx), LANE_C = (PIT.IN + (BARR[PIT.BOX] - 0.4)) / 2, BH = BOX.h;
    const laneIn = (u) => lerp(HALF - 0.4, PIT.IN, pitK(u)), laneOut = (u) => lerp(HALF + 0.3, barV(Math.round(u * SUB) % NSV, 1) - 0.4, pitK(u));
    const P = (f, lateral) => ({ x: BOX.x + BOX.tx * f + BOX.rx * lateral, z: BOX.z + BOX.tz * f + BOX.rz * lateral });
    const worldAt = (f, l) => P(f, LANE_C + l);
    const laneYaw = (a, b) => Math.atan2(-(BOX.tz * a + BOX.rz * b), BOX.tx * a + BOX.rx * b);

    // ---------------------------------------------------------------- ribbons between two visual-sample indices
    function strip(v0, v1, edge, uvf, mat) { // edge(v) -> [x0,y0,z0, x1,y1,z1]; uvf(v) -> [u0,v0,u1,v1]
      const pos = [], uv = [], idx = []; let n = 0;
      for (let v = v0; v <= v1; v++) { const e = edge(v), u = uvf(v); pos.push(e[0], e[1], e[2], e[3], e[4], e[5]); uv.push(u[0], u[1], u[2], u[3]); if (v > v0) idx.push(n - 2, n, n - 1, n - 1, n, n + 1); n += 2; }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      if (g.attributes.normal.getY(Math.floor(g.attributes.normal.count / 2)) < 0 && mat.userData.up) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
      const m = new T.Mesh(g, mat); m.receiveShadow = true; root.add(m); return m;
    }
    const lat = (v, l, y) => { const t = VR[v]; return [t.x + t.rx * l, t.h + y, t.z + t.rz * l]; };

    // ---------------------------------------------------------------- the lane: asphalt and edge lines
    const laneMat = roadMat.clone(); laneMat.color.setRGB(0.86, 0.88, 0.95); laneMat.polygonOffset = true; laneMat.polygonOffsetFactor = -2; laneMat.polygonOffsetUnits = -2; laneMat.userData.up = true; laneMat.side = T.DoubleSide;
    const whiteMat = new T.MeshStandardMaterial({ color: 0xF3EEE2, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: T.DoubleSide }); whiteMat.userData.up = true;
    const V0 = PIT.E0 * SUB, V1 = PIT.X1 * SUB;
    strip(V0, V1, (v) => { const u = v / SUB, a = laneIn(u), b = pitK(u) < 0.004 ? a : laneOut(u); return [...lat(v, a, 0.006), ...lat(v, b, 0.006)]; }, (v) => [0, v / 4.5, 0.8, v / 4.5], laneMat);
    [[0.2, 0.46, true], [-0.56, -0.3, false]].forEach(([o0, o1, inner]) => strip(V0, V1, (v) => {
      const u = v / SUB, k = pitK(u); if (k < 0.5) { const a = laneIn(u); return [...lat(v, a, 0.002), ...lat(v, a, 0.002)]; }
      const base = inner ? laneIn(u) : laneOut(u); return [...lat(v, base + o0, 0.012), ...lat(v, base + o1, 0.012)];
    }, () => [0, 0, 1, 1], whiteMat));

    // ---------------------------------------------------------------- pit wall: concrete, a cream top, sponsor panels on the track side
    const W0 = PIT.WALL0, W1 = PIT.WALL1, WV0 = PIT.E1 * SUB, WV1 = PIT.X0 * SUB, topMat = new T.MeshStandardMaterial({ color: 0xcfc9b8, roughness: 0.7, side: T.DoubleSide });
    strip(WV0, WV1, (v) => [...lat(v, W0, -0.3), ...lat(v, W0, 1.0)], (v) => [v / SUB / 2, 0, v / SUB / 2, 0.72], concMat);
    strip(WV0, WV1, (v) => [...lat(v, W1, 1.0), ...lat(v, W1, -0.3)], (v) => [v / SUB / 2, 0.72, v / SUB / 2, 0], concMat);
    strip(WV0, WV1, (v) => [...lat(v, W0, 1.0), ...lat(v, W1, 1.0)], () => [0, 0, 1, 1], topMat);
    strip(WV0, WV1, (v) => [...lat(v, W0 - 0.03, 0.14), ...lat(v, W0 - 0.03, 0.92)], (v) => { const u = -(v / SUB * 2) / (3.4 * 0.78 / 1.06 * NB); return [u, 0, u, 1]; }, adMat);
    const endM = new T.MeshStandardMaterial({ color: 0xb7b2a6, roughness: 0.85 });
    [WV0, WV1].forEach((v) => { const t = VR[v], g = new T.Mesh(new T.BoxGeometry(0.9, 1.3, W1 - W0 + 0.5), endM); g.position.set(t.x + t.rx * (W0 + W1) / 2, t.h + 0.35, t.z + t.rz * (W0 + W1) / 2); g.rotation.y = Math.atan2(-t.tz, t.tx); g.castShadow = true; root.add(g); });

    // ---------------------------------------------------------------- canvases (fonts are preloaded before boot)
    const cvTex = (w, h, draw) => { const cv = mkCanvas(w, h), x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); draw(x, w, h); const tex = finish(cv); tex.needsUpdate = true; return tex; };
    const font = (wt, sz, f) => `${wt} ${sz}px "${f || 'Montserrat'}", sans-serif`;
    // road paint, drawn "upright for a driver looking along the lane": canvas up = forward (+f), canvas right = +l
    const boxTex = cvTex(512, 1024, (x, w, h) => {
      x.strokeStyle = '#F3EEE2'; x.lineWidth = 14; x.strokeRect(20, 20, w - 40, h - 40); x.fillStyle = '#E10600'; x.fillRect(20, 20, w - 40, 30);
      x.fillStyle = '#F3EEE2'; x.font = font(800, 210, 'Montserrat'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('5', w / 2, 250); x.fillStyle = '#FFD23F'; x.font = font(800, 56, 'Montserrat'); x.fillText('BOX', w / 2, h - 110);
      for (const [cx, cy] of [[110, 400], [110, 800], [w - 110, 400], [w - 110, 800]]) { x.strokeStyle = 'rgba(243,238,226,0.85)'; x.lineWidth = 7; x.beginPath(); x.moveTo(cx - 28, cy); x.lineTo(cx + 28, cy); x.moveTo(cx, cy - 28); x.lineTo(cx, cy + 28); x.stroke(); }
    });
    const limTex = cvTex(512, 512, (x, w, h) => { x.beginPath(); x.arc(256, 256, 232, 0, PI * 2); x.strokeStyle = '#d0301a'; x.lineWidth = 44; x.stroke(); x.fillStyle = '#F3EEE2'; x.font = font(800, 220, 'Montserrat'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('80', 256, 266); });
    const decalAt = (tex, f, lateral, w, h) => { // w across the lane, h along it
      const p = P(f, lateral), m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
      m.rotation.set(-PI / 2, 0, -PI / 2, 'XYZ'); m.receiveShadow = true; const g = new T.Group(); g.position.set(p.x, BH + 0.022, p.z); g.rotation.y = HDG; g.add(m); root.add(g); return g;
    };
    decalAt(boxTex, 0, LANE_C, 3.7, 7.4); [-60, -22, 66].forEach((f) => decalAt(limTex, f, LANE_C, 3.0, 3.0));

    // ---------------------------------------------------------------- overhead timing screen above the pit wall at the box, entry / exit signs
    const screenTex = cvTex(1024, 336, (x, w, h) => {
      x.fillStyle = '#04070a'; x.fillRect(0, 0, w, h); x.fillStyle = '#0d1a22'; x.fillRect(10, 10, w - 20, h - 20);
      x.fillStyle = '#FFD23F'; x.font = font(800, 62, 'Montserrat'); x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText('PIT LANE · 80 KM/H', 40, 62); x.fillStyle = '#F3EEE2'; x.font = font(800, 44, 'Montserrat'); x.fillText('BOX 5  ·  FORMULA RACING', 40, 134);
      x.strokeStyle = '#FFD23F'; x.lineWidth = 5; x.beginPath(); for (let i = 0; i <= 40; i++) { const px = 40 + i * 22, py = 262 - 58 * Math.sin(i * 0.38) * Math.exp(-i * 0.02) - i * 0.6; if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.stroke();
      x.fillStyle = 'rgba(225,6,0,0.1)'; for (let i = 0; i < h; i += 6) x.fillRect(10, i, w - 20, 2);
    });
    { const p = P(0, (W0 + W1) / 2), g = new T.Group(); g.position.set(p.x, BH, p.z); g.rotation.y = HDG;   // group: +x forward, +z right
      const dark = new T.MeshStandardMaterial({ color: 0x1a1d1a, roughness: 0.4, metalness: 0.7 });
      [-2.4, 2.4].forEach((f) => { const post = new T.Mesh(new T.BoxGeometry(0.16, 4.2, 0.16), dark); post.position.set(f, 2.1, 0); post.castShadow = true; g.add(post); });
      const back = new T.Mesh(new T.BoxGeometry(5.0, 1.7, 0.18), dark); back.position.set(0, 3.55, 0.02); g.add(back);
      const scr = new T.Mesh(new T.PlaneGeometry(4.7, 1.55), new T.MeshBasicMaterial({ map: screenTex, toneMapped: false, color: new T.Color(1.35, 1.35, 1.35) })); scr.position.set(0, 3.55, -0.08); scr.rotation.y = PI; g.add(scr);   // faces the track (-z)
      const desk = new T.Mesh(new T.BoxGeometry(3.4, 0.1, 0.8), dark); desk.position.set(0, 1.12, 0.15); desk.castShadow = true; g.add(desk);
      root.add(g); }
    const signTex = (txt, sub, col) => cvTex(768, 256, (x, w, h) => { x.fillStyle = col; x.fillRect(0, 0, w, h); x.strokeStyle = '#F3EEE2'; x.lineWidth = 10; x.strokeRect(10, 10, w - 20, h - 20); x.fillStyle = '#F3EEE2'; x.font = font(800, 116, 'Montserrat'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, 100); x.font = font(700, 42, 'Montserrat'); x.fillText(sub, w / 2, 204); });
    const sign = (i, l, tex) => {
      const t = TR[((i % NS) + NS) % NS], g = new T.Group(); g.position.set(t.x + t.rx * l, t.h, t.z + t.rz * l); g.rotation.y = Math.atan2(-t.tz, t.tx);
      const pole = new T.Mesh(new T.CylinderGeometry(0.06, 0.07, 3.3, 12), new T.MeshStandardMaterial({ color: 0x9aa0a0, metalness: 0.8, roughness: 0.3 })); pole.position.y = 1.65; pole.castShadow = true; g.add(pole);
      const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
      const a = new T.Mesh(new T.PlaneGeometry(2.7, 0.9), mat); a.position.set(-0.05, 3.0, 0); a.rotation.y = -PI / 2; g.add(a);     // faces oncoming cars (-heading)
      const b = new T.Mesh(new T.PlaneGeometry(2.7, 0.9), new T.MeshStandardMaterial({ color: 0x2b3a3f, roughness: 0.6 })); b.position.set(0.05, 3.0, 0); b.rotation.y = PI / 2; g.add(b);
      root.add(g);
    };
    sign(PIT.E0 - 6, 9.6, signTex('PIT', 'PIT LANE', '#1d5fb8')); sign(PIT.X1 + 3, 9.6, signTex('PIT EXIT', 'GIVE WAY TO TRACK', '#b32a1c'));

    // exit lights on the pit wall: red while the stop is on, green otherwise (lamps face oncoming cars)
    const redOn = new T.Color(3.4, 0.25, 0.15), redOff = new T.Color(0.28, 0.04, 0.03), grnOn = new T.Color(0.3, 3.4, 0.55), grnOff = new T.Color(0.04, 0.2, 0.06);
    const lampR = new T.MeshBasicMaterial({ color: redOff.clone(), toneMapped: false }), lampG = new T.MeshBasicMaterial({ color: grnOn.clone(), toneMapped: false });
    { const t = TR[PIT.X0 - 1], g = new T.Group(); g.position.set(t.x + t.rx * (W0 + W1) / 2, t.h + 1.0, t.z + t.rz * (W0 + W1) / 2); g.rotation.y = Math.atan2(-t.tz, t.tx);
      const dark = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.5 }), post = new T.Mesh(new T.BoxGeometry(0.2, 2.4, 0.2), dark); post.position.y = 1.2; g.add(post);
      const box = new T.Mesh(new T.BoxGeometry(0.34, 1.15, 0.5), dark); box.position.y = 2.75; g.add(box);
      [[lampR, 3.1], [lampG, 2.55]].forEach(([m, y]) => { const l = new T.Mesh(new T.SphereGeometry(0.19, 20, 14), m); l.position.set(-0.14, y, 0); l.scale.set(0.6, 1, 1); g.add(l); });
      root.add(g); }
    const setLight = (green) => { lampR.color.copy(green ? redOff : redOn); lampG.color.copy(green ? grnOn : grnOff); };

    // ---------------------------------------------------------------- the crew: 4 wheel guns, 4 tyre handlers, 2 jack men, a front-wing man, the lollipop
    const gunM = new T.MeshStandardMaterial({ color: 0xd0301a, roughness: 0.35, metalness: 0.5 }), steel = new T.MeshStandardMaterial({ color: 0x9aa0a0, roughness: 0.3, metalness: 0.85 });
    // twelve men, four draws: bodies, heads, legs and arms are each one instanced mesh; the groups below only carry the pose
    const bake = (list) => { const pos = [], nor = [], col = [], idx = []; let vb = 0; const C = new T.Color(); list.forEach(([g, c, y, x, sc]) => { if (sc) g.scale(sc[0], sc[1], sc[2]); g.translate(x || 0, y || 0, 0); C.set(c); const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(C.r, C.g, C.b); } for (let i = 0; i < g.index.count; i++) idx.push(vb + g.index.getX(i)); vb += p.count; });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g; };
    const SUIT = 0x16181d, cloth = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), shell = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }), HELM = [0xF3EEE2, 0xFFD23F, 0xE10600, 0xE8501A];
    const people = [];
    const rows = [[bake([[new T.CapsuleGeometry(0.165, 0.5, 4, 12), SUIT, 1.12], [new T.CapsuleGeometry(0.15, 0.08, 3, 12), SUIT, 0.72], [new T.CylinderGeometry(0.17, 0.17, 0.07, 14, 1, true), 0xE10600, 1.0]]), cloth, 1], [bake([[new T.SphereGeometry(0.155, 20, 16), 0xffffff, 1.7], [new T.SphereGeometry(0.12, 14, 10), 0x0b0d0e, 1.72, 0.09, [0.8, 0.55, 1.1]]]), shell, 1],
      [bake([[new T.CapsuleGeometry(0.075, 0.5, 3, 8), SUIT, -0.3]]), cloth, 2], [bake([[new T.CapsuleGeometry(0.052, 0.42, 3, 8), SUIT, -0.25], [new T.SphereGeometry(0.06, 10, 8), 0xc89a78, -0.5]]), cloth, 2]]
      .map(([g, m, k]) => { const im = new T.InstancedMesh(g, m, 12 * k); im.instanceMatrix.setUsage(T.DynamicDrawUsage); im.frustumCulled = false; im.castShadow = true; im.userData.dyn = true; root.add(im); return im; });
    function makeMech(h) {
      const g = new T.Group(), piv = (y, z) => { const p = new T.Group(); p.position.set(0, y, z); g.add(p); return p; }, legs = [-1, 1].map((s) => piv(0.62, s * 0.085)), arms = [-1, 1].map((s) => piv(1.38, s * 0.23)), m = { g, legs, arms, phase: rnd(0, PI * 2) };
      rows[1].setColorAt(people.length, new T.Color(HELM[h % HELM.length])); people.push(m); return m;
    }
    function drawCrew(cam) {   // once per frame; nothing to do while the pits are out of sight
      const p = worldAt(0, 0), on = root.visible && Math.hypot(cam.position.x - p.x, cam.position.z - p.z) < 260; rows.forEach((r) => { r.visible = on; }); if (!on) return;
      people.forEach((m, i) => { m.g.updateMatrixWorld(); rows[0].setMatrixAt(i, m.g.matrixWorld); rows[1].setMatrixAt(i, m.g.matrixWorld); for (let k = 0; k < 2; k++) { rows[2].setMatrixAt(i * 2 + k, m.legs[k].matrixWorld); rows[3].setMatrixAt(i * 2 + k, m.arms[k].matrixWorld); } });
      rows.forEach((r) => { r.instanceMatrix.needsUpdate = true; });
    }
    const tyreProp = (col) => {
      const g = new T.Group(), ty = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.42, 24), new T.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.75 })); ty.rotation.x = PI / 2; g.add(ty);   // axis along local z = the car's lateral axis
      const ringMat = new T.MeshStandardMaterial({ color: col, roughness: 0.5, side: T.DoubleSide });
      [-1, 1].forEach((s) => { const r = new T.Mesh(new T.RingGeometry(0.2, 0.31, 26), ringMat); r.position.z = s * 0.212; g.add(r); const hub = new T.Mesh(new T.CylinderGeometry(0.16, 0.16, 0.02, 18), steel); hub.rotation.x = PI / 2; hub.position.z = s * 0.214; g.add(hub); });
      g.userData.ringMat = ringMat;
      g.visible = false; g.rotation.y = HDG; root.add(g); return g;
    };
    const WH = [{ f: 1.55, sd: -1 }, { f: 1.55, sd: 1 }, { f: -1.85, sd: -1 }, { f: -1.85, sd: 1 }], WL = 0.83;   // FL, FR, RL, RR: along-lane position, side (+ = garage side), lateral offset of the wheel centre
    const crew = [];
    const addMech = (role, wheel, h, st, work, yaw) => { const m = makeMech(h); root.add(m.g); const o = { role, wheel, m, st, work, yaw, pos: { f: st.f, l: st.l } }; crew.push(o); return o; };
    WH.forEach((w, i) => {
      addMech('changer', i, i, { f: -4.6 + i * 0.95, l: w.sd * 3.0 }, { f: w.f, l: w.sd * 1.7 }, laneYaw(0, -w.sd));
      addMech('handler', i, i + 1, { f: -4.6 + i * 0.95 + 0.5, l: w.sd * 3.0 }, { f: w.f - 0.2, l: w.sd * 2.75 }, laneYaw(0, -w.sd));
    });
    addMech('jackF', -1, 2, { f: 1.8, l: 3.0 }, { f: 3.5, l: 0 }, laneYaw(-1, 0)); addMech('jackR', -1, 3, { f: 2.9, l: 3.0 }, { f: -3.5, l: 0 }, laneYaw(1, 0));
    addMech('wing', -1, 0, { f: 3.9, l: 3.0 }, { f: 3.3, l: 1.35 }, laneYaw(-0.4, -0.9)); addMech('lolli', -1, 1, { f: 4.9, l: 3.0 }, { f: 6.1, l: 0.6 }, laneYaw(-1, 0));
    const place = (o, f, l, yaw, dt, speed) => { // move at a fixed speed towards (f, l); face the movement while walking, `yaw` once there
      const dx = f - o.pos.f, dl = l - o.pos.l, dist = Math.hypot(dx, dl), step = Math.min(dist, speed * dt); if (dist > 1e-4) { o.pos.f += dx / dist * step; o.pos.l += dl / dist * step; }
      const w = worldAt(o.pos.f, o.pos.l), moving = dist > 0.05; o.m.g.position.set(w.x, ground(w.x, w.z), w.z); o.m.phase += dt * (moving ? 12 : 1.4);
      const tgt = moving ? laneYaw(dx, dl) : yaw; let d = tgt - o.m.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); o.m.g.rotation.y += d * (1 - Math.exp(-14 * dt));
      const sw = moving ? 0.75 : 0.04, s = Math.sin(o.m.phase); o.m.legs[0].rotation.z = s * sw; o.m.legs[1].rotation.z = -s * sw; o.m.arms[0].rotation.z = -s * sw * 0.9; o.m.arms[1].rotation.z = s * sw * 0.9;
    };
    // mode: 'idle' = everyone in the standby row; 'ready' = wheel crews at their stations, the rest waiting; 'run' = everyone at work
    function setCrew(dt, mode) {
      crew.forEach((o) => {
        const wheelCrew = o.role === 'changer' || o.role === 'handler', atWork = mode === 'run' || (mode === 'ready' && wheelCrew);
        if (atWork) place(o, o.work.f, o.work.l, o.yaw, dt, mode === 'run' ? 9 : 6.5);
        else place(o, o.st.f, o.st.l, laneYaw(0, o.st.l > 0 ? -1 : 1), dt, 5);
      });
    }
    // props
    const guns = WH.map(() => { const g = new T.Group(), b = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.36, 10), gunM); b.rotation.z = PI / 2; g.add(b); const nose = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 0.14, 8), steel); nose.rotation.z = PI / 2; nose.position.x = 0.24; g.add(nose); const hnd = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 0.16, 8), steel); hnd.position.set(-0.05, -0.12, 0); g.add(hnd); g.visible = false; root.add(g); return g; });
    const oldTy = WH.map(() => tyreProp(0x8f8222)), newTy = WH.map(() => tyreProp(0xf2d21e));
    const jackM = new T.MeshStandardMaterial({ color: 0xE8501A, roughness: 0.45, metalness: 0.4 });
    const jacks = [1, -1].map((s) => { const g = new T.Group(), base = new T.Mesh(new T.BoxGeometry(0.6, 0.16, 0.5), jackM); base.position.y = 0.08; g.add(base); const post = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.4, 10), steel); post.position.y = 0.34; g.add(post); g.rotation.y = HDG; g.visible = false; root.add(g); const p = worldAt(s * 2.9, 0); g.position.set(p.x, BH, p.z); return g; });
    const lolliTex = (bg, txt, sz) => cvTex(256, 256, (x) => { x.fillStyle = bg; x.beginPath(); x.arc(128, 128, 120, 0, PI * 2); x.fill(); x.fillStyle = '#F3EEE2'; x.font = font(800, sz, 'Montserrat'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 130); });
    const lolli = new T.Group(); { const pole = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 2.3, 8), steel); pole.position.y = 1.15; lolli.add(pole);
      [[lolliTex('#d0301a', 'BRAKE', 60), 1], [lolliTex('#18a84a', 'GO', 92), -1]].forEach(([tx, s]) => { const d = new T.Mesh(new T.CircleGeometry(0.34, 30), new T.MeshBasicMaterial({ map: tx, toneMapped: false })); d.position.set(0, 2.4, 0.02 * s); d.rotation.y = s > 0 ? 0 : PI; lolli.add(d); }); lolli.visible = false; root.add(lolli); }
    const ease = (x) => x * x * (3 - 2 * x), seg = (t, a, b) => clamp((t - a) / (b - a));

    // ---------------------------------------------------------------- the stop
    const st = { state: 'idle', t: 0, dur: 2.2, lift: 0, cooldown: 0, count: 0, last: 0, go: false, was: false, gunLo: 0, gunHi: 0, dropped: false };
    function props(t) {
      const car = getCar(); if (!car) return;
      WH.forEach((w, i) => {
        const stg = i * 0.05, wp = worldAt(w.f, w.sd * WL), y = BH + st.lift + 0.34, out = w.sd, active = t > 0.75 + stg && t < 1.75 + stg, busy = (t > 1.0 + stg && t < 1.2 + stg) || (t > 1.45 + stg && t < 1.62 + stg);
        if (t > 0.96 + stg && !(st.gunLo & (1 << i))) { st.gunLo |= (1 << i); if (AUD && AUD.wheelGun) AUD.wheelGun(0.21); }
        if (t > 1.42 + stg && !(st.gunHi & (1 << i))) { st.gunHi |= (1 << i); if (AUD && AUD.wheelGun) AUD.wheelGun(0.19); }
        const gp = worldAt(w.f, w.sd * (WL + 0.5)); guns[i].visible = active; guns[i].position.set(gp.x, y, gp.z); guns[i].rotation.set(busy ? Math.sin(t * 95) * 0.18 : 0, laneYaw(0, -out), 0);
        const wheel = car.wheels.find((x) => x.front === (i < 2) && x.sd === w.sd); if (wheel) wheel.pivot.visible = !(t > 1.0 + stg && t < 1.5 + stg);
        const oa = ease(seg(t, 1.0 + stg, 1.45 + stg)), na = 1 - ease(seg(t, 1.0 + stg, 1.45 + stg)), op = worldAt(w.f, w.sd * (WL + 0.2 + oa * 1.7)), np = worldAt(w.f, w.sd * (WL + 0.2 + na * 1.9));
        oldTy[i].visible = t > 1.0 + stg && t < st.dur + 0.4; oldTy[i].position.set(op.x, BH + 0.34 + st.lift * (1 - oa), op.z);
        newTy[i].visible = t > 0.8 + stg && t < 1.5 + stg; newTy[i].position.set(np.x, BH + 0.34 + st.lift * (1 - na), np.z);
      });
      if (!st.dropped && t >= st.dur - 0.32) { st.dropped = true; if (AUD && AUD.jackDrop) AUD.jackDrop(); }
      jacks.forEach((j) => { j.visible = t > 0.45 && t < st.dur - 0.2; });
      const lp = worldAt(6.1, 0.6); lolli.position.set(lp.x, BH, lp.z); lolli.visible = t > 0.25;
      lolli.rotation.y = Math.atan2(-BOX.tx, -BOX.tz) + (st.go ? PI : 0);     // BRAKE faces the car (-f); once the stop is done the GO face turns to the driver
    }
    const out = { hold: false, lift: 0, active: false, over: false };
    function update(dt, S, q, thr) {
      const car = getCar(); st.cooldown = Math.max(0, st.cooldown - dt);
      const inLane = q.i >= PIT.E0 && q.i <= PIT.X1 && q.d > laneIn(q.i) + 0.6; S.inPit = inLane;
      if (inLane && !st.was) toast('PIT LANE  ·  80 KM/H'); st.was = inLane;
      out.over = inLane && S.speed > PIT.LIM;
      const ahead = (PIT.BOX - q.i) * 2;   // metres to the box along the lane (negative = passed)
      if (st.state === 'idle' || st.state === 'ready') {
        const want = inLane && ahead > -6 && ahead < 55 && st.cooldown <= 0; st.state = want ? 'ready' : 'idle'; setCrew(dt, st.state === 'ready' ? 'ready' : 'idle');
        if (inLane && Math.abs(ahead) <= 6 && S.speed < 1.0 && !thr && st.cooldown <= 0) {
          const p = worldAt(0, 0), off = Math.hypot(S.x - p.x, S.z - p.z), ang = Math.abs(angDiff(S.h, HDG));
          st.state = 'stop'; st.t = 0; st.go = false; st.gunLo = 0; st.gunHi = 0; st.dropped = false;
          st.dur = 1.95 + 0.3 * clamp((off + ang * 2.5) / 3); setLight(false); if (AUD && AUD.beep) AUD.beep(660, 0.1, 0.16);
          if (CMP) {
            const oldCol = new T.Color((CMP[S.cmp] || CMP.M).col).multiplyScalar(0.62);
            const newCol = new T.Color((CMP[S.nextCmp] || CMP.M).col);
            oldTy.forEach((m) => m.userData.ringMat.color.copy(oldCol));
            newTy.forEach((m) => m.userData.ringMat.color.copy(newCol));
          }
        }
      }
      if (st.state === 'stop') {
        st.t += dt; const t = st.t, p = worldAt(0, 0), k = 1 - Math.exp(-8 * dt);
        S.x += (p.x - S.x) * k; S.z += (p.z - S.z) * k; S.h += Math.atan2(Math.sin(HDG - S.h), Math.cos(HDG - S.h)) * k; S.vx = 0; S.vz = 0;
        st.lift = 0.15 * ease(seg(t, 0.5, 0.8)) * (1 - ease(seg(t, st.dur - 0.5, st.dur - 0.22)));
        setCrew(dt, 'run'); props(t);
        if (!st.go && t >= st.dur - 0.3) { st.go = true; setLight(true); if (AUD && AUD.beep) AUD.beep(1320, 0.18, 0.16); }
        out.hold = t < st.dur;
        if (t >= st.dur) { st.state = 'out'; st.t = 0; st.count++; st.last = st.dur; st.cooldown = 5; S.tyres = 1; out.hold = false; const fit = S.fit ? S.fit() : 'FRESH TYRES'; toast('PIT STOP  ' + st.dur.toFixed(2) + ' S  ·  ' + fit); if (car) car.wheels.forEach((w) => { w.pivot.visible = true; }); }
      } else if (st.state === 'out') {
        st.t += dt; st.lift = 0; setCrew(dt, 'idle'); props(st.dur + st.t);
        if (st.t > 2.4) { st.state = 'idle'; jacks.forEach((j) => { j.visible = false; }); lolli.visible = false; st.go = false; oldTy.concat(newTy).forEach((m) => { m.visible = false; }); guns.forEach((g) => { g.visible = false; }); }
      }
      out.lift = st.lift; out.active = st.state === 'stop'; return out;
    }
    // low three-quarter camera from the pit-wall side while the stop is on
    function cam() { const p = worldAt(-0.2, 0.2), c0 = worldAt(8.4, -3.0); return { pos: { x: c0.x, y: BH + 1.75, z: c0.z }, look: { x: p.x, y: BH + 0.8, z: p.z }, fov: 56 }; }
    function reset() { st.state = 'idle'; st.t = 0; st.lift = 0; st.go = false; st.cooldown = 0; out.hold = false; out.lift = 0; out.active = false; out.over = false; setLight(true); jacks.forEach((j) => { j.visible = false; }); lolli.visible = false;
      oldTy.concat(newTy).forEach((m) => { m.visible = false; }); guns.forEach((g) => { g.visible = false; }); const car = getCar(); if (car) car.wheels.forEach((w) => { w.pivot.visible = true; }); crew.forEach((o) => { o.pos.f = o.st.f; o.pos.l = o.st.l; }); setCrew(0.001, 'idle'); }
    [...crew.map((o) => o.m.g), ...guns, ...oldTy, ...newTy, ...jacks, lolli].forEach((g) => { g.userData.dyn = true; });   // these move: src/batch.js leaves them alone
    setLight(true); setCrew(1, 'idle');
    return { update, drawCrew, cam, reset, st, crew, setLight, root, BOX_POS: worldAt(0, 0), HDG, LANE_C, laneIn, laneOut };
  };
})();
