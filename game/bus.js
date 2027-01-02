// 시내버스: 핸들·페달, 신호등, 다른 차, 정류장. 길 모양과 차로·신호 자리는 지도(geo/<노선>.json, make_bus.py), 나머지는 어림
// game.js 가 g 로 자기 도구를 넘겨준다. 길 위의 자리는 지하철과 똑같이 [달린 거리 s, 달리는 선에서 오른쪽으로 옆 거리(m)]로 적는다
import makeStreet from './street.js';
export default function makeBus(g) {
  const { THREE, S, M, T, $, KMH, clamp, smooth, wrap, rng, tex, mat, box, shade, photo, bright, flatlay, pt, ribbon, boxes, cards, sign, flash, say, GRIP } = g;
  const W = 3.2, WALK = 4, ISLE = 3.2;                    // 차로·보도·중앙 정류장 폭(m)
  const BASE = 6.1, NOSE = 8.8, HALF = 1.25, LEN = 11;    // 축거, 뒷바퀴에서 앞머리까지, 반 폭, 길이(m). 11 m 저상버스 어림
  const PULL = 1.25, SOFT = 2, HARD = 5, SWAY = 2.4;      // 가속, 보통 제동, 급제동, 승객이 쏠리는 옆 가속도(m/s²). 어림
  const LOCK = 0.75, PAINT = -3, ZONE = 30 * KMH, REACH = 10;  // 바퀴가 꺾이는 한계(rad), 바닥 그림 순서, 공사 구간 제한, 문을 열 수 있는 앞뒤 거리(m). 5 m부터는 0점
  const EV = {
    slow: ['공사 구간', '30 표지부터 해제 표지까지 30 km/h를 넘기지 마세요'],
    fast: ['배차 회복', '앞 버스와 벌어졌습니다. 표시된 시간 안에 도착하세요'],
    rain: ['비 오는 날', '길이 미끄러워 제동이 덜 듭니다. 정류장 1 m 안에 세우세요'],
    soft: ['서 계신 승객', '모퉁이에서 몸이 쏠리지 않게 15 km/h 아래로 도세요'],
  };
  const B = { x: 0, z: 0, th: 0, steer: 0, gas: 0, brk: 0, lane: null, blink: 0, side: 0, r: { ds: NOSE, lat: 0.45, psi: 0 }, clk: 0, cars: [], drag: 0, gap: 9, cool: {}, over: 0, wait: false, said: false, front: 0.45, queue: [], run: null, lost: 0 };
  const hold = { up: false, down: false, hard: false, left: false, right: false };
  let base = 0, L = 0, sigs = [], lims = [], turns = [], xs = [], isles = [], heads = [];

  // ── 길 자료 읽기 ──
  const lerpAt = (a, s) => { const k = clamp((s + base) / 10, 0, a.length - 1), i = Math.floor(k); return a[i] + ((a[i + 1] ?? a[i]) - a[i]) * (k - i); };
  const pickAt = (a, s) => a[clamp(Math.round((s + base) / 10), 0, a.length - 1)];
  const isle = s => isles.reduce((v, q) => Math.max(v, ISLE * smooth(q - 75, q - 42, s) * (1 - smooth(q + 8, q + 40, s))), 0);  // 중앙 정류장이 끼어드는 폭
  const inside = (list, s, a = 0, b = a) => list.find(x => s > x[0] - a && s < x[1] + b);
  const lf = s => lerpAt(g.geo.lf, s), rt = s => lerpAt(g.geo.rt, s) + isle(s), md = s => lerpAt(g.geo.md, s), nl = s => pickAt(g.geo.n, s), opp = s => pickAt(g.geo.m, s);
  const outer = s => { const v = lf(s) - (opp(s) ? md(s) + opp(s) * W : 0) - 0.5, t = inside(turns, s, 3); return t && t[2] ? Math.max(v, -14) : v; };
  const central = s => !!inside(g.geo.bus, s + base), laneLat = (j, s) => lf(s) + (j + 0.5) * W + (j && central(s) ? isle(s) : 0);
  const edge = s => isle(s) > ISLE * 0.8 ? 2.1 : rt(s);  // 버스 오른쪽에서 처음 만나는 턱
  const limAt = s => Math.min(pickAt(g.geo.v, s) * KMH, ...lims.filter(([a, b]) => s > a && s < b).map(x => x[2]));
  const local = (list, a, b) => list.map(x => [x[0] - base, x[1] - base, ...x.slice(2)]).filter(x => x[1] > a && x[0] < b);
  const minus = (a, b, holes) => holes.reduce((rs, [u, v]) => rs.flatMap(([x, y]) => v <= x || u >= y ? [[x, y]] : [[x, u], [v, y]].filter(([p, q]) => q - p > 0.3)), [[a, b]]);

  // ── 신호: 시계 하나로 돌고 신호마다 시작이 다르다. 실제 신호 시간이 아니다 ──
  const CYCLE = [[26, 20], [18, 28], [30, 14]];  // [초록, 빨강]초: 직진, 좌회전, 횡단보도만 있는 곳. 노랑은 4초. 3초면 시속 50 km 에서 설 수도 지날 수도 없는 자리가 생긴다
  const light = q => {  // 0 빨강, 1 노랑, 2 초록과 남은 시간
    const [go, stop] = CYCLE[q.kind], all = go + 4 + stop, t = (B.clk + q.off) % all;
    return t < go ? [2, go - t] : t < go + 4 ? [1, go + 4 - t] : [0, all - t];
  };

  // ── 재질 ──
  const PAVE = tex(512, 512, (c, w) => {  // 보도블록 3.8 × 2.5 m: 가로 20 cm, 세로 10 cm 벽돌을 어긋나게
    for (let x = 0; x < w; x += 128) for (let y = 0; y < w; y += 128) c.drawImage(photo('floor').image, x, y, 128, 128); const r = rng(3), a = w / 19, b = w / 24; for (let k = 0; k < 24; k++) for (let n = -1; n < 19; n++) { const x = (n + (k % 2) / 2) * a, v = r(); box(c, v < 0.1 ? 'rgba(178,140,96,0.4)' : v < 0.55 ? `rgba(20,20,24,${v * 0.28})` : `rgba(255,255,255,${(v - 0.55) * 0.3})`, x, k * b, a, b); box(c, 'rgba(40,38,36,0.5)', x, k * b, 1.6, b); } for (let k = 0; k < 24; k++) box(c, 'rgba(40,38,36,0.5)', 0, k * b, w, 1.6);
  }); PAVE.repeat.y = 2;
  const C = Object.fromEntries(Object.entries({
    asphalt: { map: photo('asphalt', 1.2, 2), color: 0x84868a, sun: 'tar damp' }, yard: { map: photo('ground', 0.7, 1), color: 0xc9c5bc, sun: 'soil damp' }, white: { color: 0xe9eaea }, yellow: { color: 0xe8b62c }, blue: { color: 0x3f7be0 },
    dash: { alphaTest: 0.5, color: 0xe9eaea, map: tex(8, 64, (c, w, h) => { c.clearRect(0, 0, w, h); box(c, '#fff', 0, 0, w, h * 0.45); }) },
    zebra: { alphaTest: 0.5, color: 0xe9eaea, map: tex(64, 8, (c, w, h) => { c.clearRect(0, 0, w, h); box(c, '#fff', 0, 0, w / 2, h); }) },
    guide: { alphaTest: 0.5, color: 0x58d68d, sun: 'glow', map: tex(64, 128, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 15; c.beginPath(); c.moveTo(4, h * 0.62); c.lineTo(w / 2, h * 0.36); c.lineTo(w - 4, h * 0.62); c.stroke(); }) },
  }).map(([k, o]) => [k, flatlay(o)]));
  C.worn = flatlay({ blending: THREE.CustomBlending, map: tex(128, 1024, (c, w, h) => {  // 차로 하나 3.2 × 20 m: 바퀴 자리는 닳아 밝고 가운데는 기름때. 실금과 얼룩
    c.clearRect(0, 0, w, h); const r = rng(11); shade(c, 0.36 * w, 0, 0.28 * w, h, false, [0, 'rgba(8,8,10,0)'], [0.5, 'rgba(8,8,10,0.34)'], [1, 'rgba(8,8,10,0)']); for (const u of [0.1, 0.66]) shade(c, u * w, 0, 0.26 * w, h, false, [0, 'rgba(190,188,184,0)'], [0.5, 'rgba(190,188,184,0.13)'], [1, 'rgba(190,188,184,0)']);
    for (let k = 0; k < 9; k++) { const x = w * (0.34 + r() * 0.32), y = 30 + r() * (h - 60), q = 3 + r() * 5, a = c.createRadialGradient(x, y, 1, x, y, q); a.addColorStop(0, 'rgba(5,5,7,0.3)'); a.addColorStop(1, 'rgba(5,5,7,0)'); c.fillStyle = a; c.fillRect(x - q, y - q, q * 2, q * 2); }
    c.strokeStyle = 'rgba(8,8,9,0.6)'; for (let k = 0; k < 5; k++) { c.lineWidth = 0.7 + r() * 0.9; let x = r() * w, y = r() * h; const side = r() < 0.4; c.beginPath(); c.moveTo(x, y); for (let n = 0; n < 16; n++) { x += side ? 7 : (r() - 0.5) * 9; y += side ? (r() - 0.5) * 7 : 13; c.lineTo(x, y); } c.stroke(); }
  }), sun: 'damp' });
  C.worn.map.repeat.y = 0.25;
  C.dash.map.repeat.y = 0.5;  // 5 m 긋고 5 m 띄운다
  C.guide.map.repeat.y = 5 / 3;
  const P = {
    deck: mat({ color: 0x5c5e62 }), walk: mat({ map: PAVE, color: 0xd2cfc8, sun: 'tar damp' }), curb: mat({ color: 0xb9b6ae }), grass: mat({ map: photo('grass', 1, 1), color: 0xd6dcc0, sun: 'soil' }), glass: mat({ color: 0xbcd3dc, transparent: true, opacity: 0.32, depthWrite: false }),
    steel: mat({ color: 0x7b848b }), dark: mat({ color: 0x2a2e33 }), wood: mat({ color: 0x9a7650 }), lamp: mat({ color: 0x9aa1a6 }), cone: mat({ color: 0xe8641b }), man: g.stand(mat({ map: photo('people'), alphaTest: 0.5, sun: 'leaf' })), shadow: mat({ map: T.shadow, transparent: true, depthWrite: false }),
  };
  const LAMP = ['#ff3b30', '#ffc400', '#2ee66b', '#2ee66b'];
  const HEAD = [[0], [1], [3], [2, 3]].map(on => mat({ fog: false, map: tex(512, 128, (c, w, h) => {  // 가로 신호등: 빨강 노랑 화살표 초록
    box(c, '#101214', 0, 0, w, h);
    LAMP.forEach((color, k) => {
      const x = (k + 0.5) * w / 4, y = h / 2, lit = on.includes(k); c.fillStyle = lit && k !== 2 ? color : '#2a2e32'; c.beginPath(); c.arc(x, y, 50, 0, 7); c.fill();
      if (lit && k === 2) { c.strokeStyle = color; c.lineWidth = 13; c.beginPath(); c.moveTo(x + 32, y); c.lineTo(x - 28, y); c.moveTo(x - 4, y - 26); c.lineTo(x - 30, y); c.lineTo(x - 4, y + 26); c.stroke(); }
    });
  }) }));

  // ── 길과 정류장 만들기: 이번 정류장에서 다음 정류장 너머까지 ──
  const flat = (order, a, b, m, quads) => { const n = g.world.children.length; ribbon(a, b, m, quads); if (g.world.children.length > n) g.world.children.at(-1).renderOrder = order; };
  const street = makeStreet(g, { W, WALK, P, PAINT, flat, lf, rt, outer, nl, central, laneLat, limAt, light, locate: (...a) => locate(...a), car: () => KIND[0], tints: () => HUE, base: () => base, sigs: () => sigs, xs: () => xs, stopOf: q => CYCLE[q.kind][1], fares: () => B.run ? [...B.queue, B.run] : B.queue });
  const strip = (l, w) => [s => [l(s) - w / 2, 0], s => [l(s) + w / 2, 0]];
  function build() {
    base = g.geo.at[S.i]; L = g.st[S.i].dist;
    const a = -g.PRE, b = L + g.POST, z0 = Math.max(a, -base), z1 = Math.min(b, g.geo.len - base);
    turns = local(g.geo.turn, a, b); xs = local(g.geo.x, a, b); isles = g.geo.at.filter((_, i) => g.geo.mid[i]).map(q => q - base).filter(q => q > a - 90 && q < b + 90);
    const bridges = local(g.geo.br, a, b); for (let s = Math.max(a, z0); s < Math.min(b, z1); s += 10) if (g.rise(s, 0) < -0.4 && !inside(bridges, s, 1)) bridges.push([s - 5, s + 5]);  // 물가 비탈 위도 다리로 잇는다
    bridges.sort((p, q) => p[0] - q[0]); for (let k = bridges.length - 1; k > 0; k--) if (bridges[k][0] <= bridges[k - 1][1] + 1) { bridges[k - 1][1] = Math.max(bridges[k - 1][1], bridges[k][1]); bridges.splice(k, 1); }
    const right = g.geo.at.reduce((rs, q, i) => g.geo.mid[i] ? rs : rs.flatMap(([u, v]) => minus(u, v, [[q - base - 13, q - base + 4]])), local(g.geo.or, a, b)), left = [...local(g.geo.ol, a, b), ...turns.filter(t => t[2]).map(([u, v]) => [u - 14, v + 14])];
    sigs = g.geo.sig.map(([s, u, v, k], i) => ({ s: s - base, a: u - base, b: v - base, kind: k ? 1 : v - u < 5 ? 2 : 0, off: rng(S.seed + i * 7919)() * 60 })).filter(q => q.s > a && q.s < b);
    const plain = [...xs.map(([u, v]) => [u - 6, v + 6]), ...sigs.filter(q => q.kind === 2).map(q => [q.s, q.b + 1])];  // 차선을 긋지 않는 교차로와 횡단보도

    // 찻길 바닥. 차로 수가 같은 토막마다 차선을 긋는다
    flat(PAINT - 0.5, a, b, C.asphalt, [[s => [lf(s) - 0.5, 0], s => [rt(s), 0], 0, s => (rt(s) - lf(s)) / 3]]);
    const cut = [a]; for (let s = Math.ceil(a / 10) * 10; s < b; s += 10) if (nl(s) !== nl(s - 10) || opp(s) !== opp(s - 10) || central(s) !== central(s - 10)) cut.push(s); cut.push(b);
    const pole = [], arm = [], bulb = [];  // bulb: 켜진 등 [거리, 옆, 높이, 바닥 빛 지름, 색]
    for (let k = 1; k < cut.length; k++) {
      const u = cut[k - 1], v = cut[k], m = (u + v) / 2, n = nl(m), o = opp(m), mid = central(m), wide = s => md(s) > 1.6;
      if (o) flat(PAINT - 0.5, u, v, C.asphalt, [[outer, lf].map(f => s => [f(s), 0]).concat([0, o])]);
      for (const [x, y] of minus(u, v, plain)) {
        const far = s => lf(s) - md(s);
        flat(PAINT - 0.4, x, y, C.worn, [...Array.from({ length: n }, (_, j) => strip(s => laneLat(j, s), W)), ...Array.from({ length: o }, (_, j) => strip(s => far(s) - (j + 0.5) * W, W))]);
        flat(PAINT, x, y, C.dash, [...Array.from({ length: n - 1 }, (_, j) => j + 1).filter(j => !(mid && j === 1)).map(j => strip(s => laneLat(j, s) - W / 2, 0.13)), ...Array.from({ length: Math.max(0, o - 1) }, (_, j) => strip(s => far(s) - (j + 1) * W, 0.13))]);
        if (mid && n > 1) flat(PAINT, x, y, C.blue, [strip(s => laneLat(0, s) + W / 2 - 0.1, 0.13), strip(s => laneLat(0, s) + W / 2 + 0.15, 0.13)]);
        flat(PAINT, x, y, C.yellow, [strip(s => rt(s) - 0.3, 0.12), ...(o ? [strip(s => lf(s) - 0.12, 0.12), strip(s => far(s) + 0.12, 0.12), strip(s => outer(s) + 0.3, 0.12)] : [strip(s => lf(s) - 0.15, 0.12)])]);
        if (o && wide(m)) for (const [p, q] of minus(x, y, [...bridges, ...left])) { ribbon(p, q, P.grass, [[s => [far(s) + 0.4, 0.2], s => [lf(s) - 0.4, 0.2], 0, 0.5]]); ribbon(p, q, P.curb, [[s => [far(s) + 0.4, 0], s => [far(s) + 0.4, 0.22]], [s => [lf(s) - 0.4, 0], s => [lf(s) - 0.4, 0.22]]]); }
      }
    }
    for (const q of sigs) {  // 정지선과 횡단보도
      flat(PAINT, q.s, q.s + 0.45, C.white, [[s => [lf(s) + 0.1, 0], s => [rt(s) - 0.4, 0]]]);
      for (const s of q.kind === 2 ? [q.s + 1.4] : [q.s + 1.6, q.b + 1.4]) flat(PAINT, s, s + 3.8, C.zebra, [[s => [outer(s) + 0.4, 0], s => [rt(s) - 0.3, 0], 0, s => (rt(s) - outer(s)) / 0.95]]);
    }
    flat(PAINT + 0.2, Math.max(a, -20), L, C.guide, [[[-0.28, 0], [0.28, 0]]]);  // 노선 안내선

    // 보도와 연석, 다리 난간
    const kinds = M.trees.map(() => []), segs = [];
    const side = (f, d, holes) => {  // d: 바깥쪽 방향
      const part = minus(a, b, [...holes, ...bridges]); segs.push(part);
      for (const [u, v] of part) {
        ribbon(u, v, P.walk, [[s => [f(s) + d * 0.18, 0.15], s => [f(s) + d * WALK, 0.15], 0, 1]]);
        ribbon(u, v, P.curb, [[s => [f(s), 0], s => [f(s), 0.16]], [s => [f(s), 0.16], s => [f(s) + d * 0.18, 0.16]], [s => [f(s) + d * WALK, 0.15], s => [f(s) + d * (WALK + 0.1), -0.3]]]);
        flat(-7.5, u, v, C.yard, [[s => [f(s) + d * WALK, 0], s => [f(s) + d * (WALK + 14), 0], 0, 2.8]]);  // 건물 앞 포장
        const free = s => isles.every(q => Math.abs(s - q) > 0) && !g.geo.at.some((q, i) => !g.geo.mid[i] && d > 0 && s > q - base - 16 && s < q - base + 5);
        for (let s = Math.ceil(u / 12) * 12; s < v; s += 12) { if (s % 36 === 0) { pole.push([s, f(s) + d * 0.6, 4.2, 0.14, 8.4, 0.14]); arm.push([s, f(s) - d * 0.5, 8.35, 2.4, 0.1, 0.16]); bulb.push([s, f(s) - d * 1.6, 8.25, 24, 0xffc98a]); } else if (free(s)) kinds[[1, 0, 2, 1][Math.floor((s + base) / 900) & 3]].push([s, f(s) + d * 1.1, 0.1, 5.4, 6.2 + (s * 7 % 5) * 0.4, 0, 1]); }
      }
      for (const [u, v] of holes) flat(PAINT - 0.5, Math.max(a, u), Math.min(b, v), C.asphalt, [[s => [f(s) - d * 0.3, 0], s => [f(s) + d * (WALK + 1), 0], 0, 1.6]]);  // 옆길로 트인 자리
      for (const [u, v] of bridges) {
        const x = Math.max(a, u), y = Math.min(b, v), e = s => f(s) + d * 1.7;
        ribbon(x, y, P.walk, [[s => [f(s), 0.18], s => [e(s), 0.18], 0, 0.5]]); ribbon(x, y, P.curb, [[s => [f(s), 0], s => [f(s), 0.18]]]);
        ribbon(x, y, M.girder, [[s => [e(s), 0.5], s => [e(s), -2.2]]]); ribbon(x, y, P.steel, [0.62, 0.9, 1.2].map(h => [s => [e(s), h - 0.04], s => [e(s), h + 0.04]]));
        const post = []; for (let s = Math.ceil(x / 2.5) * 2.5; s < y; s += 2.5) post.push([s, e(s), 0.8, 0.08, 0.9, 0.08]); boxes(P.steel, post);
      }
    };
    side(rt, 1, right); side(outer, -1, left);
    for (const [u, v] of bridges) { const x = Math.max(a, u), y = Math.min(b, v), pier = []; ribbon(x, y, P.deck, [[s => [outer(s) - 1.7, -0.02], s => [rt(s) + 1.7, -0.02]]]); g.world.children.at(-1).renderOrder = PAINT - 1; ribbon(x, y, M.slab, [[s => [outer(s) - 1.7, -2.2], s => [rt(s) + 1.7, -2.2]]]); for (let s = Math.ceil(x / 40) * 40; s < y; s += 40) pier.push([s, (outer(s) + rt(s)) / 2, -8, Math.abs(rt(s) - outer(s)) * 0.7, 12, 2.6]); boxes(M.conc, pier); }
    for (const q of g.geo.at) { const s = q - base; if (s > a + 20 && s < b - 20) bulb.push([s - 5, rt(s) + 1.8, 2.5, 9, 0xe8f2ff]); }
    g.world.add(g.halos(bulb.map(([s, l, y, d, c]) => { const p = pt(s, l); return [p.x, y, p.z, d > 10 ? 2.6 : 0.8, c]; }))); cards(M.pool, bulb.map(([s, l, , d]) => [s, l, 0.22, d, d, 0, 1]), null);
    boxes(P.lamp, [...pole, ...arm]); kinds.forEach((tree, k) => { if (tree.length) { cards(M.trees[k], tree, 0); cards(M.trees[k], tree, Math.PI / 2); } });  // 가로수는 900 m 마다 종류가 바뀐다. 어림
    for (const q of isles) if (q > z0 - 10 && q < z1 + 60) {  // 가운데 섬 승강장
      const u = q - 42, v = q + 8, e = s => 2.1 + Math.max(0.3, isle(s) - 0.7);
      ribbon(u, v, P.walk, [[[2.1, 0.15], s => [e(s), 0.15], 0, 0.8]]); ribbon(u, v, P.curb, [[[2.1, 0], [2.1, 0.16]], [s => [e(s), 0], s => [e(s), 0.16]]]); boxes(P.curb, [[u, 3.5, 0.3, 2.4, 0.6, 0.6]]);
    }

    // 정류장
    g.geo.at.forEach((q, i) => {
      const s = q - base; if (s < a + 20 || s > b - 20) return;
      const e = g.geo.mid[i] ? 2.1 : rt(s), r = rng(g.line.id + i), name = g.geo.names[i], then = g.geo.names[i + 1], man = [], dark = [], deep = g.geo.mid[i] ? 1.9 : 2.7;
      boxes(P.steel, [[s + 0.6, e + 0.55, 1.5, 0.08, 2.9, 0.08], ...[-2, -5, -8].flatMap(d => [[s + d, e + deep, 1.35, 0.09, 2.5, 0.09]])]); boxes(P.dark, [[s - 5, e + deep - 0.75, 2.62, 1.9, 0.12, 6.6]]);
      boxes(P.glass, [[s - 5, e + deep + 0.02, 1.45, 0.04, 1.9, 6]]); boxes(P.wood, [[s - 5, e + deep - 0.35, 0.6, 0.42, 0.07, 3.4]]);
      cards(sign(0.95, 1.25, (c, w, h) => {  // 표지판: 정류장 이름, 노선 번호, 다음 정류장
        box(c, '#ffffff', 0, 0, w, h); box(c, '#1f5fbf', 0, 0, w, h * 0.17); c.textAlign = 'center'; c.textBaseline = 'middle'; const F = (k, px) => { c.font = `${k} ${px}px "Malgun Gothic", sans-serif`; };
        F(800, h * 0.1); c.fillStyle = '#fff'; c.fillText('버스정류장', w / 2, h * 0.09); F(800, h * 0.13); c.fillStyle = '#14171a'; c.fillText(name, w / 2, h * 0.31, w * 0.9);
        c.fillStyle = g.line.color; c.beginPath(); c.roundRect(w * 0.18, h * 0.45, w * 0.64, h * 0.22, 18); c.fill(); F(800, h * 0.16); c.fillStyle = '#fff'; c.fillText(g.line.id, w / 2, h * 0.565); F(600, h * 0.075); c.fillStyle = '#4a5056'; c.fillText(then ? `다음 ${then}` : '마지막 정류장', w / 2, h * 0.83, w * 0.9);
      }), [[s + 0.55, e + 0.55, 1.75, 0.95, 1.25, 0, 1]], 0);
      cards(M.poster, [[s - 8.42, e + deep - 0.72, 0.45, 1.25, 1.65, ...[[0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1]][Math.floor(r() * 4)]]], 0); boxes(P.dark, [[s - 8.36, e + deep - 0.72, 1.27, 1.4, 1.85, 0.08], [s - 1.7, e + deep - 0.72, 2.28, 1.15, 0.42, 0.1]]);
      cards(sign(1.05, 0.34, (c, w, h) => { box(c, '#0b0d0f', 0, 0, w, h); c.textBaseline = 'middle'; c.font = `800 ${h * 0.52}px "Malgun Gothic", sans-serif`; c.fillStyle = '#ffb020'; c.fillText(g.line.id, w * 0.05, h * 0.53); c.fillStyle = '#5fe08a'; c.textAlign = 'right'; c.fillText(i === S.i ? '출발' : '곧 도착', w * 0.95, h * 0.53); }), [[s - 1.76, e + deep - 0.72, 2.11, 1.05, 0.34, 0, 1]], 0);
      for (let k = 0, n = 1 + r() * 3; k < n; k++) { const x = s - 0.5 - r() * 9, l = e + 0.75 + r() * (deep - 1.2), h = 1.58 + r() * 0.22, c = Math.floor(r() * 8); man.push([x, l, 0.15, h * 0.51, h, c / 8, (c + 1) / 8]); dark.push([x, l, 0.165, 0.8, 0.8, 0, 1]); }
      cards(P.shadow, dark, null); cards(P.man, man, 0);
      flat(PAINT, s, s + 0.3, C.yellow, [[[-1.5, 0], [1.9, 0]]]); flat(PAINT, s - 14, s, C.white, [strip(() => -1.5, 0.15), strip(() => 1.75, 0.15)]); flat(PAINT, s - 14, s - 13.8, C.white, [[[-1.5, 0], [1.8, 0]]]);  // 정차 칸
    });

    // 신호등: 교차로 건너편 위에 가로로
    heads = sigs.map(q => {
      const p = pt(q.s), D = q.kind === 2 ? 9 : clamp(q.b - q.s + 3, 16, 30), fx = Math.sin(p.h), fz = -Math.cos(p.h), rx = Math.cos(p.h), rz = Math.sin(p.h), R = rt(q.s) + 0.7, at = (l, y, d = 0) => [p.x + fx * (D + d) + rx * l, y, p.z + fz * (D + d) + rz * l];
      const bar = (l, y, w, h) => { const m = new THREE.Mesh(g.BOX, P.steel); m.position.set(...at(l, y, 0.2)); m.rotation.y = -p.h; m.scale.set(w, h, 0.18); g.world.add(m); };
      bar(R, 3.1, 0.22, 6.2); bar((R - 1.2) / 2, 6, R + 1.2, 0.16);
      const ms = [0, ...(nl(q.s) > 3 ? [lf(q.s) + W * 1.5] : [])].map(l => { const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.75), HEAD[0]); m.position.set(...at(l, 5.55)); m.rotation.y = -p.h; g.world.add(m); return m; });
      if (ms[1]) bar(lf(q.s) / 2, 6, -lf(q.s) + 0.4, 0.16);
      return ms;
    });

    lims = []; street.build(a, b, segs, bridges);
    if (S.ev === 'slow') {  // 공사 구간: 표지와 라바콘
      S.zone = [L * 0.4, L * 0.4 + Math.min(220, L * 0.3)]; lims.push([...S.zone, ZONE]);
      const plate = (s, t) => { boxes(P.steel, [[s, rt(s) + 0.5, 1.4, 0.07, 2.8, 0.07]]); cards(sign(0.9, 0.9, (c, w) => { c.fillStyle = '#fff'; box(c, '#fff', 0, 0, w, w); c.strokeStyle = t === '30' ? '#d9262b' : '#8a9096'; c.lineWidth = w * 0.13; c.beginPath(); c.arc(w / 2, w / 2, w * 0.41, 0, 7); c.stroke(); c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${w * (t === '30' ? 0.42 : 0.26)}px "Malgun Gothic", sans-serif`; c.fillText(t, w / 2, w * 0.53); }), [[s - 0.06, rt(s) + 0.5, 2.1, 0.9, 0.9, 0, 1]], 0); };
      plate(S.zone[0], '30'); plate(S.zone[1], '해제'); const cone = []; for (let s = S.zone[0]; s < S.zone[1]; s += 8) cone.push([s, rt(s) - 0.15, 0.35, 0.26, 0.7, 0.26]); boxes(P.cone, cone);
    }
    const q = S.s - B.r.ds, p = pt(q, B.r.lat); B.x = p.x; B.z = p.z; B.th = p.h + B.r.psi; B.lane = null; B.said = false;
    if (!B.cars.length) traffic();
  }

  // ── 다른 차: 차로마다 앞차·버스·빨간 신호를 보고 달린다. 대수와 자리는 지어낸 것 ──
  const NUM = 30, HUE = [0xf2f2f0, 0xf2f2f0, 0xc4c8cc, 0x6b7075, 0x2a2c2f, 0x2a2c2f, 0x7a2626, 0x2b4a78, 0xe0761e];
  const shell = (make, slim) => {  // 가까이서 보는 승용차: 옆모습을 밀어 만든 몸통, 유리, 바퀴, 등
    const pos = [], col = [], put = (geo, f) => {
      const n = geo.index ? geo.toNonIndexed() : geo; n.computeVertexNormals(); const p = n.attributes.position, m = n.attributes.normal;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k), z = Math.abs(p.getZ(k)); pos.push(p.getX(k) * (slim ? (1 - 0.32 * Math.max(0, y - 0.95)) * (1 - 0.16 * Math.max(0, z - 1.55) ** 1.5) : 1), y, p.getZ(k)); const s = m.getY(k) < -0.5 ? 0.4 : 0.7 + 0.3 * Math.min(1, y / 0.7); col.push(...f.map(v => v * s)); }
    };
    const body = (pts, w, f) => { const h = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))); put(new THREE.ExtrudeGeometry(h, { depth: w - 0.16, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, steps: 1 }).translate(0, 0, -(w - 0.16) / 2).rotateY(Math.PI / 2).rotateY(Math.PI), f); };  // z: 앞이 -
    make({ put, body, quad: (x, y, z, w, h, f, d = 0.04) => put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), f), wheels: (zs, x, q) => { for (const z of zs) for (const e of [-x, x]) { put(new THREE.CylinderGeometry(q, q, 0.24, 14).rotateZ(Math.PI / 2).translate(e, q, z), [0.09, 0.09, 0.1]); put(new THREE.CylinderGeometry(q * 0.55, q * 0.55, 0.26, 10).rotateZ(Math.PI / 2).translate(e, q, z), [0.6, 0.62, 0.64]); } } });
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return q;
  };
  const sedan = taxi => ({ body, quad, wheels, put }) => {
    body([[2.2, 0.3], [2.28, 0.55], [2.24, 0.84], [2.05, 0.96], [1.5, 1.0], [0, 0.98], [-1.05, 0.95], [-1.7, 0.86], [-2.12, 0.74], [-2.3, 0.56], [-2.24, 0.3]], 1.84, [1, 1, 1]);
    body([[1.85, 0.94], [1.3, 1.24], [0.75, 1.42], [0.1, 1.47], [-0.45, 1.42], [-1.3, 0.92]], 1.66, [0.07, 0.08, 0.1]); body([[1.02, 1.34], [0.7, 1.46], [0.1, 1.51], [-0.38, 1.47], [-0.5, 1.42]], 1.62, [1, 1, 1]);
    for (const x of [-0.89, 0.89]) { for (const z of [1.4, -1.4]) put(new THREE.CylinderGeometry(0.39, 0.39, 0.06, 16).rotateZ(Math.PI / 2).translate(x, 0.35, z), [0.05, 0.05, 0.055]); quad(x * 1.12, 0.98, -0.78, 0.2, 0.13, [0.9, 0.9, 0.9], 0.16); quad(x * 0.93, 1.16, 0.18, 0.02, 0.44, [0.05, 0.05, 0.06], 0.09); }
    wheels([1.4, -1.4], 0.82, 0.33); if (taxi) quad(0, 1.58, 0.05, 0.62, 0.14, [1.5, 1.4, 1.1], 0.2);
    for (const x of [-0.66, 0.66]) { quad(x * 0.95, 0.8, 2.3, 0.46, 0.1, [1.2, 0.06, 0.05]); quad(x * 0.95, 0.66, -2.24, 0.42, 0.09, [1.3, 1.3, 1.2], 0.12); }
    quad(0, 0.62, 2.32, 0.52, 0.11, [1.1, 1.1, 1.05]); quad(0, 0.4, 2.3, 1.4, 0.16, [0.06, 0.06, 0.07]); quad(0, 0.46, -2.33, 1.2, 0.2, [0.05, 0.05, 0.055]);
    quad(0, 0.03, 0, 1.95, 0.01, [0, 0, 0], 4.7);  // 차 밑 그늘
  };
  const lights = (quad, x, z, y) => { for (const e of [-x, x]) { quad(e, y, z, 0.3, 0.18, [1.4, 0.12, 0.1]); quad(e, y, -z, 0.34, 0.2, [1.4, 1.4, 1.3]); } };
  const KIND = [shell(sedan(false), true), shell(sedan(true), true), shell(({ body, quad, wheels }) => {  // 1톤 트럭
    body([[-0.95, 0.42], [-0.95, 1.9], [-1.75, 1.94], [-2.3, 1.12], [-2.38, 0.42]], 1.72, [1, 1, 1]); body([[-1.05, 1.18], [-1.05, 1.78], [-1.8, 1.8], [-2.24, 1.14]], 1.76, [0.12, 0.14, 0.17]); quad(0, 1.45, 0.85, 1.78, 1.5, [1.15, 1.15, 1.12], 3.3); quad(0, 0.6, 0.8, 1.5, 0.2, [0.16, 0.17, 0.18], 3.3);
    wheels([1.5, -1.5], 0.76, 0.34); lights(quad, 0.7, 2.44, 0.74); quad(0, 1.45, 2.52, 0.05, 1.4, [0.5, 0.5, 0.5]); quad(0, 0.03, 0, 1.9, 0.01, [0, 0, 0], 5);
  }), shell(({ body, quad, wheels }) => {  // 시내버스
    body([[5.4, 0.35], [5.4, 2.95], [-5.3, 3.0], [-5.45, 1.2], [-5.42, 0.35]], 2.42, [1, 1, 1]); for (const x of [-1.24, 1.24]) for (let k = 0; k < 6; k++) quad(x, 1.95, -4.1 + k * 1.62, 0.03, 0.95, [0.12, 0.15, 0.18], 1.5); quad(0, 1.95, -5.46, 2.2, 1.35, [0.12, 0.15, 0.18], 0.06); quad(0, 2.78, -5.46, 1.7, 0.24, [1.3, 0.75, 0.15], 0.08); quad(0, 2.0, 5.48, 2, 0.8, [0.12, 0.15, 0.18], 0.06);
    wheels([2.9, -2.9], 1.1, 0.48); lights(quad, 0.95, 5.5, 0.85); quad(0, 0.03, 0, 2.5, 0.01, [0, 0, 0], 11);
  })];
  const autos = new THREE.Group(), O = new THREE.Object3D(); autos.visible = false; g.scene.add(autos);
  const fleet = KIND.map(q => { const m = new THREE.InstancedMesh(q, M.auto, NUM + 4); m.frustumCulled = false; for (let k = 0; k < NUM + 4; k++) m.setColorAt(k, new THREE.Color()); autos.add(m); return m; }), TINT = HUE.map(c => new THREE.Color(c)), BUSES = [0x2f62b5, 0x4c9a3c].map(c => new THREE.Color(c)), PORTER = [0x3b62a6, 0xf0f0ee, 0xf0f0ee].map(c => new THREE.Color(c));
  const spots = g.halos([], (NUM + 4) * 2), beam = new THREE.InstancedMesh(new THREE.PlaneGeometry(5.5, 17).rotateX(-Math.PI / 2).translate(0, 0.21, -10.2), M.ahead, NUM + 4); spots.frustumCulled = beam.frustumCulled = false; autos.add(spots, beam);  // 다른 차의 등이 번진 빛과 앞길에 비친 빛
  const typeOf = c => c.d < 0 && c.k % 6 === 1 ? 3 : c.k % 5 === 2 ? 2 : c.k * 5 % HUE.length === 8 ? 1 : 0, long = c => typeOf(c) === 3 ? 3.3 : 0;  // 시내버스는 맞은편에만 다닌다
  let dice = Math.random;
  const lanesOf = c => c.d > 0 ? nl(c.s) : opp(c.s);
  const sideAt = (c, s) => laneLat(Math.min(c.j, nl(s) - 1), s);
  const sideOf = c => c.d > 0 ? sideAt(c, c.s) : lf(c.s) - md(c.s) - (Math.min(c.j, opp(c.s) - 1) + 0.5) * W;
  function place(c, s) {  // 빈자리에 새로 놓는다. 자리가 없으면 다음에
    c.s = s; c.free = null; c.v = c.v0 = 9 + dice() * 4.5; const n = lanesOf(c); c.on = false;
    if (n < 1 || s + base < 5 || s + base > g.geo.len - 5 || inside(xs, s, 12)) return;
    c.j = Math.floor(dice() * n); if (c.d > 0) { if (central(s) && !c.j) return; if (c.j === n - 1 && !central(s) && dice() < 0.6) return; }  // 버스차로는 비우고 맨 오른쪽 차로는 드물게
    if (Math.abs(s - S.s + LEN / 2) < 16 || B.cars.some(o => o !== c && o.on && o.d === c.d && o.j === c.j && Math.abs(o.s - s) < 28)) return;
    c.lat = sideOf(c); c.on = true;
  }
  function traffic() {
    dice = rng(S.seed + 5); B.cars = Array.from({ length: NUM }, (_, k) => ({ k, d: k < 17 ? 1 : -1 }));
    for (const c of B.cars) place(c, S.s - 40 + dice() * 290);
  }
  const lane = c => Math.min(c.j, (c.d > 0 ? nl : opp)(c.s + 25 * c.d) - 1);  // 25 m 앞에서 있을 차로
  function moveCars(dt) {
    const reds = sigs.filter(q => light(q)[0] < 2);
    for (const c of B.cars) {
      if (c.free) { const f = c.free; c.v = Math.min(c.v0, c.v + dt * 1.5); f.x += Math.sin(f.h) * c.v * dt; f.z -= Math.cos(f.h) * c.v * dt; if ((f.t += dt) > 7) c.on = false, c.free = null; continue; }
      if (!c.on || c.s < S.s - 80 || c.s > S.s + 300 || !lanesOf(c)) { place(c, c.d > 0 ? dice() < 0.5 ? S.s + 200 + dice() * 90 : S.s - 45 - dice() * 30 : S.s + 180 + dice() * 110); if (!c.on) continue; }
      let lead = 1e9, vl = 0; const look = (d, v) => { if (d > -1 && d < lead) { lead = d; vl = v; } };
      for (const o of B.cars) if (o !== c && o.on && !o.free && o.d === c.d && (Math.abs(o.lat - c.lat) < 1.6 || lane(o) === lane(c)) && ((o.s - c.s) * c.d || o.k - c.k) > 0) look(Math.max(0.3, (o.s - c.s) * c.d - 4.7 - long(o) - long(c)), o.v - 1);  // 차로가 줄면 앞뒤로 끼어든다
      if (c.d > 0) {
        const ds = S.s - c.s, l = latBus(c.s + 4), go = Math.min(Math.abs(l - c.lat), Math.abs(B.goal - c.lat), Math.abs(B.side - c.lat), Math.abs(B.side - sideAt(c, c.s + 14)), Math.abs(B.side - sideAt(c, c.s + 28)));  // 버스가 끼어들려는 차로의 차도 속도를 줄인다
        if (go < 2.5) { if (ds - LEN > -4) look(Math.max(0, ds - LEN - 3), S.v); else if (ds > -1 && Math.abs(l - c.lat) > 2.3) look(3, Math.max(0, S.v - 2)); }
        for (const q of reds) if (q.s - c.s > 1 && (light(q)[0] === 0 || q.s - c.s > c.v * 2)) look(q.s - c.s - 2.6, 0);
      } else for (const q of reds) { const stop = q.b + (q.kind === 2 ? 3 : 7); if (c.s - stop > 1 && (light(q)[0] === 0 || c.s - stop > c.v * 2)) look(c.s - stop - 2.6, 0); }
      const gapWish = 2 + Math.max(0, c.v * 1.2 + c.v * (c.v - vl) / 4), top = Math.min(c.v0, limAt(c.s) * 0.95);
      c.v = Math.max(0, c.v + dt * clamp(1.6 * (1 - (c.v / top) ** 4 - (lead < 1e8 ? (gapWish / Math.max(lead, 0.3)) ** 2 : 0)), -6, 1.6));
      const was = c.s; c.s += c.d * c.v * dt; if (c.d < 0 && !opp(c.s - 12)) { const p = pt(c.s, c.lat); c.free = { x: p.x, z: p.z, h: p.h + Math.PI, t: 3 }; continue; }  // 맞은편 찻길이 갈라져 나가면 곧장 빠진다
      const t = turns.find(([u, v]) => c.d > 0 ? was < u - 8 && c.s >= u - 8 : was > v + 8 && c.s <= v + 8);
      if (t && !(c.d > 0 && (t[2] ? c.j === 0 : c.j === nl(c.s) - 1))) { const p = pt(c.s, c.lat); c.free = { x: p.x, z: p.z, h: p.h + (c.d > 0 ? 0 : Math.PI), t: 0 }; continue; }  // 도는 차로가 아니면 곧장 간다
      const goal = sideOf(c); c.lat += clamp(goal - c.lat, -dt * 1.6, dt * 1.6);
      if (Math.abs(goal - c.lat) > 4) c.on = false;
    }
  }
  function drawCars() {
    const many = [0, 0, 0, 0], dots = [], dark = g.tod.night > 0.02; beam.count = 0;
    const put = (x, z, h, t, n) => {
      const m = fleet[t], k = many[t]++; O.position.set(x, 0, z); O.rotation.y = -h; O.updateMatrix(); m.setMatrixAt(k, O.matrix); m.setColorAt(k, t === 3 ? BUSES[n % 2] : t === 2 ? PORTER[n % 3] : TINT[n * 5 % HUE.length]);
      if (dark) { const sx = Math.sin(h), sz = -Math.cos(h), front = (B.x - x) * sx + (B.z - z) * sz > 0, [d, w, y] = [[front ? 2.3 : 2.35, 0.63, front ? 0.66 : 0.8], [front ? 2.3 : 2.35, 0.63, front ? 0.66 : 0.8], [2.46, 0.7, 0.74], [5.52, 0.95, 0.85]][t], e = front ? d : -d; for (const q of [-w, w]) dots.push([x + sx * e - sz * q, y, z + sz * e + sx * q, front ? 1.5 : 0.8, front ? 0xfff2d8 : 0xff2a18]); beam.setMatrixAt(beam.count++, O.matrix); }  // 이쪽을 보는 등만
    };
    for (const c of B.cars) if (c.on) { const t = typeOf(c); if (c.free) put(c.free.x, c.free.z, c.free.h, t, c.k); else { const p = pt(c.s, c.lat); put(p.x, p.z, p.h + (c.d > 0 ? 0 : Math.PI), t, c.k); } }
    const q = sigs.find(q => q.kind === 0 && q.b - q.a > 9 && q.s > S.s - 5 && light(q)[0] === 0);  // 우리가 빨간불이면 가로지르는 차가 지나간다
    if (q) { const [, stop] = CYCLE[0], t = stop - light(q)[1]; for (let n = 0; n < 4; n++) { const l = (t - 2 - n * 1.7) * 11 - 55; if (l > -55 && l < 60 && t < stop - 1) { const p = pt((q.a + q.b) / 2 + 2, l); put(p.x, p.z, p.h + Math.PI / 2, n === 2 ? 2 : 0, n); } } }
    spots.userData.set(dots); beam.instanceMatrix.needsUpdate = true;
    fleet.forEach((m, t) => { m.count = many[t]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; });
  }

  // ── 운전석 ──
  const cab = new THREE.Group(); cab.visible = false; g.scene.add(cab);
  const part = (m, x, y, z, w, h, d, rx = 0, rz = 0) => { const o = new THREE.Mesh(g.BOX, m); o.position.set(x, y, z); o.scale.set(w, h, d); o.rotation.set(rx, 0, rz); cab.add(o); return o; };  // z: 앞머리에서 뒤로
  const cBlack = bright({ color: 0x15171a }), cGray = bright({ color: 0x272b30 }), cEdge = bright({ color: 0x3a4047 }), cTop = bright({ color: 0xb7bcc0 });
  part(cGray, 0, 0.92, 0.32, 2.5, 0.62, 0.62); part(cEdge, 0, 1.235, 0.32, 2.5, 0.02, 0.62); part(cBlack, -0.7, 1.3, 0.42, 0.78, 0.16, 0.34, -0.5);  // 계기판
  for (const x of [-1.22, 1.22]) { part(cBlack, x * 1.02, 1.95, 0.04, 0.07, 2.1, 0.1); part(cBlack, x, 2.0, 1.55, 0.05, 2, 0.1); }
  part(cGray, 0, 3.02, 0.35, 2.5, 0.3, 0.8); part(cTop, 0, 2.98, 5.2, 2.5, 0.1, 9); part(cBlack, 0, 1.24, 0.03, 2.5, 0.06, 0.08);
  // 고개를 돌리면 보이는 차 안: 바닥, 앞문 뒤로 이어진 벽과 창틀, 의자, 손잡이 기둥. 모양은 어림
  const cSeat = bright({ color: 0x2f5f8f }), cPole = bright({ color: 0xd9a520 });
  part(cEdge, 0, 0.36, 5, 2.5, 0.06, 9.2);
  for (const x of [-1.22, 1.22]) { part(cGray, x, 0.81, 4.9, 0.08, 0.88, 9.4); part(cGray, x, 2.84, 5.15, 0.08, 0.2, 8.9); for (const z of [2.75, 4.5, 6.3, 8.1]) part(cBlack, x, 2.0, z, 0.05, 1.75, 0.09); }
  for (const z of [3.6, 4.6, 5.6, 6.6, 7.6]) for (const x of [-0.85, 0.85]) { part(cSeat, x, 0.82, z, 0.62, 0.1, 0.45); part(cSeat, x, 1.16, z + 0.22, 0.62, 0.62, 0.08); }
  for (const [x, z] of [[0.5, 2.75], [-0.45, 4.5], [0.45, 6.3]]) part(cPole, x, 1.65, z, 0.035, 2.6, 0.035);
  part(cGray, 0, 1.6, 9.6, 2.5, 2.7, 0.06);
  const cGlass = bright({ map: tex(64, 128, (c, w, h) => { shade(c, 0, 0, w, h, true, [0, '#9fb6c8'], [0.45, '#c8d3da'], [0.5, '#7d8588'], [1, '#4d5154']); box(c, '#5d6a55', w * 0.84, h * 0.1, w * 0.16, h * 0.9); }) });  // 바깥 거울. 비친 모습은 그림이다
  for (const x of [-1.86, 1.7]) { part(cBlack, x, 2.12, -0.34, 0.22, 0.4, 0.1); part(cGlass, x, 2.12, -0.285, 0.18, 0.35, 0.01); part(cBlack, x * 0.86, 2.36, -0.2, 0.5, 0.03, 0.03); }
  const inner = [cBlack, cGray, cEdge, cTop, cSeat, cPole, cGlass].map(m => [m, m.color.clone(), m === cGlass ? 0.7 : 0.6]);  // 밤에는 운전석도 어둡다
  const wheel = new THREE.Group(); wheel.position.set(-0.7, 1.42, 0.66); wheel.rotation.set(-0.95, 0, 0, 'YXZ');
  { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.017, 8, 36), cBlack), spin = new THREE.Group(); spin.add(ring); for (const a of [0, 2.1, 4.2]) { const o = new THREE.Mesh(g.BOX, cEdge); o.scale.set(0.035, 0.23, 0.012); o.position.set(Math.sin(a) * 0.115, -Math.cos(a) * 0.115, 0); o.rotation.z = a; spin.add(o); } const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16), cGray); hub.rotation.x = Math.PI / 2; spin.add(hub); wheel.add(spin); wheel.userData.spin = spin; cab.add(wheel); }

  // ── 주행 ──
  function locate(x, z, s) {  // 그 자리가 길에서 어디인가. s 는 대강의 거리
    let p; for (let k = 0; k < 6; k++) { p = pt(s); s += (x - p.x) * Math.sin(p.h) - (z - p.z) * Math.cos(p.h); }
    p = pt(s); return { s, lat: (x - p.x) * Math.cos(p.h) + (z - p.z) * Math.sin(p.h), h: p.h };
  }
  const body = (d, l) => [B.x + Math.sin(B.th) * d + Math.cos(B.th) * l, B.z - Math.cos(B.th) * d + Math.sin(B.th) * l];  // 뒷바퀴에서 앞으로 d, 오른쪽으로 l
  const latBus = s => { const t = clamp((s - (S.s - NOSE)) / NOSE, -0.3, 1); return B.r.lat + (B.front - B.r.lat) * t; };
  // ── 승객. 사람 수와 만족도는 모두 어림이다. 씨앗이 같으면 같은 손님이 나온다 ──
  const SEATS = 25, ROOM = 55, luck = k => rng(S.seed + k * 977), busy = i => /역/.test(g.st[i].name) ? 1.7 : 1;
  const please = d => { S.mood = clamp(S.mood + d * (d < 0 ? 1 + Math.max(0, S.load - SEATS) / SEATS : 1), 0, 100); };  // 서 있는 손님이 많을수록 더 크게 떨어진다
  function queue() {  // 다음 정류장에서 타고 내릴 손님
    const i = S.i + 1, r = luck(i), end = i === g.st.length - 1;
    if (!S.k) { S.load = S.rode = Math.round(S.i ? 8 + r() * 14 : 3 + r() * 6); S.mood = 100; }
    S.off = end ? S.load : Math.round(S.load * (0.05 + r() * 0.2)); S.on = end ? 0 : Math.min(ROOM - S.load + S.off, Math.round((1 + r() * 6) * busy(i))); S.bell = false;
    const e = g.geo.mid[i] ? 2.1 : rt(L), deep = g.geo.mid[i] ? 0.7 : 1.5; B.run = null;
    B.queue = Array.from({ length: Math.min(S.on, 10) }, () => ({ s: L - 0.6 - r() * 7, lat: e + 0.75 + r() * deep, h: 1.58 + r() * 0.22, c: Math.floor(r() * 8), t: 0 }));
  }
  function alight(good, late) {  // 문이 열리면 내리고 탄다
    please((good ? 2 : S.rough ? 0 : 1) - Math.min(10, Math.max(0, late) / 3)); S.load += S.on - S.off; S.rode += S.on; S.bell = false; B.queue = []; street.leave(Math.min(S.off, 4));
  }
  function runner() {  // 문을 닫으려는데 뛰어오는 손님. 기다린 시간은 다음 구간의 시간에서 빠진다. 중앙차로 정류장은 찻길을 건너야 해서 없다
    const i = S.i + 1, r = luck(i + 500); if (r() > 0.45 || g.geo.mid[i] || S.load >= ROOM) return false;
    B.run = { s: S.s + 14 + r() * 14, lat: edge(S.s) + 2.4, h: 1.6 + r() * 0.2, c: Math.floor(r() * 8), t: 0 }; S.phase = 'late'; return true;
  }
  const RUN = 3.2, due = () => (B.run.s - S.s + 1) / RUN;  // 뛰는 빠르기(m/s), 앞문에 닿을 때까지 남은 시간
  function chase(dt) {
    B.lost += dt; B.run.s -= RUN * dt; B.run.t += dt * 1.8; B.run.lat = edge(S.s) + 0.8 + 1.6 * smooth(1, 5, B.run.s - S.s); if (due() > 0) return;  // 화단 뒤로 뛰다가 문 앞에서 다가온다
    B.run = null; S.load++; S.rode++; S.total += 5; please(3); flash('뛰어온 손님이 탔습니다 +5', 4000); g.depart();
  }
  const once = (key, sec) => { if (B.clk < (B.cool[key] ?? -1)) return false; B.cool[key] = B.clk + sec; return true; };
  const broke = (key, text, sec = 5, why) => { if (once(key, sec)) { api.last = key; api.why = why; S.viol++; S.broke++; please(-6); flash(text); g.beep(220, 196); } };
  const nextTurn = () => turns.find(t => t[1] > S.s - 4);
  const laneNo = (x, s) => clamp(Math.round((x - lf(s)) / W - 0.5), 0, nl(s) - 1);  // 옆 거리 x 가 몇째 차로인가. 왼쪽 끝이 0
  const room = () => Math.min(L - S.s, (nextTurn()?.[0] ?? 1e9) - S.s);  // 원래 차로로 돌아와 있어야 하는 곳까지
  const inTurn = () => turns.find(t => S.s > t[0] - 8 && S.s - B.r.ds < t[1] + 2);
  const beside = (from, to) => B.cars.some(c => c.on && !c.free && c.d > 0 && c.s > S.s - LEN - 4 - Math.max(0, c.v - S.v) * 1.5 && c.s < S.s + 5 + Math.max(0, S.v - c.v) * 2.5 && c.lat > Math.min(from, to) - 1 && c.lat < Math.max(from, to) + 1 && Math.abs(c.lat - from) > 2);
  const want = s => {  // 자동 핸들이 따라갈 옆 거리: 정류장에서는 연석 쪽으로 붙는다
    const near = Math.max(smooth(L - 42, L - 14, s) * (1 - smooth(L + 2, L + 26, s)), 1 - smooth(0, 24, s));
    return B.lane === null ? 0.45 * near : laneLat(Math.min(B.lane, nl(s) - 1), s);
  };
  function step(dt) {
    B.clk += dt; moveCars(dt); street.step(dt);
    if (S.phase === 'late') chase(dt);
    if (S.phase === 'doors' && (S.wait -= dt) <= 0) { g.next(); S.phase = 'run'; }
    if (S.phase !== 'run') return;
    const move = (v, to, up, down) => v + clamp(to - v, -dt / down, dt / up);
    B.gas = move(B.gas, hold.up && !hold.down && !hold.hard ? 1 : 0, 0.5, 0.15); B.brk = move(B.brk, hold.down ? 1 : 0, 0.5, 0.2);
    const grip = S.ev === 'rain' ? GRIP : 1, a = B.gas * PULL * Math.min(1, 8 / Math.max(S.v, 0.1)) - (hold.hard ? HARD : B.brk * SOFT) * grip - (S.v > 0 ? 0.12 + 0.0005 * S.v * S.v : 0);
    if (hold.hard && S.v > 1) S.rough = true;
    S.a += (a - S.a) * Math.min(1, dt / 0.15); S.v = Math.max(0, S.v + S.a * dt); if (!S.v && a <= 0) S.a = 0;
    // 핸들. 앞을 보고 B.side(가고 싶은 옆 거리)를 따라 꺾는다. 누가 B.side 를 정하느냐가 두 모드의 차이
    const sr = S.s - B.r.ds;
    let aim;
    const d = S.v * 0.35 + 1, k = (pt(sr + d + 1.5).h - pt(sr + d - 1.5).h) / 3, slide = Math.min(1.8, S.v * 0.16) * dt, turn = inTurn(), u = clamp((hold.right - hold.left) || B.drag, -1, 1);
    const soft = turn ? LOCK : Math.min(LOCK, BASE * 1.8 / Math.max(1, S.v * S.v));  // 옆으로 갈 때 승객이 쏠리지 않을 만큼만 꺾는다
    let goal, go = true; B.blink = turn ? turn[2] ? -1 : 1 : 0;
    if (S.pro && turn) {  // 기사 모드의 모퉁이: 도는 쪽을 누르고 있으면 안내선대로 돈다. 놓치고 크게 벗어나면 저절로 돌아온다
      goal = 0; go = u * (turn[2] ? -1 : 1) > 0.15 || Math.abs(B.r.lat) > 5; B.dir = 0;
      if (!go) B.side = clamp(B.r.lat, -1.5, 1.5);
    } else if (S.pro) {  // 기사 모드의 곧은 길: 누르는 동안 옆으로 가고 놓으면 그 차로에 맞춰 선다
      if (u) { if (B.dir !== Math.sign(u) || !B.push) B.held = 0; B.push = true; if (S.v > 2) B.held += dt; B.dir = B.blink = Math.sign(u); goal = B.side + B.dir; B.goal = B.side + B.dir * 2.2; if (beside(B.side, B.goal)) { goal = B.side; B.hush = 0.4; } }  // 옆에 차가 있으면 붙지 않는다
      else {
        B.push = false; const reach = B.held > 0.6 ? 0.98 : 0.78, x = (B.side - lf(S.s)) / W - 0.5, to = j => laneLat(clamp(j, 0, nl(S.s) - 1), S.s); let c = to(B.dir ? B.dir > 0 ? Math.floor(x + reach) : Math.ceil(x - reach) : Math.round(x)); if (B.dir && beside(B.side, c)) c = to(Math.round(x));  // 0.7 m를 넘거나 0.6초 넘게 누르면 옮긴 것으로 본다
        goal = L - S.s < 45 && Math.abs(B.side) < 1.6 ? want(S.s) : c + clamp(B.side - c, -0.55, 0.55); if (Math.abs(goal - B.side) < 0.05) B.dir = 0; else B.blink = B.dir;
      }
      const far = S.s + S.v * 3 + 10; goal = clamp(goal, Math.max(lf(S.s), Math.min(0, lf(far))) + HALF + 0.1, Math.max(0.45, Math.min(edge(S.s), edge(far)) - HALF - 0.1));  // 앞에서 좁아지는 턱도 미리 피한다
    } else {
      if (B.lane !== null && (room() < 60 + 40 * Math.abs(B.side) / W || central(S.s))) { B.lane = null; if (S.v > 1) flash('다시 안내선 차로로 돌아갑니다'); }
      goal = B.goal = Math.min(B.lane === null ? want(S.s) : Math.max(want(S.s), want(S.s + 50)), Math.max(0.45, Math.min(edge(S.s), edge(S.s + 50)) - HALF - 0.1)); const far = goal - B.side;  // 앞에서 왼쪽 차로가 없어지면 미리 오른쪽으로 옮긴다
      if (!turn && Math.abs(far) > 0.9) { B.blink = Math.sign(far); if (Math.abs(B.r.lat - B.side) < 0.8 && beside(B.side, goal) && (B.lane !== null || room() > 50 + 25 * Math.abs(far) / W)) { goal = Math.max(B.side, lf(S.s) + HALF + 0.1); B.hush = 0.4; } }  // 옆 차가 지나갈 때까지 기다린다
    }
    B.hush = Math.max(0, (B.hush ?? 0) - dt); B.side += clamp(goal - B.side, -slide, slide) * (S.pro && Math.abs(u) > 0.15 ? Math.abs(u) : 1);
    aim = go ? clamp(Math.atan(BASE * k / (1 - k * B.r.lat)) + clamp(-0.09 * clamp(B.r.lat - B.side, -1.5, 1.5) - 0.85 * B.r.psi, -soft, soft), -LOCK, LOCK) : 0;
    B.steer += clamp(aim - B.steer, -dt * 0.9, dt * 0.9);
    B.th += S.v * Math.tan(B.steer) / BASE * dt; B.x += Math.sin(B.th) * S.v * dt; B.z -= Math.cos(B.th) * S.v * dt;
    const sway = (S.pro || turn) && S.v * S.v * Math.abs(Math.tan(B.steer)) / BASE > SWAY;  // 쉬운 운전은 핸들이 스스로 도니 모퉁이 빠르기만 본다
    if (sway) S.rough = true;
    if (sway || S.a < -2.8) { please((S.a < -2.8 ? -10 : -4) * dt); if (once('sway', 6)) flash('손님들이 휘청였습니다'); }
    if (S.ev === 'soft' && inside(turns, S.s, 0) && S.v > 16.5 * KMH) S.fail = true;

    const rear = locate(B.x, B.z, sr + S.v * dt), nose = locate(...body(NOSE, 0), S.s + S.v * dt), was = S.s;
    S.s = nose.s; B.front = nose.lat; B.r = { ds: nose.s - rear.s, lat: rear.lat, psi: wrap(B.th - rear.h) };
    // 연석과 중앙선
    let push = 0, scrape = false;
    for (const [d, l] of [[BASE, HALF], [0, HALF], [BASE, -HALF], [0, -HALF]]) {  // 바퀴 자리로 본다. 앞머리는 연석 위로 지나가도 된다
      const c = locate(...body(d, l), rear.s + d);
      if (l > 0) { const over = c.lat - edge(c.s) - (inside(xs, c.s, 8) || inside(g.geo.or, c.s + base) ? 4 : 0); if (over > 0) { push = Math.min(push, -over); if (S.v > 0.3 && over > 0.2) scrape = true, broke('curb', '연석에 닿았습니다', 4, [over, d, rt(c.s), S.v]); } }
      else if (!inside(xs, c.s, 9)) { const over = lf(c.s) - 0.35 - c.lat; if (over > 0) { if (!opp(c.s) || md(c.s) > 1.6) push = Math.max(push, over); if (over > 0.2) scrape = true, broke('line', '중앙선을 넘었습니다', 6, [over, d, lf(c.s), nl(c.s), S.v]); } }
    }
    if (push) { B.x += Math.cos(rear.h) * push; B.z += Math.sin(rear.h) * push; B.th -= B.r.psi * Math.min(1, dt * 4); if (scrape) S.v *= 1 - Math.min(0.5, dt * 2); }
    // 다른 차와 부딪침
    for (const c of B.cars) if (c.on && !c.free && Math.abs(c.s - (S.s - LEN / 2)) < LEN / 2 + 2.1 && Math.abs(c.lat - latBus(c.s)) < HALF + 0.85) {
      if (!S.pro && Math.abs(c.lat - latBus(c.s)) > 1) { c.lat += Math.sign(c.lat - latBus(c.s)) * dt * 3; continue; }  // 쉬운 운전은 버스가 스스로 옆 차로로 가므로 옆에서 닿은 것은 세지 않고 비켜 준다
      if (c.s > S.s - 1) { S.v = Math.min(S.v, c.v * 0.7); c.v = Math.max(c.v, S.v) + 1; c.s = Math.max(c.s, S.s + 2.3); } else c.lat += Math.sign(c.lat - latBus(c.s)) * dt * 3;
      if (S.auto || (!S.pro && S.v < 2.5)) continue;  // 쉬운 운전에서 천천히 가다 살짝 닿은 것은 봐준다. 타고 가는 승객에게는 알리지 않는다
      S.rough = true; broke('hit', '다른 차와 부딪쳤습니다', 6, [c.s - S.s, c.lat, sideOf(c), latBus(c.s), c.v, S.v, c.j, nl(c.s)]);
    }
    // 신호와 제한속도
    const red = sigs.find(q => q.s > S.s - 0.2 && light(q)[0] === 0), wait = S.v < 0.5 && !!red && red.s - S.s < 70;
    for (const q of sigs) if (was < q.s && S.s >= q.s && light(q)[0] === 0) { broke('red' + q.s, '빨간불에 지나갔습니다', 3); }
    const lim = limAt(S.s); B.over = S.v > lim + 5 * KMH ? B.over + dt : 0;
    if (S.ev === 'slow' && inside(lims, S.s) && S.v > ZONE + 2 * KMH) S.fail = true;
    if (B.over > 2.5) { B.over = -4; broke('fast', '제한속도를 넘었습니다', 4); }
    if (S.v > 0.3) S.moved = true;
    if (wait && S.moved && B.red !== red) { B.red = red; S.ref += 9; }  // 빨간불에 서고 다시 출발하느라 잃는 시간. 신호마다 한 번
    B.wait = wait; if (S.moved && !wait) S.t += dt;  // 신호를 기다리는 동안은 시간을 세지 않는다
    if (!B.said && S.moved && L - S.s < Math.min(230, L * 0.6)) { B.said = true; say(notice()); flash(`이번 정류장은 ${g.st[S.i + 1].name}입니다`, 5000); }
    if (!S.bell && S.off && S.moved && L - S.s < Math.min(170, L * 0.45)) { S.bell = true; g.beep(1319, 1047); }
    const off = locate(...body(NOSE - 1.6, HALF), S.s); B.gap = edge(off.s) - off.lat; const err = S.s - L;
    if (err > 30) { please(-15); g.pass(); }
    else if (S.v < 0.02 && S.moved && Math.abs(err) < REACH && (!S.pro || B.gap < 3) && !hold.up) { S.v = S.a = 0; S.phase = 'open'; S.err = err; }
  }
  const door = () => { if (S.phase === 'open') g.arrive(S.err); else if (S.phase === 'late') { B.run = null; please(-6); flash('손님을 두고 떠납니다', 4000); g.depart(); } };
  const resume = () => { if (S.phase === 'open') { S.phase = 'run'; S.moved = true; } };  // 문을 열기 전에 다시 가속하면 자리를 고쳐 세울 수 있다
  // 정차 60점: 앞뒤 40(±1 m 만점, 5 m 에서 0), 연석과의 틈 20(50 cm 만점, 1.5 m 에서 0)
  const score = err => Math.round(40 * clamp(1 - (Math.abs(err) - 1) / 4, 0, 1) + 20 * clamp(1 - (B.gap - 0.5), 0, 1));
  const good = err => Math.abs(err) <= 1 && B.gap <= 0.6;

  function pace() {  // 제한과 모퉁이를 지키며 신호에 안 걸리고 달릴 때 걸리는 시간
    const v = Float32Array.from({ length: L + 1 }, (_, s) => Math.min(limAt(s) * 0.92, inside(turns, s, 2) ? 4.4 : 99)); v[L] = 0; let t = 0, u = 0;
    for (let s = L - 1; s >= 0; s--) v[s] = Math.min(v[s], Math.sqrt(v[s + 1] ** 2 + 2 * 1.3));
    for (let s = 1; s <= L; s++) { const w = Math.min(v[s], Math.sqrt(u * u + 2 * 0.95 * Math.min(1, 8 / Math.max(u, 0.1)))); t += 2 / Math.max(0.5, u + w); u = w; }
    return t + 5 * sigs.filter(q => q.s > 0 && q.s < L).length;
  }
  const reach = () => S.v * S.v / 2 / (SOFT * 0.8 * (S.ev === 'rain' ? GRIP : 1)) + S.v * 0.5;  // 보통 제동의 8할로 멈추는 거리(m)
  const begin = () => { queue(); S.t = B.lost; B.lost = 0; B.red = null; S.ref = Math.ceil(pace() * (S.ev === 'fast' ? 1.12 : 1.25) + 10); flash(S.auto ? '' : S.ev ? EV[S.ev][1] : S.k ? '' : S.pro ? '누르는 쪽으로 움직이고 놓으면 차로에 맞춰 섭니다' : '핸들은 스스로 돕니다. 가속과 브레이크를 누르고 계세요', S.ev || !S.k ? 6000 : 0); };
  const events = (i, seg) => [seg.dist >= 420 && 'slow', 'fast', 'rain', g.geo.turn.some(([a, b]) => a > g.geo.at[i] + 20 && b < g.geo.at[i + 1] - 10) && 'soft'];
  const notice = () => [`${g.line.id}/now-${S.i + 1}`, S.i + 2 < g.st.length ? `${g.line.id}/next-${S.i + 2}` : '3217/final'];

  // ── 화면 ──
  const text = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
  function evText() {
    const [a, b] = S.zone ?? [], m = x => Math.max(0, Math.ceil(x / 10) * 10);
    if (S.ev === 'slow') return S.fail ? '공사 구간에서 규칙을 어겼습니다' : S.s < a ? `공사 구간 시작까지 ${m(a - S.s)} m` : S.s < b ? `공사 구간 30 km/h 해제까지 ${m(b - S.s)} m` : '공사 구간 통과';
    if (S.ev === 'fast') return `배차 회복 ${g.clock(S.ref)} 안에 도착`;
    return S.ev === 'rain' ? '비 오는 날 1 m 안에 정차' : S.fail ? '모퉁이를 너무 빨리 돌았습니다' : '모퉁이는 15 km/h 아래로';
  }
  function hud() {
    const left = L - S.s, rem = S.ref - S.t, lim = limAt(S.s) / KMH, q = sigs.find(q => q.s > S.s - 0.5), now = performance.now();
    text('speed', `${Math.round(S.v / KMH)}`); text('next', g.st[S.i + 1].name); text('way', `${g.line.name} ${S.k + 1}/${S.plan.length}`);
    text('lim', `제한 ${Math.round(lim)} km/h`); $('lim').classList.toggle('late', S.v / KMH > lim + 3);
    text('dist', left >= 0 ? `${left < 50 ? left.toFixed(1) : Math.round(left)} m` : `+${(-left).toFixed(1)} m`); text('time', (rem < 0 ? '지연 ' : '') + g.clock(rem)); $('time').classList.toggle('late', rem < 0);
    text('score', `${S.total}점${S.combo > 1 ? ` · 정위치 ${S.combo}연속` : ''} · 승객 ${S.load}명 · 만족도 ${Math.round(S.mood)}%`); $('ev').hidden = !S.ev || S.phase !== 'run'; if (S.ev) text('ev', evText());
    const near = q && q.s - S.s < 250, k = near ? light(q)[0] : 2; text('pSig', near ? `${['빨간불', '노란불', '초록불'][k]} ${Math.max(0, Math.round(q.s - S.s))} m` : '신호 없음'); $('pSig').style.setProperty('--c', near ? LAMP[k] : '#3a4048');
    const late = S.phase === 'late', shut = S.phase !== 'dwell' && S.phase !== 'doors' && !late; text('pDoor', !shut ? '문 열림' : S.bell ? '하차벨' : '문 닫힘'); $('pDoor').style.setProperty('--c', !shut ? '#ffb020' : S.bell ? '#ff5a4d' : '#2ee66b');
    text('pBrk', B.gap < 3 && B.gap > -1 ? `연석 ${Math.max(0, B.gap).toFixed(1)} m` : '연석 멀리');
    $('doors').hidden = S.phase !== 'open' && !late; $('doors').classList.toggle('run', late); text('dR', late ? '기다리지 않고 출발' : '문 열기'); $('hw').setAttribute('transform', `rotate(${(B.steer / LOCK * 420).toFixed(1)})`);
    const t = nextTurn(), d = t && t[0] - S.s, short = S.phase === 'run' && S.v < 0.02 && S.moved && left < 40;
    const bd = reach(); text('bd', `제동 거리 ${Math.round(bd)} m`); const due1 = S.phase === 'run' && S.v > 3 && left > 0 && left < bd + S.v; $('bd').classList.toggle('now', due1);
    const msg = S.auto ? now < g.flashUntil ? g.flashText : '' : late ? `손님이 뛰어옵니다. 기다리면 ${Math.max(1, Math.ceil(due()))}초 뒤에 탑니다` : S.phase === 'doors' ? now < g.flashUntil ? g.flashText : '문이 닫히는 중입니다' : S.phase === 'open' ? now < g.flashUntil ? g.flashText : Math.abs(S.err) > 1 || B.gap > 0.6 ? '문을 열거나 다시 움직여 자리를 맞추세요' : '문을 여세요'
      : B.hush > 0 ? S.pro ? '옆에 차가 있습니다' : '옆 차가 지나가면 차로를 옮깁니다' : B.wait ? '신호를 기다립니다. 이 시간은 재지 않습니다' : short && left >= REACH ? `정류장까지 ${left.toFixed(1)} m 남았습니다` : short && S.pro && B.gap >= 3 ? '차로가 멀어 문을 못 엽니다. 다음 정류장으로 가세요' : left <= -REACH && S.phase === 'run' ? '정류장을 지나쳤습니다. 계속 가세요'
      : S.pro && t && d < 9 ? `${t[2] ? '왼쪽' : '오른쪽'}을 누르고 있으면 돕니다` : now < g.flashUntil && g.flashText ? g.flashText : S.phase === 'run' && !S.moved && !hold.up ? '가속(↑)을 누르고 있으면 출발합니다' : k === 0 && near && S.v * S.v / 2 / 1.4 > q.s - S.s - 14 && S.v > 1 ? '빨간불입니다. 정지선 앞에 세우세요'
      : S.pro && Math.abs(B.side) > 1.7 && S.v > 1 && !B.dir ? `안내선이 ${B.side < 0 ? '오른쪽' : '왼쪽'} 차로에 있습니다`
      : due1 && !S.pro && !hold.down ? '이제 브레이크를 누르세요'
      : d > 0 && d < 110 && S.v > 1 ? `${Math.ceil(d / 10) * 10} m 앞 ${t[2] ? '좌회전' : '우회전'}${S.v > 6 ? '. 20 km/h 아래로 줄이세요' : ''}` : '';
    $('hint').hidden = !msg; text('hint', msg); const run = S.phase === 'run'; $('sL').classList.toggle('on', run && B.blink < 0); $('sR').classList.toggle('on', run && B.blink > 0);
  }
  function draw(camera) {
    autos.visible = cab.visible = true; const [x, z] = body(NOSE, 0); cab.position.set(x, 0, z); cab.rotation.y = -B.th; wheel.userData.spin.rotation.z = -B.steer / LOCK * 7.3;
    const [cx, cz] = body(NOSE - 1.25, -0.7); camera.position.set(cx, 2.2, cz); camera.rotation.set(-0.09, -B.th, 0, 'YXZ');
    for (const [m, c, k] of inner) { m.color.copy(c).multiplyScalar(1 - k * g.tod.night); if (m === cGlass) m.color.multiply(g.tod.tint); }
    drawCars(); street.draw(B.x, B.z); heads.forEach((ms, k) => { const q = sigs[k], v = light(q)[0]; for (const m of ms) m.material = HEAD[v === 2 && q.kind === 1 ? 3 : v]; });
  }
  function drive(sn, t, duck) {  // 전기버스 소리: 노면 소리와 모터음. 옆으로 지나는 차
    const k = S.v / 16, set = (p, x) => p.setTargetAtTime(x, t, 0.08), d = B.cars.reduce((m, c) => c.on && !c.free ? Math.min(m, Math.hypot(c.s - S.s, (c.lat - B.r.lat) * 1.5)) : m, 99);
    set(sn.bed.g, duck * (0.012 + 0.16 * k)); set(sn.bed.f, 180 + 900 * k); set(sn.rate, 0.55 + 0.3 * k);
    set(sn.motor.g, duck * 0.03 * Math.min(1, Math.abs(S.a) / 1.2 + 0.15) * Math.min(1, S.v / 1.5)); set(sn.pitch, 70 + 46 * S.v); set(sn.by.g, duck * 0.09 * Math.exp(-d / 9)); set(sn.byRate, 0.8);
  }
  const hide = () => { B.queue = []; B.run = null; street.hide(); autos.visible = cab.visible = false; Object.keys(hold).forEach(k => { hold[k] = false; }); B.drag = 0; };
  const reset = () => { Object.assign(B, { r: { ds: NOSE, lat: 0.45, psi: 0 }, front: 0.45, side: 0.45, dir: 0, held: 0, push: false, goal: 0.45, hush: 0, blink: 0, steer: 0, gas: 0, brk: 0, clk: 0, over: 0, wait: false, cars: [], cool: {}, queue: [], run: null, lost: 0 }); };
  const shift = d => { for (const c of B.cars) if (c.free) { c.on = false; c.free = null; } else c.s -= d; };
  const press = (key, on) => {  // 가속·브레이크·핸들. 쉬운 운전의 좌우는 차로 바꾸기
    if (on && !hold[key] && !S.pro && (key === 'left' || key === 'right') && S.phase === 'run') {
      const own = laneNo(0, S.s), j = (B.lane ?? own) + (key === 'left' ? -1 : 1);
      if (central(S.s)) flash('중앙 버스차로에서는 차로를 바꾸지 않습니다'); else if (j < 0 || j >= nl(S.s) || laneLat(j, S.s) + HALF > edge(S.s)) flash('그쪽에는 차로가 없습니다');
      else if (j !== own && room() < 100 + 40 * Math.abs(j - own)) flash(L - S.s < 200 ? '정류장이 가까워 이 차로로 갑니다' : '모퉁이가 가까워 이 차로로 갑니다'); else B.lane = j === own ? null : j;
    }
    hold[key] = on; if (on && key === 'up') resume();
  };
  const api = { B, EV, hold, build, step, draw, hud, drive, begin, events, notice, door, score, good, alight, runner, hide, reset, shift, press, light, get sigs() { return sigs; }, get turns() { return turns; }, get xs() { return xs; }, limAt, edge, rt, lf, outer, locate, body, central, pace, coach: KIND[3], inside: on => { cab.visible = on; } };
  return api;
}
