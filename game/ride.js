// 타고 가기(자동 운전)와 시점: 운전석, 객실, 바깥. 객실 모양과 자동 운전의 버릇은 어림
// game.js 가 g 로 자기 도구를 넘겨준다
export default function makeRide(g) {
  const { THREE, S, M, KMH, clamp, mat, photo, bright, tex, box, shade, pt, BOX, CAR, VMAX, BRK, scene, bus, cars, front, glow } = g;
  const REST = 9;  // 역마다 서 있는 시간(초)
  const api = { view: 'cab', rate: 1, rest: 0, REST, drive, camera, paint, draw };

  // ── 자동 운전: 앞의 제한속도와 정차 위치에 맞춰 노치나 페달을 대신 잡는다 ──
  function drive(dt) {
    if (S.phase === 'dwell') { if ((api.rest -= dt) <= 0) g.depart(); return; }
    if (S.phase === 'open') return g.line.bus ? bus.door() : g.arrive(S.err);
    if (S.phase === 'run') (g.line.bus ? road : rail)();
  }
  function rail() {
    const left = g.st[S.i].dist - S.s, b = BRK * 0.55; let cap = VMAX - 3 * KMH;
    for (const [u, v, x] of g.lims()) if (v > S.s) cap = Math.min(cap, Math.sqrt((x - 3 * KMH) ** 2 + 2 * b * Math.max(0, u - S.s - S.v)));
    const q = Math.min(cap, Math.sqrt(Math.max(0, 2 * b * (left - 0.1 - S.v * 0.9)))) - S.v;
    S.notch = left < 0.4 ? -5 : q > 1 ? 4 : q > 0.3 ? 2 : q > -0.15 ? 0 : q > -0.6 ? -3 : q > -1.5 ? -5 : -7;
    if (S.v < 0.6 && left > 0.6) S.notch = Math.max(S.notch, 1);  // 덜 간 채로 서지 않게 살살 민다
  }
  function road() {
    const B = bus.B, left = g.st[S.i].dist - S.s, b = 1.1; let cap = bus.limAt(S.s) * 0.95;
    const near = (d, v = 0) => { cap = Math.min(cap, Math.sqrt(v * v + 2 * b * Math.max(0, d))); };
    for (let d = 5; d < 90; d += 5) near(d, bus.limAt(S.s + d) * 0.95);
    for (const [u, v] of bus.turns) if (v > S.s - 9) near(u - S.s - 2, 3.9);
    for (const q of bus.sigs) {  // 서지 못할 만큼 가까우면 지나간다. 초록이라도 빨강이 되기 전에 못 지나갈 거리면 미리 줄인다
      const [c, r] = bus.light(q), d = q.s - S.s, t = r + 3; if (d < -0.1 || (c && d < S.v * S.v / 3.8 + S.v * 0.25)) continue;
      if (c < 2 || d > Math.min(S.v * t + t * t / 2, bus.limAt(S.s) * 0.9 * t)) near(d - 1.2 - S.v * 0.35);
    }
    for (const c of B.cars) if (c.on && !c.free && c.d > 0 && c.s > S.s && Math.abs(c.lat - B.front) < 2.3) near(c.s - S.s - 4.3 - S.v * 0.6, c.v);
    near(left - S.v * 0.3);
    const q = cap - S.v, h = bus.hold; h.up = left > 0.5 && q > 0.25 && !(S.v < 0.3 && cap < 0.4); h.down = q < -0.1 || cap < 0.15 || left < 0.35;
    if (S.v < 0.8 && left > 0.6 && left < 12 && cap > 0.3) { h.up = S.v < 0.5; h.down = false; }
  }

  // ── 객실: 길이 20 m, 문 네 쌍. 원점은 칸 가운데, 앞은 -z ──
  const cabin = new THREE.Group(); cabin.visible = false; scene.add(cabin);
  const W = 1.42, FLOOR = 1.12, TOP = 3.36, DOORS = [-7.5, -2.5, 2.5, 7.5], seatM = bright({ map: tex(64, 64, (c, w, h) => { shade(c, 0, 0, w, h, true, [0, '#ffffff'], [0.5, '#e2e2e2'], [1, '#8a8a8a']); shade(c, 0, 0, w, h, false, [0, 'rgba(0,0,0,0.45)'], [0.12, 'rgba(0,0,0,0)'], [0.88, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.45)']); }) });
  const many = (m, list, geo = BOX) => { const im = new THREE.InstancedMesh(geo, m, list.length), o = new THREE.Object3D(); list.forEach(([x, y, z, w, h, d, ry = 0], k) => { o.position.set(x, y, z); o.rotation.y = ry; o.scale.set(w, h, d); o.updateMatrix(); im.setMatrixAt(k, o.matrix); }); im.frustumCulled = false; cabin.add(im); return im; };
  const wall = bright({ map: tex(64, 256, (c, w, h) => shade(c, 0, 0, w, h, true, [0, '#dfe2e3'], [0.5, '#cfd3d5'], [1, '#a9aeb1'])) }), steel = bright({ map: tex(128, 64, (c, w, h) => shade(c, 0, 0, w, h, false, [0, '#8b9196'], [0.3, '#c6cbce'], [0.55, '#a4aaae'], [0.8, '#d5d9db'], [1, '#8b9196'])) });
  const dark = bright({ color: 0x25292d }), frame = bright({ color: 0xb4babe }), pole = bright({ color: 0xa3abb0 }), strap = bright({ color: 0xe9e7e0 });
  const both = f => [-1, 1].flatMap(f);
  const plane = (m, w, d, y, up) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); o.rotation.x = up ? -Math.PI / 2 : Math.PI / 2; o.position.y = y; cabin.add(o); return o; };
  plane(bright({ map: tex(256, 1024, (c, w, h) => {  // 바닥: 회색 점무늬, 문 앞 노란 띠, 의자 밑 그늘
    box(c, '#8d9092', 0, 0, w, h); for (let k = 0; k < 5000; k++) { const v = k * 7919 % 97 / 97; box(c, v < 0.5 ? 'rgba(40,44,48,0.25)' : 'rgba(240,240,236,0.25)', k * 131 % w, k * 373 % h, 1.5, 1.5); }
    shade(c, 0, 0, w * 0.2, h, false, [0, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0)']); shade(c, w * 0.8, 0, w * 0.2, h, false, [0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.55)']);
    for (const z of DOORS) for (const x of [0, w * 0.93]) box(c, '#d9a520', x, (z + 10 - 0.65) / 20 * h, w * 0.07, 1.3 / 20 * h);
  }) }), W * 2, CAR, FLOOR, true);
  plane(bright({ map: tex(256, 64, (c, w, h) => {  // 천장: 등 두 줄과 가운데 바람 나오는 곳
    shade(c, 0, 0, w, h, false, [0, '#9fa4a7'], [0.2, '#dfe2e3'], [0.5, '#c5c9cb'], [0.8, '#dfe2e3'], [1, '#9fa4a7']); for (const x of [0.22, 0.7]) box(c, '#ffffff', x * w, 0, 0.08 * w, h); box(c, '#8f9599', 0.45 * w, 0, 0.1 * w, h); box(c, '#4a5056', 0.48 * w, 0, 0.04 * w, h);
  }) }), W * 2, CAR, TOP, false);
  const gaps = [[-9.9, -8.2], [-6.8, -3.2], [-1.8, 1.8], [3.2, 6.8], [8.2, 9.9]];  // 문과 문 사이 [앞, 뒤]
  many(wall, both(e => [[e * W, 3.12, 0, 0.06, 0.5, CAR], ...gaps.flatMap(([a, b]) => [[e * W, 1.53, (a + b) / 2, 0.06, 0.84, b - a], [e * W, 2.4, a + 0.09, 0.06, 1, 0.18], [e * W, 2.4, b - 0.09, 0.06, 1, 0.18]])]));
  many(dark, both(e => gaps.flatMap(([a, b]) => [[e * (W - 0.02), 1.96, (a + b) / 2, 0.05, 0.05, b - a - 0.3], [e * (W - 0.02), 2.85, (a + b) / 2, 0.05, 0.05, b - a - 0.3]])));
  const leaves = both(e => [-1, 1].map(d => {  // 문짝. 열릴 때 벽 바깥쪽으로 미끄러진다
    const parts = (m, f) => many(m, DOORS.flatMap(z => f(z + d * 0.35).map(([y, c, h, w]) => [e * (W + 0.045), y, c, 0.05, h, w])));
    return { e, d, ms: [parts(steel, c => [[1.45, c, 0.68, 0.69]]), parts(frame, c => [[2.82, c, 0.14, 0.69], [2.28, c - 0.29, 0.98, 0.11], [2.28, c + 0.29, 0.98, 0.11]]), parts(dark, c => [[2, c - d * 0.345, 1.8, 0.012]])] };
  }));
  many(bright({ color: 0xbfd2dc, transparent: true, opacity: 0.1, depthWrite: false }), both(e => [[e * (W + 0.01), 2.4, 0, 0.01, 0.92, CAR]])).renderOrder = 2;
  const benches = gaps.slice(1, 4);
  many(seatM, both(e => benches.flatMap(([a, b]) => Array.from({ length: 7 }, (_, k) => a + 0.35 + (k + 0.5) * (b - a - 0.7) / 7).flatMap(z => [[e * (W - 0.27), 1.53, z, 0.46, 0.08, 0.4], [e * (W - 0.07), 1.76, z, 0.07, 0.42, 0.4]]))));
  many(dark, both(e => benches.map(([a, b]) => [e * (W - 0.25), 1.3, (a + b) / 2, 0.4, 0.34, b - a - 0.75])));
  many(steel, both(e => benches.flatMap(([a, b]) => [a + 0.3, b - 0.3].map(z => [e * (W - 0.25), 1.75, z, 0.5, 0.95, 0.03]))));
  many(pole, both(e => [[e * 0.92, 2.98, 0, 0.03, 0.03, CAR - 0.4], ...benches.flatMap(([a, b]) => [a + 0.3, (a + b) / 2, b - 0.3].map(z => [e * 0.92, 2.25, z, 0.032, 2.25, 0.032]))]));
  const hang = both(e => benches.flatMap(([a, b]) => Array.from({ length: 8 }, (_, k) => [e * 0.92, a + 0.45 + k * (b - a - 0.9) / 7])).filter(([, z]) => benches.every(([a, b]) => Math.abs(z - (a + b) / 2) > 0.1)));
  many(strap, hang.map(([x, z]) => [x, 2.84, z, 0.012, 0.26, 0.03])); many(strap, hang.map(([x, z]) => [x, 2.63, z, 1, 1, 1, Math.PI / 2]), new THREE.TorusGeometry(0.085, 0.013, 6, 18));
  for (const e of [-1, 1]) {  // 칸 끝: 통로문과 유리
    const o = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, TOP - FLOOR), bright({ map: tex(512, 400, (c, w, h) => { shade(c, 0, 0, w, h, true, [0, '#d8dbdc'], [1, '#a2a7aa']); box(c, '#757c81', 0.33 * w, 0.1 * h, 0.34 * w, 0.9 * h); box(c, '#b9bec1', 0.35 * w, 0.12 * h, 0.3 * w, 0.88 * h); shade(c, 0.39 * w, 0.2 * h, 0.22 * w, 0.42 * h, true, [0, '#39434a'], [1, '#14181b']); box(c, '#5d6469', 0.625 * w, 0.6 * h, 0.012 * w, 0.14 * h); }) }));
    o.position.set(0, (TOP + FLOOR) / 2, e * 9.9); cabin.add(o);
  }
  const board = bright({ map: tex(512, 72, (c, w, h) => {  // 문 위 안내판
    box(c, '#0d0f11', 0, 0, w, h); if (!g.line || g.line.bus) return; const at = S.phase === 'dwell'; c.textBaseline = 'middle'; c.font = '700 30px "Malgun Gothic", sans-serif'; c.fillStyle = '#7ee08a'; c.fillText(at ? '이번 역' : '다음 역', 24, h / 2); c.fillStyle = '#ffb347'; c.font = '800 42px "Malgun Gothic", sans-serif'; c.fillText(g.st[(S.i + 1) % g.st.length].name, 150, h / 2, 340);
  }) });
  for (const e of [-1, 1]) for (const z of DOORS) { const o = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.155), board); o.position.set(e * (W - 0.05), 2.94, z); o.rotation.y = -e * Math.PI / 2; cabin.add(o); }
  // 손님: 승강장과 같은 사람 그림. 늘 보는 쪽을 향한다
  const folkM = bright({ map: photo('people'), alphaTest: 0.5, color: 0xe6e6e6 }), folk = [[-0.5, 1.1, 0], [0.55, -3.6, 3], [0.75, 1.3, 5], [-0.65, -6.4, 2], [0.3, 6.6, 6], [-0.7, 8.3, 1]].map(([x, z, c]) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.7), folkM); const u = o.geometry.attributes.uv; for (let k = 0; k < 4; k++) u.setX(k, (c + u.getX(k)) / 8);
    o.position.set(x, FLOOR + 0.85, z); o.userData.x = x; cabin.add(o); return o;
  });

  // ── 바깥에서 보는 우리 차 ──
  const own = new THREE.Group(), skin = mat({ map: g.SIDE[0], sun: 'glass bulb' }), [, , lid, butt] = cars.material, body = new THREE.InstancedMesh(BOX, [skin, skin, lid, butt, butt, butt], 10), nose = new THREE.Mesh(front.geometry, mat({ map: g.noseMap, sun: 'bulb' })), shine = new THREE.Mesh(glow.geometry, glow.material), O = new THREE.Object3D();
  body.frustumCulled = false; own.add(body, nose, shine); own.visible = false; scene.add(own); O.scale.copy(g.carSize);
  const coach = new THREE.InstancedMesh(bus.coach, M.auto, 1); coach.frustumCulled = false; coach.visible = false; coach.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(coach);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.5), bright({ map: tex(380, 100, (c, w, h) => { box(c, '#f4f5f6', 0, 0, w, h); c.fillStyle = '#14171b'; c.font = '800 78px "Malgun Gothic", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; if (g.line?.bus) c.fillText(g.line.id, w / 2, h * 0.54); }) })); plate.visible = false; scene.add(plate);
  const LANE = -1.25;  // 카메라는 우리 열차가 지나갈 폭 안에서 앞서 간다. 그래야 벽이나 기둥에 묻히지 않는다
  function train() {
    for (let k = 0; k < g.CARS; k++) { const p = pt(S.s - (k + 0.5) * CAR); O.position.set(p.x, 2, p.z); O.rotation.y = -p.h; O.updateMatrix(); body.setMatrixAt(k, O.matrix); }
    body.count = g.CARS; body.instanceMatrix.needsUpdate = true; const p = pt(S.s - CAR / 2), day = g.dayAt(S.s) > 0.5; nose.material.color.setScalar(day ? 1 : 0.6); skin.map = g.SIDE[+(day && g.tod.night < 0.5)];
    for (const [m, d, y] of [[nose, 9.86, 2], [shine, 9.96, 1.25]]) { m.position.set(p.x + Math.sin(p.h) * d, y, p.z - Math.cos(p.h) * d); m.rotation.y = Math.PI - p.h; }
  }

  // ── 카메라 ──
  const to = new THREE.Vector3(); let gate = 0, gateSide = 1, was = 0;  // 문이 열린 정도와 쪽
  function camera(cam) {  // 운전석이면 그대로 둔다
    const on = api.view, isBus = !!g.line.bus, menu = S.phase === 'menu';
    cabin.visible = on === 'seat' && !isBus && !menu; own.visible = on === 'out' && !isBus && !menu; coach.visible = plate.visible = on === 'out' && isBus && !menu;
    if (isBus) bus.inside(!coach.visible);
    if (on === 'cab' || menu) return;
    if (on === 'seat') {
      if (isBus) { const [x, z] = bus.body(8.8 - 5.3, 0.55); cam.position.set(x, 1.72, z); cam.rotation.set(-0.04, -bus.B.th - 0.62, 0, 'YXZ'); return; }
      const p = pt(S.s - CAR / 2), x = -0.45 * g.side; cabin.position.set(p.x, 0, p.z); cabin.rotation.y = -p.h;
      cam.position.set(p.x + Math.cos(p.h) * x + Math.sin(p.h) * -3.9, 2.62, p.z + Math.sin(p.h) * x - Math.cos(p.h) * -3.9); cam.rotation.set(-0.05, -p.h - 0.72 * g.side, 0, 'YXZ');
      const t = performance.now() / 1000, open = S.phase === 'dwell' || (S.phase === 'doors' && S.wait > 1.6); gate += clamp(open - gate, (was - t) / 1.6, (t - was) / 1.6); was = t;
      if (open) gateSide = g.doorSide(g.st[(S.i + 1) % g.st.length]) === 'right' ? 1 : -1; for (const { e, d, ms } of leaves) for (const m of ms) m.position.z = e === gateSide ? d * 0.62 * gate : 0;
      for (const o of folk) { o.position.x = o.userData.x * g.side; o.rotation.y = Math.atan2(x - o.position.x, 3.9 - o.position.z); }
      return;
    }
    if (isBus) {  // 버스는 뒤에서 따라간다. 카메라는 늘 길 위에 있다
      const B = bus.B, l = Math.max(bus.lf(S.s - 21) + 1, Math.min(B.r.lat, 0.5) - 3), p = pt(S.s - 21, l), [x, z] = bus.body(6, 0); cam.position.set(p.x, 4.7, p.z); to.set(x, 2, z); cam.lookAt(to);
      const [cx, cz] = bus.body(8.8 - 5.45, 0); O.position.set(cx, 0, cz); O.rotation.y = -B.th; O.scale.set(1, 1, 1); O.updateMatrix(); coach.setMatrixAt(0, O.matrix); coach.instanceMatrix.needsUpdate = true; const [ux, uz] = bus.body(8.8 - 5.45 - 5.56, 0); plate.position.set(ux, 1.18, uz); plate.rotation.y = -B.th; O.scale.copy(g.carSize); return;
    }
    train(); const day = g.dayAt(S.s + 20) * g.dayAt(S.s);
    const p = pt(S.s + 13 + 9 * day, LANE), q = pt(S.s - 6); cam.position.set(p.x, 2.9 + 1.9 * day, p.z); to.set(q.x, 2.1, q.z); cam.lookAt(to);
  }
  function paint() { for (const t of [g.noseMap, plate.material.map]) { t.userData.draw(); t.needsUpdate = true; } draw(); seatM.color.set(g.line.color).lerp(new THREE.Color(0x39424b), 0.45); coach.setColorAt(0, new THREE.Color(g.line.color)); coach.instanceColor.needsUpdate = true; }
  function draw() { board.map.userData.draw(); board.map.needsUpdate = true; }
  return api;
}
