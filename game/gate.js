// 버스길 옆의 옛 성문과 성벽. 자리와 방향, 흥인지문 옹성의 둥근 모양은 지도 값이고 높이와 기와지붕 모양은 어림이다
import { GATES, WALLS } from './data_extra.js';
let M;
const looks = ({ mat, tex, box }) => M ??= {
  stone: mat({ map: tex(256, 256, (c, w) => { box(c, '#8f897c', 0, 0, w, w); for (let y = 0, k = 0; y < 8; y++) for (let x = (y % 2) * -32; x < w; x += 64, k++) { box(c, ['#c9c2b1', '#bdb6a5', '#d2ccbd', '#b3ac9c'][k * 7 % 4], x + 2, y * 32 + 2, 60, 28); } }) }),
  tile: mat({ map: tex(64, 64, (c, w) => { box(c, '#3a3f45', 0, 0, w, w); for (let x = 0; x < w; x += 16) { box(c, '#565c63', x + 2, 0, 5, w); box(c, '#26292e', x + 9, 0, 5, w); } }) }),
  wood: mat({ map: tex(128, 128, (c, w) => { box(c, '#2f5d4d', 0, 0, w, w); for (let x = 6; x < w; x += 12) box(c, '#24463b', x, 14, 5, w - 40); box(c, '#8c3428', 0, 0, 14, w); box(c, '#8c3428', w - 14, 0, 14, w); box(c, '#7a2d23', 0, w - 24, w, 24); }) }),
  paint: mat({ map: tex(64, 64, (c, w) => { box(c, '#2d7a63', 0, 0, w, w); box(c, '#b5402f', 0, 24, w, 14); for (let x = 0; x < w; x += 16) { box(c, '#e3d9b8', x + 5, 4, 6, 14); box(c, '#2b4f86', x + 5, 44, 6, 14); } }) }),
  dark: mat({ color: 0x1c1916 }), ridge: mat({ color: 0xc9c7bf }),
};

export default function gates(g, { add, bag, quad, rise, gap }) {
  const m = looks(g), B = Object.fromEntries(Object.keys(m).map(k => [k, bag()]));
  for (const [E, N, turn, half, deep, base, tiers, ring] of GATES) {
    const near = gap(E, N); if (near > 60 && gap(E + 30, N) > 60 && gap(E, N + 40) > 60 && gap(E, N - 40) > 60) continue;
    const y0 = rise(E, N), ux = Math.cos(turn), uy = Math.sin(turn), at = (a, b, y, u, v) => [E + ux * a - uy * b, y0 + y, N + uy * a + ux * b, u, v];  // a 문의 긴 쪽, b 문을 지나는 쪽
    const ways = (A, D) => [[[-A, -D], [A, -D]], [[A, -D], [A, D]], [[A, D], [-A, D]], [[-A, D], [-A, -D]]];
    const wall = (b, A, D, low, high, k, lean = 0) => ways(A, D).forEach(([p, q]) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), e = (v, y) => [v[0] + Math.sign(v[0]) * (y === low ? lean : 0), v[1] + Math.sign(v[1]) * (y === low ? lean : 0), y], w = k === 1 ? 1 : Math.max(1, Math.round(l / k)), h = k === 1 ? 1 : (high - low) / k; quad(b, at(...e(p, low), 0, 0), at(...e(q, low), w, 0), at(...e(q, high), w, h), at(...e(p, high), 0, h)); });
    const flat = (b, A, D, y, k = 0.5) => quad(b, at(-A, -D, y, 0, 0), at(A, -D, y, A * k, 0), at(A, D, y, A * k, D * k), at(-A, D, y, 0, D * k));
    wall(B.stone, half, deep, -0.5, base, 4, 0.5); flat(B.stone, half, deep, base); wall(B.stone, half, deep, base, base + 1, 4); wall(B.stone, half - 0.7, deep - 0.7, base, base + 1, 4);
    const r = base * 0.37, top = base * 0.8;  // 무지개 모양 문
    for (const s of [-1, 1]) for (let k = 0; k < 8; k++) { const x = v => -r + 2 * r * v / 8, y = v => top - r + Math.sqrt(Math.max(0, r * r - x(v) ** 2)), b = s * (deep + 0.55); quad(B.dark, at(x(k), b, 0, 0, 0), at(x(k + 1), b, 0, 1, 0), at(x(k + 1), b, y(k + 1), 1, 1), at(x(k), b, y(k), 0, 1)); }
    for (const [A, D, low, high, over, lift, end] of tiers) {  // 누각 한 층: 벽 반폭 둘, 바닥, 처마, 처마 내민 길이, 지붕 높이, 용마루 반 길이(없으면 위층이 얹힌다)
      wall(B.wood, A, D, low, high, 3.4); wall(B.paint, A + 0.5, D + 0.5, high, high + 0.9, 1.6);
      const X = A + over, Z = D + over, y1 = high + 0.7, stop = end ? 1 : 0.62, R = end ?? A * 0.4, p = (side, t, v) => {  // 네 면의 지붕. 처마는 귀퉁이로 갈수록 들리고 위로 갈수록 가팔라진다
        const s = v * stop, a = X + (R - X) * s, d = Z * (1 - s), c = Math.abs(t) ** 4 * (1 - s) ** 2, y = y1 + lift * s ** 1.45 + 1.1 * c, o = 1 + 0.05 * c, [i, j] = side % 2 ? [(2 - side) * a, (2 - side) * d * t] : [(1 - side) * a * t, (side - 1) * d];
        return at(i * o, j * o, y, t * (side % 2 ? Z : X) / 1.6, v * 2); };
      for (let side = 0; side < 4; side++) for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) { const t = k => -1 + k / 5; quad(B.tile, p(side, t(i), j / 4), p(side, t(i + 1), j / 4), p(side, t(i + 1), (j + 1) / 4), p(side, t(i), (j + 1) / 4)); }
      for (let side = 0; side < 4; side++) for (let i = 0; i < 10; i++) { const e = k => p(side, -1 + k / 5, 0), low_ = q => [q[0], q[1] - 0.35, q[2], q[3], 0]; quad(B.ridge, low_(e(i)), low_(e(i + 1)), e(i + 1), e(i)); }
      flat(B.paint, X, Z, y1 - 0.3, 1.6);
      if (end) { const q = y1 + lift; wall(B.ridge, end + 0.4, 0.3, q - 0.2, q + 0.7, 1); flat(B.ridge, end + 0.4, 0.3, q + 0.7); for (const s of [-1, 1]) quad(B.ridge, at(s * end, -0.35, q, 0, 0), at(s * (end + 0.9), -0.35, q + 0.3, 1, 0), at(s * (end + 0.9), 0.35, q + 1.6, 1, 1), at(s * end, 0.35, q + 1.3, 0, 1)); }
    }
    if (ring) { const [x, y, out, thick, from, to, high] = ring, n = 28, q = (k, d, h, v) => { const a = from + (to - from) * k / n; return [x + Math.cos(a) * d, rise(x, y) + h, y + Math.sin(a) * d, Math.abs(to - from) * d * k / n / 4, v]; }; for (let k = 0; k < n; k++) { for (const [d, l, h] of [[out, -0.5, high + 1], [out - 0.7, high, high + 1], [out - thick, -0.5, high]]) quad(B.stone, q(k, d, l, 0), q(k + 1, d, l, 0), q(k + 1, d, h, (h - l) / 4), q(k, d, h, (h - l) / 4)); quad(B.stone, q(k, out - thick, high, 0), q(k + 1, out - thick, high, 0), q(k + 1, out, high, thick / 4), q(k, out, high, thick / 4)); } for (const k of [0, n]) quad(B.stone, q(k, out - thick, -0.5, 0), q(k, out, -0.5, 0), q(k, out, high, 1.6), q(k, out - thick, high, 1.6)); }
  }
  for (const w of WALLS) for (let i = 2, s = 0; i < w.length; i += 2) {  // 성벽: 땅을 따라 오르내린다
    const [x0, z0, x1, z1] = w.slice(i - 2, i + 2), l = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / l * 0.9, nz = -(x1 - x0) / l * 0.9, h0 = rise(x0, z0), h1 = rise(x1, z1), v = s / 4, u = (s += l) / 4; if (l < 0.5 || Math.min(gap(x0, z0), gap((x0 + x1) / 2, (z0 + z1) / 2), gap(x1, z1)) < 20) continue;
    for (const e of [-1, 1]) quad(B.stone, [x0 + nx * e, h0 - 0.5, z0 + nz * e, v, 0], [x1 + nx * e, h1 - 0.5, z1 + nz * e, u, 0], [x1 + nx * e, h1 + 5, z1 + nz * e, u, 1.4], [x0 + nx * e, h0 + 5, z0 + nz * e, v, 1.4]);
    quad(B.ridge, [x0 - nx, h0 + 5, z0 - nz, 0, 0], [x1 - nx, h1 + 5, z1 - nz, 1, 0], [x1 + nx, h1 + 5, z1 + nz, 1, 1], [x0 + nx, h0 + 5, z0 + nz, 0, 1]);
  }
  for (const k in B) add(m[k], 0, B[k]);
}
