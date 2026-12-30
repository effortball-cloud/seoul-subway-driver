// 버스길의 길가: 점자블록·화단·표지·길바닥 글자·지하철 출입구·걷는 사람. bus.js 가 구간마다 build 를, 화면마다 draw 를 부른다
// 출입구 자리와 번호, 표지에 적힌 제한속도는 지도 값이고 나머지 자리는 어림이다. R 은 bus.js 의 길 모양 함수들
import { EXITS } from './data_extra.js';
export default function makeStreet(g, R) {
  const { THREE, S, M, $, KMH, clamp, rng, tex, mat, box, photo, flatlay, pt, ribbon, boxes, cards, sign, swarm, SBOX, SCYL } = g, { W, WALK, P, PAINT, flat } = R;
  const strip8 = (h, draw) => tex(1024, h, (c, w) => { c.clearRect(0, 0, w, h); c.textAlign = 'center'; c.textBaseline = 'middle'; for (let k = 0; k < 8; k++) { c.save(); c.beginPath(); c.rect(k * 128, 0, 128, h); c.clip(); c.translate(k * 128 + 64, h / 2); draw(c, k); c.restore(); } });
  const F = (c, px) => { c.font = `800 ${px}px "Malgun Gothic", sans-serif`; };
  const SPEED = [30, 40, 50, 60];
  const D = {
    dots: mat({ map: tex(64, 64, (c, w) => { box(c, '#d9a91c', 0, 0, w, w); box(c, '#b98d12', 0, 0, w, 2); for (const x of [12, 32, 52]) { box(c, '#f0c945', x - 5, 6, 10, w - 14); } }) }),
    hedge: mat({ map: photo('forest', 0.4, 2), color: 0xb9c6a2, sun: 'soil' }), sign: mat({ alphaTest: 0.5, map: strip8(128, (c, k) => {
      const ring = (edge, face) => { c.fillStyle = edge; c.beginPath(); c.arc(0, 0, 62, 0, 7); c.fill(); c.fillStyle = face; c.beginPath(); c.arc(0, 0, 47, 0, 7); c.fill(); };
      if (k < 4) { ring('#d3222a', '#fff'); c.fillStyle = '#111'; F(c, 60); c.fillText(SPEED[k], 0, 5); }
      else if (k === 4) { ring('#d3222a', '#1f57a8'); c.strokeStyle = '#d3222a'; c.lineWidth = 13; c.beginPath(); c.moveTo(-36, -36); c.lineTo(36, 36); c.stroke(); c.fillStyle = '#fff'; F(c, 27); c.fillText('주정차', 0, -12); c.fillText('금지', 0, 18); }
      else if (k === 5) { c.fillStyle = '#1f57a8'; c.beginPath(); c.moveTo(0, -62); c.lineTo(60, -14); c.lineTo(60, 60); c.lineTo(-60, 60); c.lineTo(-60, -14); c.fill(); c.fillStyle = '#fff'; F(c, 30); c.fillText('횡단', 0, 4); c.fillText('보도', 0, 38); }
      else { c.fillStyle = k === 6 ? '#1f57a8' : '#0f6b3a'; c.beginPath(); c.roundRect(-62, -62, 124, 124, 14); c.fill(); c.fillStyle = '#fff'; F(c, 34); c.fillText(k === 6 ? '버스' : '자전거', 0, -20); c.fillText(k === 6 ? '전용' : '보관소', 0, 22); }
    }) }),
    mark: flatlay({ alphaTest: 0.4, color: 0xdfe0de, map: strip8(256, (c, k) => {  // 길바닥 글자와 화살표. 멀리서 읽히게 앞뒤로 늘여 그린다
      c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = 15; if (k === 1 || k === 2) c.translate(k === 1 ? 18 : -18, 0);
      const head = (x, y, a) => { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, -52); c.lineTo(27, 0); c.lineTo(-27, 0); c.fill(); c.restore(); };
      if (k === 0 || k === 2) { box(c, '#fff', -8, -60, 16, 170); head(0, -58, 0); }
      if (k === 1) { box(c, '#fff', -8, -30, 16, 140); box(c, '#fff', -28, -38, 36, 22); head(-24, -27, -Math.PI / 2); }
      if (k === 2) { box(c, '#fff', 0, 14, 30, 20); c.save(); c.scale(0.8, 0.8); head(26, 30, Math.PI / 2); c.restore(); }
      if (k === 3) { c.scale(1, 1.75); F(c, 58); c.fillText('버스', 0, -34); c.fillText('전용', 0, 34); }
      if (k > 3) { c.scale(1, 2.4); F(c, 88); c.fillText(SPEED[k - 4], 0, 4); }
    }) }),
    hole: flatlay({ alphaTest: 0.5, color: 0xffffff, map: tex(128, 128, (c, w) => { c.clearRect(0, 0, w, w); c.fillStyle = '#4b4d50'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill(); c.fillStyle = '#5e6064'; c.beginPath(); c.arc(64, 64, 50, 0, 7); c.fill(); for (let k = 0; k < 9; k++) box(c, '#45474a', 18, 20 + k * 10, 92, 3); }) }),
    patch: flatlay({ map: photo('asphalt', 0.8, 2), color: 0x66686c, sun: 'tar damp' }), roof: mat({ color: 0x3c4650 }), blue: mat({ color: 0x2a5c9c }), stair: mat({ color: 0x1b1d20 }),
  };
  { const before = D.sign.onBeforeCompile; D.sign.onBeforeCompile = (s, r) => { before.call(D.sign, s, r); g.plain(s); }; D.sign.customProgramCacheKey = () => 'sun plain'; }
  const kph = s => Math.round(R.limAt(s) / KMH), cell = k => [k / 8 + 0.002, (k + 1) / 8 - 0.002];
  const hash = n => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };

  // ── 걷는 사람. 앞모습은 people, 뒷모습과 옆모습은 walk 그림의 여덟 칸 ──
  const NUM = 44; let folk = [], doors = [], bridges = [], dice = Math.random;
  const crowd = [M.man.map, photo('walk')].map(map => { const n = NUM + 36, q = new THREE.BufferGeometry(), idx = []; for (let k = 0; k < n; k++) idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3); q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3)); q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 8), 2)); q.setIndex(idx); const m = new THREE.Mesh(q, mat({ map, alphaTest: 0.5, sun: 'leaf' })); m.frustumCulled = m.visible = false; g.scene.add(m); return { m, q, n: 0 }; });
  const edgeOf = p => p.d > 0 ? R.rt : R.outer;
  function spawn(p, s) { p.s = s; p.d = dice() < 0.6 ? 1 : -1; p.go = dice() < 0.5 ? 1 : -1; p.v = 1 + dice() * 0.6; p.off = 2.75 + dice() * 0.9; p.c = Math.floor(dice() * 8); p.h = 1.56 + dice() * 0.26; p.t = dice() * 9; }
  function step(dt) { for (const p of folk) { p.s += p.go * p.v * dt; p.t += dt; if (p.s < S.s - 12 || p.s > S.s + 190) spawn(p, S.s + 90 + dice() * 95); } }
  function draw(bx, bz) {  // 운전석 자리. 사람 그림은 늘 이쪽을 향해 세운다
    for (const c of crowd) c.n = 0;
    const put = (k, x, y, z, h, c, flip, t) => {
      const o = crowd[k], i = o.n++, a = o.q.attributes.position, b = o.q.attributes.uv, w = h * 0.255, th = Math.atan2(x - bx, bz - z), ux = Math.cos(th) * w, uz = Math.sin(th) * w, sway = Math.sin(t * 6) * 0.03, e = y + Math.abs(Math.sin(t * 6)) * 0.035, u0 = (c + (flip ? 1 : 0)) / 8, u1 = (c + (flip ? 0 : 1)) / 8;
      a.setXYZ(i * 4, x - ux, e, z - uz); a.setXYZ(i * 4 + 1, x + ux, e, z + uz); a.setXYZ(i * 4 + 2, x + ux * (1 + sway), e + h, z + uz * (1 + sway)); a.setXYZ(i * 4 + 3, x - ux * (1 - sway), e + h, z - uz * (1 - sway)); b.setXY(i * 4, u0, 0); b.setXY(i * 4 + 1, u1, 0); b.setXY(i * 4 + 2, u1, 1); b.setXY(i * 4 + 3, u0, 1);
    };
    for (const p of folk) {
      if (p.s + R.base() < 2 || p.s + R.base() > g.geo.len - 2 || doors.some(q => q[2] === p.d && p.s > q[0] - 1 && p.s < q[1] + 1)) continue;
      const over = bridges.find(q => p.s > q[0] - 2 && p.s < q[1] + 2), q = pt(p.s, edgeOf(p)(p.s) + p.d * (over ? 0.9 : p.off)); put(p.go > 0 ? 1 : 0, q.x, 0.16, q.z, p.h, p.go > 0 ? p.c % 4 : p.c, false, p.t);
    }
    for (const p of R.fares()) { const q = pt(p.s, p.lat); put(0, q.x, 0.16, q.z, p.h, p.c, false, p.t); }  // 우리 버스를 기다리는 손님과 뛰어오는 손님
    R.sigs().filter(q => q.s > S.s - 1 && q.s < S.s + 120).slice(0, 3).forEach((q, n) => {  // 우리가 빨간불이면 횡단보도를 건넌다
      const [k, left] = R.light(q); if (k) return; const stop = R.stopOf(q), t = stop - left - 1.5, a = R.rt(q.s) + 0.5, b = R.outer(q.s) - 0.5, v = Math.max(1.2, (a - b) / (stop - 5));
      for (let i = 0; i < 7; i++) { const go = i % 2 ? 1 : -1, w = v * (t - hash(i + q.s) * 2.5), l = go < 0 ? a - w : b + w; if (w < 0 || w > a - b) continue; const p = pt(q.s + 2 + hash(i * 3 + q.s) * 2.6, l); put(1, p.x, 0.02, p.z, 1.58 + hash(i + 40) * 0.22, 4 + (i * 3 + n) % 4, go > 0, t + i); }
    });
    for (const c of crowd) { c.q.setDrawRange(0, c.n * 6); c.q.attributes.position.needsUpdate = c.q.attributes.uv.needsUpdate = true; c.m.visible = c.n > 0; }
  }
  const leave = n => folk.sort((a, b) => a.s - b.s).slice(0, n).forEach((p, k) => { p.s = S.s - 4 - k; p.d = 1; p.go = k % 2 ? -1 : 1; });  // 내린 손님은 보도를 걸어간다
  const hide = () => { for (const c of crowd) c.m.visible = false; };

  // segs: [[오른쪽 보도 토막들], [왼쪽 보도 토막들]]
  function build(a, b, segs, over) {
    const base = R.base(), sigs = R.sigs(), gear = [], tube = [], plate = [], hole = [], halts = g.geo.at.map((q, i) => g.geo.mid[i] ? null : q - base).filter(q => q !== null);
    bridges = over; doors = [];
    const put = (list, s, l, y, w, h, d, color) => { const p = pt(s, l); list.push([p.x, y, p.z, -p.h, w, h, d, color]); };
    const post = (s, l, k, y = 2.55) => { put(tube, s, l, 1.45, 0.07, 2.9, 0.07, 0x8f979c); plate.push([s - 0.06, l, y - 0.34, 0.68, 0.68, ...cell(k)]); };
    // 지하철 출입구: 지도의 자리를 길을 따라 잰 자리로 바꾼다. 보도 폭에 맞춰 조금 안쪽으로 옮긴다
    for (const [E, N, ref, name] of EXITS) {
      const x = E - g.orig[0], z = g.orig[1] - N; let s = null, best = 45; for (let q = a + 20; q < b - 10; q += 12) { const p = pt(q), d = Math.hypot(p.x - x, p.z - z); if (d < best) { best = d; s = q; } } if (s === null) continue;
      const at = R.locate(x, z, s), d = at.lat > 0 ? 1 : -1, f = d > 0 ? R.rt : R.outer, far = (at.lat - f(at.s)) * d; s = at.s; if (far < -3 || far > 16 || over.some(q => s > q[0] - 8 && s < q[1] + 8)) continue;
      if (d > 0) { const h = halts.find(q => s > q - 17 && s < q + 8); if (h !== undefined) s = h + 9; } if (sigs.some(q => s > q.s - 5 && s < q.b + 8) || !segs[d > 0 ? 0 : 1].some(q => s - 4 > q[0] && s + 4 < q[1]) || doors.some(q => q[2] === d && Math.abs(q[0] + 3.5 - s) < 9)) continue;
      const l = f(s) + d * Math.max(2.85, far); if (far < 5) doors.push([s - 3.5, s + 3.5, d]);
      boxes(P.curb, [[s, l - d * 1.05, 0.6, 0.18, 0.9, 6.4], [s, l + d * 1.05, 0.6, 0.18, 0.9, 6.4], [s + 3.2, l, 0.6, 2.2, 0.9, 0.18]]); boxes(D.stair, [[s, l, 0.17, 1.9, 0.02, 6.2]]);
      boxes(P.glass, [[s, l - d * 1.05, 1.75, 0.05, 1.4, 6.3], [s, l + d * 1.05, 1.75, 0.05, 1.4, 6.3], [s + 3.2, l, 1.75, 2.1, 1.4, 0.05]]); boxes(P.steel, [-3.1, 0, 3.1].flatMap(q => [-1.05, 1.05].map(e => [s + q, l + e, 1.4, 0.09, 2.6, 0.09]))); boxes(D.roof, [[s, l, 2.78, 2.7, 0.16, 7]]); boxes(D.blue, [[s - 3.45, l, 2.78, 2.72, 0.3, 0.12]]);
      put(tube, s - 4, l + d * 0.95, 1.7, 0.1, 3.4, 0.1, 0x8f979c);
      cards(sign(0.85, 1.1, (c, w, h) => { box(c, '#1d4f91', 0, 0, w, h); c.fillStyle = '#f5c21c'; c.beginPath(); c.arc(w / 2, h * 0.37, w * 0.3, 0, 7); c.fill(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#141414'; F(c, w * 0.36); c.fillText(ref || '출구', w / 2, h * 0.385, w * 0.5); c.fillStyle = '#fff'; F(c, w * 0.17); c.fillText(name + '역', w / 2, h * 0.82, w * 0.9); }), [[s - 4.08, l + d * 0.95, 2.3, 0.85, 1.1, 0, 1]], 0);
    }
    const clear = (s, d, r = 6) => !doors.some(q => q[2] === d && s > q[0] - r && s < q[1] + r) && !(d > 0 && halts.some(q => s > q - 18 && s < q + 7));
    segs.forEach((list, n) => {
      const d = n ? -1 : 1, f = n ? R.outer : R.rt;
      for (const [u, v] of list) {
        ribbon(u, v, D.dots, [[s => [f(s) + d * 1.98, 0.158], s => [f(s) + d * 2.28, 0.158]]]);
        for (let s = Math.ceil(u / 12) * 12; s < v; s += 12) {
          const h = hash(Math.floor((s + base) / 72) * 2 + n), k = Math.round((s + base) / 12); if (!clear(s + 6, d, 8)) continue;
          if (h < 0.55 && s + 10.6 < v && s > u + 2 && !sigs.some(q => s + 11 > q.s - 6 && s < q.b + 4)) {  // 나무 사이 화단
            const x = s + 1.3, y = s + 10.7, e = q => f(q) + d * 0.5, i = q => f(q) + d * 1.6;
            ribbon(x, y, D.hedge, [[q => [e(q), 0.72], q => [i(q), 0.72], 0, 1.4], [q => [e(q), 0.2], q => [e(q), 0.72], 0, 0.6], [q => [i(q), 0.2], q => [i(q), 0.72], 0, 0.6]]); for (const q of [x, y]) put(gear, q, f(q) + d * 1.05, 0.46, 1.1, 0.52, 0.06, 0x56683c);
            boxes(P.curb, [[(x + y) / 2, f(s + 6) + d * 1.05, 0.2, 1.3, 0.12, y - x + 0.2]].filter(() => Math.abs(f(x) - f(y)) < 0.1));
          } else if (s % 36) put(gear, s, f(s) + d * 1.1, 0.16, 1.1, 0.03, 1.1, 0x5b4a3a);  // 나무 밑 보호판
          const w = hash(k * 3.1 + n), l = f(s + 5) + d * 1.05, q = s + 5; if (h < 0.55) continue;
          if (w < 0.1) { put(gear, q, l, 0.8, 0.62, 1.3, 1.15, 0x66786c); put(gear, q, l, 1.48, 0.7, 0.06, 1.25, 0x55655a); }  // 땅 위 변압기함
          else if (w < 0.17) { put(gear, q, l, 0.62, 0.45, 0.95, 0.45, 0x4d5358); put(gear, q, l, 1.12, 0.5, 0.08, 0.5, 0x9aa1a6); }  // 휴지통
          else if (w < 0.23) { put(tube, q, l, 0.5, 0.26, 0.7, 0.26, 0xc8281f); put(tube, q, l, 0.72, 0.4, 0.14, 0.4, 0xc8281f); }  // 소화전
          else if (w < 0.27) { put(gear, q, l, 0.85, 0.5, 1.1, 0.42, 0xc92f27); put(gear, q, l, 1.43, 0.54, 0.08, 0.46, 0xa3221c); }  // 우체통
          else if (w < 0.37) { put(gear, q, l, 0.6, 0.45, 0.07, 1.8, 0x9a7650); for (const e of [-0.7, 0.7]) put(gear, q + e, l, 0.36, 0.4, 0.42, 0.08, 0x4c5156); }  // 긴 의자
          else if (w < 0.41) { post(q, l, 7); for (let e = 0; e < 4; e++) put(gear, q + 1 + e * 0.6, l, 0.55, 1.3, 0.75, 0.05, [0x3f6fa8, 0xb23b32, 0x4a4f54, 0xd8d8d4][e]); }
        }
      }
    });
    // 건물이 없는 빈터: 세워 둔 차, 나무, 공사장 가림막. 모두 어림
    const cars = [], woods = M.trees.map(() => []);
    segs.forEach((list, n) => {
      const d = n ? -1 : 1, f = n ? R.outer : R.rt, open = (s, l) => { const p = pt(s, l), x = p.x + g.orig[0], y = g.orig[1] - p.z; if (g.solid.has(`${Math.floor(x / 4)},${Math.floor(y / 4)}`) || g.solid.big.some(P => g.within(P, x, y))) return false; const c = R.locate(p.x, p.z, s); return Math.abs(c.lat) > Math.abs(l) - 1.5; };
      for (const [u, v] of list) for (let s = Math.ceil(u / 16) * 16; s + 14 < v; s += 16) {
        const e = f(s + 7) + d * WALK, k = hash((s + base) / 16 * 1.7 + n * 5), room = q => [0, 3.5, 7, 10.5, 14].every(o => open(s + o, e + d * q)); if (!room(1.5) || !room(4.5) || !room(7)) continue;
        if (k < 0.4) for (let o = 1.5; o < 14; o += 2.7) { if (hash(s + o * 3 + n) < 0.72) { const p = pt(s + o, e + d * 4); cars.push([p.x, p.z, p.h + (hash(s - o) < 0.5 ? 1 : -1) * Math.PI / 2, hash(s + o)]); } }
        else if (k < 0.72) { for (const o of [2.5, 7.5, 12]) woods[Math.floor(hash(s + n) * 4)].push([s + o, e + d * (3 + hash(s + o) * 3), 0, 4.4 + hash(o + s) * 1.6, 5 + hash(o * s) * 2.4, 0, 1]); ribbon(s + 1, s + 13, D.hedge, [[q => [f(q) + d * (WALK + 1), 0.55], q => [f(q) + d * (WALK + 2), 0.55], 0, 1.2], [q => [f(q) + d * (WALK + 1), -0.1], q => [f(q) + d * (WALK + 1), 0.55], 0, 0.6]]); }
        else if (k < 0.86) for (let o = 1; o < 16; o += 2) put(gear, s + o, e + d * 1.2, 1.2, 0.06, 2.5, 1.96, o % 4 === 1 ? 0xdfe3e4 : 0x9fb9c8);
        if (room(14) && room(18)) for (const o of [3, 10]) woods[Math.floor(hash(s) * 4)].push([s + o, e + d * (15 + hash(s * o) * 3), 0, 6, 6.5 + hash(s + o) * 3, 0, 1]);
      }
    });
    woods.forEach((q, k) => { if (q.length) { cards(M.trees[k], q, 0); cards(M.trees[k], q, Math.PI / 2); } });
    if (cars.length) { const m = new THREE.InstancedMesh(R.car().clone(), M.auto, cars.length), o = new THREE.Object3D(), c = new THREE.Color(); cars.forEach(([x, z, h, t], k) => { o.position.set(x, 0, z); o.rotation.y = -h; o.updateMatrix(); m.setMatrixAt(k, o.matrix); m.setColorAt(k, c.set(R.tints()[Math.floor(t * R.tints().length)])); }); g.world.add(m); }
    // 표지: 제한속도는 값이 바뀌는 곳과 그 뒤 400 m 마다, 횡단보도 표지는 신호 앞에
    const free = (s, d = 1) => segs[d > 0 ? 0 : 1].some(q => s > q[0] + 1 && s < q[1] - 1) && clear(s, d, 3);
    for (let s = Math.ceil(a / 10) * 10, v = 0, last = -1e9; s < b; s += 10) { const k = kph(s); if ((k !== v || s - last > 400) && SPEED.includes(k) && free(s + 3)) { post(s + 3, R.rt(s + 3) + 0.42, SPEED.indexOf(k)); v = k; last = s; } }
    for (const q of sigs) { if (free(q.s - 9)) post(q.s - 9, R.rt(q.s - 9) + 0.42, 5); for (const [f, d] of [[R.rt, 1], [R.outer, -1]]) for (const e of [-1.2, 0, 1.2, 4.6]) if (free(q.s + 3.4 + e, d)) put(tube, q.s + 3.4 + e, f(q.s) + d * 0.35, 0.55, 0.13, 0.8, 0.13, 0xe2b625); }
    for (let s = Math.ceil(a / 90) * 90 + 40; s < b; s += 90) if (free(s) && !sigs.some(q => Math.abs(q.s - s) < 25)) post(s, R.rt(s) + 0.42, 4);
    // 길바닥: 앞의 신호로 가는 화살표, 제한속도, 버스전용, 맨홀, 덧댄 자국
    const mark = (s, l, k, w = 1.5) => { const [u, v] = cell(k), t = Math.round(s / 5) * 5; if (t > a && t + 5 < b && !R.xs().some(q => t + 5 > q[0] - 2 && t < q[1] + 2)) flat(PAINT + 0.1, t, t + 5, D.mark, [[q => [l(q) - w / 2, 0], q => [l(q) + w / 2, 0], u, v]]); };
    for (const q of sigs) if (q.kind < 2) for (const e of [18, 48]) { const s = q.s - e, n = R.nl(s); for (let j = R.central(s) ? 1 : 0; j < n; j++) mark(s, t => R.laneLat(j, t), j === 0 && (q.kind === 1 || n > 2) ? 1 : j === n - 1 ? 2 : 0); }
    for (let s = Math.ceil(a / 160) * 160 + 70; s < b; s += 160) { const k = SPEED.indexOf(kph(s)), n = R.nl(s); if (sigs.some(q => s > q.s - 62 && s < q.b + 10) || halts.some(q => Math.abs(q - s) < 22)) continue; if (R.central(s)) mark(s, t => R.laneLat(0, t), 3, 2); if (k >= 0) for (let j = R.central(s) ? 1 : 0; j < n; j++) mark(s, t => R.laneLat(j, t), 4 + k, 1.7); }
    const r = rng(g.line.id * 31 + S.i);
    for (let s = Math.max(a, -base); s < b; s += 26 + r() * 30) { const j = Math.floor(r() * R.nl(s)), l = R.laneLat(j, s) + (r() - 0.5) * 1.4; hole.push([s, l, 0, 0.72, 0.72, 0, 1]); if (r() < 0.45) { const y = s + 6 + r() * 16, w = 0.5 + r() * 0.7; if (y < b && R.nl(y) === R.nl(s)) flat(PAINT - 0.2, s + 3, y, D.patch, [[q => [R.laneLat(j, q) - w, 0], q => [R.laneLat(j, q) + w, 0]]]); } }
    cards(D.hole, hole, null); g.world.children.at(-1).renderOrder = PAINT - 0.1; if (plate.length) cards(D.sign, plate, 0);
    swarm(g.world, SBOX, gear); swarm(g.world, SCYL, tube);
    dice = rng(S.seed + S.i * 13); if (!folk.length) folk = Array.from({ length: NUM }, () => ({})); for (const p of folk) spawn(p, S.s - 10 + dice() * 190);
  }
  return { build, step, draw, hide, leave };
}
