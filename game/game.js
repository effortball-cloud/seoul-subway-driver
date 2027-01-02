import * as THREE from './vendor/three.module.min.js';
import { LINES } from './data.js';
import { PEAKS, TOWERS, GATES } from './data_extra.js';
import gates from './gate.js';
import { BUSES } from './data_bus.js';
import makeBus from './bus.js';
import makeRide from './ride.js';
import { sunlit, sunSky, makeSun, halos, tod } from './sun.js';
LINES.push(...BUSES);

const KMH = 1 / 3.6;
// 서울 2·4호선 전동차 공칭 제원: 가속 3.0, 상용 제동 3.5, 비상 제동 4.5 km/h/s, 최고 운행 80 km/h. 경의중앙선도 같은 값으로 달린다(어림)
const ACC = 3.0 * KMH, BRK = 3.5 * KMH, EB = 4.5 * KMH, VMAX = 80 * KMH;
// shortcut: 정토크 구간 끝 속도·주행 저항·응답 지연은 어림값. 차량 성능 곡선을 구하면 바꾼다.
const VBASE = 35 * KMH, LAG = 0.5;
const GROUND = -12;  // 고가 아래 땅 높이(m), 어림. 지도에 높이가 없다
const $ = id => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const S = { phase: 'menu', i: 0, s: 0, v: 0, a: 0, notch: -4, t: 0, moved: false, atc: false, rough: false, said: false, total: 0, stops: 0, k: 0, plan: [null], sound: true, pro: false, lims: [], sigs: [], heads: [], log: [], load: 0, mood: 100 };

// ── 자료: 실제 선로·건물·강·길(geo, © OpenStreetMap)과 재질 그림(img, 로컬 Z-Image) ──
const blank = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }); blank.getContext('2d').fillStyle = '#888'; blank.getContext('2d').fillRect(0, 0, 4, 4);
const IMG = Object.fromEntries(await Promise.all(['apt', 'brick', 'office', 'shop', 'wall', 'ballast', 'floor', 'tile', 'roof', 'ground', 'water', 'grass', 'sky', 'ridge', 'people', 'tree', 'zelkova', 'ginkgo', 'pine', 'forest', 'store', 'villa', 'walk', 'apt2', 'aptb', 'mall', 'asphalt'].map(n => new Promise(ok => {
  const i = new Image(); i.onload = () => ok([n, i]); i.onerror = () => { console.warn('그림을 못 불러왔습니다', n); ok([n, blank]); }; i.src = `./img/${n}.webp`;
}))));
const GEO = {};  // 노선 지도는 고를 때 받는다(pick)

const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
let line, st, N, geo, OPEN, HIGH, C = LINES[0].color;  // 지금 노선, 역 목록, 역 수, 지도 자료, 지상 구간, 그중 고가 구간, 노선색
let side = 1, CARS = 10, PL = 205;  // 우측통행 1·좌측통행 -1, 량 수, 정차 위치에서 승강장 뒤끝까지(m)
const nx = i => (i + 1) % N;
function setLine(k) {
  bus.hide(); line = LINES[k]; st = line.st; N = st.length; S.i = 0; C = line.color; geo = GEO[line.id]; side = line.left ? -1 : 1; CARS = line.cars ?? 10; PL = CARS * 20 + 5; cars.count = CARS;
  FLAT = line.bus ? -0.03 : -0.8; ROOM = line.bus ? 30 : 0; POST = line.bus ? 900 : 400; FINE = line.bus ? 2.5 : 5; camera.near = line.bus ? 0.2 : 0.4; camera.updateProjectionMatrix();
  cars.visible = face.visible = glow.visible = !line.bus; fore.visible = false;
  // 지상 구간은 지도 값 그대로 쓰되 승강장 한가운데서 끊기지 않게 역 끝으로 민다
  OPEN = geo.open.map(([a, b]) => {
    st.forEach((s, i) => { const u = geo.at[i] - PL - 10, v = geo.at[i] + 25; if (u < b && v > a) { if (s.up) { a = Math.min(a, u); b = Math.max(b, v); } else if (geo.at[i] > (a + b) / 2) b = Math.min(b, u); else a = Math.max(a, v); } });
    return [!line.loop && a <= 0 ? -PRE - 100 : a, !line.loop && b > geo.len - 20 ? geo.len + POST + 100 : b];
  });
  if (line.bus) OPEN = [[-1e4, 1e5]];  // 버스는 끝에서 끝까지 바깥이다
  HIGH = geo.high ?? OPEN;  // 땅 위 구간이 없는 노선은 바깥이 모두 고가
  for (const t of [T.tile, T.psd, T.fence, ...SIDE, face.material.map]) { t.userData.draw(); t.needsUpdate = true; }  // 노선색 띠를 다시 칠한다
  document.documentElement.style.setProperty('--line', C); win = null; ride.paint();
}

const PRE = 300; let POST = 400;  // 출발역 뒤·도착역 앞으로 더 그리는 길이(m)
let FLAT = -0.8, ROOM = 0, FINE = 5;  // 땅 위 선로 옆 땅 높이, 찻길 폭만큼 더 비우는 거리, 띠를 나누는 길이(m)
let path, orig, toS;
function track(q) {  // 노선 거리 q(m)의 실제 자리 [동, 북]. 10 m 간격 점을 매끈하게 잇는다
  const P = geo.path, n = P.length / 2, f = q / geo.step, i = Math.floor(f), t = f - i;
  const g = (k, c) => line.loop ? P[((k % n + n) % n) * 2 + c] : k < 0 ? P[c] + (P[2 + c] - P[c]) * k : k >= n ? P[2 * n - 2 + c] + (P[2 * n - 2 + c] - P[2 * n - 4 + c]) * (k - n + 1) : P[k * 2 + c];
  return [0, 1].map(c => { const a = g(i - 1, c), b = g(i, c), d = g(i + 1, c), e = g(i + 2, c); return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a))); });
}
function buildPath(i, L) {
  // 게임 거리는 공식 역간거리(100 m 단위). 지도 거리와의 차이(최대 22 m)는 두 역에서 먼 가운데서 나눠 가진다
  const q0 = geo.at[i], G = line.loop ? (geo.at[nx(i)] - q0 + geo.len) % geo.len : geo.at[i + 1] - q0, H = Math.min(260, L * 0.3), r = (L - 2 * H) / (G - 2 * H);
  const toQ = s => s < H ? s : s > L - H ? s - L + G : H + (s - H) / r;
  toS = q => { const k = line.loop ? ((q - q0 + geo.len / 2) % geo.len + geo.len) % geo.len - geo.len / 2 : q - q0; return k < H ? k : k > G - H ? k - G + L : H + (k - H) * r; };
  const n = PRE + L + POST, x = new Float32Array(n + 1), z = new Float32Array(n + 1), h = new Float32Array(n + 1);
  orig = track(q0);
  for (let k = 0; k <= n; k++) { const p = track(q0 + toQ(k - PRE)); x[k] = p[0] - orig[0]; z[k] = orig[1] - p[1]; }
  for (let k = 0; k <= n; k++) { const a = Math.max(0, k - 2), b = Math.min(n, k + 2), v = Math.atan2(x[b] - x[a], z[a] - z[b]); h[k] = k ? h[k - 1] + wrap(v - h[k - 1]) : v; }
  path = { x, z, h, n };
}
// 섬식 승강장 역에서는 맞은편 선로가 GAP 만큼 벌어지고 그 사이에 승강장이 들어간다. 선로 사이보다 왼쪽에 있는 것은 통째로 밀린다
const GAP = 8, FAN = 150;  // 벌어지는 폭과 벌어지는 데 걸리는 길이(m). 어림
let gap = () => 0, raw = false;  // raw: 밀지 않고 적은 자리 그대로 그린다
const warp = (s, l) => raw || l > -1.7 ? l : l - gap(s) * Math.min(1, (-1.7 - l) / 0.8);
function pt(s, lat = 0) {
  lat = warp(s, lat);
  const k = clamp(s + PRE, 0, path.n - 1), i = Math.floor(k), f = k - i, h = path.h[i] + (path.h[i + 1] - path.h[i]) * f;
  return { x: path.x[i] + (path.x[i + 1] - path.x[i]) * f + Math.cos(h) * lat * side, z: path.z[i] + (path.z[i + 1] - path.z[i]) * f + Math.sin(h) * lat * side, h };
}

// ── 3D ──
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false);  // 무엇이든 그리기 전에 정한다. 한 번 그린 뒤 바꾸면 아이폰 엔진에서 화면이 검게 남는다
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030304);
scene.fog = new THREE.Fog(0x030304, 12, 330);
const camera = new THREE.PerspectiveCamera(60, 1, 0.4, 3200);
let world = new THREE.Group(), signTex = [];

function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c);
  (t.userData.draw = () => draw(c.getContext('2d'), w, h))();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const mat = ({ sun, lamp, ...o }) => { const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...o }); if (lamp) m.userData.lamp = lamp; return o.fog === false ? m : sunlit(m, sun); };  // 안개를 안 받는 것(역 안, 터널, 하늘)은 햇빛도 안 받는다
const sun = makeSun(renderer, scene);
const DARK = new THREE.Color(0x030304), SKY = new THREE.Color(0xb5d0ea);
{  // 먼 곳의 안개색을 하늘 그림 맨 아래 색에 맞춘다
  const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true }), i = IMG.sky;
  g.drawImage(i, 0, i.height * 0.9, i.width, i.height * 0.1, 0, 0, 1, 1); const [r, b, l] = g.getImageData(0, 0, 1, 1).data; SKY.setRGB(r / 255, b / 255, l / 255, THREE.SRGBColorSpace).lerp(new THREE.Color(0xc3d3e0), 0.6);
}
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const minus = (rs, [h0, h1]) => rs.flatMap(([a, b]) => h1 <= a || h0 >= b ? [[a, b]] : [[a, Math.min(b, h0)], [Math.max(a, h1), b]].filter(([x, y]) => y > x));
const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
let dayAt = () => 0;  // 그 자리가 바깥이면 1, 터널이면 0. 터널 입구 앞뒤에서는 눈이 적응하듯 섞인다
let lampAt = () => 0; // 선로 옆 그 자리의 밝기: 벽등 아래, 역 앞, 터널 입구

// ── 재질. 그림은 사진풍 재질 위에 코드로 이음매·케이블·글자·노선색을 얹는다 ──
const photo = (n, ...rep) => { const t = new THREE.Texture(IMG[n]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep.length) t.repeat.set(...rep); t.needsUpdate = true; return t; };
const fill = (g, n, w, h, tw, th) => { for (let x = 0; x < w; x += tw) for (let y = 0; y < h; y += th) g.drawImage(IMG[n], x, y, tw + 0.5, th + 0.5); };
const box = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const shade = (g, x, y, w, h, vert, ...stops) => { const r = g.createLinearGradient(x, y, vert ? x : x + w, vert ? y + h : y); stops.forEach(([p, c]) => r.addColorStop(p, c)); g.fillStyle = r; g.fillRect(x, y, w, h); };
// 벽처럼 선 면: 그리는 쪽에서는 가로 = 선로 방향, 세로 = 위로. (글자는 뒤집히니 넣지 않는다)
const upright = (W, H, draw) => tex(H, W, g => { g.save(); g.clearRect(0, 0, H, W); g.translate(0, W); g.rotate(-Math.PI / 2); draw(g, W, H); g.restore(); });
const every = (t, m) => { t.repeat.y = 5 / m; return t; };  // 띠의 v 는 5 m 가 1. 그림 한 장이 m 미터가 되게
const T = {
  bed: every(tex(1024, 1024, (g, w, h) => {  // 바닥 9.6 × 10 m: 자갈, 콘크리트 침목 16개, 기름때
    fill(g, 'ballast', w, h, 128, 128); box(g, 'rgba(46,40,34,0.34)', 0, 0, w, h);
    const X = m => (m + 6.9) / 9.6 * w, k = w / 9.6;
    for (const c of [0, -4.2]) {
      for (let n = 0; n < 16; n++) {
        const y = n * h / 16 + 14, th = 0.27 * h / 10;
        box(g, 'rgba(0,0,0,0.5)', X(c - 1.3) - 2, y + 3, 2.6 * k + 5, th + 3);
        g.drawImage(IMG.wall, 40 + n * 20, 60 + n * 22, 300, 30, X(c - 1.3), y, 2.6 * k, th); shade(g, X(c - 1.3), y, 2.6 * k, th, true, [0, 'rgba(255,250,240,0.22)'], [1, 'rgba(30,25,20,0.35)']);
        for (const r of [-0.72, 0.72]) box(g, '#2b2420', X(c + r - 0.17), y + 5, 0.34 * k, th - 9);  // 체결구
      }
      shade(g, X(c - 0.55), 0, 1.1 * k, h, false, [0, 'rgba(25,18,12,0)'], [0.5, 'rgba(25,18,12,0.38)'], [1, 'rgba(25,18,12,0)']);
      for (const r of [-0.72, 0.72]) shade(g, X(c + r - 0.3), 0, 0.6 * k, h, false, [0, 'rgba(92,52,28,0)'], [0.5, 'rgba(92,52,28,0.4)'], [1, 'rgba(92,52,28,0)']);  // 쇳가루
    }
    for (const u of [-6.9, 1.9]) shade(g, X(u), 0, 0.8 * k, h, false, [0, 'rgba(0,0,0,0.5)'], [0.5, 'rgba(0,0,0,0.15)'], [1, 'rgba(0,0,0,0.4)']);
  }), 10),
  wall: every(upright(1024, 512, (g, w, h) => {  // 콘크리트 벽 10 × 5.2 m
    fill(g, 'wall', w, h, 512, 512); const m = h / 5.2;
    shade(g, 0, 0, w, h, true, [0, 'rgba(0,0,0,0.55)'], [0.3, 'rgba(0,0,0,0.1)'], [1, 'rgba(0,0,0,0.4)']);
    for (const x of [0, w / 2]) { box(g, 'rgba(0,0,0,0.6)', x, 0, 5, h); box(g, 'rgba(255,255,255,0.12)', x + 5, 0, 2, h); }
    for (const y of [2.55, 2.75, 2.95, 3.62, 3.8]) { box(g, 'rgba(0,0,0,0.55)', 0, y * m - 9, w, 7); shade(g, 0, y * m - 3, w, 11, true, [0, '#0d0d0f'], [0.65, '#4d4e52'], [1, '#1b1b1d']); }  // 케이블
    for (let x = 30; x < w; x += w / 8) box(g, '#5c5e60', x, 2.4 * m, 7, 1.6 * m);  // 걸이
    shade(g, 0, 1.25 * m, w, 16, true, [0, '#3a1512'], [0.6, '#9a3a30'], [1, '#4d1b17']);  // 소화 배관
    for (let x = 90; x < w; x += w / 4) box(g, '#23191a', x, 1.25 * m - 4, 9, 24);
  }), 10),
  cap: every(upright(512, 128, (g, w, h) => { fill(g, 'wall', w, h, 256, 256); for (let x = 0; x < w; x += w / 5) box(g, 'rgba(0,0,0,0.5)', x, 0, 4, h); }), 5),
  plat: every(tex(512, 512, (g, w, h) => {  // 승강장 바닥 6.15 × 5 m: 화강석 60 cm 판, 천장등이 비친 자국
    fill(g, 'floor', w, h, 128, 128); box(g, 'rgba(70,64,58,0.3)', 0, 0, w, h);
    for (let k = 0; k < 8; k++) for (let n = 0; n < 10; n++) box(g, `rgba(${(k * 7 + n * 3) % 5 > 2 ? '255,255,255' : '0,0,0'},0.05)`, n * w / 10, k * h / 8, w / 10, h / 8);
    for (let k = 0; k < 10; k++) box(g, 'rgba(45,42,40,0.5)', k * w / 10, 0, 2, h); for (let k = 0; k < 8; k++) box(g, 'rgba(45,42,40,0.5)', 0, k * h / 8, w, 2);
    for (const u of [0.34, 0.74]) shade(g, (u - 0.16) * w, 0, 0.32 * w, h, false, [0, 'rgba(255,255,250,0)'], [0.5, 'rgba(255,255,250,0.34)'], [1, 'rgba(255,255,250,0)']);
    shade(g, 0, 0, w, h, false, [0, 'rgba(0,0,0,0.05)'], [0.85, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.45)']);
  }), 5),
  dots: every(tex(64, 1024, (g, w, h) => {  // 점자블록 30 cm
    box(g, '#d9a514', 0, 0, w, h);
    for (let y = 0; y < h; y += h / 16) { box(g, '#8f6b08', 0, y, w, 2); for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { g.fillStyle = '#f7d35a'; g.beginPath(); g.arc(8 + a * 16, y + 9 + b * 15, 4.5, 0, 7); g.fill(); } }
  }), 5),
  tile: every(upright(1024, 512, (g, w, h) => {  // 승강장 벽 5 × 2.5 m: 도기 타일, 노선색 띠, 걸레받이
    fill(g, 'tile', w, h, 256, 256);
    box(g, C, 0, 0.8 * h, w, 0.1 * h); box(g, 'rgba(255,255,255,0.5)', 0, 0.9 * h, w, 3); box(g, 'rgba(0,0,0,0.25)', 0, 0.795 * h, w, 3);
    box(g, '#4a4642', 0, 0, w, 0.06 * h); shade(g, 0, 0, w, h, true, [0, 'rgba(0,0,0,0.35)'], [0.25, 'rgba(0,0,0,0.05)'], [0.9, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.3)']);
  }), 5),
  ceil: every(tex(512, 512, (g, w, h) => {  // 승강장 천장: 금속 판, 형광등 두 줄, 방송 스피커
    box(g, '#a7aaab', 0, 0, w, h); for (let k = 0; k < 8; k++) { box(g, 'rgba(0,0,0,0.32)', 0, k * h / 8, w, 3); box(g, 'rgba(255,255,255,0.25)', 0, k * h / 8 + 3, w, 2); }
    for (const u of [0.34, 0.74]) { shade(g, (u - 0.17) * w, 0, 0.34 * w, h, false, [0, 'rgba(255,255,245,0)'], [0.5, 'rgba(255,255,245,0.75)'], [1, 'rgba(255,255,245,0)']); box(g, '#55585a', (u - 0.035) * w, 8, 0.07 * w, h - 16); box(g, '#ffffff', (u - 0.025) * w, 14, 0.05 * w, h - 28); }
    g.fillStyle = '#4c4f52'; g.beginPath(); g.arc(0.54 * w, h / 2, 12, 0, 7); g.fill();
    shade(g, 0, 0, w, h, false, [0, 'rgba(0,0,0,0.5)'], [0.12, 'rgba(0,0,0,0.1)'], [0.9, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.4)']);
  }), 5),
  beam: every(upright(512, 160, (g, w, h) => {  // 승강장 위 가로보: 전선관과 이음매
    fill(g, 'wall', w, h, 256, 256); shade(g, 0, 0, w, h, true, [0, 'rgba(255,255,255,0.12)'], [0.25, 'rgba(0,0,0,0.15)'], [1, 'rgba(0,0,0,0.72)']);
    for (const y of [0.3, 0.42]) { box(g, 'rgba(0,0,0,0.5)', 0, y * h - 7, w, 6); shade(g, 0, y * h - 2, w, 10, true, [0, '#3c3f42'], [0.7, '#a5aaae'], [1, '#6a6e72']); } for (let x = 20; x < w; x += w / 4) box(g, '#5b5f63', x, 0.24 * h, 8, 0.3 * h); box(g, 'rgba(0,0,0,0.5)', 0, 0, 4, h);
  }), 5),
  psd: every(upright(1024, 512, (g, w, h) => {  // 스크린도어 한 벌 5 × 2.5 m. 전동차 문 간격이 5 m 다
    const m = w / 5, steel = (x, y, a, b) => { shade(g, x, y, a, b, false, [0, '#6f767c'], [0.3, '#d5d9dc'], [0.7, '#a9afb4'], [1, '#5d6368']); };
    box(g, 'rgba(176,206,216,0.16)', 0, 0, w, h); for (const x of [0.12, 1.62, 2.55, 3.6]) { g.fillStyle = 'rgba(255,255,255,0.1)'; g.beginPath(); g.moveTo(x * m, 0); g.lineTo((x + 0.5) * m, 0); g.lineTo((x + 0.9) * m, 0.82 * h); g.lineTo((x + 0.4) * m, 0.82 * h); g.fill(); }  // 유리에 비친 빛
    for (const x of [0, 1.42, 3.42, 4.94]) steel(x * m, 0, x === 1.42 || x === 3.42 ? 0.16 * m : 0.06 * m, 0.8 * h);
    for (const x of [1.58, 2.44, 2.5, 3.36]) steel(x * m, 0, 0.06 * m, 0.8 * h);       // 문틀
    for (const [x, a] of [[0.06, 1.36], [1.64, 0.8], [2.56, 0.8], [3.58, 1.36]]) { box(g, '#8f969b', x * m, 0, a * m, 0.09 * h); box(g, 'rgba(255,255,255,0.55)', x * m, 0.45 * h, a * m, 5); box(g, C, x * m, 0.47 * h, a * m, 7); }
    for (let k = 0; k < 14; k++) box(g, k % 2 ? '#1a1a1a' : '#f2c200', 2.47 * m, 0.09 * h + k * 0.05 * h, 0.06 * m, 0.05 * h);  // 끼임 주의
    shade(g, 0, 0.8 * h, w, 0.2 * h, true, [0, '#3a3f44'], [0.12, '#c3c8cc'], [0.8, '#9ba1a6'], [1, '#54595e']); box(g, C, 0, 0.95 * h, w, 0.03 * h);
    box(g, '#101214', 1.75 * m, 0.835 * h, 1.5 * m, 0.09 * h); for (let k = 0; k < 9; k++) box(g, '#ff9b2f', (1.9 + k * 0.13) * m, 0.865 * h, 0.08 * m, 0.03 * h);  // 안내 전광판
    box(g, '#e23b2e', 1.5 * m, 0.86 * h, 0.09 * m, 0.045 * h);
  }), 5),
  clad: every(upright(1024, 512, (g, w, h) => {  // 고가역 옆면 10 × 6 m: 골강판과 띠창
    box(g, '#b9bdbd', 0, 0, w, h); for (let x = 0; x < w; x += 16) { box(g, 'rgba(0,0,0,0.12)', x, 0, 4, h); box(g, 'rgba(255,255,255,0.18)', x + 4, 0, 3, h); }
    shade(g, 0, 0.42 * h, w, 0.34 * h, true, [0, '#54707f'], [1, '#a9c3cf']); for (let x = 0; x < w; x += w / 8) box(g, '#e5e8e8', x, 0.42 * h, 9, 0.34 * h); box(g, '#e5e8e8', 0, 0.41 * h, w, 7); box(g, '#e5e8e8', 0, 0.75 * h, w, 7);
  }), 10),
  band: every(upright(64, 128, (g, w, h) => { box(g, '#000', 0, 0, w, h); box(g, '#ff00ff', 0, 0.43 * h, w, 0.31 * h); }), 10),  // 고가역 옆면에서 불이 켜지는 띠창
  shed: every(tex(256, 512, (g, w, h) => {  // 고가역 지붕 안쪽: 채광판과 서까래
    box(g, '#8e9698', 0, 0, w, h); for (const u of [0.22, 0.62]) shade(g, u * w, 0, 0.16 * w, h, false, [0, '#b9ccd6'], [0.5, '#eef6fa'], [1, '#b9ccd6']);
    for (let k = 0; k < 2; k++) { box(g, '#4f575b', 0, k * h / 2, w, 22); box(g, '#747d81', 0, k * h / 2 + 22, w, 6); } for (let k = 0; k < 9; k++) box(g, 'rgba(60,68,72,0.6)', k * w / 8 - 2, 0, 4, h);
  }), 10),
  fence: every(upright(512, 256, (g, w, h) => {  // 땅 위 역 울타리 5 × 2 m: 아래는 판, 위는 유리
    box(g, 'rgba(190,212,220,0.2)', 0, 0, w, h); box(g, '#9aa1a5', 0, 0, w, 0.42 * h); box(g, 'rgba(255,255,255,0.25)', 0, 0.38 * h, w, 0.04 * h); box(g, C, 0, 0.3 * h, w, 0.05 * h);
    for (const x of [0, w / 2]) shade(g, x, 0, 16, h, false, [0, '#6f767c'], [0.4, '#d5d9dc'], [1, '#5d6368']); box(g, '#c3c8cc', 0, 0.95 * h, w, 0.05 * h);
  }), 5),
  para: every(upright(512, 128, (g, w, h) => { fill(g, 'wall', w, h, 256, 256); box(g, 'rgba(255,255,255,0.18)', 0, 0, w, h); shade(g, 0, 0, w, h, true, [0, 'rgba(0,0,0,0.45)'], [0.8, 'rgba(0,0,0,0)'], [0.9, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0.1)']); box(g, 'rgba(0,0,0,0.5)', 0, 0, 4, h); }), 5),
  road: tex(512, 512, (g, w, h) => {  // 큰길: 가로가 도로 폭. 바퀴가 지나는 자리는 닳아 밝고 차로 가운데는 기름때로 어둡다
    fill(g, 'asphalt', w, h, 128, 128); box(g, 'rgba(52,54,58,0.55)', 0, 0, w, h);
    for (const u of [0.115, 0.275, 0.42, 0.58, 0.725, 0.885]) { shade(g, (u - 0.02) * w, 0, 0.04 * w, h, false, [0, 'rgba(0,0,0,0)'], [0.5, 'rgba(12,12,14,0.3)'], [1, 'rgba(0,0,0,0)']); for (const e of [-0.043, 0.043]) shade(g, (u + e - 0.02) * w, 0, 0.04 * w, h, false, [0, 'rgba(200,200,200,0)'], [0.5, 'rgba(200,200,200,0.1)'], [1, 'rgba(200,200,200,0)']); }
    box(g, '#c9a42c', w / 2 - 6, 0, 3, h); box(g, '#c9a42c', w / 2 + 3, 0, 3, h); for (const u of [0.2, 0.35, 0.65, 0.8]) box(g, 'rgba(225,225,222,0.75)', u * w - 1.5, 0.1 * h, 3.5, 0.4 * h);
    for (const u of [0, 0.965]) box(g, '#a39e95', u * w, 0, 0.035 * w, h);
  }),
  poster: tex(1024, 256, (g, w, h) => {  // 광고판 네 가지. 상표 없는 안내문과 풍경
    const card = (k, bg, big, small, ink) => { box(g, bg, k * h, 0, h, h); g.fillStyle = ink; g.textAlign = 'center'; g.font = `800 ${h * 0.13}px "Malgun Gothic", sans-serif`; g.fillText(big, (k + 0.5) * h, h * 0.45, h * 0.88); g.font = `600 ${h * 0.075}px "Malgun Gothic", sans-serif`; g.fillText(small, (k + 0.5) * h, h * 0.62, h * 0.88); };
    card(0, '#0d3b66', '한 걸음 뒤로', '스크린도어에 기대지 마세요', '#fff'); card(2, '#f3ead7', '내리는 사람 먼저', '문 옆에서 기다려 주세요', '#3a2c1d');
    g.drawImage(IMG.sky, h, 0, h, h); g.drawImage(IMG.ridge, 0, 0, IMG.ridge.width * 0.5, IMG.ridge.height, h, h * 0.4, h, h * 0.6);
    g.drawImage(IMG.sky, 3 * h, 0, h, h); box(g, '#7d8a52', 3 * h, 0.82 * h, h, 0.18 * h); g.drawImage(IMG.tree, 3.12 * h, 0.12 * h, 0.76 * h, 0.76 * h);
    for (let k = 0; k < 4; k++) { g.strokeStyle = '#d9dcde'; g.lineWidth = 12; g.strokeRect(k * h + 6, 6, h - 12, h - 12); }
  }),
  plate: tex(1024, 1024, (g, w, h) => {  // 간판 60칸과 맨 아랫줄의 동 번호. 상호는 업종 이름만 적는다
    const word = '약국 편의점 부동산 분식 미용실 치킨 세탁소 수학학원 내과의원 커피 은행 김밥 정육점 문구 안경 치과 한의원 노래방 PC방 당구장 철물 꽃집 과일 빵집 국수 삼겹살 횟집 태권도 피아노 영어학원 휴대폰 인테리어 사진관 네일 호프 떡집 반찬 열쇠 옷수선 자전거 헬스 요가 독서실 마트 곱창 족발 냉면 갈비 만두 감자탕 순대국 칼국수 타이어 가구 조명 도장 복사 서점 동물병원 피부과'.split(' ');
    const look = [['#1d5fae', '#fff'], ['#f4f4f0', '#c8202a'], ['#c22a2a', '#fff'], ['#f4f4f0', '#1c4f97'], ['#1f7a45', '#fff'], ['#f2c21a', '#1a1a1a'], ['#2b2b2e', '#f5d77a'], ['#f4f4f0', '#222'], ['#e2701c', '#fff'], ['#3a2c22', '#f3e6cf']];
    word.forEach((t, k) => { const x = k % 4 * 256, y = (k >> 2) * 64, [bg, ink] = look[k * 7 % 10]; box(g, bg, x, y, 256, 64); box(g, 'rgba(0,0,0,0.25)', x, y + 60, 256, 4); box(g, 'rgba(255,255,255,0.25)', x, y, 256, 3); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 42px "Malgun Gothic", sans-serif'; g.fillText(t, x + 128, y + 33, 236); });
    g.clearRect(0, 960, w, 64); g.fillStyle = '#26384f'; g.font = '800 62px "Malgun Gothic", sans-serif'; for (let k = 0; k < 10; k++) g.fillText(k, k * 100 + 50, 995);
  }),
  trough: tex(64, 256, (g, w, h) => { fill(g, 'wall', w, h, 256, 256); box(g, 'rgba(255,255,255,0.22)', 0, 0, w, h); for (let y = 0; y < h; y += h / 8) box(g, 'rgba(0,0,0,0.55)', 0, y, w, 3); }),  // 콘크리트 뚜껑 8장에 5 m
  bush: tex(256, 256, (g, w) => {  // 덤불: 숲 그림을 울퉁불퉁한 둥근 모양으로 오린다
    g.clearRect(0, 0, w, w); const r = rng(9); g.fillStyle = '#000'; for (let k = 0; k < 150; k++) { const a = r() * Math.PI, d = Math.sqrt(r()) * (0.36 + r() * 0.1); g.beginPath(); g.arc(w / 2 + Math.cos(a) * d * w, w - Math.sin(a) * d * w * 1.9, 9 + r() * 13, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'source-in'; g.drawImage(IMG.forest, 0, 0, w, w); g.globalCompositeOperation = 'source-atop'; shade(g, 0, 0, w, w, true, [0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.55)']); g.globalCompositeOperation = 'source-over';
  }),
  tuft: tex(512, 128, (g, w, h) => {  // 풀포기 네 가지
    g.clearRect(0, 0, w, h); const r = rng(5), tone = [[66, 74, 42], [86, 82, 54], [54, 66, 38], [96, 88, 64]]; g.lineCap = 'round';
    for (let k = 0; k < 4; k++) for (let n = 0; n < 70; n++) { const x = (k + 0.5) * 128 + (r() - 0.5) * 46, d = (r() - 0.5) * 76, y = h * (0.92 - r() * 0.86), v = 0.6 + r() * 0.6; g.strokeStyle = `rgb(${tone[k].map(q => q * v | 0)})`; g.lineWidth = 2 + r() * 2.6; g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + d * 0.2, (y + h) / 2, clamp(x + d, k * 128 + 4, k * 128 + 124), y); g.stroke(); }
  }),
  shadow: tex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); }),
};

// 어두운 곳의 면: 벽등 밝기(꼭짓점 색) + 전조등(앞으로 갈수록 약해지고 비스듬한 면은 덜 받는다)
const BEAM = { value: 1 };
const lit = o => {
  const m = mat({ vertexColors: true, fog: false, ...o });
  m.onBeforeCompile = s => {
    s.uniforms.beam = BEAM;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <project_vertex>', '#include <project_vertex>\nvP = mvPosition.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;\nuniform float beam;').replace('#include <color_fragment>', `
      float vd = length(vP); vec3 vn = normalize(cross(dFdx(vP), dFdy(vP)));
      float cone = smoothstep(0.80, 0.995, -vP.z / vd), face = 0.12 + 0.88 * abs(dot(vn, vP / vd));
      diffuseColor.rgb *= vColor.rgb * vec3(1.0, 0.95, 0.84) + beam * vec3(1.0, 0.97, 0.9) * (0.05 + 0.95 * cone * face) * 1.5 / (1.0 + vd * vd / 1100.0);`);
  };
  return m;
};
const stand = m => {  // 세워 둔 사람 그림이 늘 카메라를 향한다. mid: 가운데 x, z 와 반쪽 폭
  m.userData.stand = true;
  const before = m.onBeforeCompile, key = m.customProgramCacheKey(); m.customProgramCacheKey = () => key + 'stand';
  m.onBeforeCompile = (s, r) => { before.call(m, s, r); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 mid;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec2 us = normalize(cameraPosition.xz - mid.xy);\ntransformed.xz = mid.xy + vec2(us.y, -us.x) * mid.z;'); };
  return m;
};
// 불 켜질 창의 자리. 400 칸으로 나눈 벽 그림에서 [가로 자리들, 세로 자리들]의 묶음. 빨강 창, 초록 창 번호, 파랑 가게
const panes = (shop, ...sets) => { const t = tex(256, 256, (g, w) => { box(g, '#000', 0, 0, w, w); let n = 0; for (const [xs, ys] of sets) for (const [y0, y1] of ys) for (const [x0, x1] of xs) box(g, `rgb(255,${4 * (1 + n++ % 63)},${shop ? 255 : 0})`, x0 * w / 400, y0 * w / 400, (x1 - x0) * w / 400, (y1 - y0) * w / 400); }); t.colorSpace = THREE.NoColorSpace; return t; };
const LAMPS = [
  panes(0, [[[10, 80], [80, 150], [150, 220]], [[13, 57], [83, 123], [148, 190], [214, 255], [281, 324], [349, 391]]], [[[240, 288], [338, 385]], [[32, 55], [95, 118], [158, 182], [224, 248], [289, 312], [355, 380]]]),
  panes(0, [[[0, 97], [97, 195], [195, 292], [292, 400]], [[0, 85], [106, 186], [207, 287], [314, 395]]]),
  panes(0, [[[12, 120], [146, 254], [278, 382]], [[14, 82], [140, 216], [275, 354]]]),
  panes(0, [[[18, 83], [114, 178], [222, 285], [318, 383]], [[20, 84], [150, 213], [284, 350]]]),
  panes(0, [[[28, 104], [160, 238], [292, 371]], [[30, 104], [163, 238], [293, 369]]]),
  panes(0, [[[10, 42], [60, 92], [113, 144], [256, 289], [309, 341], [359, 390]], [[12, 54], [78, 122], [145, 189], [212, 255], [278, 324], [345, 388]]], [[[163, 187], [214, 238]], [[30, 54], [97, 121], [163, 188], [230, 255], [298, 323], [357, 387]]]),
  panes(0, [[[20, 60]], [[16, 52], [96, 131], [175, 212], [255, 291], [333, 370]]], [[[112, 206], [266, 362]], [[26, 62], [103, 141], [182, 222], [259, 297], [337, 380]]]),
  panes(0, [[[15, 106], [133, 274], [300, 392]], [[15, 74], [102, 153], [178, 226], [250, 300], [322, 390]]]),
];
const bright = o => mat({ fog: false, ...o }), flatlay = o => mat({ depthTest: false, depthWrite: false, ...o });
const pooled = (map, color) => { map.colorSpace = THREE.NoColorSpace; const m = bright({ map, color, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor }); m.userData.base = m.color.clone(); return m; };
const M = {
  // 터널
  floor: lit({ map: T.bed }), wall: lit({ map: T.wall }), cap: lit({ map: T.cap }), ceil: lit({ map: T.cap, color: 0x8a8a8a }), pillar: lit({ map: photo('wall') }),
  rail: lit({ color: 0xaeb6bd }), web: lit({ color: 0x3a3029 }), wire: lit({ color: 0x6c625a }), lamp: bright({ color: 0xfff4d6 }),
  // 역
  plat: bright({ map: T.plat }), dots: bright({ map: T.dots }), edge: bright({ map: T.cap, color: 0x8b8782 }), tile: bright({ map: T.tile }), platCeil: bright({ map: T.ceil }), beam: bright({ map: T.beam }), endw: bright({ map: photo('wall'), color: 0xa8a6a0 }),
  psd: bright({ transparent: true, depthWrite: false, map: T.psd }), nose: bright({ color: 0xe9edf0 }), yellow: bright({ color: 0xf5c400 }), poster: bright({ map: T.poster }), seat: bright({ color: 0x9a7650 }), col: bright({ color: 0xc9c6bf }), colBand: bright({ color: 0x00a84d }),
  man: stand(bright({ map: photo('people'), alphaTest: 0.5 })), manShadow: bright({ map: T.shadow, transparent: true, depthWrite: false }),
  // 바깥
  deck: mat({ map: T.bed, sun: 'tar bump' }), railO: mat({ color: 0xa9b0b6, sun: 'rail' }), webO: mat({ color: 0x51443b }), wireO: mat({ color: 0x3b3f42 }), para: mat({ map: T.para }), slab: mat({ map: photo('wall', 1, 0.5), color: 0xbdbab4 }), pole: mat({ color: 0x5b6166 }), hand: mat({ color: 0x8b9296 }),
  fence: mat({ map: T.fence, transparent: true, depthWrite: false }), side: mat({ map: photo('ballast', 1.5, 2.5), color: 0xcfc8bf, sun: 'tar bump' }),
  clad: mat({ map: T.clad, sun: 'home', lamp: T.band }), shed: mat({ map: T.shed, sun: 'porch' }), conc: mat({ map: photo('wall'), color: 0xd0cdc6 }), bank: mat({ map: photo('grass', 8, 0.4), sun: 'soil' }),
  trough: mat({ map: T.trough }), kit: mat({ color: 0x9aa39c }), tuft: mat({ map: T.tuft, alphaTest: 0.4, sun: 'leaf' }), bush: mat({ map: T.bush, alphaTest: 0.45, sun: 'leaf' }),
  // 땅(먼저 깔고 그 위에 순서대로 덧그린다. 높이가 거의 같아도 깜박이지 않는다)
  ground: mat({ map: photo('ground'), color: 0xc9c5bc, sun: 'soil damp' }), hill: mat({ map: photo('forest'), color: 0xd4dcc4, sun: 'soil' }), field: flatlay({ map: photo('grass'), color: 0xe4e6d2, vertexColors: true, blending: THREE.CustomBlending, sun: 'soil' }), yard: flatlay({ map: T.bed }), iron: flatlay({ color: 0xa9b0b6, sun: 'rail' }), grass: flatlay({ map: photo('grass'), color: 0xe4e6d2, sun: 'soil' }), lane: flatlay({ map: photo('asphalt', 3, 3), color: 0x8c8c8e, sun: 'tar damp' }), road: flatlay({ map: T.road, sun: 'tar damp' }), water: flatlay({ map: photo('water'), color: 0xc4d2da, sun: 'water' }), bridge: mat({ map: T.road, sun: 'tar damp' }), girder: mat({ map: photo('wall'), color: 0xc6c5bf }),
  walls: ['apt', 'office', 'shop', 'brick', 'villa', 'apt2', 'aptb', 'mall'].map((n, k) => mat({ map: photo(n), vertexColors: true, sun: 'glass home', lamp: LAMPS[k] })), roof: mat({ map: photo('roof'), vertexColors: true }), tree: mat({ map: photo('tree'), alphaTest: 0.45, sun: 'leaf' }),
  car: mat({ vertexColors: true }), auto: mat({ vertexColors: true, sun: 'paint' }), store: mat({ map: photo('store'), vertexColors: true, sun: 'glass home', lamp: panes(1, [[[17, 125], [141, 258], [275, 389]], [[64, 392]]]) }), plate: mat({ map: T.plate, vertexColors: true, alphaTest: 0.5, sun: 'neon' }), cable: new THREE.LineBasicMaterial({ color: 0x33373b }),
  // 등 아래 밝은 바닥: 이미 그려진 바닥에 곱해 밝힌다. 차선과 얼룩이 그대로 보인다
  pool: pooled(tex(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, '#fff'); r.addColorStop(0.35, '#a8a8a8'); r.addColorStop(0.7, '#3a3a3a'); r.addColorStop(1, '#000'); box(g, '#000', 0, 0, w, w); g.fillStyle = r; g.fillRect(0, 0, w, w); }), 0xffd9a0),
  ahead: pooled(tex(64, 128, (g, w, h) => { box(g, '#000', 0, 0, w, h); for (const u of [0.32, 0.68]) { g.save(); g.globalCompositeOperation = 'lighter'; g.translate(u * w, h * 0.72); g.scale(0.3 * w, 0.68 * h); const r = g.createRadialGradient(0, 0.2, 0, 0, 0, 1); r.addColorStop(0, '#999'); r.addColorStop(0.5, '#444'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(-1, -1, 2, 2); g.restore(); } }), 0xfff2d8),  // 다른 차의 전조등이 비춘 길
};
M.trees = [M.tree, ...['zelkova', 'ginkgo', 'pine'].map(n => mat({ map: photo(n), alphaTest: 0.45, sun: 'leaf' }))];
const SHY = new Set([M.ground, M.hill, M.field, M.yard, M.iron, M.grass, M.lane, M.road, M.water, M.deck, M.side, M.bank, M.wireO, M.fence]);  // 그림자를 만들지 않는 것: 바닥과 투명한 것
const casts = group => group.traverse(o => { if (o.isMesh) { const m = o.material; o.castShadow = m.fog && m.depthTest && !m.transparent && !m.userData.stand && !SHY.has(m); } });
const BOX = new THREE.BoxGeometry(1, 1, 1), TUFT = new THREE.BufferGeometry();  // TUFT: 엇갈려 세운 두 판(나무와 덤불)
{ const p = [], u = []; for (const [cx, cz] of [[0.5, 0], [0, 0.5]]) for (const [f, y] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { p.push(cx * f, y, cz * f); u.push((f + 1) / 2, y); } TUFT.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); TUFT.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); }
// 면마다 밝기를 칠해 둔 상자와 통. 물탱크·실외기·전봇대처럼 작은 것을 색만 바꿔 한 번에 많이 그린다
const [SBOX, SCYL] = [new THREE.BoxGeometry(1, 1, 1), new THREE.CylinderGeometry(0.5, 0.5, 1, 10)].map(q => { const n = q.attributes.normal, c = []; for (let k = 0; k < n.count; k++) { const v = n.getY(k) < -0.5 ? 0.5 : 0.92; c.push(v, v, v); } q.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return q; });
function swarm(parent, geo, list) {  // list: [x, 가운데 높이, z, 도는 각, 폭, 높이, 길이, 색]
  if (!list.length) return;
  const im = new THREE.InstancedMesh(geo.clone(), M.car, list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, y, z, a, w, h, d, color], k) => { o.position.set(x, y, z); o.rotation.y = a; o.scale.set(w, h, d); o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, c.set(color)); }); parent.add(im);
}

// ── 도형 ──
// 선로를 따라가는 띠 여러 장을 한 덩어리로. 모서리는 [선로 중심에서 옆으로(m, 승강장 쪽 +. 좌측통행 노선은 통째로 뒤집힌다), 높이(m)] 또는 s를 받아 그걸 돌려주는 함수
function ribbon(s0, s1, m, quads) {
  if (s1 - s0 < 0.01) return;
  const pos = [], uv = [], idx = [], col = [], n = Math.ceil((s1 - s0) / FINE);
  for (const [ea, eb, u0 = 0, u1 = 1] of quads) for (let k = 0; k <= n; k++) {
    const s = Math.min(s0 + k * FINE, s1), p = pt(s), c = Math.cos(p.h) * side, sn = Math.sin(p.h) * side;
    const a = typeof ea === 'function' ? ea(s) : ea, b = typeof eb === 'function' ? eb(s) : eb;
    if (k) { const i = pos.length / 3; idx.push(i - 2, i - 1, i, i, i - 1, i + 1); }
    const la = warp(s, a[0]), lb = warp(s, b[0]);
    pos.push(p.x + c * la, a[1], p.z + sn * la, p.x + c * lb, b[1], p.z + sn * lb);
    uv.push(u0, s / 5, typeof u1 === 'function' ? u1(s) : u1, s / 5);
    if (m.vertexColors) for (const [l] of [a, b]) { const v = lampAt(s, l); col.push(v, v, v); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (m.vertexColors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); world.add(new THREE.Mesh(g, m));
}
function boxes(m, list) {  // list: [s, 옆, 높이, 폭, 높이, 길이]
  if (!list.length) return;
  const im = new THREE.InstancedMesh(BOX, m, list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([s, lat, y, ...size], k) => { const p = pt(s, lat); o.position.set(p.x, y, p.z); o.rotation.y = -p.h; o.scale.set(...size); o.updateMatrix(); im.setMatrixAt(k, o.matrix); if (m.vertexColors) im.setColorAt(k, c.setScalar(lampAt(s, lat))); });
  world.add(im);
}
function cards(m, list, face) {  // 세운 판들을 한 덩어리로. list: [s, 옆, 바닥 높이, 폭, 높이, u0, u1]. face: 판이 보는 방향(선로 기준 각도), null 이면 바닥에 눕힌다
  const pos = [], uv = [], idx = [], mid = [];
  for (const [s, lat, y, w, h, u0, u1] of list) {
    const p = pt(s, lat), a = p.h + (face ?? 0) * side, c = Math.cos(a) * w / 2, n = Math.sin(a) * w / 2, i = pos.length / 3;
    if (face === null) pos.push(p.x - w / 2, y, p.z - h / 2, p.x + w / 2, y, p.z - h / 2, p.x + w / 2, y, p.z + h / 2, p.x - w / 2, y, p.z + h / 2);
    else pos.push(p.x - c, y, p.z - n, p.x + c, y, p.z + n, p.x + c, y + h, p.z + n, p.x - c, y + h, p.z - n);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); for (const e of [-1, 1, 1, -1]) mid.push(p.x, p.z, e * w / 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); if (m.userData.stand) g.setAttribute('mid', new THREE.Float32BufferAttribute(mid, 3)); g.setIndex(idx); world.add(new THREE.Mesh(g, m));
}
const plain = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.28);'); };  // 표지 뒷면은 글자 없는 철판
function sign(w, h, draw) { const t = tex(512, Math.round(512 * h / w), draw), m = bright({ map: t }); signTex.push(t); m.onBeforeCompile = plain; return m; }

// ── 바깥 풍경: 지도에서 뽑은 실제 건물·강·길·공원. 긴 노선은 둘레만 나눠 만든다(build 가 부른다) ──
const town = new THREE.Group(); scene.add(town);
const CELL = 50, WIDE = 1000;  // 땅 높이를 정하는 칸 크기와 선로에서 떨어진 한계(m)
let win = null, land = null;     // 지금 만들어 둔 선로 범위 [시작, 끝], 땅 높이 표
// 땅 높이: 땅 위 선로·터널 옆은 선로 바로 밑, 고가 옆은 GROUND. 실제 높이 자료가 없어 어림
function rise(x, y) {
  const u = (x - land.x0) / CELL, v = (y - land.y0) / CELL, i = Math.floor(u), k = Math.floor(v), f = u - i, g = v - k;
  if (i < 0 || k < 0 || i >= land.nx - 1 || k >= land.ny - 1) return GROUND;
  const h = land.h, n = k * land.nx + i, a = h[n], c = h[n + land.nx + 1];
  return f >= g ? a + f * (h[n + 1] - a) + g * (c - h[n + 1]) : a + g * (h[n + land.nx] - a) + f * (c - h[n + land.nx]);
}
const spanOf = (rs, q) => rs.find(([a, b]) => q >= a && q <= b);
function shape(P, water) {  // P: 만들 범위의 선로 점 [동, 북, 거리]. 칸마다 가장 가까운 선로 점을 보고 높이를 정한다
  const X = P.map(p => p[0]), Y = P.map(p => p[1]), R = WIDE + 2 * CELL, x0 = Math.min(...X) - R, y0 = Math.min(...Y) - R, nx = Math.ceil((Math.max(...X) + R - x0) / CELL), ny = Math.ceil((Math.max(...Y) + R - y0) / CELL);
  const near = new Float32Array(nx * ny).fill(1e9), who = new Int32Array(nx * ny).fill(-1), free = new Float32Array(nx * ny).fill(1e9), cut = new Uint8Array(nx * ny); let h = new Float32Array(nx * ny).fill(GROUND);
  const ramp = geo.high ? 200 : 420, lv = [];
  const each = (x, y, d, fn) => { for (let k = Math.max(0, Math.ceil((y - d - y0) / CELL)); k <= Math.min(ny - 1, (y + d - y0) / CELL); k++) for (let i = Math.max(0, Math.ceil((x - d - x0) / CELL)); i <= Math.min(nx - 1, (x + d - x0) / CELL); i++) fn(k * nx + i, Math.hypot(x0 + i * CELL - x, y0 + k * CELL - y)); };
  P.forEach(([x, y, q], j) => {
    const hi = spanOf(HIGH, q), open = spanOf(OPEN, q); let top = FLAT, hill = 0;
    if (hi) top += (GROUND - top) * smooth(40, ramp, Math.min(q - hi[0], hi[1] - q));
    if (!open && geo.high) {  // 역이 없는 터널 위는 산. 높이는 터널 길이로 어림
      const m0 = Math.max(...OPEN.map(o => o[1]).filter(b => b <= q)), m1 = Math.min(...OPEN.map(o => o[0]).filter(a => a >= q)), t = Math.min(q - m0, m1 - q);
      if (!geo.at.some(v => v > m0 && v < m1)) hill = Math.max(8, Math.min(80, (m1 - m0) * 0.12)) * smooth(-40, 350, t);
      if (t < 130) for (let k = 0; k < 9; k++) cut[Math.floor((y + (k / 3 | 0) * 14 - 14 - y0) / CELL) * nx + Math.floor((x + k % 3 * 14 - 14 - x0) / CELL)] = 1;  // 입구 바로 위 칸은 산을 비우고 build 의 둔덕이 덮는다
    }
    lv.push([top, hill]);
    if (j % 5 && j < P.length - 1) { if (open) each(x, y, 75, (n, d) => { free[n] = Math.min(free[n], d); }); return; }
    each(x, y, WIDE, (n, d) => { if (d < near[n]) { near[n] = d; who[n] = j; } if (open) free[n] = Math.min(free[n], d); });
  });
  for (let n = 0; n < h.length; n++) if (who[n] >= 0) { const [top, hill] = lv[who[n]], d = near[n]; h[n] = GROUND + (top + hill * (1 - smooth(60, 650, d)) - GROUND) * (1 - smooth(500, WIDE, d)); }
  for (let t = 0; t < 2; t++) { const g = h.slice(); for (let n = nx + 1; n < h.length - nx - 1; n++) if (who[n] >= 0) g[n] = (h[n] * 4 + (h[n - 1] + h[n + 1] + h[n - nx] + h[n + nx]) * 2 + h[n - nx - 1] + h[n - nx + 1] + h[n + nx - 1] + h[n + nx + 1]) / 16; h = g; }
  for (let n = 0; n < h.length; n++) if (free[n] < 75) h[n] = Math.min(h[n], FLAT);
  for (const W of water) {  // 큰 강은 GROUND 로 판다. 물가 60 m 까지 낮아 선로 쪽이 둑이 된다
    const row = Array.from({ length: ny }, () => []);
    W.forEach(([ax, ay], j) => {
      const [bx, by] = W[(j + 1) % W.length], [lo, hi, u] = ay < by ? [ay, by, ax] : [by, ay, bx], g = (bx - ax) / (by - ay || 1);
      for (let k = Math.max(0, Math.ceil((lo - y0) / CELL)); k < ny && y0 + k * CELL < hi; k++) row[k].push(u + (y0 + k * CELL - lo) * g);
      const m = Math.ceil(Math.hypot(bx - ax, by - ay) / 40); for (let t = 0; t < m; t++) each(ax + (bx - ax) * t / m, ay + (by - ay) * t / m, 60, (n, d) => { if (d < 60) h[n] = GROUND; });
    });
    row.forEach((v, k) => { v.sort((a, b) => a - b); for (let j = 0; j + 1 < v.length; j += 2) for (let i = Math.max(0, Math.ceil((v[j] - x0) / CELL)); i < nx && x0 + i * CELL < v[j + 1]; i++) h[k * nx + i] = GROUND; });
  }
  land = { x0, y0, nx, ny, h, who, cut, near };
}
const within = (P, x, y) => { let on = false; P.forEach(([px, py], i) => { const [qx, qy] = P[(i + 1) % P.length]; if (py > y !== qy > y && x < (qx - px) * (y - py) / (qy - py) + px) on = !on; }); return on; };
const PAINTS = [[1.02, 1, 0.98], [0.93, 1.03, 1.22], [1.08, 1.12, 1.25], [0.86, 0.93, 1.06], [1.06, 1.02, 1.02]], BANDS = [[0.42, 0.52, 0.66], [0.72, 0.5, 0.36], [0.4, 0.56, 0.5], [0.55, 0.55, 0.6]];  // 아파트 단지마다 다른 칠: 바탕, 옆벽의 띠
const VILLA = [10.8, 9, 3, 3];  // 빌라 그림 한 장의 [가로, 세로 m, 칸, 층]
const solid = new Set();  // 선로와 버스길 둘레에서 건물·옆길·물이 있는 4 m 칸. 빈터에 나무와 차를 둘 때 피한다
function scenery(q0, q1) {  // 선로 거리 q0 ~ q1 둘레만 만든다
  win = [q0, q1];
  town.traverse(o => { if (o.geometry && o.geometry !== BOX && o.geometry !== TUFT) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }); town.clear();
  const add = (m, o, b) => {  // b: { p 자리, u 그림 자리, c 색, i 순서 }
    if (!b.i.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); if (b.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, b.c.length / b.p.length * 3));
    g.setIndex(b.i); const mesh = new THREE.Mesh(g, m); mesh.renderOrder = o; town.add(mesh);
  };
  const bag = () => ({ p: [], u: [], c: [], i: [] });
  // 작은 것들은 400 m 칸으로 나누고, 화면을 그릴 때 far(m)보다 먼 칸은 숨긴다. X, Z: 목록에서 [동, 북 또는 -북]이 적힌 자리
  const spread = (list, Z, far, make) => { const by = new Map(); for (const v of list) { const k = `${Math.floor(v[0] / 400)},${Math.floor(v[Z] / 400)}`; by.has(k) ? by.get(k).push(v) : by.set(k, [v]); } for (const v of by.values()) { const n = town.children.length; make(v); for (const o of town.children.slice(n)) o.userData.spot = far; } };
  const quad = (b, ...v) => { const n = b.p.length / 3; for (const [x, y, z, u, w, c] of v) { b.p.push(x, y, -z); b.u.push(u, w); if (c) b.c.push(...c); } b.i.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  const slab = (b, pts, y, c, k) => { const v = pts.map(p => new THREE.Vector2(...p)), n = b.p.length / 3; for (const [x, z] of pts) { b.p.push(x, y ?? rise(x, z), -z); b.u.push(x / k, z / k); if (c) b.c.push(...c); } for (const f of THREE.ShapeUtils.triangulateShape(v, [])) b.i.push(...f.map(j => j + n)); };
  const pairs = (a, k = 1) => Array.from({ length: a.length / 2 }, (_, i) => [a[i * 2] * k, a[i * 2 + 1] * k]);
  const all = pairs(geo.path).map((p, i) => [...p, i * geo.step]).filter(p => p[2] % 10 === 0), part = all.filter(p => p[2] >= q0 && p[2] <= q1), near = part.filter(p => spanOf(OPEN, p[2]));
  if (!near.length) return;
  const reach = new Set(near.flatMap(p => { const a = Math.floor(p[0] / 500), b = Math.floor(p[1] / 500); return Array.from({ length: 25 }, (_, k) => `${a + k % 5 - 2},${b + (k / 5 | 0) - 2}`); }));
  const seen = (a, from = 0, k = 1) => { for (let i = from; i < a.length; i += 2) if (reach.has(`${Math.floor(a[i] * k / 500)},${Math.floor(a[i + 1] * k / 500)}`)) return true; return false; };
  const area = P => Math.abs(P.reduce((v, [x, y], i) => { const [a, b] = P[(i + 1) % P.length]; return v + x * b - a * y; }, 0)) / 2;
  const waters = geo.w.filter(a => seen(a)).map(a => pairs(a)), rivers = new Set(waters.filter(P => { const a = area(P); return a > 40000 && (!line.bus || 2 * a / P.reduce((v, [x, y], i) => v + Math.hypot(P[(i + 1) % P.length][0] - x, P[(i + 1) % P.length][1] - y), 0) > 60); })), lawns = geo.g.filter(a => seen(a)).map(a => pairs(a)), homes = geo.b.filter(a => seen(a, 2, 0.1));
  shape(part, rivers);
  const cell = new Map(); all.forEach(p => { const k = `${Math.floor(p[0] / 50)},${Math.floor(p[1] / 50)}`; cell.has(k) || cell.set(k, []); cell.get(k).push(p); });
  const closest = (x, y) => { let d = 1e9, q = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const p of cell.get(`${Math.floor(x / 50) + a},${Math.floor(y / 50) + b}`) ?? []) { const v = Math.hypot(p[0] - x, p[1] - y); if (v < d) { d = v; q = p[2]; } } return [d, q]; }, gap = (x, y) => closest(x, y)[0];  // 선로까지 거리(터널 포함). 50 m 넘으면 아주 먼 값
  const halt = geo.at.map(track), wide = (x, y) => halt.some(([a, b]) => Math.hypot(a - x, b - y) < 240);  // 역 근처는 승강장 폭만큼 더 비운다
  const close = new Set(near.map(p => `${Math.floor(p[0] / 250)},${Math.floor(p[1] / 250)}`)), around = (x, y) => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (close.has(`${Math.floor(x / 250) + a},${Math.floor(y / 250) + b}`)) return true; return false; };
  const r = rng(line.id * 77);

  // 땅: 넓은 판 하나, 선로 둘레의 높낮이, 풀밭과 산
  const e = bag(), X = near.map(p => p[0]), Y = near.map(p => p[1]), x0 = Math.min(...X) - 5000, x1 = Math.max(...X) + 5000, y0 = Math.min(...Y) - 5000, y1 = Math.max(...Y) + 5000;
  quad(e, ...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x, GROUND, y, x / 14, y / 14]));
  const hill = bag(), field = bag(), tree = [], crowd = new Uint16Array(land.h.length), { x0: gx, y0: gy, nx: cols, h: lie } = land, green = [];
  for (const [, , x, y] of homes) crowd[Math.round((y / 10 - gy) / CELL) * cols + Math.round((x / 10 - gx) / CELL)]++;
  for (let n = 2 * cols + 2; n < lie.length - 2 * cols - 2; n++) if (land.who[n] >= 0) { let c = 0; for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) c += crowd[n + a * cols + b]; green[n] = 1 - smooth(1, 12, c); }  // 건물이 드문 곳은 풀밭
  for (let n = 0; n < lie.length - cols - 1; n++) {
    const c = [n, n + 1, n + cols + 1, n + cols]; if (c.some(k => land.who[k] < 0)) continue;
    const xs = c.map(k => gx + k % cols * CELL), ys = c.map(k => gy + Math.floor(k / cols) * CELL), high = c.some(k => lie[k] > FLAT + 0.1);
    const up = high && !land.cut[n], y = c.map(k => up ? lie[k] : Math.min(lie[k], FLAT));
    quad(up ? hill : e, ...c.map((k, j) => [xs[j], y[j], ys[j], xs[j] / 14, ys[j] / 14]));
    if (!up && c.some(k => green[k] > 0)) quad(field, ...c.map((k, j) => [xs[j], y[j], ys[j], xs[j] / 9, ys[j] / 9, [1, 1, 1, green[k] ?? 0]]));
    if (high) for (let t = 0; t < 7; t++) { const x = xs[0] + r() * CELL, y = ys[0] + r() * CELL, v = rise(x, y); if (v > 1 && land.near[n] < 650 && gap(x, y) > 14) tree.push([x, v - 0.3, y, 6 + r() * 6]); }
  }
  add(M.ground, -9, e); add(M.field, -8.5, field); add(M.hill, -4, hill);
  const lawn = bag(), wet = bag(); lawns.forEach(P => slab(lawn, P, null, null, 9)); waters.forEach(P => slab(wet, P, rivers.has(P) ? GROUND : null, null, 40));
  add(M.grass, -8, lawn);

  // 길: 폭은 도로 등급으로 어림. 다리는 띄운다(4호선 동작대교는 선로 바로 옆이 차도)
  const lane = bag(), road = bag(), over = bag(), side = bag(), autos = [], post = [], lights = [];
  const roads = geo.r.filter(a => seen(a, 2)).map(([w, br, ...a]) => {
    const P = pairs(a).flatMap((p, i, v) => { if (!i) return [p]; const q = v[i - 1], n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / (br ? 20 : 60)); return Array.from({ length: n }, (_, k) => [q[0] + (p[0] - q[0]) * (k + 1) / n, q[1] + (p[1] - q[1]) * (k + 1) / n]); });
    let len = 0; return { w, br, P, S: P.map((p, i) => len += i ? Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), len };
  }).filter(o => o.P.length > 1);
  // 찻길 높이 Y. 땅 위 선로를 넘는 다리는 선로 위로 올리고, 이어진 길을 8% 기울기로 내린다
  const lift = new Map(), ends = o => [0, o.P.length - 1], climb = (o, at, top) => { o.Y = o.S.map((v, i) => Math.max(o.Y?.[i] ?? GROUND, top - 0.08 * Math.max(0, Math.abs(v - at)))); for (const k of ends(o)) lift.set(o.P[k].join(), Math.max(lift.get(o.P[k].join()) ?? GROUND, o.Y[k])); };
  for (const o of roads) if (o.br) {
    if (!geo.high) { if (o.len > 150) o.Y = o.S.map(() => line.id === 4 && gap(...o.P[o.P.length >> 1]) < 40 ? -1.4 : -5); continue; }
    const c = o.P.map(p => closest(...p)), k = c.reduce((m, v, i) => v[0] < c[m][0] ? i : m, 0);
    const ground = spanOf(OPEN, c[k][1]) && !spanOf(HIGH, c[k][1]), way = o.P.map((p, i) => { const [ax, ay] = track(c[i][1] - 5), [bx, by] = track(c[i][1] + 5), l = Math.hypot(bx - ax, by - ay); return [(by - ay) / l, (ax - bx) / l, ((p[0] - ax) * (by - ay) - (p[1] - ay) * (bx - ax)) / l]; });  // 선로 오른쪽 방향과 선로에서 오른쪽으로 떨어진 거리
    if (ground && c[k][0] < 16 && (o.br === 2 || [-1, 1].every(e => way.some((v, i) => c[i][0] < 50 && v[2] * e > 6)))) {
      const foot = o.br === 2, top = foot ? 7 : 10; climb(o, o.S[k], top);
      o.Y = o.Y.map((y, i) => foot || line.bus && o.len > 480 && o.w !== 8 ? Math.max(top, rise(...o.P[i]) + 1) : Math.max(y, 8 - 0.2 * Math.max(0, c[i][0] - 24)));  // 비스듬히 넘는 길은 선로를 벗어날 때까지 높게 둔다. 육교와 버스길 위의 긴 고가는 끝까지 같은 높이로 두고 진출입로(폭 8)는 내린다
      if (foot) for (const j of ends(o)) {  // 육교 계단: 끝에서 길과 나란히 내려온다
        const [x, y] = o.P[j], [nx, ny] = way[j], h = rise(x, y), high = o.Y[j] - h, l = high * 1.7, at = (e, v, q) => [x + nx * e - ny * l * v, h + high * (1 - v) + q, y + ny * e + nx * l * v]; if (c[j][0] > 50 || high < 3) continue;
        quad(over, [...at(-1.5, 0, 0), 0, 0], [...at(1.5, 0, 0), 0.2, 0], [...at(1.5, 1, 0), 0.2, 1], [...at(-1.5, 1, 0), 0, 1]);
        for (const e of [-1.5, 1.5]) quad(side, [...at(e, 0, 0.9), 0, 0.13], [...at(e, 1, 0.9), l / 8, 0.13], [...at(e, 1, -0.3), l / 8, 0], [...at(e, 0, -0.3), 0, 0]);
      }
      continue;
    }
    if (o.len > 150) o.Y = o.P.map((p, i) => c[i][0] > 60 ? rise(...p) + 7 : spanOf(HIGH, c[i][1]) ? Math.min(-5, rise(...p) + 7) : Math.max(7.6, rise(...p) + 7));  // 고가 선로 옆에서는 그 밑으로, 터널과 땅 위 선로 옆에서는 천장(5.2)과 전선보다 위로
    if (ground || ![-1, 1].every(e => way.some((v, i) => c[i][0] < 50 && spanOf(OPEN, c[i][1]) && v[2] * e > 6))) o.P = o.P.map((p, i) => { const [nx, ny, d] = way[i], m = o.w / 2 + 12 - Math.abs(d); return c[i][0] < 50 && m > 0 && (ground || spanOf(OPEN, c[i][1])) ? [p[0] + nx * m * Math.sign(d || 1), p[1] + ny * m * Math.sign(d || 1)] : p; });  // 나란한 고가도로가 선로에 겹치지 않게 민다
  }
  const leg = (o, d) => { let i = 1; while (o.S[i] < d) i++; const k = (d - o.S[i - 1]) / (o.S[i] - o.S[i - 1]), at = a => a[i - 1] + (a[i] - a[i - 1]) * k; return [at(o.P.map(p => p[0])), at(o.P.map(p => p[1])), at(o.Y)]; };
  if (line.bus) for (const o of roads) if (o.br && o.Y) for (let d = 8; d < o.len; d += o.br === 2 ? 14 : 34) { const [x, y, z] = leg(o, d), h = rise(x, y); if (z - h > 4 && gap(x, y) > ROOM / 2 + 1) post.push([x, (z + h) / 2 - 0.5, -y, 0, o.br === 2 ? 0.6 : 2, z - h - 1, o.br === 2 ? 0.6 : 2, 0xa9a8a2]); }  // 고가를 받치는 기둥. 자리는 어림
  for (let t = 0; t < 2; t++) for (const o of roads) if (!o.br) for (const k of ends(o)) { const v = lift.get(o.P[k].join()); if (v > rise(...o.P[k]) + 0.5) climb(o, o.S[k], v); }
  for (const { w, br, P, S, len, Y } of roads) {
    const big = w >= 9, H = P.map(p => rise(...p)), T = P.map((p, i) => Y && Y[i] > H[i] + 0.3 ? Y[i] : H[i]);
    const E = P.map((p, i) => { const q = P[Math.max(0, i - 1)], n = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(n[0] - q[0], n[1] - q[1]) || 1, nxv = (n[1] - q[1]) / l * w / 2, ny = -(n[0] - q[0]) / l * w / 2; return [[p[0] - nxv, T[i], p[1] - ny], [p[0] + nxv, T[i], p[1] + ny]]; });
    for (let i = 1; i < P.length; i++) {
      const up = T[i] > H[i] || T[i - 1] > H[i - 1], b = up ? over : big ? road : lane, v = big ? 12 : 9, [a0, b0] = E[i - 1], [a1, b1] = E[i], u = big ? 1 : w / 9;
      quad(b, [...a0, 0, S[i - 1] / v], [...b0, u, S[i - 1] / v], [...b1, u, S[i] / v], [...a1, 0, S[i] / v]);
      if (up) { const low = j => geo.high && T[j] - H[j] < 6.5 ? H[j] : T[j] - 2; for (const [f, g] of [[a0, a1], [b0, b1]]) quad(side, ...[[f, f[1] + 0.9, i - 1], [g, g[1] + 0.9, i], [g, low(i), i], [f, low(i - 1), i - 1]].map(([p, y, j]) => [p[0], y, p[2], S[j] / 8, y / 8])); if (geo.high) quad(side, [a0[0], a0[1] - 2, a0[2], 0, 0], [b0[0], b0[1] - 2, b0[2], 0, 0], [b1[0], b1[1] - 2, b1[2], 0, 0], [a1[0], a1[1] - 2, a1[2], 0, 0]); }
    }
    if (!big) continue;
    for (let d = 6; d < len; d += 9) {  // 가로수와 자동차
      let i = 1; while (S[i] < d) i++;
      const t = (d - S[i - 1]) / (S[i] - S[i - 1]), x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, z = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t; if (!around(x, z)) continue;
      const ux = (P[i][0] - P[i - 1][0]) / (S[i] - S[i - 1]), uz = (P[i][1] - P[i - 1][1]) / (S[i] - S[i - 1]), h = T[i - 1] + (T[i] - T[i - 1]) * t, up = T[i] > H[i] || T[i - 1] > H[i - 1]; if (!up && h > 0) continue;
      if (d % 36 === 6) { const f = d % 72 === 6 ? 1 : -1, lx = x + uz * f * (w / 2 + 0.5), lz = z - ux * f * (w / 2 + 0.5); if (gap(lx, lz) > (up ? 6 : 9) + ROOM) { post.push([lx, h + 4.2, -lz, 0, 0.16, 8.4, 0.16, 0x8d9499]); lights.push([lx - uz * f * 1.4, h + 8.3, -lz - ux * f * 1.4, 2.6, 0xffc98a, h]); } }  // 가로등. 자리는 어림
      if (!up && gap(x, z) > 20 + ROOM) for (const f of [-1, 1]) if (r() < 0.55) tree.push([x + uz * f * (w / 2 + 2), h, z - ux * f * (w / 2 + 2), 6 + r() * 4]);
      if (r() < 0.6 && autos.length < 1800) { const f = r() < 0.5 ? -1 : 1, q = f * w * (0.12 + 0.28 * r()), cx = x + uz * q, cz = z - ux * q; if (gap(cx, cz) > (up && (h > 7 || !wide(cx, cz)) ? h > 7 ? 0 : 5 : 15) + ROOM) autos.push([cx, h, cz, (f < 0 ? Math.PI : 0) - Math.atan2(ux, uz), 1]); }
    }
  }
  // 골목: 전봇대와 전깃줄, 세워 둔 차. 자리는 어림
  const gear = [], tube = post, cable = [];
  for (const { w, br, P, S, len } of roads) if (w < 9 && !br && len > 40) {
    let was = null;
    for (let d = 8; d < len - 4; d += 30) {
      let i = 1; while (S[i] < d) i++; const l = S[i] - S[i - 1], t = (d - S[i - 1]) / l, ux = (P[i][0] - P[i - 1][0]) / l, uz = (P[i][1] - P[i - 1][1]) / l, x = P[i - 1][0] + ux * l * t, z = P[i - 1][1] + uz * l * t, far = gap(x, z);
      if (far < 24 + ROOM / 3 || far > 100) { was = null; continue; }
      const h = rise(x, z), e = w / 2 + 0.5, px = x + uz * e, pz = z - ux * e, a = Math.atan2(uz, ux); if (h > 1) { was = null; continue; }
      tube.push([px, h + 4.6, -pz, 0, 0.32, 9.2, 0.32, 0x9b9a94]); gear.push([px, h + 8.6, -pz, a, 0.1, 0.1, 1.7, 0x6d6f70]); if (d % 60 === 8) lights.push([px - uz * 1.2, h + 6, -pz - ux * 1.2, 2, 0xfff0d4, h]); if (r() < 0.4) tube.push([px - uz * 0.5, h + 7.2, -pz - ux * 0.5, 0, 0.55, 1.1, 0.55, 0x7f888c]);
      if (was) for (const [y, o] of [[8.7, -0.7], [8.7, 0.7], [7.6, 0], [7.2, 0.1]]) for (let k = 0; k < 4; k++) for (const q of [k / 4, (k + 1) / 4]) cable.push(was[0] + (px - was[0]) * q + uz * o, h + y - 2.4 * q * (1 - q), -(was[1] + (pz - was[1]) * q - ux * o));
      was = [px, pz]; if (r() < 0.45 && autos.length < 2400) autos.push([x - uz * (w / 2 - 0.6) + ux * 9, h, z + ux * (w / 2 - 0.6) + uz * 9, (r() < 0.5 ? Math.PI : 0) - Math.atan2(ux, uz)]);
    }
  }
  for (const P of waters) if (!rivers.has(P) && area(P) > 200) P.forEach(([ax, ay], i) => {  // 개천 둑의 난간벽
    const [bx, by] = P[(i + 1) % P.length], x = (ax + bx) / 2, y = (ay + by) / 2, d = Math.min(...[0, 0.25, 0.5, 0.75, 1].map(k => gap(ax + (bx - ax) * k, ay + (by - ay) * k))); if (d < 26 || d > 100) return;
    const h = [rise(ax, ay), rise(bx, by)], l = Math.hypot(bx - ax, by - ay); quad(side, [ax, h[0] - 0.2, ay, 0, 0], [bx, h[1] - 0.2, by, l / 8, 0], [bx, h[1] + 0.9, by, l / 8, 0.13], [ax, h[0] + 0.9, ay, 0, 0.13]);
  });
  solid.clear(); solid.big = [];  // 큰 강은 칸을 다 칠하면 몇 초가 걸려 모양째로 들고 있는다
  {
    const mark = (x, y) => solid.add(`${Math.floor(x / 4)},${Math.floor(y / 4)}`);
    for (const P of [...homes.map(([, , ...a]) => pairs(a, 0.1)), ...waters]) { if (!P.some(([x, y]) => gap(x, y) < 100)) continue; const bx = P.map(p => p[0]), by = P.map(p => p[1]); if (area(P) > 40000) { solid.big.push(P); continue; } P.forEach(p => mark(...p)); for (let x = Math.min(...bx); x < Math.max(...bx); x += 3) for (let y = Math.min(...by); y < Math.max(...by); y += 3) if (within(P, x, y)) mark(x, y); }
    for (const { w, P, S } of roads) P.forEach(([bx, by], i) => { if (!i) return; const [ax, ay] = P[i - 1], l = S[i] - S[i - 1]; if (gap(bx, by) > 100 && gap(ax, ay) > 100) return; for (let d = 0; d < l; d += 3) for (let e = -w / 2 - 1; e <= w / 2 + 1; e += 3) mark(ax + (bx - ax) * d / l + (by - ay) / l * e, ay + (by - ay) * d / l - (bx - ax) / l * e); });
    for (const a of geo.y ?? []) if (seen(a, 0, 0.1)) pairs(a, 0.1).forEach(([bx, by], i, P) => { if (!i) return; const [ax, ay] = P[i - 1], l = Math.hypot(bx - ax, by - ay); for (let d = 0; d < l; d += 3) for (const e of [-3, 0, 3]) mark(ax + (bx - ax) * d / l + (by - ay) / l * e, ay + (by - ay) * d / l - (bx - ax) / l * e); });
  }
  const bush = [], shed = [];
  if (!line.bus) part.forEach(([x, y, q], i) => {  // 전철 선로 옆 빈터: 세워 둔 차, 텃밭, 덤불, 창고. 지도에 없는 어림이다
    if (i % 2 || i < 2 || !spanOf(OPEN, q)) return; const [ax, ay] = part[i - 2], l = Math.hypot(x - ax, y - ay) || 1, ux = (x - ax) / l, uy = (y - ay) / l, turn = Math.atan2(uy, ux);
    for (const f of [-1, 1]) for (let e = 19; e < 92; e += 9) {
      const px = x + uy * f * e, py = y - ux * f * e, h = rise(px, py), k = Math.abs(Math.sin(Math.floor(px / 45) * 12.9 + Math.floor(py / 45) * 78.2) * 43758.5) % 1; if (h > 1 || wide(px, py) || gap(px, py) < 15) continue;
      const open = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].every(([a, b]) => !solid.has(`${Math.floor((px + a) / 4)},${Math.floor((py + b) / 4)}`)) && !solid.big.some(P => within(P, px, py)); if (!open || lawns.some(P => within(P, px, py)) || waters.some(P => [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]].some(([a, b]) => within(P, px + a, py + b)))) continue;
      if (k < 0.16) { for (let n = -3; n < 4; n++) if (r() < 0.6 && autos.length < 3000) autos.push([px + ux * n * 2.6, h, py + uy * n * 2.6, turn + (r() < 0.5 ? 0 : Math.PI)]); }
      else if (k < 0.52) for (let n = 0; n < 9; n++) bush.push([px + (r() - 0.5) * 19, py + (r() - 0.5) * 8, 0.8 + r() * 1.6]);
      else if (k < 0.62) { if (e % 2) shed.push([px, h + 1.3, -py, turn, 6, 2.6, 2.4, [0x3f6b94, 0x8f4a38, 0xb9bcb8, 0x5b7a5e][Math.floor(r() * 4)]]); }
      else if (k < 0.85) { tree.push([px + (r() - 0.5) * 8, h, py + (r() - 0.5) * 6, 5 + r() * 5]); for (let n = 0; n < 4; n++) bush.push([px + (r() - 0.5) * 18, py + (r() - 0.5) * 8, 0.6 + r()]); }
    }
  });
  const yard = bag(), iron = bag();  // 옆에 나란한 다른 선로: 바닥 그림에서 선로 하나 폭만 쓴다
  for (const a of geo.y ?? []) if (seen(a, 0, 0.1)) {
    let d = 0; const P = pairs(a, 0.1);
    const strip = (b, i, c, w, ...u) => { const [x0, y0] = P[i - 1], [x1, y1] = P[i], l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (y1 - y0) / l, ny = (x0 - x1) / l, v = [d / 5, (d + l) / 5], h = [rise(x0, y0), rise(x1, y1)]; quad(b, ...[[x0, y0, c - w, 0, 0], [x0, y0, c + w, 0, 1], [x1, y1, c + w, 1, 1], [x1, y1, c - w, 1, 0]].map(([x, y, o, e, k]) => [x + nx * o, h[e], y + ny * o, u[k], v[e]])); return l; };
    for (let i = 1; i < P.length; i++) { const h = rise(...P[i]); if (h > -3 && h < 0) for (const c of [-0.72, 0.72]) strip(iron, i, c, 0.05, 0, 1); if (h > -3 && h < 0) strip(yard, i, 0, 1.9, 0.521, 0.917); d += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); }
  }
  add(M.yard, -5.6, yard); add(M.iron, -5.5, iron);
  add(M.lane, -7, lane); add(M.road, -6, road); add(M.water, -5, wet); add(M.bridge, 0, over); add(M.girder, 0, side);

  for (const P of lawns) {  // 공원 나무
    const bx = P.map(p => p[0]), by = P.map(p => p[1]), u0 = Math.min(...bx), v0 = Math.min(...by), w = Math.max(...bx) - u0, h = Math.max(...by) - v0, n = Math.min(260, w * h / 350);
    for (let k = 0; k < n; k++) { const x = u0 + r() * w, y = v0 + r() * h; if (within(P, x, y) && around(x, y) && gap(x, y) > 20 + ROOM) tree.push([x, rise(x, y), y, 5 + r() * 7]); }
  }
  for (const [, kind, ...a] of homes) if (kind === 0) for (const [x, y] of pairs(a, 0.1)) {  // 아파트 단지 나무
    const q = r() * 6.3, d = 5 + r() * 9, u = x + Math.cos(q) * d, v = y + Math.sin(q) * d; if (r() < 0.6 && around(u, v) && gap(u, v) > 20) tree.push([u, rise(u, v), v, 5 + r() * 6]);
  }
  {
    const g = TUFT;
    const kinds = [[], [], [], []]; for (const t of tree) kinds[r() < 0.75 ? [0, 1, 1, 2][Math.abs(Math.floor(t[0] / 400) * 5 + Math.floor(t[2] / 400) * 3) % 4] : Math.floor(r() * 4)].push(t);  // 한 동네는 한 가지가 많고 가끔 섞인다
    kinds.forEach((all, n) => spread(all, 2, 1300, v => { const im = new THREE.InstancedMesh(g, M.trees[n], v.length), o = new THREE.Object3D(), c = new THREE.Color(); v.forEach(([x, y, z, h], k) => { o.position.set(x, y, -z); o.rotation.y = r() * 3; o.scale.set(h * 0.9, h, h * 0.9); o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, c.setHSL(0.13 + r() * 0.1, 0.25, 0.62 + r() * 0.25)); }); town.add(im); }));
  }
  {
    const p = [], c = [], g = new THREE.BufferGeometry(), wide = (z, y) => (0.9 - 0.42 * Math.max(0, y - 0.92)) * (1 - 0.13 * Math.max(0, Math.abs(z) - 1.5)), tri = (v, ...q) => { for (const e of q) { p.push(...e); c.push(v[0], v[1], v[2]); } };
    const hull = (pts, v, k = 1) => { const q = pts.map(([z, y]) => new THREE.Vector2(z, y)); for (const e of [-1, 1]) for (const f of THREE.ShapeUtils.triangulateShape(q, [])) tri(v, ...f.map(n => [e * k * wide(...pts[n]), pts[n][1], pts[n][0]])); pts.forEach((a, n) => { const b = pts[(n + 1) % pts.length], [x0, x1] = [k * wide(...a), k * wide(...b)]; tri(v, [-x0, a[1], a[0]], [x0, a[1], a[0]], [x1, b[1], b[0]], [-x0, a[1], a[0]], [x1, b[1], b[0]], [-x1, b[1], b[0]]); }); };
    hull([[2.28, 0.3], [2.3, 0.7], [2.1, 0.9], [1.2, 0.98], [-1.1, 0.95], [-2.0, 0.78], [-2.3, 0.62], [-2.28, 0.3]], [1, 1, 1]); hull([[1.75, 0.94], [0.85, 1.4], [-0.3, 1.43], [-1.25, 0.92]], [0.07, 0.08, 0.1], 0.97); hull([[0.8, 1.41], [0.6, 1.47], [-0.15, 1.48], [-0.35, 1.42]], [1, 1, 1], 0.98);
    for (const z of [1.42, -1.4]) for (const x of [-0.9, 0.9]) for (const [r0, o, v] of [[0.35, 0.01, [0.03, 0.03, 0.035]], [0.21, 0.02, [0.45, 0.47, 0.5]]]) for (let k = 0; k < 8; k++) { const a = n => [x + Math.sign(x) * o, 0.34 + r0 * Math.cos(n * Math.PI / 4), z + r0 * Math.sin(n * Math.PI / 4)]; tri(v, [x + Math.sign(x) * o, 0.34, z], a(k), a(k + 1)); }
    for (const x of [-0.6, 0.6]) for (const [z, y, v] of [[2.32, 0.76, [1.2, 0.05, 0.04]], [-2.32, 0.6, [1.21, 1.21, 1.1]]]) tri(v, ...[[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].map(([u, w]) => [x + u * 0.2, y + w * 0.06, z]));
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const o = new THREE.Object3D(), t = new THREE.Color(), hue = [0xf2f2f0, 0xf2f2f0, 0xc4c8cc, 0x6b7075, 0x2a2c2f, 0x2a2c2f, 0x7a2626, 0x2b4a78, 0xe0761e]; const off = g.clone(); off.attributes.color.array.forEach((v, k, a) => { a[k] = Math.min(v, 1.1); });  // 세워 둔 차는 등을 끈다
    for (const on of [1, undefined]) spread(autos.filter(a => a[4] === on), 2, 800, v => { const im = new THREE.InstancedMesh((on ? g : off).clone(), M.auto, v.length); v.forEach(([x, y, z, a], k) => { o.position.set(x, y, -z); o.rotation.y = a; o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, t.set(hue[Math.floor(r() * hue.length)])); }); town.add(im); });
  }

  // 건물: 바닥 모양은 지도 그대로, 높이는 층수가 적힌 것만 실제. 1.2 km 칸으로 나눠 안 보이는 칸은 건너뛴다
  const SIZE = [[16.3, 17.4], [21.8, 16], [13.1, 10.8], [10.4, 8.7], VILLA, [27, 16.8], [10.4, 14.2], [18.6, 18]], BAY = [2, 1, 3, 4, VILLA[2], 2, 1, 1], FLOOR = [6, 4, 3, 3, VILLA[3], 6, 5, 5], BLANK = { 0: [0.585, 0.6], 5: [0.122, 0.134], 6: [0.168, 0.196] }, bins = new Map(), shops = bag(), plates = bag(); let dong = 0;  // 그림 한 장의 [가로, 세로] m 와 그 안의 칸·층 수
  for (const [h, sort, ...a] of homes) {
    if (line.bus && GATES.some(([x, y]) => within(pairs(a, 0.1), x, y))) continue;  // 성문은 따로 세운다
    const kind = sort === 3 && Math.abs(a[0] * 7 + a[1]) % 10 < 4 ? 4 : sort; let P = pairs(a, 0.1);  // 벽돌집 열에 넷은 돌로 마감한 빌라로 그린다 if (THREE.ShapeUtils.area(P.map(p => new THREE.Vector2(...p))) < 0) P = P.reverse();
    const y = Math.min(...P.map(p => rise(...p))), key = `${Math.floor(P[0][0] / 1200)},${Math.floor(P[0][1] / 1200)}`; if (!bins.has(key)) bins.set(key, [...M.walls, M.roof].map(bag));
    const spot = Math.abs(Math.floor(P[0][0] / 260) * 7 + Math.floor(P[0][1] / 260) * 13), dice = Math.abs(a[0] * 3 + a[1]) % 10, skin = kind === 0 ? [5, 0, 6, 5, 6][spot % 5] : kind === 2 && h > 9 && dice < 4 || kind === 1 && dice < 3 ? 7 : kind;  // skin: 겉면 그림. 아파트는 단지마다, 상가와 사무실은 건물마다 다르다
    const B = bins.get(key), ROOF = B[M.walls.length], [tw, th] = SIZE[skin], v1 = Math.max(1, Math.round(h / th * FLOOR[skin])) / FLOOR[skin], t = 0.82 + r() * 0.26, warm = (r() - 0.5) * 0.1, tint = kind ? [t + warm, t, t - warm] : (skin ? [[1, 1, 1], [0.95, 0.98, 1.02], [1.02, 0.99, 0.93]] : PAINTS)[spot % (skin ? 3 : PAINTS.length)].map(q => q * (0.96 + warm * 0.4)), off = Math.floor(r() * BAY[skin]) / BAY[skin];
    P.forEach(([ax, ay], i) => {
      const [bx, by] = P[(i + 1) % P.length], l = Math.hypot(bx - ax, by - ay); if (l < 0.3) return;
      const f = tint, d = f.map(q => q * 0.72);  // 아래로 갈수록 때가 타고 어둡다
      const blankWall = kind === 0 && l < 15, u = Math.max(1, Math.round(l / tw * BAY[skin])) / BAY[skin], blank = BLANK[skin], [u0, u1] = blankWall ? blank : skin === 7 && l < 9 ? [0, 0.268] : skin === 6 && l < 5 ? blank : [off, off + u];
      quad(B[skin], [ax, y, ay, u0, 0, d], [bx, y, by, u1, 0, d], [bx, y + h, by, u1, v1, f], [ax, y + h, ay, u0, v1, f]);
      if (blankWall && l > 7 && h > 20) { const k = tint.map((q, n) => q * BANDS[spot % BANDS.length][n]), t = [0.34, 0.66].map(q => [ax + (bx - ax) * q + (by - ay) / l * 0.05, ay + (by - ay) * q - (bx - ax) / l * 0.05]); quad(B[skin], [t[0][0], y, t[0][1], blank[0], 0, k], [t[1][0], y, t[1][1], blank[1], 0, k], [t[1][0], y + h, t[1][1], blank[1], v1, k], [t[0][0], y + h, t[0][1], blank[0], v1, k]); }
      // 길가 쪽 벽에 붙는 것: 가게와 간판, 실외기, 아파트 동 번호. 모두 어림
      const tx = (bx - ax) / l, ty = (by - ay) / l, ox = ty, oy = -tx, mx = (ax + bx) / 2, my = (ay + by) / 2;
      const on = (b, t0, t1, out, y0, y1, [u, w, u2, w2], c) => quad(b, ...[[t0, y0, u, w], [t1, y0, u2, w], [t1, y1, u2, w2], [t0, y1, u, w2]].map(([t, e, p, q]) => [ax + tx * t + ox * out, y + e, ay + ty * t + oy * out, p, q, c]));
      const cellOf = () => { const n = Math.floor(r() * 60), u = n % 4 / 4, w = 1 - (n >> 2) / 16; return [u + 0.002, w - 0.0615, u + 0.248, w - 0.001]; };
      if (kind === 0) { if (l > 8 && l < 15 && h > 20 && around(mx, my)) { const n = String(101 + dong++ % 24); for (let k = 0; k < 3; k++) on(plates, l / 2 - 3.3 + k * 2.2, l / 2 - 1.1 + k * 2.2, 0.06, h - 7.5, h - 3.8, [n[k] * 100 / 1024 + 0.004, 0.002, (+n[k] + 1) * 100 / 1024 - 0.004, 0.06], [1, 1, 1]); } return; }
      if (l < 4 || !around(mx, my)) return;
      const [far, q] = closest(mx, my); if (far > 72) return; const [px, py] = track(q); if (((px - mx) * ox + (py - my) * oy) / (far || 1) < 0.25) return;
      const n = Math.max(1, Math.round(l / 4.6)), unit = l / n, fh = th / FLOOR[skin], busy = kind === 1 ? 0.45 : kind === 2 ? 0.95 : 0.6; if (r() > (kind === 1 ? 0.8 : 0.93)) return;
      for (let k = 0; k < n; k++) {
        const t = k * unit, v = 0.8 + r() * 0.3, c = [v, v, v], s3 = Math.floor(r() * 3) / 3; on(shops, t + 0.05, t + unit - 0.05, 0.1, 0, 3.1, [s3, 0, s3 + 1 / 3, 1], c);
        if (r() < busy) on(plates, t + 0.12, t + unit - 0.12, 0.24, 3.12, 4.05, cellOf(), [1, 1, 1]); else on(shops, t + 0.05, t + unit - 0.05, 0.12, 3.1, 4.05, [0.02, 0.97, 0.03, 0.98], [0.75, 0.75, 0.75]);
        if (kind !== 1 && h > 7) for (let e = 2; e * fh < Math.min(h, 17) - 1; e++) { const p = r(); if (p < (kind === 2 ? 0.34 : 0.1)) on(plates, t + 0.3, t + unit - 0.3, 0.14, e * fh - 0.35, e * fh + 0.42, cellOf(), [0.95, 0.95, 0.95]); else if (p > 0.72) gear.push([ax + tx * (t + unit * 0.3) + ox * 0.28, y + e * fh + 0.3, -(ay + ty * (t + unit * 0.3) + oy * 0.28), Math.atan2(ty, tx), 0.85, 0.62, 0.36, 0xd8dad6]); }
        if (kind !== 1 && h > 7 && r() < 0.4) for (let e = 0, m = 1 + Math.floor(r() * 3); e < m; e++) {  // 옆으로 튀어나온 간판. 양쪽에서 바로 읽힌다
          const cx = ax + tx * t, cy = ay + ty * t, [u, w, u2, w2] = cellOf(), y0 = y + 4.4 + e * 0.62; for (const f of [-1, 1]) { const [p, q] = f * side < 0 ? [u, u2] : [u2, u]; quad(plates, ...[[0.15, 0, p, w], [1.75, 0, q, w], [1.75, 0.55, q, w2], [0.15, 0.55, p, w2]].map(([o, e, a, b]) => [cx + ox * o + tx * f * 0.05, y0 + e, cy + oy * o + ty * f * 0.05, a, b, [1, 1, 1]])); }
        }
      }
    });
    const green = kind === 3 || kind === 2 && r() < 0.5, rc = green ? [t, t, t] : [0.95 * t, 0.62 * t, 0.68 * t]; slab(ROOF, P, y + h, rc, 8);
    if (kind < 4) P.forEach(([ax, ay], i) => {  // 옥상 가장자리 난간벽
      const [bx, by] = P[(i + 1) % P.length], l = Math.hypot(bx - ax, by - ay); if (l < 0.3) return; const e = kind === 0 ? 1.3 : 0.9, k = [0.85, 0.85, 0.84], nx = (by - ay) / l * 0.12, ny = -(bx - ax) / l * 0.12;
      quad(ROOF, [ax + nx, y + h - 0.35, ay + ny, 0, 0, k], [bx + nx, y + h - 0.35, by + ny, l / 8, 0, k], [bx + nx, y + h + e, by + ny, l / 8, 0.15, k], [ax + nx, y + h + e, ay + ny, 0, 0.15, k]);
    });
    // 옥탑: 계단실이나 물탱크실
    const cx = P.reduce((q, p) => q + p[0], 0) / P.length, cy = P.reduce((q, p) => q + p[1], 0) / P.length, z = kind === 0 ? 3 : 1.7, hh = kind < 2 ? 4 : 2.6, sq = [[cx - z, cy - z], [cx + z, cy - z], [cx + z, cy + z], [cx - z, cy + z]];
    sq.forEach(([ax, ay], i) => { const [bx, by] = sq[(i + 1) % 4], s = 0.8; quad(ROOF, ...[[ax, y + h, ay], [bx, y + h, by], [bx, y + h + hh, by], [ax, y + h + hh, ay]].map((q, k) => [...q, (k === 1 || k === 2) * z / 4, (k > 1) * hh / 8, [1.4 * s, 0.95 * s, 1.0 * s]])); }); slab(ROOF, sq, y + h + hh, rc, 8);
    if (kind > 1 && h > 5 && around(cx, cy) && gap(cx, cy) < 100) {  // 옥상 물탱크·실외기·안테나
      const top = y + h, a = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]), at = (u, v) => [cx + Math.cos(a) * u - Math.sin(a) * v, -(cy + Math.sin(a) * u + Math.cos(a) * v)], t = r();
      if (t < 0.6) { const [x, q] = at(0, 0), k = 1.5 + r() * 0.7; tube.push([x, top + hh + k * 0.5, q, 0, k * 1.15, k, k * 1.15, t < 0.3 ? 0x3f7fc0 : t < 0.45 ? 0xdcb63c : 0xb9c0c4]); }
      for (let k = 0; k < 2; k++) if (r() < 0.6) { const [x, q] = at(2.7 + k * 1.1, -1.2); gear.push([x, top + 0.4, q, a, 0.85, 0.8, 0.4, 0xd8dad6]); }
      if (r() < 0.35) { const [x, q] = at(-1.5, 1.4); gear.push([x, top + hh + 1.2, q, a, 0.05, 2.6, 0.05, 0x6d7276], [x, top + hh + 2.3, q, a, 1.1, 0.05, 0.05, 0x6d7276]); }
    }
  }
  for (const B of bins.values()) { const n = town.children.length; B.forEach((b, k) => add(M.walls[k] ?? M.roof, 0, b)); for (const o of town.children.slice(n)) o.userData.spot = 2600; }
  if (line.bus) gates({ mat, tex, box }, { add, bag, quad, rise, gap });
  spread(lights, 2, 900, v => town.add(halos(v)));
  spread(lights, 2, 420, v => { const b = bag(); for (const [x, , z, d, , h] of v) { const q = d * 4.2; quad(b, [x - q, h + 0.3, -z - q, 0, 0], [x + q, h + 0.3, -z - q, 1, 0], [x + q, h + 0.3, -z + q, 1, 1], [x - q, h + 0.3, -z + q, 0, 1]); } add(M.pool, 1, b); });
  add(M.store, 0, shops); add(M.plate, 0, plates); spread(gear, 2, 450, v => swarm(town, SBOX, v)); spread(tube, 2, 600, v => swarm(town, SCYL, v));
  spread(shed, 2, 700, v => swarm(town, SBOX, v));
  spread(bush, 1, 500, v => { const im = new THREE.InstancedMesh(TUFT, M.bush, v.length), o = new THREE.Object3D(), c = new THREE.Color(); v.forEach(([x, y, h], k) => { o.position.set(x, rise(x, y) - 0.1, -y); o.rotation.y = r() * 3; o.scale.set(h * 1.5, h, h * 1.5); o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, c.setHSL(0.16 + r() * 0.1, 0.3, 0.42 + r() * 0.3)); }); town.add(im); });
  const wires = new THREE.BufferGeometry(); wires.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3)); town.add(new THREE.LineSegments(wires, M.cable));
}

// 하늘과 먼 산: 카메라를 따라다닌다
const dome = new THREE.Group(), skyM = flatlay({ map: photo('sky'), fog: false }), hillM = flatlay({ fog: false, map: photo('forest'), vertexColors: true });
hillM.onBeforeCompile = q => {  // 꼭짓점 색: 밝기, 뿌연 정도, 바위
  q.uniforms.haze = { value: scene.background }; q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 haze;')
    .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(mix(diffuseColor.rgb * vColor.r, diffuse * vec3(0.62, 0.59, 0.54) * vColor.r, vColor.b), haze, vColor.g);');
};
const FAR = 990, AZ = 720, RINGS = [[14000, 40000], [6000, 14000], [0, 6000]].map(([from, to], n) => {  // 먼 산부터 겹쳐 그린다. 한 겹에 네 줄: 발밑, 허리, 어깨, 능선
  const q = new THREE.BufferGeometry(), uv = [], idx = [], c = 4 * (AZ + 1); for (let k = 0; k <= AZ; k++) for (let j = 0; j < 4; j++) { uv.push(k / AZ * 48, j * 0.28); if (k < AZ && j < 3) { const i = k * 4 + j; idx.push(i, i + 4, i + 5, i, i + 5, i + 1); } }
  q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c * 3), 3)); q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c * 3), 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(idx);
  const m = new THREE.Mesh(q, hillM); m.renderOrder = -19 + n; m.frustumCulled = false; dome.add(m); return { from, to, q, top: new Float32Array(AZ + 1), d: new Float32Array(AZ + 1), n: new Float32Array(AZ + 1), r: new Float32Array(AZ + 1) };
});
const bump = (i, x) => { const k = Math.floor(x), t = x - k, h = n => { const v = Math.sin((i * 37.7 + n) * 127.1) * 43758.5453; return v - Math.floor(v); }; return h(k) + (h(k + 1) - h(k)) * t * t * (3 - 2 * t); };
let ridgeAt = null;
function skyline(E, N) {  // 지도에 높이가 적힌 봉우리를 실제 방향과 높이로 세운다. 봉우리에서 내려오는 모양과 눈높이(바다에서 40 m)는 어림
  if (ridgeAt && Math.hypot(ridgeAt[0] - E, ridgeAt[1] - N) < 15) return; ridgeAt = [E, N]; for (const o of RINGS) o.top.fill(0);
  PEAKS.forEach(([x, y, e], i) => {
    const dx = x - E, dy = y - N, D = Math.hypot(dx, dy), h = e - 40, R = h * 2.3 + 160, o = RINGS.find(o => D >= o.from && D < o.to), grow = smooth(0.45 * R, 1.1 * R, D); if (!o || h < 25 || !grow) return;
    const a0 = Math.atan2(dx, dy), m = Math.ceil(Math.min(1.1, Math.atan(R / D)) / (2 * Math.PI) * AZ), k0 = Math.round(a0 / (2 * Math.PI) * AZ);
    for (let k = k0 - m; k <= k0 + m; k++) {
      const l = D * Math.tan(k / AZ * 2 * Math.PI - a0), t = Math.abs(l) / R; if (t >= 1) continue;
      const n = bump(i, l / 90), v = h * grow * (1 - t) ** 1.25 * (0.8 + 0.14 * n + 0.06 * bump(i + 9, l / 28)) / D, j = (k % AZ + AZ) % AZ; if (v > o.top[j]) { o.top[j] = v; o.d[j] = D; o.n[j] = bump(i + 5, l / 160); o.r[j] = smooth(330, 640, h * (1 - t)) * (0.35 + 0.65 * smooth(0.35, 0.6, n)); }
    }
  });
  for (const o of RINGS) {
    const p = o.q.attributes.position, c = o.q.attributes.color; for (const a of [o.top, o.d, o.n, o.r]) a[AZ] = a[0];
    for (let k = 0; k <= AZ; k++) { const a = k / AZ * 2 * Math.PI, x = Math.sin(a) * FAR, z = -Math.cos(a) * FAR, y = o.top[k] * FAR, fog = 0.1 + 0.86 * (1 - Math.exp(-o.d[k] / 9000)); [-9, 0.4 * y, 0.76 * y, y].forEach((v, j) => { p.setXYZ(k * 4 + j, x, v, z); c.setXYZ(k * 4 + j, (0.7 + 0.5 * o.n[k]) * (0.8 + 0.09 * j), fog + (j ? 0 : (1 - fog) * 0.5), o.r[k] * [0, 0, 0.6, 1][j]); }); }
    p.needsUpdate = c.needsUpdate = true;
  }
  for (const o of LANDS) { const dx = o.at[0] - E, dy = o.at[1] - N, D = Math.hypot(dx, dy), k = Math.min(1, 900 / D); o.g.visible = D > o.near && D < 16000; o.g.position.set(dx * k, (o.at[2] - 40) * k, -dy * k); o.g.scale.setScalar(k); o.fog = 1 - Math.exp(-D / 9000); }
}
// 멀리서 보이는 탑. 자리와 높이는 실제, 모양은 어림. [자리, 이보다 가까우면 숨기는 거리, [아래 반지름, 위 반지름, 아래 높이, 위 높이, 색, 각진 정도]]
const LANDS = [[TOWERS.namsan, 150, [[6, 5, 0, 135, 0xd9d6cc, 12], [15, 17, 112, 128, 0xc7ccd0, 16], [17, 11, 128, 138, 0x8f979d, 16], [3, 2, 138, 190, 0xd8d8d4, 6], [2, 0.8, 190, 236, 0xc5452f, 6]]], [TOWERS.lotte, 1300, [[42, 34, 0, 250, 0x8fa5b3, 8], [34, 16, 250, 510, 0x9db2bf, 8], [15, 6, 510, 555, 0xb4c3cc, 8]]], [TOWERS.sixty3, 1300, [[30, 24, 0, 249, 0xb08a4e, 4]]]].map(([at, near, parts]) => {
  const q = new THREE.Group(); q.userData.parts = parts.map(([a, b, y0, y1, color, n]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(b, a, y1 - y0, n), flatlay({ fog: false, side: THREE.FrontSide })); m.position.y = (y0 + y1) / 2; m.renderOrder = -16; m.userData.color = new THREE.Color(color); q.add(m); return m; }); dome.add(q); return { at, near, g: q, fog: 0 };
});
{
  skyM.map.wrapS = THREE.MirroredRepeatWrapping; skyM.map.wrapT = THREE.ClampToEdgeWrapping; skyM.map.repeat.set(4, 1);
  const s = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2), skyM), uv = s.geometry.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setY(k, Math.min(1, Math.asin(clamp(s.geometry.attributes.position.getY(k) / 1000, 0, 1)) / 0.95));
  s.renderOrder = -20; dome.add(s); scene.add(dome); sunSky(skyM);
}

// ── 역. 정차 위치 stop 에서 뒤로 열차 길이만큼. up: 바깥에 있는 역, low: 그중 땅 위 역, isl: 두 선로 사이에 승강장이 있는 섬식 역. 나머지는 상대식 ──
function station(stop, i, { up, low, isl }) {
  const a = stop - PL, b = stop + 10, name = st[i].name, r = rng(line.id * 1000 + i), mid0 = -2.1 - GAP / 2; raw = !!isl;
  // [선로 쪽 끝, 벽(섬식은 승강장 가운데), 스크린도어 자리, 안쪽 방향]
  for (const [e, w, d, f] of isl ? [[-1.65, mid0, -1.78, -1], [-2.55 - GAP, mid0, -2.42 - GAP, 1]] : [[1.65, 7.8, 1.78, 1], [-5.85, -12, -5.98, -1]]) {
    ribbon(a, b, M.plat, [[[e, 1.1], [w, 1.1]]]);
    ribbon(a, b, M.edge, [[[e, 0], [e, 1.02]]]); ribbon(a, b, M.nose, [[[e, 1.02], [e, 1.1]], [[e, 1.104], [e + f * 0.1, 1.104]]]);
    ribbon(a, b, M.dots, [[[e + f * 0.75, 1.106], [e + f * 1.05, 1.106]]]);
    if (low) {  // 땅 위 역: 유리 울타리 너머로 바깥이 보이고 승강장에만 지붕이 있다
      const o = isl ? w : w + f; if (!isl) { ribbon(a, b, M.fence, [[[w, 1.1], [w, 3.1]]]); ribbon(a, b, M.edge, [[[w, 1.1], [w, -0.8]]]); }
      ribbon(a, b, M.edge, [[[e + f * 0.3, 4.2], [e + f * 0.3, 4.6]]]); ribbon(a, b, M.shed, [[[e + f * 0.3, 4.35], [o, 4.2]]]); ribbon(a, b, M.pole, [[[e + f * 0.3, 4.6], [o, 4.4]]]);
    } else { if (!isl) ribbon(a, b, M.tile, [[[w, 1.1], [w, 3.6]]]); ribbon(a, b, M.platCeil, [[[e, 3.6], [w, 3.6]]]); }
    ribbon(a, b, M.beam, [[[e, 3.6], [e, low ? 3.85 : up ? 4.3 : 5.2]]]);
    ribbon(a, b, M.psd, [[[d, 1.1], [d, 3.6]]]);
    const mid = (e + f * 0.4 + w) / 2, len = Math.abs(w - e) + 0.3;
    const eh = low ? 1.1 : up ? 3.6 : 5.2; boxes(M.endw, [[a, mid, eh / 2, len, eh, 0.25], [b, mid, eh / 2, len, eh, 0.25]]);
    if (up && !low) { ribbon(a, b, M.clad, [[[w + f * 0.15, -2], [w + f * 0.15, 7.4]]]); }
    // 기둥, 의자, 자판기, 광고판, 사람
    const col = [], band = [], seat = [], legs = [], ad = [], man = [], shade = [];
    if (!isl || f < 0) for (let s = a + 7.5; s < b; s += 10) { const l = isl ? w : e + f * 3.6; col.push(low ? [s, l, 2.7, 0.3, 3.2, 0.3] : [s, l, 2.35, 0.55, 2.5, 0.55]); band.push([s, l, 2.9, low ? 0.32 : 0.57, 0.16, low ? 0.32 : 0.57]); }
    for (let s = a + 12; s < b; s += 20) { const l = w - f * 0.55; seat.push([s, l, 1.55, 0.45, 0.06, 2.4], [s, l + f * 0.25, 1.85, 0.06, 0.4, 2.4]); legs.push([s - 0.9, l, 1.32, 0.4, 0.44, 0.06], [s + 0.9, l, 1.32, 0.4, 0.44, 0.06]); }
    if (!isl) for (let s = a + 4; s < b; s += 10) { const k = Math.floor(r() * 4); ad.push([s, w - f * 0.06, 1.75, 1.5, 1.5, f > 0 ? k / 4 : k / 4, (k + 1) / 4]); }
    for (let k = 0, n = 16 + r() * 22; k < n; k++) { const s = a + 6 + r() * (b - a - 14), l = e + f * (r() < 0.65 ? 0.9 + r() * 1.1 : 2.2 + r() * 2.6), h = 1.6 + r() * 0.2, c = Math.floor(r() * 8), w2 = h / 2 * 1.02; man.push([s, l, 1.1, w2, h, c / 8, (c + 1) / 8]); shade.push([s, l, 1.112, 0.8, 0.8, 0, 1]); }
    boxes(M.col, col); boxes(M.colBand, band); boxes(M.seat, seat); boxes(M.edge, legs); if (ad.length) cards(M.poster, ad, f * Math.PI / 2); cards(M.manShadow, shade, null); cards(M.man, man, 0);
  }
  if (low) {  // 선로 위에 걸친 역 건물. 모양은 어림
    const m = stop - PL * 0.55, n = m + 26, c = isl ? mid0 : -2.1, u = c - 12.4, v = c + 12.4;
    ribbon(m, n, M.clad, [[[u, 7.7], [u, 13.7]], [[v, 7.7], [v, 13.7]]]); ribbon(m, n, M.slab, [[[u, 7.7], [v, 7.7]], [[u, 13.7], [v, 13.7]]]);
    const hall = sign(24.8, 6, (g, w, h) => {
      box(g, '#c4c8c8', 0, 0, w, h); shade(g, 0, 0.46 * h, w, 0.36 * h, true, [0, '#5b7686'], [1, '#a9c3cf']); for (let x = 0; x <= w; x += w / 16) box(g, '#e5e8e8', x - 2, 0.46 * h, 4, 0.36 * h); box(g, '#868c8f', 0, 0.94 * h, w, 0.06 * h);
      box(g, C, 0.34 * w, 0.08 * h, 0.32 * w, 0.32 * h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${0.23 * h}px "Malgun Gothic", sans-serif`; g.fillText(stName(name), w / 2, 0.25 * h, 0.3 * w);
    });
    cards(hall, [[m, c, 7.7, 24.8, 6, 0, 1], [n, c, 7.7, 24.8, 6, 0, 1]], 0); boxes(M.conc, [m + 2, n - 2].flatMap(s => [[s, c + 10.7, 3.4, 0.8, 8.6, 0.8], [s, c - 10.7, 3.4, 0.8, 8.6, 0.8]]));
  } else if (up) {  // 고가역 지붕과 앞뒤 이마
    ribbon(a, b, M.shed, [[[-12.2, 7.4], [8, 7.4]]]); ribbon(a, b, M.pole, [[[-12.8, 7.55], [8.6, 7.55]]]);
    boxes(M.endw, [[a, -2.1, 7, 21.4, 1.3, 0.3], [b, -2.1, 7, 21.4, 1.3, 0.3]]);
    const post = []; for (let s = a + 2.5; s < b; s += 10) post.push([s, 2.3, 5.5, 0.22, 3.9, 0.22], [s, -6.5, 5.5, 0.22, 3.9, 0.22]); boxes(M.pole, post);
  }
  ribbon(stop, stop + 0.3, M.yellow, [[[-1.3, 0.03], [1.3, 0.03]]]);  // 정차 위치 선
  M.colBand.color.set(C);

  const font = (g, w, px) => { g.font = `${w} ${px}px "Malgun Gothic", sans-serif`; g.textBaseline = 'middle'; };
  const prev = line.loop ? st[(i + N - 1) % N] : st[i - 1], then = line.loop ? st[nx(i)] : st[i + 1];
  const plate = flip => sign(4.4, 1.1, (g, w, h) => {  // 역명판: 이전 역 · 이 역 · 다음 역
    box(g, '#fff', 0, 0, w, h); box(g, C, 0, 0.66 * h, w, 0.2 * h); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(w * 0.27, 0.06 * h, w * 0.46, 0.88 * h, 0.44 * h); g.fill(); g.lineWidth = 7; g.strokeStyle = C; g.stroke();
    g.textAlign = 'center'; g.fillStyle = '#14171a'; font(g, 800, h * 0.42); g.fillText(name, w / 2, h * 0.51, w * 0.38);
    font(g, 600, h * 0.2); g.fillStyle = '#33383d'; const [l, q] = flip ? [prev, then] : [then, prev]; if (l) g.fillText(l.name, w * 0.135, h * 0.36, w * 0.24); if (q) g.fillText(q.name, w * 0.865, h * 0.36, w * 0.24);
  });
  const hang = sign(3.6, 0.6, (g, w, h) => {  // 매달린 안내판
    box(g, '#1d2023', 0, 0, w, h); box(g, '#f5c400', 0, 0, w * 0.3, h); font(g, 800, h * 0.5); g.textAlign = 'center'; g.fillStyle = '#111'; g.fillText('나가는 곳', w * 0.15, h * 0.52, w * 0.27);
    g.fillStyle = C; g.beginPath(); g.arc(w * 0.38, h / 2, h * 0.32, 0, 7); g.fill(); g.fillStyle = '#fff'; if (line.mark) font(g, 800, h * 0.27); g.fillText(line.mark ?? line.id, w * 0.38, h * 0.53); font(g, 800, h * 0.5); g.textAlign = 'left'; g.fillText(then ? `${then.name} 방면` : name, w * 0.45, h * 0.52, w * 0.5);
  });
  // 역명판 자리: 상대식은 승강장 벽, 섬식은 지하면 건너편 벽이고 땅 위면 승강장 가운데 기둥
  const [nl, fl] = !isl ? [7.74, -11.94] : low ? [mid0 - 0.25, mid0 + 0.25] : [2.62, -6.82 - GAP];
  if (isl && !low) ribbon(a, b, M.tile, [[[2.68, 1.1], [2.68, 3.6]], [[-6.88 - GAP, 1.1], [-6.88 - GAP, 3.6]]]);
  const near = [], far = [], over = []; for (let s = a + 18; s < b; s += 40) { near.push([s, nl, 2.32, 4.2, 1.05, 0, 1]); far.push([s, fl, 2.32, 4.2, 1.05, 0, 1]); } for (let s = a + 30; s < b; s += 50) over.push([s, isl ? -4 : 4.6, 2.98, 3, 0.5, 0, 1]);
  cards(plate(side < 0), near, Math.PI / 2); cards(plate(side > 0), far, -Math.PI / 2); cards(hang, over, 0);
  cards(sign(0.7, 0.7, (g, w) => { box(g, '#f5c400', 0, 0, w, w); g.fillStyle = '#111'; font(g, 800, w * 0.6); g.textAlign = 'center'; g.fillText(CARS, w / 2, w * 0.54); }), [[stop + 0.6, isl ? 2.2 : -1.7, 1.15, 0.7, 0.7, 0, 1]], 0);  // 량 수가 적힌 정지 표지
  raw = false;
}

// 터널 끝에서 멀리 보이는 바깥 빛
const glares = [];
function cover(i) {  // i 역에서 떠나는 구간의 바깥 풍경이 준비돼 있게 한다. 긴 노선은 10 km 쯤 앞까지 만들고 모자라면 다시 만든다
  if (geo.len < 60000) { if (!win) scenery(-Infinity, Infinity); return; }
  const from = geo.at[i] - 2500, to = geo.at[nx(i)] + 2500;
  if (!win || from < win[0] || to > win[1]) scenery(from, Math.max(to, from + 12500));
}
function weld() {  // 같은 재질로 그린 띠들을 한 덩어리로 이어 그리는 횟수를 줄인다
  const by = new Map(); for (const o of world.children) if (o.isMesh && !o.isInstancedMesh && o.geometry.index && o.geometry !== BOX && !o.userData.live && !o.position.lengthSq() && !o.rotation.y) { const k = `${o.material.uuid} ${o.renderOrder}`; by.has(k) ? by.get(k).push(o) : by.set(k, [o]); }
  for (const list of by.values()) if (list.length > 1) {
    const g = new THREE.BufferGeometry(), idx = []; let n = 0; for (const o of list) { for (const i of o.geometry.index.array) idx.push(i + n); n += o.geometry.attributes.position.count; }
    for (const [name, size] of [['position', 3], ['uv', 2], ...(list[0].material.userData.stand ? [['mid', 3]] : [])]) { const a = new Float32Array(n * size); let k = 0; for (const o of list) { const b = o.geometry.attributes[name].array; a.set(b, k); k += b.length; } g.setAttribute(name, new THREE.BufferAttribute(a, size)); }
    g.setIndex(idx); const m = new THREE.Mesh(g, list[0].material); m.renderOrder = list[0].renderOrder; for (const o of list) { world.remove(o); o.geometry.dispose(); } world.add(m);
  }
}
function build() {
  scene.remove(world);
  world.traverse(o => { if (o.geometry && o.geometry !== BOX) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material && signTex.includes(o.material.map)) o.material.dispose(); });
  signTex.forEach(t => t.dispose()); signTex = []; glares.length = 0;
  world = new THREE.Group(); scene.add(world);

  const seg = st[S.i], L = seg.dist, j = nx(S.i), s0 = -PRE, s1 = L + POST;
  buildPath(S.i, L);
  cover(S.i);
  town.position.set(-orig[0], 0, orig[1]); casts(town); sun.redo();
  S.ot = -25 * rng(S.i + 101)();  // 우리가 움직이고 0~25초 뒤에 마주 오는 열차가 떠난다
  const ends = OPEN.map(([a, b]) => { const k = toS(a); return [k, line.loop ? (toS(b) < k ? k + b - a : toS(b)) : toS(b)]; }).filter(([a, b]) => b > s0 && a < s1);  // 이 구간에서 본 지상 구간
  const open = ends.map(([a, b]) => [Math.max(a, s0), Math.min(b, s1)]), tun = open.reduce(minus, [[s0, s1]]);
  const halts = [[0, seg], [L, st[j]]], isles = halts.filter(([, x]) => x.isl).map(([q]) => q), sides = halts.filter(([, x]) => !x.isl).map(([q]) => [q - PL, q + 10]);
  gap = s => isles.reduce((v, q) => Math.max(v, GAP * smooth(q - PL - FAN, q - PL, s) * (1 - smooth(q + 10, q + 10 + FAN, s))), 0);
  const high = geo.high ? HIGH.map(([a, b]) => [Math.max(toS(a), s0), Math.min(toS(b), s1)]).filter(([a, b]) => b > a) : open, low = line.bus ? [] : high.reduce(minus, open);
  const lie = (s, lat) => { const p = pt(s, lat); return rise(p.x + orig[0], orig[1] - p.z); };  // 선로 옆 그 자리의 땅 높이
  dayAt = s => ends.reduce((v, [a, b]) => Math.max(v, smooth(a - 60, a, s) * (1 - smooth(b - 5, b + 50, s))), 0);
  lampAt = (s, lat) => {
    const d = (k, o) => Math.abs(((s - o) % k + k * 1.5) % k - k / 2), lamp = lat < -2.1 ? d(25, 0) : d(25, 12.5);
    let v = 0.02 + 0.26 * Math.exp(-((lamp / 5) ** 2));
    for (const q of [0, L]) v = Math.max(v, 0.62 * smooth(q - PL - 40, q - PL, s) * (1 - smooth(q + 10, q + 40, s)));
    for (const [a, b] of ends) v = Math.max(v, 0.9 * Math.min(1, tod.lvl) * smooth(a - 45, a, s) * (1 - smooth(b, b + 45, s)));
    return v;
  };
  const clear = rs => sides.reduce(minus, rs);  // 바깥쪽 승강장 자리는 비운다
  const bed = (a, b, m, fill) => {  // 두 선로의 바닥. 벌어지는 곳은 선로마다 따로 깔고 바깥에서는 사이를 자갈로 메운다
    if (!isles.length) return ribbon(a, b, m, [[[-6.9, 0], [2.7, 0]]]);
    raw = true; ribbon(a, b, m, [[[-2.5, 0], [2.7, 0], 0.458, 1], [s => [-6.9 - gap(s), 0], s => [-2.5 - gap(s), 0], 0, 0.458]]);
    if (fill) ribbon(a, b, M.side, [[s => [-2.5 - gap(s), 0], [-2.5, 0], 0, s => gap(s) / 2.9]]);
    raw = false;
  };
  town.visible = dome.visible = open.length > 0;
  const rails = (y0, y1, w) => [0, -4.2].flatMap(c => [-0.72, 0.72].flatMap(r => w ? [[[c + r - w, y0], [c + r - 0.036, y1]], [[c + r + w, y0], [c + r + 0.036, y1]]] : [[[c + r - 0.036, y1], [c + r + 0.036, y1]]]));

  for (const [a, b] of tun) {
    bed(a, b, M.floor);
    ribbon(a, b, M.ceil, [[[-6.9, 5.2], [-2.1, 5.2]], [[-2.1, 5.2], [2.7, 5.2]]]);
    ribbon(a, b, M.rail, rails(0, 0.17)); ribbon(a, b, M.web, rails(0.01, 0.165, 0.09));
    ribbon(a, b, M.wire, [0, -4.2].map(c => [[c - 0.05, 4.62], [c + 0.05, 4.62]]));
    const pil = [], lamp = [], hold = [], from = Math.ceil(a / 5) * 5;
    for (let s = from; s < b; s += 5) if (gap(s) < 0.4) pil.push([s, -2.1, 2.6, 0.45, 5.2, 0.7]);
    for (let s = Math.ceil(a / 25) * 25; s < b; s += 25) { lamp.push([s, -6.8, 4.3, 0.1, 0.1, 1.2]); if (s + 12.5 < b) lamp.push([s + 12.5, 2.6, 4.3, 0.1, 0.1, 1.2]); }
    for (let s = from; s < b; s += 10) for (const c of [0, -4.2]) hold.push([s, c, 4.93, 0.07, 0.55, 0.07], [s, c, 5.12, 0.9, 0.08, 0.12]);
    raw = true;  // 벌어지는 동안은 기둥 대신 선로마다 벽이 있다
    for (const q of isles) for (const [u, v] of [[q - PL - FAN * 0.87, q - PL], [q + 10, q + 10 + FAN * 0.87]]) ribbon(Math.max(u, a), Math.min(v, b), M.wall, [[[-2.1, 0], [-2.1, 5.2]], [s => [-2.1 - gap(s), 0], s => [-2.1 - gap(s), 5.2]]]);
    raw = false;
    boxes(M.pillar, pil); boxes(M.wire, hold);
    boxes(M.lamp, lamp.filter(([s]) => !(s > -PL && s < 10 || s > L - PL && s < L + 10)));
  }
  for (const [a, b] of clear(tun)) {  // 양쪽 벽과 벽 밑 배수로 턱
    ribbon(a, b, M.wall, [[[2.7, 0], [2.7, 5.2]], [[-6.9, 0], [-6.9, 5.2]]]);
    ribbon(a, b, M.cap, [[[2.2, 0.55], [2.7, 0.55]], [[2.2, 0], [2.2, 0.55]], [[-6.4, 0.55], [-6.9, 0.55]], [[-6.4, 0], [-6.4, 0.55]]]);
  }
  if (!line.bus) for (const [a, b] of open) {
    bed(a, b, M.deck, true);
    ribbon(a, b, M.railO, rails(0, 0.17)); ribbon(a, b, M.webO, rails(0.01, 0.165, 0.09));
    const sag = s => { const u = ((s % 50) + 50) % 50 / 50; return 5.75 + 3.2 * (u - 0.5) ** 2; };  // 조가선은 전주 사이에서 처진다
    ribbon(a, b, M.wireO, [0, -4.2].flatMap(c => [[[c - 0.015, 5.3], [c + 0.015, 5.3]], [s => [c - 0.02, sag(s)], s => [c + 0.02, sag(s)]]]));
    const pole = [], drop = [];
    for (let s = Math.ceil(a / 50) * 50; s < b; s += 50) { pole.push([s, -7.15, 3.5, 0.28, 7, 0.28], [s, 2.95, 3.5, 0.28, 7, 0.28], [s, -2.1, 6.95, 10.3 + gap(s), 0.14, 0.14], [s, -2.1, 6.45, 10.3 + gap(s), 0.1, 0.1]); for (let k = -7; k < 3; k += 1.25) pole.push([s, k, 6.7, 0.06, 0.5, 0.06]); for (const c of [0, -4.2]) pole.push([s, c, 5.95, 0.07, 0.95, 0.07]); }
    for (let s = Math.ceil(a / 10) * 10; s < b; s += 10) for (const c of [0, -4.2]) drop.push([s, c, (5.3 + sag(s)) / 2, 0.015, sag(s) - 5.3, 0.015]);
    boxes(M.pole, pole); boxes(M.wireO, drop);
  }
  const plat = s => sides.some(([u, v]) => s > u && s < v);
  for (const [a, b] of low) {  // 땅 위 선로: 자갈 어깨와 풀 난 둑
    const R = s => plat(s) ? 8.8 : 5.6, Q = s => plat(s) ? -13 : -9.8;
    const toe = (e, d) => s => { const l = e(s) + d * 2.2 * Math.max(0.6, -0.3 - lie(s, e(s) + d * 10)); return [l, lie(s, l) - 0.2]; };
    ribbon(a, b, M.side, [[[2.7, 0], s => [R(s), -0.3]], [[-6.9, 0], s => [Q(s), -0.3]]]); ribbon(a, b, M.bank, [[s => [R(s), -0.3], toe(R, 1)], [s => [Q(s), -0.3], toe(Q, -1)]]);
  }
  for (const [a, b] of clear(low)) {  // 뚜껑 덮인 전선 홈통, 기기함, 자갈 가장자리의 풀포기. 자리는 어림
    ribbon(a, b, M.trough, [[[4.3, 0.06], [4.75, 0.06]], [[4.3, -0.25], [4.3, 0.06]], [[4.75, -0.25], [4.75, 0.06]], [[-8.5, 0.06], [-8.95, 0.06]], [[-8.5, -0.25], [-8.5, 0.06]]]);
    const kit = [], tuft = [], r = rng(line.id * 53 + S.i); for (let s = Math.ceil(a / 170) * 170 + 60; s < b; s += 170) { const l = r() < 0.5 ? 4.95 : -9.1; if (!plat(s)) kit.push([s, l, 0.6, 0.45, 1.3, 0.8], [s, l, 1.28, 0.55, 0.07, 0.9]); }
    boxes(M.kit, kit); for (let s = a; s < b; s += 0.4 + r() * 1.1) { const f = r() < 0.5, l = f ? 3.3 + r() * 2.9 + r() * r() * 5 : -7.5 - r() * 2.9 - r() * r() * 5, h = 0.18 + r() * r() * 0.4, n = Math.floor(r() * 4); if (l > 5.6 || l < -9.8) tuft.push([s, l, Math.min(-0.25, lie(s, l) + 0.02), h * 1.7, h * 1.4, n / 4, (n + 1) / 4]); else if (r() < 0.4) tuft.push([s, l, -0.2, h, h * 0.8, n / 4, (n + 1) / 4]); }
    if (tuft.length) { cards(M.tuft, tuft, 0.5); cards(M.tuft, tuft, 0.5 + Math.PI / 2); }
  }
  for (const [a, b] of clear(low)) {  // 울타리
    const post = []; for (let s = Math.ceil(a / 2.5) * 2.5; s < b; s += 2.5) post.push([s, 5.3, 0.35, 0.06, 1.3, 0.06], [s, -9.5, 0.35, 0.06, 1.3, 0.06]); boxes(M.hand, post);
    ribbon(a, b, M.hand, [5.3, -9.5].flatMap(l => [0.1, 0.5, 0.95].map(y => [[l, y - 0.025], [l, y + 0.025]])));
  }
  for (const [a, b] of high) {
    const pier = []; for (let s = Math.ceil(a / 30) * 30; s < b; s += 30) pier.push([s, -2.1, -7.4, 2.4, 11, 2.2], [s, -2.1, -2.1, 9, 1, 2.4]); boxes(M.conc, pier);
    ribbon(a, b, M.slab, [[[-7.3, -0.2], [-7.3, -1.7]], [[3.1, -0.2], [3.1, -1.7]], [[-7.3, -1.7], [3.1, -1.7]]]);
  }
  for (const [a, b] of clear(high)) {
    ribbon(a, b, M.para, [[[2.7, 0], [2.7, 1.15]], [[-6.9, 0], [-6.9, 1.15]], [[3.1, -0.3], [3.1, 1.15]], [[-7.3, -0.3], [-7.3, 1.15]], [[2.7, 1.15], [3.1, 1.15]], [[-6.9, 1.15], [-7.3, 1.15]]]);
    ribbon(a, b, M.hand, [[[2.87, 1.62], [2.93, 1.62]], [[2.9, 1.59], [2.9, 1.65]], [[-7.07, 1.62], [-7.13, 1.62]], [[-7.1, 1.59], [-7.1, 1.65]]]);
    const post = []; for (let s = Math.ceil(a / 2.5) * 2.5; s < b; s += 2.5) post.push([s, 2.9, 1.38, 0.05, 0.48, 0.05], [s, -7.1, 1.38, 0.05, 0.48, 0.05]); boxes(M.hand, post);
  }
  for (const [a, b] of ends) for (const [m, d] of [[a, -1], [b, 1]]) if (m > s0 && m < s1) {  // 터널 입구: 문틀, 날개벽, 위를 덮은 둔덕. d 는 터널 안쪽 방향
    const deep = Math.min(180, ...ends.map(([a, b]) => d > 0 ? a - m : m - b).filter(x => x > 0)), far = clamp(m + d * deep, s0, s1), top = s => 6.5 - 0.7 * smooth(60, 180, Math.abs(s - m));  // 터널 천장(5.2 m)보다 늘 높게
    boxes(M.conc, [[m, -10.9, 2.6, 8, 8, 0.8], [m, 6.7, 2.6, 8, 8, 0.8], [m, -2.1, 5.9, 9.8, 1.4, 0.8], [m - d * 0.3, -2.1, 6.75, 26, 0.35, 1.5]]);
    if (geo.high) {  // 산 높이를 따라간다. 바깥쪽 비탈은 입구 60 m 앞에서 시작해 땅과 이어진다
      const h = l => s => [l, Math.max((s - m) * d >= 0 && Math.abs(l + 2.1) < 13 ? 6.5 : -1, lie(s, l) + 0.1)], near = clamp(m - d * 60, s0, s1);
      ribbon(Math.min(m, far), Math.max(m, far), M.bank, [[h(-14.5), h(-2.1)], [h(-2.1), h(10.3)]]);
      ribbon(Math.min(near, far), Math.max(near, far), M.bank, [[h(10.3), h(42)], [h(42), h(95)], [h(-14.5), h(-46)], [h(-46), h(-99)]]);
    } else ribbon(Math.min(m, far), Math.max(m, far), M.bank, [[s => [-14.5, top(s)], s => [10.3, top(s)]], [s => [10.3, top(s)], [42, -1]], [s => [-14.5, top(s)], [-46, -1]]]);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 5.2), bright({ color: 0xe9f2f8, transparent: true })), p = pt(m - d * 0.6, -2.1);
    g.position.set(p.x, 2.6, p.z); g.rotation.y = -p.h; world.add(g); glares.push([g, m, d]);
  }
  if (line.bus) { S.lims = []; S.sigs = []; S.heads = []; bus.build(); weld(); casts(world); return; }
  station(0, S.i, seg);
  station(L, j, st[j]); casts(world);
  S.zone = [L * 0.45, L * 0.45 + 250]; S.lims = []; S.sigs = []; S.heads = [];
  const speedSign = (s, v) => {  // 속도 제한 표지와 바닥 선. v 가 없으면 해제 표지
    ribbon(s, s + 0.4, M.yellow, [[[-1.3, 0.03], [1.3, 0.03]]]);
    cards(sign(0.95, 0.95, (g, w) => {
      box(g, v ? '#f5c400' : '#ffffff', 0, 0, w, w);
      g.fillStyle = '#111'; g.font = `800 ${w * (v ? 0.62 : 0.36)}px "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(v || '해제', w / 2, w * 0.54);
    }), [[s, 2.05, 2.25, 0.95, 0.95, 0, 1]], 0);
  };
  if (S.ev === 'slow') { S.lims.push([...S.zone, SLOW]); speedSign(S.zone[0], 45); speedSign(S.zone[1]); }
  if (!S.pro) return;
  const bends = curves(), free = s => s > 15 && s < L - PL - 10;  // 승강장 옆에는 표지를 세울 자리가 없다
  S.lims.push(...bends.map(([a, b, v]) => [a, b, v * KMH]));
  for (const [a, b, v] of bends) { if (free(a)) speedSign(a, v); if (free(b) && limAt(b + 1) === VMAX) speedSign(b); }
  for (let s = L - PL - 30; s > 60; s -= 250) S.sigs.push(s);
  boxes(M.pole, S.sigs.map(s => [s + 0.15, 2.2, 1.5, 0.08, 3, 0.08]));
  S.heads = S.sigs.map(s => { cards(HEAD[3], [[s, 2.2, 2.3, 2.4, 2.4, 0, 1]], 0); return world.children.at(-1); });
}

// ── 마주 오는 열차: 다음 역에서 떠나 우리 출발역에 선다. 출발 시각은 시각표가 아니라 구간마다 정해 둔 어림 ──
const CAR = 20, OLAT = -4.2, OV = 70 * KMH;
function oncoming() {  // 앞머리 위치(m, 우리 선로 기준)와 속도
  const L = st[S.i].dist, v = Math.min(OV, Math.sqrt(2 * L / (1 / ACC + 1 / BRK))), t1 = v / ACC, t3 = v / BRK, t2 = L / v - (t1 + t3) / 2;
  const t = clamp(S.ot, 0, t1 + t2 + t3), r = t1 + t2 + t3 - t;
  const x = t < t1 ? ACC * t * t / 2 : r < t3 ? L - BRK * r * r / 2 : v * (t - t1 / 2);
  return { s: L - CARS * CAR - x, v: Math.min(v, ACC * t, BRK * r) };
}
const sideTex = (lo, hi, glass, day) => tex(1024, 192, (g, w, h) => {  // 옆면 20 m: 스테인리스 골판, 문 4쌍, 창, 노선색 띠
  shade(g, 0, 0, w, h, true, [0, lo], [0.12, hi], [0.55, lo], [0.8, hi], [1, lo]); for (let y = 0.66 * h; y < 0.84 * h; y += 5) box(g, 'rgba(0,0,0,0.2)', 0, y, w, 1.5);
  box(g, '#101113', 0, 0.86 * h, w, 0.14 * h); box(g, '#2a2c2f', 0, 0, w, 0.05 * h); box(g, C, 0, 0.6 * h, w, 0.05 * h); box(g, C, 0, 0.09 * h, w, 0.025 * h);
  const pane = (x, y, a, b) => { box(g, '#17191b', x - 3, y - 3, a + 6, b + 6); shade(g, x, y, a, b, true, ...glass.map((c, k) => [k, c])); if (day) { g.fillStyle = 'rgba(255,255,255,0.14)'; g.beginPath(); g.moveTo(x + a * 0.2, y); g.lineTo(x + a * 0.5, y); g.lineTo(x + a * 0.3, y + b); g.lineTo(x, y + b); g.fill(); } };
  for (let k = 0; k < 4; k++) {
    const c = (k + 0.5) * w / 4; shade(g, c - 36, 0.13 * h, 72, 0.73 * h, false, [0, lo], [0.25, hi], [0.5, lo], [0.75, hi], [1, lo]); for (const x of [-37, -1, 35]) box(g, 'rgba(0,0,0,0.6)', c + x, 0.13 * h, 2, 0.73 * h);
    for (const u of [-28, 8]) pane(c + u, 0.21 * h, 20, 0.33 * h);
    if (k < 3) pane(c + 62, 0.2 * h, w / 4 - 124, 0.33 * h);
  }
});
const SIDE = [sideTex('#3b3f44', '#666b71', ['#fffaf0', '#ffe9b8'], false), sideTex('#9aa0a5', '#d3d7da', ['#4d5f6e', '#1f2a33'], true)];  // 터널(불 켜진 창), 바깥(어두운 유리)
const carSide = mat({ map: SIDE[0], sun: 'glass bulb' }), carRoof = mat({ color: 0x3c4046 }), carEnd = mat({ color: 0x0c0d0f });
const cars = new THREE.InstancedMesh(BOX, [carSide, carSide, carRoof, carEnd, carEnd, carEnd], 10);
const mask = to => tex(512, 600, (g, w, h) => {  // 앞면: 은색 몸통, 검은 유리, 행선지, 전조등
  shade(g, 0, 0, w, h, false, [0, '#6d7277'], [0.12, '#c9cdd0'], [0.5, '#e3e6e8'], [0.88, '#c9cdd0'], [1, '#6d7277']); shade(g, 0, 0.55 * h, w, 0.45 * h, true, [0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.45)']);
  g.fillStyle = '#0a0c0e'; g.beginPath(); g.roundRect(0.07 * w, 0.05 * h, 0.86 * w, 0.52 * h, 34); g.fill();
  shade(g, 0.12 * w, 0.17 * h, 0.76 * w, 0.35 * h, true, [0, '#34434e'], [0.5, '#1a2229'], [1, '#0d1114']); g.fillStyle = 'rgba(255,255,255,0.09)'; g.beginPath(); g.moveTo(0.2 * w, 0.17 * h); g.lineTo(0.42 * w, 0.17 * h); g.lineTo(0.27 * w, 0.52 * h); g.lineTo(0.12 * w, 0.52 * h); g.fill();
  box(g, '#050505', 0.27 * w, 0.075 * h, 0.46 * w, 0.075 * h); g.fillStyle = '#ffa53a'; g.font = `800 ${0.06 * h}px "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(line ? to() : '', w / 2, 0.115 * h, 0.42 * w);
  box(g, '#1b1d1f', 0.52 * w, 0.4 * h, 3, 0.12 * h); box(g, C, 0, 0.62 * h, w, 0.07 * h);
  for (const u of [0.1, 0.72]) { g.fillStyle = '#17191b'; g.beginPath(); g.roundRect(u * w, 0.73 * h, 0.18 * w, 0.07 * h, 14); g.fill(); g.fillStyle = '#fff6da'; g.beginPath(); g.arc((u + 0.05) * w, 0.765 * h, 14, 0, 7); g.arc((u + 0.13) * w, 0.765 * h, 14, 0, 7); g.fill(); }
  box(g, '#0c0d0e', 0, 0.88 * h, w, 0.12 * h); box(g, '#3b3f42', 0.42 * w, 0.84 * h, 0.16 * w, 0.1 * h);
});
const face = new THREE.Mesh(new THREE.PlaneGeometry(3, 3.5), mat({ sun: 'bulb', map: mask(() => line.loop ? '외선순환' : `${st[0].name}행`) }));
const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), mat({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: tex(256, 128, (g, w, h) => {
  for (const u of [0.22, 0.78]) {  // 전조등 둘
    const r = g.createRadialGradient(u * w, h / 2, 2, u * w, h / 2, h / 2);
    r.addColorStop(0, '#fffbe8'); r.addColorStop(0.16, '#fff3cf'); r.addColorStop(0.3, 'rgba(255,240,200,0.3)'); r.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }
}) }));
cars.frustumCulled = false;  // 칸이 매 프레임 움직여 처음 잰 경계가 안 맞는다
scene.add(cars, face, glow);
const carO = new THREE.Object3D(); carO.scale.set(3, 3.5, CAR - 0.4);
function onTrack(s) {  // 맞은편 선로의 자리와 방향. 선로가 벌어지는 곳에서는 우리 선로와 방향이 다르다
  const p = pt(s, OLAT), a = pt(s - 5, OLAT), b = pt(s + 5, OLAT); return { ...p, h: p.h + wrap(Math.atan2(b.x - a.x, a.z - b.z) - p.h) };
}
function drawOncoming() {
  const { s } = oncoming();
  for (let k = 0; k < CARS; k++) {
    const p = onTrack(s + (k + 0.5) * CAR); carO.position.set(p.x, 2, p.z); carO.rotation.y = -p.h; carO.updateMatrix(); cars.setMatrixAt(k, carO.matrix);
  }
  cars.instanceMatrix.needsUpdate = true;
  const day = dayAt(s) > 0.5; carSide.map = SIDE[+(day && tod.night < 0.5)]; face.material.color.setScalar(day ? 1 : 0.45);
  const p = onTrack(s + CAR / 2);  // 앞면은 첫 칸에 붙인다. 곡선에서 칸 몸통에 묻히지 않게
  for (const [m, d, y] of [[face, 9.86, 2], [glow, 9.96, 1.25]]) { m.position.set(p.x - Math.sin(p.h) * d, y, p.z + Math.cos(p.h) * d); m.rotation.y = -p.h; }
}

// 앞차 간격 임무의 앞차: 다음 역에 서 있다가 떠난다. 신호가 열릴 때 꼬리가 승강장을 막 벗어난다
const fore = new THREE.Group(), foreSide = mat({ map: SIDE[0], sun: 'glass bulb' }), foreCars = new THREE.InstancedMesh(BOX, [foreSide, foreSide, carRoof, carEnd, carEnd, carEnd], 10), rear = new THREE.Mesh(face.geometry, mat({ map: face.material.map }));
foreCars.frustumCulled = false; fore.add(foreCars, rear); scene.add(fore);
for (const [x, y, w, h, color] of [[-0.93, -0.93, 0.54, 0.25, 0xff2a1f], [0.93, -0.93, 0.54, 0.25, 0xff2a1f], [0, 1.36, 1.42, 0.3, 0x050505]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bright({ color })); m.position.set(x, y, 0.02); rear.add(m); }  // 후미등 둘. 행선지판은 반대 방향 글자라 가린다
function drawFore() {
  const L = st[S.i].dist, len = CARS * CAR, t = Math.max(0, S.t - S.clear + Math.sqrt(2 * len / ACC)), tail = L - len + ACC * t * t / 2;
  fore.visible = S.ev === 'lead' && tail < L + POST - CAR;
  if (!fore.visible) return;
  foreCars.count = Math.min(CARS, Math.floor((L + POST - tail) / CAR));
  for (let k = 0; k < foreCars.count; k++) { const p = pt(tail + (k + 0.5) * CAR); carO.position.set(p.x, 2, p.z); carO.rotation.y = -p.h; carO.updateMatrix(); foreCars.setMatrixAt(k, carO.matrix); }
  foreCars.instanceMatrix.needsUpdate = true;
  const day = dayAt(tail) > 0.5, p = pt(tail + CAR / 2); foreSide.map = SIDE[+(day && tod.night < 0.5)]; rear.material.color.setScalar(day ? 1 : 0.45);
  rear.position.set(p.x - Math.sin(p.h) * 9.86, 2, p.z + Math.cos(p.h) * 9.86); rear.rotation.y = -p.h;
}

// ── 비: 카메라 둘레 상자 안의 빗줄기. 12 m마다 같은 무늬라 끊김 없이 떨어진다 ──
const rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xdce8f2, transparent: true, fog: false, depthWrite: false }));
{
  const r = rng(7), pos = [];
  for (let k = 0; k < 500; k++) { const x = r() * 36 - 18, y = r() * 12, z = r() * 44 - 34; for (const c of [-12, 0, 12]) pos.push(x, y + c, z, x, y + c + 0.55, z); }
  rain.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}
rain.frustumCulled = false; rain.rotation.order = 'YXZ'; scene.add(rain);
const GRAY = new THREE.Color(0x8494a2), sky = new THREE.Color(), gray = new THREE.Color();

// ── 구간 임무: 성공하면 +20점 ──
const SLOW = 45 * KMH, GRIP = 0.75, POWER = 25, BONUS = 20;  // 임무 숫자는 게임용으로 정한 값
const EV = {
  slow: ['서행 구간', '노란 45 표지부터 해제 표지까지 45 km/h를 넘기지 마세요'],
  fast: ['지연 회복', '열차가 늦었습니다. 표시된 시간 안에 도착하세요'],
  rain: ['비 오는 날', '지상 선로가 미끄러워 제동이 덜 듭니다. 1 m 안에 세우세요'],
  coast: ['전기 아끼기', `가속은 모두 합쳐 ${POWER}초까지만 쓰세요`],
  lead: ['앞차 간격', '앞차가 다음 역에 서 있습니다. 빨간 신호 앞에서 기다리세요'],  // 기관사 모드에서만
};
const evOf = e => (line.bus ? bus.EV : EV)[e];
const evHow = e => evOf(e)[1] + (S.pro && !line.bus && e === 'slow' ? '. 표지 300 m 앞부터 경적도 울리세요' : '');
function quick(L) {  // P4로 달리고 B5로 세울 때 걸리는 시간. 지연 회복 목표를 정하는 데 쓴다
  const b = BRK * 5 / 7; let v = 0, s = 0, t = 0;
  while (s + v * v / 2 / b < L) { v = Math.min(VMAX - 3 * KMH, v + ACC * Math.min(1, VBASE / Math.max(v, 0.1)) * 0.1); s += v * 0.1; t += 0.1; }
  return t + v / b;
}
const target = seg => Math.round(quick(seg.dist) * 1.12 + 4);
function makePlan(i, n, seed = Math.random() * 1e9 | 0) {  // 구간마다 임무를 뽑는다. 첫 구간은 몸풀기라 없다. 씨앗이 같으면 임무도 같다
  let was; const r = rng(seed);
  return Array.from({ length: n }, (_, k) => {
    const g = st[i], can = (line.bus ? bus.events(i, g) : [g.dist >= 900 && 'slow', target(g) <= g.time - 5 && 'fast', st[nx(i)].up && 'rain', S.pro ? g.dist >= 900 && 'lead' : g.dist >= 1000 && 'coast']).filter(e => e && e !== was);
    i = nx(i);
    return was = k && can.length && r() < 0.75 ? can[Math.floor(r() * can.length)] : null;
  });
}

// ── 기관사 모드: 곡선 제한속도, 신호, 경고음, 출입문, 경적 ──
// shortcut: 곡선 제한은 지도 선로의 반지름으로 정한 어림(4√R, 2·4호선 공식 소요시간 합계와 가장 가까운 계수). 신호 자리와 앞차도 지어냈다. 노선별 제한속도표와 신호 자료를 구하면 바꾼다
const SIG = [['정지', 0, '#ff3b30'], ['주의', 45 * KMH, '#ffc400'], ['감속', 65 * KMH, '#c8e000'], ['진행', VMAX, '#2ee66b']];
const HEAD = SIG.map((_, a) => bright({ transparent: true, depthWrite: false, map: tex(256, 256, (g, w) => {  // 신호기. 위부터 초록, 노랑, 빨강
  g.fillStyle = '#0b0c0e'; g.beginPath(); g.roundRect(w * 0.37, w * 0.19, w * 0.26, w * 0.62, 14); g.fill();
  [[a >= 2, '46,230,107'], [a === 1 || a === 2, '255,196,0'], [a === 0, '255,59,48']].forEach(([on, c], k) => {
    const y = w * (0.31 + 0.19 * k); g.fillStyle = on ? `rgb(${c})` : '#22262a'; g.beginPath(); g.arc(w / 2, y, w * 0.075, 0, 7); g.fill();
    if (!on) return;
    const h = g.createRadialGradient(w / 2, y, w * 0.05, w / 2, y, w * 0.3); h.addColorStop(0, `rgba(${c},0.55)`); h.addColorStop(1, `rgba(${c},0)`); g.fillStyle = h; g.fillRect(0, 0, w, w);
  });
}) }));
function curves() {  // 곡선마다 [시작, 끝, km/h]. 꼬리가 다 빠져나가야 끝난다
  const out = [], W = 40;
  for (let k = W; k <= path.n - W; k++) {
    const v = Math.max(35, Math.floor(4 * Math.sqrt(2 * W / Math.abs(path.h[k + W] - path.h[k - W])) / 5) * 5), s = k - PRE, z = out.at(-1);
    if (v >= 75) continue;
    if (z && s - z[1] < 100) { z[1] = s; z[2] = Math.min(z[2], v); } else out.push([s, s, v]);
  }
  return out.filter(([a, b]) => b - a >= 20).map(([a, b, v]) => [a, b + CARS * CAR, v]);
}
const aspect = k => S.ev === 'lead' && S.t < S.clear ? Math.min(k, 3) : 3;  // 신호 k(0이 역 바로 앞)의 상태: 앞차에 가까울수록 낮다
const lims = () => [...S.lims, ...S.sigs.map((s, k) => [s, k ? S.sigs[k - 1] : Infinity, SIG[aspect(k)][1]])];
const limAt = (s, all = S.lims) => all.reduce((v, [a, b, x]) => s > a && s < b ? Math.min(v, x) : v, VMAX);
const ahead = (all, lim) => all.filter(([a, , x]) => a >= S.s && x < lim).sort((p, q) => p[0] - q[0])[0];  // 앞에서 처음 낮아지는 곳
function pace() {  // 제한속도를 지키며 P4로 달리고 B4로 줄일 때 1 m 자리마다 걸리는 시간
  const L = st[S.i].dist, v = Float32Array.from({ length: L + 1 }, (_, s) => limAt(s) - 3 * KMH), t = new Float32Array(L + 1);
  v[L] = 0; for (let s = L - 1; s >= 0; s--) v[s] = Math.min(v[s], Math.sqrt(v[s + 1] ** 2 + 2 * BRK * 4 / 7));
  for (let s = 1, u = 0; s <= L; s++) { const w = Math.min(v[s], Math.sqrt(u * u + 2 * ACC * Math.min(1, VBASE / Math.max(u, 0.1)))); t[s] = t[s - 1] + 2 / (u + w); u = w; }
  return t;
}
const broke = () => { S.viol++; S.broke++; };
function door(d) {
  if (S.phase !== 'open') return;
  if (d === doorSide(st[nx(S.i)])) return arrive(S.err);
  if (!S.wrong) { S.wrong = true; broke(); }
  beep(220, 196); flash('승강장은 반대쪽입니다');
}
function horn() {
  if (!S.pro || S.phase !== 'run') return;
  if (S.s > S.zone[0] - 300 && S.s < S.zone[0]) S.horned = true;
  if (snd && S.sound) hornSnd(snd, snd.c.currentTime);
}

// ── 주행 ──
const limit = () => limAt(S.s, lims());
const held = () => S.atc ? Math.min(S.notch, limit() ? -7 : -8) : S.notch;  // 실제로 걸리는 노치. 정지 신호를 넘으면 비상 제동
function step(dt) {
  if (line.bus) return bus.step(dt);
  if (S.moved) S.ot += dt;
  if (S.phase === 'doors' && (S.wait -= dt) <= 0) { next(); S.phase = 'run'; }  // 문이 다 닫혀야 움직일 수 있다
  if (S.phase !== 'run') return;
  const L = st[S.i].dist, lim = limit(), grip = S.ev === 'rain' && dayAt(S.s) > 0.5 ? GRIP : 1;
  const over = S.v > lim + KMH; S.over = over ? S.over + dt : 0;
  if (over && (!S.pro || !lim || S.over > 3 || S.v > lim + 10 * KMH)) {  // 제한 초과: 자동으로 상용 최대 제동. 기관사 모드는 3초 동안 스스로 줄일 틈을 준다
    if (S.pro && !S.atc) broke();
    S.atc = S.rough = true; if (S.ev === 'slow' ? S.s > S.zone[0] && S.s < S.zone[1] : !lim) S.fail = true;
  } else if (S.v < lim - 5 * KMH) S.atc = false;
  if (S.pro) {
    const b = Math.max(BRK * 4 / 7, -S.a);  // 지금 줄이는 만큼으로 앞의 제한에 못 맞추면 경고한다
    S.warn = over ? 2 : +lims().some(([a, , x]) => a >= S.s && S.v > Math.sqrt((x + KMH) ** 2 + 2 * b * (a - S.s)));
    if (S.warn && (S.bt -= dt) <= 0) { S.bt = over ? 0.4 : 1; beep(over ? 1319 : 1047); }
    if (S.ev === 'lead' && S.t < S.clear && S.t + dt >= S.clear) flash('신호가 진행으로 바뀌었습니다');
  }
  const n = held();
  if (n === -8 && S.v > 0) S.rough = true;
  const cmd = n > 0 ? ACC * n / 4 * Math.min(1, VBASE / Math.max(S.v, 0.1)) : n === -8 ? -EB : BRK * n / 7;
  if (n > 0) S.pow += dt;
  S.a += (cmd * grip - S.a) * Math.min(1, dt / LAG);
  const drag = S.v > 0 ? 0.012 + 0.00003 * S.v * S.v : 0;
  S.v = Math.max(0, S.v + (S.a - drag) * dt);
  if (S.v === 0 && cmd <= 0) S.a = 0;
  S.s += S.v * dt;
  if (S.v > 0) S.moved = true;
  if (S.moved) S.t += dt;
  if (!S.said && S.t > 6 && L - S.s < 1200) { S.said = true; say(notice(nx(S.i))); flash(`이번 역은 ${stName(st[nx(S.i)].name)}입니다. 내리실 문은 ${doorSide(st[nx(S.i)]) === 'right' ? '오른' : '왼'}쪽입니다.`, 6000); }

  if (S.s > L + 150) pass();
  else if (S.v === 0 && S.moved && n <= 0 && S.s - L >= -3) { if (S.pro && S.s - L <= 3) { S.phase = 'open'; S.err = S.s - L; } else arrive(S.s - L); }
}

const LIVES = 3, missed = () => S.log.filter(([, e]) => e === Infinity).length;
function pass() {  // 서지 않고 지나쳤다. 0점이고 세 번이면 운행이 끝난다
  S.stops++; S.log.push([st[nx(S.i)].name, Infinity]); S.combo = 0; beep(220, 196);
  const left = LIVES - missed(); if (left <= 0 || lastSeg()) return finish();
  next(); flash(`${line.bus ? '정류장' : '역'}을 그냥 지나쳤습니다. ${left}번 더 지나치면 게임오버입니다`, 6000);
}
function arrive(err) {
  walk();
  if (S.auto) {  // 타고 가기: 점수 없이 문을 열고 잠시 선다
    S.phase = 'dwell'; S.last = { err }; S.log.push([st[nx(S.i)].name, Math.abs(err)]); ride.rest = ride.REST; ride.draw(); flash(line.bus ? `${st[nx(S.i)].name} 정류장입니다` : `${stName(st[nx(S.i)].name)}입니다`, 6000);
    if (line.bus) bus.alight(true, 0); if (snd) arriveSnd(snd, snd.c.currentTime, true); if (!lastSeg()) setTimeout(cover, 60, nx(S.i)); return;
  }
  const late = S.t - S.ref, e = Math.abs(err);
  // 정차 60(±0.5 m 만점, 3 m에서 0) + 정시 30(±15초 만점) + 승차감 10
  const stop = line.bus ? bus.score(err) : err > 3 ? 0 : Math.round(60 * clamp(1 - (e - 0.5) / 2.5, 0, 1));
  // 기준 시간을 바꾼 임무에서는 일찍 와도 감점하지 않는다
  const time = Math.round(30 * clamp(1 - ((S.ref !== st[S.i].time ? late : Math.abs(late)) - 15) / 30, 0, 1));
  // 연속 정위치: 1 m 안에 세울 때마다 5점씩 늘어 최대 +25. 임무 성공 +20
  const good = line.bus ? bus.good(err) : e <= 1; S.combo = good ? S.combo + 1 : 0; S.good += good; S.best = Math.max(S.best, S.combo);
  const chain = good ? 5 * Math.min(S.combo - 1, 5) : 0;
  const ok = (line.bus || err <= 3) && { soft: !S.fail, slow: !S.fail && (!S.pro || line.bus || S.horned), fast: late <= 0, rain: good, coast: S.pow <= POWER, lead: !S.fail }[S.ev];
  if (S.ev) { S.tried++; S.won += +!!ok; }
  if (line.bus) bus.alight(good, late);
  const pts = Math.max(0, stop + time + (line.bus ? Math.round(S.mood / 10) : S.rough ? 0 : 10) + chain + (ok ? BONUS : 0) - 10 * S.viol);  // 규칙을 어길 때마다 -10
  if (!lastSeg()) setTimeout(cover, 60, nx(S.i));  // 결과를 보는 동안 다음 풍경을 만들어 출발이 끊기지 않게 한다
  S.total += pts; S.stops++; S.log.push([st[nx(S.i)].name, e]); S.phase = 'dwell'; S.last = { err, late, pts, ok, chain };
  if (snd) { arriveSnd(snd, snd.c.currentTime, line.bus || err <= 3); if (good) jingle(snd, snd.c.currentTime + 0.1); if (line.bus && S.on) chime(snd, snd.c.currentTime + 2, Array(Math.min(S.on, 6)).fill(1760), 0.3); }  // 손님이 탈 때마다 카드 찍는 소리
  $('cName').textContent = `${st[nx(S.i)].name} 도착`;
  $('cPts').textContent = pts;
  $('cGood').hidden = !good; $('cGood').textContent = S.combo > 1 ? `정위치 ${S.combo}연속 +${chain}` : '정위치';
  $('cEv').hidden = $('cEvN').hidden = !S.ev;
  if (S.ev) { $('cEvN').textContent = evOf(S.ev)[0]; $('cEv').textContent = ok ? `성공 +${BONUS}` : '실패'; $('cEv').className = ok ? 'win' : 'late'; }
  const up = !lastSeg() && S.plan[S.k + 1];
  $('cNext').hidden = !up; if (up) { $('cNextN').textContent = `다음 구간 임무: ${evOf(up)[0]}`; $('cNextD').textContent = evHow(up); }
  $('depart').textContent = lastSeg() ? '운행 결과 보기' : line.bus ? '문 닫고 출발' : '출입문 닫고 출발';
  $('cErr').textContent = line.bus ? `앞뒤 ${e.toFixed(1)} m · 연석 ${Math.max(0, bus.B.gap).toFixed(1)} m` : err > 3 ? `${e.toFixed(1)} m 지나쳐 문을 못 엽니다` : `${e.toFixed(2)} m ${err >= 0 ? '지나침' : '못 미침'}`;
  $('cTime').textContent = `${clock(S.t)} · 기준 ${clock(S.ref)}`;
  $('cRide').textContent = line.bus ? `${Math.round(S.mood)}%` : S.rough ? '급제동 있음' : '좋음'; if (line.bus) $('cFare').textContent = `${S.on}명 타고 ${S.off}명 내림`;
  $('cPro').textContent = S.viol ? `${S.viol}번 어김 -${10 * S.viol}` : '모두 지킴'; $('cPro').className = S.viol ? 'pro rule late' : 'pro rule';
  $('card').hidden = false; $('cHome').hidden = lastSeg(); if (!lastSeg()) keep(S.k + 1);
}

function next() {  // 다음 구간으로. 멈춘 자리의 오차는 그대로 가져간다
  if (line.bus) bus.shift(st[S.i].dist);
  S.s -= st[S.i].dist; S.i = nx(S.i); S.k++; keep(S.k);
  begin();
}
function begin() {
  S.t = S.pow = S.viol = S.over = S.bt = S.warn = S.clear = 0; S.moved = S.said = S.rough = S.atc = S.fail = S.wrong = S.horned = false; S.ev = S.plan[S.k];
  build();
  if (line.bus) { bus.begin(); if (S.sound) [...bus.notice(), '3217/doors'].forEach(clip); return; }
  S.ref = S.ev === 'fast' ? target(st[S.i]) : st[S.i].time + (S.ev === 'slow' || S.ev === 'coast' ? 15 : 0);  // 천천히 가는 임무는 시간을 더 준다
  if (S.pro) {  // 제한속도를 지키면 기준 시간에 못 닿는 구간은 닿을 만큼 늘린다
    const t = pace(); S.ref = Math.max(S.ref, Math.ceil(t.at(-1) * (S.ev === 'fast' ? 1.03 : 1)));
    if (S.ev === 'lead') { S.clear = t[Math.round(S.sigs[0])] + 25; S.ref = Math.max(S.ref, Math.ceil(S.clear + 50)); }
  }
  ride.draw(); if (S.auto) flash(''); else if (S.ev) flash(evHow(S.ev), 6000); else if (S.pro && !S.k) flash('제한속도와 신호를 보며 운전하세요. 출입문도 직접 엽니다', 6000);
  if (S.sound) [...notice(nx(S.i)), 'ko-close'].forEach(clip);  // 방송을 미리 받아 둔다
}
const lastSeg = () => S.k === S.plan.length - 1;
const store = {  // 저장이 막힌 브라우저에서도 게임은 돌아간다
  get: k => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 기록만 안 남는다 */ } },
  read: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  drop: k => { try { localStorage.removeItem(k); } catch { /* 저장이 막혀 있다 */ } },
};
// 끝내지 않고 나간 운행: 역에 설 때마다 여기까지의 기록을 남겨 로비에서 다음 역부터 이어 간다
const KEEP = ['run', 'seed', 'day', 'total', 'stops', 'combo', 'best', 'good', 'won', 'tried', 'broke', 'log', 'load', 'rode', 'mood'];
const keep = k => S.auto || store.set('subway.run', JSON.stringify({ id: line.id, from: +$('from').value, len: +$('len').value, pro: S.pro, k, n: S.plan.length, dare, S: Object.fromEntries(KEEP.map(x => [x, S[x]])) }));
function kept() {
  const r = store.read('subway.run'), l = r && LINES.find(l => l.id === r.id);
  if (!l || !l.st[r.from] || !(r.k > 0 && r.k < r.n) || !Array.isArray(r.S?.log)) return null;
  r.S.log = r.S.log.map(([n, e]) => [n, e ?? Infinity]);  // 통과한 역의 Infinity 는 null 로 저장된다
  return r;
}
// 다녀온 구간: 직접 몰았든 타고 갔든 역에 섰으면 센다. 처음에는 남아 있는 운행 카드에서 가져온다
const legs = l => l.st.length - !l.loop;
function walked(l) { const w = store.read(`subway.walk.${l.id}`); return new Set((Array.isArray(w) ? w : album().filter(c => c.id === l.id).flatMap(c => c.log.map(([, e], j) => e < Infinity ? (c.from + j) % l.st.length : -1))).filter(i => i >= 0 && i < legs(l))); }
function walk() { const w = walked(line), n = w.size; store.set(`subway.walk.${line.id}`, JSON.stringify([...w.add(S.i)])); if (w.size > n && w.size === legs(line)) toast(`${line.name} 모든 구간을 다녀왔습니다`); }
const course = () => `subway.best.${line.id}.${$('from').value}.${$('len').value}${S.pro ? '.pro' : ''}`;
function finish() {
  $('end').classList.toggle('ride', !!S.auto); $('eDrive').hidden = $('eRide').hidden = !S.auto; $('again').textContent = S.auto ? '다시 타기' : '다시 운행';
  if (S.auto) { S.phase = 'end'; $('eName').textContent = `${line.name} ${st[+$('from').value].name} → ${st[nx(S.i)].name}`; $('end').hidden = false; return ui(); }
  const avg = S.total / S.stops, old = store.get(course()), bg = snap(), over = missed() >= LIVES;  // 게임오버면 기록도 카드도 남기지 않는다
  if (kept()?.S.run === S.run) store.drop('subway.run');
  S.phase = 'end'; $('card').hidden = true; $('end').hidden = false;
  if (!over && S.total > old) store.set(course(), S.total);
  $('eOver').hidden = !over; $('ePair').hidden = over; $('eGrade').classList.toggle('over', over);
  $('eName').textContent = `${line.name} ${st[+$('from').value].name} → ${st[nx(S.i)].name}`;
  $('eGrade').textContent = over ? '게임오버' : avg >= 100 ? 'S' : avg >= 85 ? 'A' : avg >= 65 ? 'B' : 'C';
  $('eTotal').textContent = `${S.total}점`;
  $('eGood').textContent = `${S.good} / ${S.stops}`;
  $('eCombo').textContent = `${S.best}회`;
  $('eWon').textContent = S.tried ? `${S.won} / ${S.tried}` : '없음';
  $('ePro').textContent = `${S.broke}번`;
  if (line.bus) { $('eFare').textContent = `${S.rode}명`; $('eMood').textContent = `${Math.round(S.mood)}%`; }
  $('eBest').textContent = !over && S.total > old ? '새 기록' : `${old}점`;
  $('eDayN').hidden = $('eDay').hidden = over || !S.day; if (S.day && !over) { const r = saveToday(); $('eDay').textContent = `최고 ${r.best}점${runText(r.streak)}`; }
  const d = dared(), friend = !over && d?.score >= 0, gap = friend && S.total - d.score;
  $('eDareN').hidden = $('eDare').hidden = !friend;
  if (friend) { $('eDare').textContent = `${d.score}점${gap > 0 ? `보다 ${gap}점 높음` : gap < 0 ? `보다 ${-gap}점 낮음` : '과 같음'}`; $('eDare').className = gap > 0 ? 'num win' : gap < 0 ? 'num late' : 'num'; }
  $('bLink').textContent = '친구에게 도전'; if (!over) cardOf = saveCard(bg); ui();
}

// ── 결과 카드와 친구 도전 ──
// 도전 링크: #c=노선.출발역.구간.기관사 모드.임무 씨앗.점수. 서버가 없어 점수는 고쳐 쓸 수 있다
const [, ...code] = location.hash.match(/^#c=(\d{1,4})\.(\d{1,3})\.([05])\.([01])\.(\d{1,9})\.(\d{1,5})$/) ?? [], sent = code.map(Number);
let dare = code.length ? { k: LINES.findIndex(l => l.id === sent[0]), from: sent[1], len: sent[2], pro: sent[3] === 1, seed: sent[4], score: sent[5] } : null;
if (dare && !(dare.k >= 0 && dare.from < LINES[dare.k].st.length - !LINES[dare.k].loop)) dare = null;
const dared = () => dare && want === dare.k && +$('from').value === dare.from && +$('len').value === dare.len && S.pro === dare.pro ? dare : null;  // 지금 고른 코스가 도전받은 코스일 때만

// ── 오늘의 노선: 한국 날짜로 코스와 임무를 정해 서버 없이도 모두 같다. 점수 없는 도전으로 다룬다 ──
const today = () => Math.floor((Date.now() + 324e5) / 864e5), dayText = d => { const t = new Date(d * 864e5); return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일`; };
function daily(day = today()) {
  const h = day >> 1, k = day % 2 ? 5 + h % 5 : (h + 2) % 5, { st, loop } = LINES[k], r = rng(day);  // shortcut: 하루는 지하철 다섯 노선, 하루는 버스 다섯 노선에서 차례로 고른다. 노선이 늘면 5를 바꾼다. +2 는 노선을 늘린 날(12월 29일)의 코스가 바뀌지 않게 맞춘 것
  const from = st.map((_, i) => i).filter(i => (loop || i + 5 < st.length) && Array.from({ length: 5 }, (_, j) => st[(i + j) % st.length].dist).reduce((a, b) => a + b) <= 1e4);  // 너무 오래 걸리는 구간은 뺀다
  return { k, from: from[Math.floor(r() * from.length)], len: 5, pro: false, seed: Math.floor(r() * 1e9), day };
}
const isToday = () => { const d = dared(), t = daily(); return d && ['k', 'from', 'len', 'pro', 'seed'].every(x => d[x] === t[x]) ? t.day : 0; };  // 친구가 보낸 오늘의 노선도 여기에 든다
const record = () => ({ day: store.get('subway.today.day'), best: store.get('subway.today.best'), streak: store.get('subway.today.streak') });
function saveToday() {
  const r = record();
  if (S.day > r.day) Object.assign(r, { streak: S.day === r.day + 1 ? r.streak + 1 : 1, day: S.day, best: S.total }); else if (S.day === r.day) r.best = Math.max(r.best, S.total);
  for (const k in r) store.set(`subway.today.${k}`, r[k]);
  return r;
}
const runText = n => n > 1 ? ` · ${n}일 연속` : '';
const cm = e => e === Infinity ? '통과' : e < 1 ? `${Math.round(e * 100)} cm` : `${e.toFixed(1)} m`;
const home = location.origin + location.pathname, native = () => navigator.share && matchMedia('(pointer: coarse)').matches;
async function copy(b, t, url) { try { await navigator.clipboard.writeText(t); b.textContent = '링크를 복사했습니다'; } catch { prompt('이 주소를 복사해 보내세요', url); } }
function openShare() { $('shGo').hidden = !native(); $('shCopy').textContent = '주소 복사'; $('shCopy').className = native() ? '' : 'go'; $('share').hidden = false; ui(); }  // 보내기 창이 없는 PC와 메신저 안 화면은 복사가 큰 단추다
async function sendLink(b, R = cardOf) {
  const url = `${home}#c=${R.id}.${R.from}.${R.len}.${+R.pro}.${R.seed}.${R.total}`, text = R.day ? `오늘의 노선 ${dayText(R.day)} ${R.total}점 ${R.log.map(([, e]) => e <= 1 ? '🟩' : e <= 3 ? '🟨' : '🟥').join('')}` : `${R.bus ? '버스' : '지하철'} 운전에서 ${R.total}점을 받았습니다. 같은 구간에 도전해 보세요`;
  if (native()) return navigator.share({ title: document.title, text, url }).catch(() => {});  // 보내기 창을 닫은 것은 오류가 아니다
  return copy(b, R.day ? `${text}\n${url}` : url, url);
}
function snap() {  // 마지막 역에 서 있는 지금 화면. 카드 배경으로 쓴다
  const W = 1080, H = 1350, c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  look.x = look.y = 0; draw(); const v = renderer.domElement, k = Math.max(W / v.width, H / v.height); c.getContext('2d').drawImage(v, (W - v.width * k) / 2, (H - v.height * k) / 2, v.width * k, v.height * k);
  return c;
}
// 운행 카드 보관함: 서버 없이 이 기기에만 최근 것부터 남긴다. 배경 그림은 줄여서 카드마다 따로 둔다
const CARDS = 20; let cardOf;
const album = () => { const a = store.read('subway.cards'); return Array.isArray(a) ? a.map(c => ({ ...c, log: c.log.map(([n, e]) => [n, e ?? Infinity]) })) : []; };
function saveCard(bg) {
  const R = { t: Date.now(), id: line.id, name: line.name, color: C, bus: !!line.bus, pro: S.pro, from: +$('from').value, len: +$('len').value, way: [st[+$('from').value].name, st[nx(S.i)].name], grade: $('eGrade').textContent, seed: S.seed, total: S.total, good: S.good, stops: S.stops, day: S.day, streak: S.day ? record().streak : 0, rode: S.rode, mood: S.mood, log: S.log };
  const all = [R, ...album()]; for (const c of all.splice(CARDS)) store.drop(`subway.bg.${c.t}`);
  store.set('subway.cards', JSON.stringify(all));
  const s = Object.assign(document.createElement('canvas'), { width: 432, height: 540 }); s.getContext('2d').drawImage(bg, 0, 0, 432, 540); store.set(`subway.bg.${R.t}`, s.toDataURL('image/jpeg', 0.6));
  return Object.assign(R, { bg });
}
async function drawCard(R = cardOf) {  // 1080×1350 그림
  const W = 1080, H = 1350, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W; c.height = H;
  const F = (w, px) => { g.font = `${w} ${px}px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif`; };
  const put = (t, x, y, color = '#fff', align = 'left', max) => { g.fillStyle = color; g.textAlign = align; g.fillText(t, x, y, max); };
  let bg = R.bg; if (!bg) try { bg = new Image(); bg.src = localStorage.getItem(`subway.bg.${R.t}`) ?? ''; await bg.decode(); } catch { bg = null; }
  box(g, '#1b1f24', 0, 0, W, H); if (bg) g.drawImage(bg, 0, 0, W, H);
  shade(g, 0, 0, W, H, true, [0, 'rgba(8,10,12,0.5)'], [0.45, 'rgba(8,10,12,0.62)'], [1, 'rgba(8,10,12,0.92)']); box(g, R.color, 0, 0, W, 18);
  F(800, 38); if (R.streak > 1) put(`${R.streak}일 연속`, W - 80, 122, '#ffb020', 'right'); put(`${R.day ? `오늘의 노선 ${dayText(R.day)}  ` : ''}${R.name}${R.pro ? R.bus ? ' 기사 모드' : ' 기관사 모드' : ''}`, 80, 122, '#d6dbe0');
  F(800, 64); put(R.way.join(' → '), 80, 204, '#fff', 'left', W - 160);
  F(900, 330); put(R.grade, 70, 530, '#ffb020');
  F(800, 120); put(`${R.total}점`, W - 80, 440, '#fff', 'right'); F(700, 38); put(`정위치 ${R.good} / ${R.stops}`, W - 80, 508, '#aeb6bf', 'right'); if (R.bus) put(`모신 손님 ${R.rode}명 · 만족도 ${Math.round(R.mood)}%`, W - 80, 560, '#aeb6bf', 'right');
  const top = [...R.log].sort((a, b) => a[1] - b[1])[0], rows = R.log.length > 5 ? [...R.log].sort((a, b) => a[1] - b[1]).slice(0, 5) : R.log;
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.roundRect(80, 600, W - 160, 190, 28); g.fill();
  F(700, 36); put(`가장 정확히 세운 ${R.bus ? '정류장' : '역'}`, 120, 662, '#aeb6bf'); F(800, 76); put(top[0], 120, 750, '#fff', 'left', 520); put(cm(top[1]), W - 120, 750, '#3ddc84', 'right');
  rows.forEach(([n, e], j) => { const y = 862 + j * 70; F(700, 42); put(n, 120, y, '#e3e7eb', 'left', 560); put(cm(e), W - 120, y, e <= 1 ? '#3ddc84' : e <= 3 ? '#fff' : '#ff6b6b', 'right'); });
  box(g, 'rgba(255,255,255,0.15)', 80, 1210, W - 160, 2); F(800, 38); put(document.title, 80, 1272); F(600, 28); put(home.replace(/^https?:\/\/|\/$/g, ''), 80, 1314, '#aeb6bf');
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9));
}
let cardFile;
async function openCard(R) {
  const b = await drawCard(R); if (!b) return;
  cardOf = R; $('bDare').textContent = '친구에게 도전';
  cardFile = new File([b], R.bus ? 'bus-result.jpg' : 'subway-result.jpg', { type: 'image/jpeg' });
  URL.revokeObjectURL($('shot').src); $('shot').src = URL.createObjectURL(b); $('cardView').hidden = false; ui();
}
function openAlbum() {
  $('albumList').replaceChildren(...album().map(R => {
    const b = document.createElement('button'), add = (tag, t) => b.appendChild(Object.assign(document.createElement(tag), { textContent: t })), d = new Date(R.t);
    b.style.setProperty('--line', R.color); add('b', R.grade); add('span', `${R.name} ${R.way.join(' → ')}`); add('small', `${d.getMonth() + 1}월 ${d.getDate()}일${R.day ? ' 오늘의 노선' : ''}`); add('i', `${R.total}점`).className = 'num'; b.onclick = () => openCard(R);
    return b;
  }));
  $('album').hidden = false; ui();
}
function sendCard() {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [cardFile] })) return navigator.share({ files: [cardFile] }).catch(() => {});
  Object.assign(document.createElement('a'), { href: $('shot').src, download: cardFile.name }).click();
}
function depart() {
  if (lastSeg()) return finish();
  $('card').hidden = true;
  if (line.bus && !S.auto && S.phase === 'dwell' && bus.runner()) return;  // 뛰어오는 손님을 태우거나 두고 가면 다시 온다
  if (S.last.err > 3 && !line.bus) { next(); S.phase = 'run'; return; }  // 문을 못 열었으면 닫을 문도 없다
  S.phase = 'doors'; S.wait = DOOR_WAIT;
  if (snd) departSnd(snd, snd.c.currentTime);
}
function unlock() {  // 누른 순간에 만들어야 소리가 풀린다. 녹음 풀기는 그 뒤에
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!S.sound || !AC || ctx) return;
  ctx = new AC();
  sndFiles.then(abs => Promise.all(abs.map(ab => ctx.decodeAudioData(ab.slice(0))))).then(bufs => { snd = makeSound(ctx, Object.fromEntries(SND.map((n, k) => [n, bufs[k]]))); }).catch(e => console.warn('주행음을 못 불러왔습니다', e));
}
async function resume() {  // 나갔던 운행을 다음 역부터 잇는다
  const r = kept(); if (!r) return best();
  unlock(); const k = LINES.findIndex(l => l.id === r.id); dare = r.dare; S.pro = r.pro; await pick(k);
  if (want !== k || !GEO[r.id]) return;
  $('from').value = r.from; $('len').value = r.len; start(r);
}
const modePro = () => !!$('mode').querySelector('[aria-pressed=true]').dataset.pro;  // 로비에서 고른 모드
function start(r, auto = false) {
  S.pro = !auto && modePro(); document.body.classList.toggle('pro', S.pro);  // 타고 가기는 늘 쉬운 운전 방식으로 달린다. 기사 모드 버스는 사람이 핸들을 잡아야 해서다
  if ($('start').disabled) return;
  if (!GEO[LINES[want].id]) return pick(want);  // 지도 받기에 실패한 뒤 다시 누른 것
  const i = +$('from').value, rest = line.loop ? N : N - 1 - i;
  store.set('subway.last', JSON.stringify({ id: line.id, from: i, len: +$('len').value }));
  Object.assign(S, { i, paused: false, run: Date.now(), s: 0, v: 0, a: 0, notch: -4, total: 0, stops: 0, k: 0, combo: 0, best: 0, good: 0, won: 0, tried: 0, broke: 0, log: [], phase: 'run', auto }); document.body.classList.toggle('auto', auto); setView(auto ? 'seat' : 'cab'); setRate(1);
  if (line.bus) bus.reset();
  S.day = auto ? 0 : isToday(); S.seed = dared()?.seed ?? (Math.random() * 1e9 | 0); if (r) Object.assign(S, r.S, { k: r.k, i: (i + r.k) % N });
  S.plan = makePlan(i, Math.min(+$('len').value || rest, rest), S.seed); if (auto) S.plan.fill(null);  // 타고 가기에는 임무가 없다
  begin(); for (const id of ['menu', 'end', 'card', 'pause']) $(id).hidden = true;
  unlock(); ui();
}

// ── 멈춤, 로비, 뒤로가기 ──
const rolling = () => ['run', 'open', 'doors', 'late'].includes(S.phase) || (S.auto && S.phase === 'dwell');
function pause(on = true) {
  if (on && !rolling()) return;
  S.paused = on; for (const k in bus.hold) bus.hold[k] = false;
  const r = on && kept(); if (on) { $('pName').textContent = `${line.name} ${S.k + 1}/${S.plan.length}`; $('pKeep').textContent = S.auto ? '로비로 나가면 여기서 내립니다' : r?.S.run === S.run ? `로비로 나가도 ${st[S.i].name}부터 이어서 운행할 수 있습니다` : `첫 ${line.bus ? '정류장' : '역'}에 서기 전에 나가면 이 운행은 남지 않습니다`; }
  $('pause').hidden = !on; if (on) $('pGo').focus(); ui();  // 엔터로 바로 이어 간다
}
function lobby() {
  if (S.auto) { S.auto = false; document.body.classList.remove('auto'); setMode(modePro()); }
  say([]); for (const id of ['end', 'card', 'pause', 'cardView']) $(id).hidden = true; $('menu').hidden = false; Object.assign(S, { phase: 'menu', paused: false, v: 0, a: 0 }); best(); ui();
}
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 2500); }
// 뒤로가기 한 번에 화면 한 겹씩만 물러난다. 방문 기록을 지금 화면 깊이만큼 쌓아 두고, 다 쓰면 그다음 뒤로가기에 닫힌다
const LAYERS = ['cardView', 'setup', 'album', 'picker', 'share'], top = () => LAYERS.find(id => !$(id).hidden);
let depth = history.state?.d ?? 0, skip = false, lock;
function trail() {
  if (skip) return;
  const want = (S.phase === 'menu' ? 1 : S.phase === 'end' || S.paused ? 2 : 3) + LAYERS.filter(id => !$(id).hidden).length;
  if (depth > want) { skip = true; history.go(want - depth); }
  while (depth < want) history.pushState({ d: ++depth }, '');
}
function back() {
  if (top()) $(top()).hidden = true;
  else if (S.paused || S.phase === 'end') return lobby();
  else if (rolling()) return pause();
  else if (S.phase === 'dwell') return lastSeg() ? finish() : lobby();
  else return toast('한 번 더 누르면 게임을 닫습니다');  // 다시 화면을 누르면 방문 기록을 새로 쌓는다
  ui();
}
addEventListener('popstate', e => { depth = e.state?.d ?? 0; if (skip) { skip = false; trail(); } else back(); });
document.addEventListener('click', () => trail());
function ui() {  // 화면이 바뀔 때마다: 소리, 방문 기록, 운행 중 화면 꺼짐 막기
  wake(); trail();
  const on = S.phase !== 'menu' && S.phase !== 'end' && !S.paused;
  if (on && !lock) { lock = navigator.wakeLock?.request('screen').catch(() => null); lock?.then(l => { if (l) l.onrelease = () => { lock = null; }; else lock = null; }); } else if (!on) lock?.then(l => l?.release());
}
function notch(d) {
  if (S.phase !== 'run' || line.bus) return;
  const was = S.notch;
  S.notch = d === 'eb' ? -8 : clamp(S.notch + d, -8, 4);
  if (was < 0 && S.notch >= 0 && S.v === 0) air();  // 정차 중 제동을 풀 때
}

// ── 소리: 실제 지하철 실내 녹음(CC0, snd/CREDITS.md)을 돌리며 속도에 맞춰 크기·음높이·밝기를 바꾼다 ──
const SND = ['bed', 'pass', 'air', 'open', 'close'], DOOR_VOL = 0.5, DOOR_WAIT = 4.2;
const sndFiles = Promise.all(SND.map(n => fetch(`./snd/${n}.mp3`).then(r => r.arrayBuffer())));
function makeSound(c, buf) {
  const sr = c.sampleRate, m = Math.floor(sr / 4);
  const loop = b => {  // 앞 0.25초에 끝을 겹쳐 이음매 없이 돈다
    const d = b.getChannelData(0).slice(Math.floor(sr / 10));  // mp3 앞 여백은 건너뛴다
    let e = 0; for (const x of d) e += x * x;
    e = 0.25 / Math.sqrt(e / d.length); for (let k = 0; k < d.length; k++) d[k] *= e;  // 실효값 0.25로 맞춤
    const n = d.length - m, buf = c.createBuffer(1, n, sr), src = c.createBufferSource();
    for (let k = 0; k < m; k++) d[k] = d[k] * k / m + d[n + k] * (1 - k / m);
    buf.copyToChannel(d.subarray(0, n), 0); src.buffer = buf; src.loop = true; src.start();
    return src;
  };
  const bed = loop(buf.bed), by = loop(buf.pass);  // 내 열차 주행음, 스쳐 지나는 열차
  const osc = c.createOscillator(); osc.type = 'triangle'; osc.start();
  const chain = (from, type, f) => {
    const fl = c.createBiquadFilter(), g = c.createGain();
    fl.type = type; fl.frequency.value = f; fl.Q.value = 0.7; g.gain.value = 0;
    from.connect(fl).connect(g).connect(c.destination);
    return { f: fl.frequency, g: g.gain };
  };
  return { c, bed: chain(bed, 'lowpass', 250), rate: bed.playbackRate, by: chain(by, 'highpass', 300), byRate: by.playbackRate, motor: chain(osc, 'lowpass', 1500), buf, pitch: osc.frequency };
}
function drive(sn, t) {  // 매 프레임: 지금 속도·가속도에 소리를 맞춘다
  const k = S.v / VMAX, set = (p, x) => p.setTargetAtTime(x, t, 0.06), duck = t < sayEnd ? 0.4 : 1;  // 방송이 나오는 동안 줄인다
  if (line.bus) return bus.drive(sn, t, duck);
  set(sn.bed.g, duck * (0.015 + 0.5 * k ** 1.4) * (1 - 0.45 * dayAt(S.s)));  // 바깥에서는 울림이 줄어든다
  set(sn.bed.f, 250 + 7000 * k ** 1.2); set(sn.rate, 0.6 + 0.45 * k);
  set(sn.motor.g, duck * 0.02 * Math.min(1, Math.abs(S.a) / ACC) * Math.min(1, S.v / 2));
  const o = oncoming(), ahead = o.s - S.s, gone = -ahead - CARS * CAR, d = Math.max(ahead, gone, 0), rel = (S.v + o.v) / (2 * VMAX);
  set(sn.by.g, duck * 0.6 * rel / (1 + (d / 12) ** 2) * (1 - 0.45 * dayAt(S.s)));  // 옆에 있는 동안 크고 멀어지면 사라진다. 0.9면 주행음과 겹쳐 1.0을 넘는다
  set(sn.byRate, 1 + 0.2 * rel * clamp((ahead - gone) / 200, -1, 1));       // 다가올 때 높고 지나가면 낮다
  set(sn.pitch, Math.max(20, 36.6 * S.v));  // 기어 맞물림음: 바퀴 지름 0.86 m·큰 기어 99톱니로 본 어림
}
function shot(sn, name, t, vol) {  // 녹음 한 조각을 한 번 재생
  const src = sn.c.createBufferSource(), g = sn.c.createGain();
  src.buffer = sn.buf[name]; g.gain.value = vol; src.connect(g).connect(sn.c.destination); src.start(t);
}
const hiss = (sn, t) => shot(sn, 'air', t, 0.35);  // 제동 공기 빠지는 소리
function chime(sn, t, notes = [784, 587], gap = 0.42) {  // 출입문 닫힘 알림음. 실제 운영사 음원이 아니라 직접 만든 두 음(솔→레)
  notes.forEach((f, k) => {
    const o = sn.c.createOscillator(), g = sn.c.createGain(), t0 = t + k * gap;
    o.frequency.value = f; o.connect(g).connect(sn.c.destination);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.2, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.6);
    o.start(t0); o.stop(t0 + 0.65);
  });
}
const beep = (...notes) => { if (snd && S.sound) chime(snd, snd.c.currentTime, notes, 0.16); };
function hornSnd(sn, t) {  // 경적. 실제 녹음이 아니라 직접 만든 두 음
  const f = sn.c.createBiquadFilter(), g = sn.c.createGain(); f.type = 'lowpass'; f.frequency.value = 1600; f.connect(g).connect(sn.c.destination);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.04); g.gain.setValueAtTime(0.16, t + 0.7); g.gain.exponentialRampToValueAtTime(0.0005, t + 1);
  for (const hz of [311, 370]) { const o = sn.c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(t); o.stop(t + 1); }
}
const jingle = (sn, t) => chime(sn, t, [784, 988, 1175], 0.11);  // 정위치에 세웠을 때
const arriveSnd = (sn, t, open) => { hiss(sn, t); if (open) shot(sn, 'open', t + 0.7, DOOR_VOL); };  // 멈춤 → 공기 빠짐 → 문 열림
const departSnd = (sn, t) => { say([line.bus ? '3217/doors' : 'ko-close']); chime(sn, t + 1.6); shot(sn, 'close', t + 2.6, DOOR_VOL); };  // 방송 → 알림음 → 문 닫힘
let snd, ctx;
const air = () => { if (snd) hiss(snd, snd.c.currentTime); };
const wake = () => { if (ctx) ctx[S.sound && !document.hidden && !S.paused ? 'resume' : 'suspend'](); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); wake(); });  // 전화가 오거나 다른 앱을 열면 멈춰 둔다

// ── 안내방송: 미리 만든 합성음 조각(snd/say, make_say.py)을 이어 튼다 ──
const slug = s => s.en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const doorSide = s => (side > 0) !== !!s.isl ? 'right' : 'left';  // 상대식은 바깥쪽, 섬식은 두 선로 사이 쪽 문이 열린다
const notice = i => ['ko', 'en'].flatMap(l => [slug(st[i]), !line.loop && i === N - 1 && line.ends && 'last', doorSide(st[i]), st[i].to && `to-${st[i].to.join('-')}`].filter(Boolean).map(n => `${l}-${n}`));
const clips = {};
const clip = n => clips[n] ??= fetch(`./snd/say/${n}.mp3`).then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); }).catch(() => { delete clips[n]; });  // 못 받으면 그 조각만 빠지고 다음에 다시 받는다
let voice = [], sayEnd = 0;
async function say(names) {
  if (!S.sound || !ctx) return;
  voice.forEach(v => v.stop()); voice = [];
  const now = voice, bufs = await Promise.all(names.map(n => clip(n).then(b => b && ctx.decodeAudioData(b.slice(0)))));
  if (now !== voice) return;  // 그 사이에 다른 방송이 시작됐다
  let t = ctx.currentTime + 0.05;
  for (const b of bufs) if (b) { const v = ctx.createBufferSource(); v.buffer = b; v.connect(ctx.destination); v.start(t); voice.push(v); t += b.duration + 0.35; }
  sayEnd = t;
}
let flashText = '', flashUntil = 0;
function flash(t, ms = 3000) { flashText = t; flashUntil = performance.now() + ms; }
const stName = n => n.endsWith('역') ? n : n + '역';
const clock = t => `${Math.floor(Math.abs(t) / 60)}:${String(Math.floor(Math.abs(t) % 60)).padStart(2, '0')}`;

// ── 화면 ──
const LABEL = ['비상', 'B7', 'B6', 'B5', 'B4', 'B3', 'B2', 'B1', 'N', 'P1', 'P2', 'P3', 'P4'];
$('notches').innerHTML = LABEL.map((l, k) => `<i class="${k === 0 ? 'eb' : k === 8 ? 'n' : k > 8 ? 'p' : ''}">${l}</i>`).join('');
const cells = [...$('notches').children];

// ── 노선 고르기: 노선이 늘어도 자료만 더하면 목록과 찾기에 함께 나온다 ──
const short = l => l.name.replace(/호선$|번 버스$|선$/, ''), paint = (e, l) => { e.textContent = short(l); e.className = `mark num${l.bus ? ' bus' : /\d/.test(l.name) ? '' : ' word'}`; e.style.setProperty('--line', l.color); };
const ends = l => l.loop ? `${l.way} 한 바퀴` : `${l.st[0].name} → ${l.st.at(-1).name}`;
const ORDER = LINES.map((_, k) => k).sort((a, b) => !!LINES[a].bus - !!LINES[b].bus || (LINES[a].bus ? LINES[a].id - LINES[b].id : a - b));
let kind = '';
function row(k, at) {  // at 이 있으면 찾은 역, 없으면 노선
  const l = LINES[k], b = document.createElement('button'), add = (tag, t) => b.appendChild(Object.assign(document.createElement(tag), { textContent: t })), last = !l.loop && at === l.st.length - 1;
  paint(add('i', ''), l); add('b', at == null ? l.name : l.st[at].name); add('small', at == null ? `${ends(l)} · ${l.st.length}곳` : last ? `${l.name} 종점까지` : `여기서 ${l.name} 출발`); const w = at == null ? walked(l).size : 0; if (w) { const e = add('u', `다녀온 구간 ${w}/${legs(l)}`); e.className = 'num'; e.style.setProperty('--w', `${w / legs(l) * 100}%`); }
  if (k === want && at == null) add('i', '선택됨');
  b.onclick = async () => { back(); await pick(k); if (at != null && want === k && GEO[l.id]) { $('from').value = last ? Math.max(0, at - 5) : at; best(); } };
  return b;
}
function list() {
  const flat = s => s.toLowerCase().replace(/\s/g, ''), q = flat($('find').value), stem = q.length > 1 ? q.replace(/역$/, '') : q, ks = ORDER.filter(k => !kind || !!LINES[k].bus === (kind === 'bus')), out = [];
  const group = (t, rows) => { if (rows.length) out.push(Object.assign(document.createElement('h2'), { textContent: t }), ...rows); };
  for (const b of $('kind').children) b.setAttribute('aria-pressed', b.dataset.t === kind);
  if (q) {
    group('노선', ks.filter(k => flat(LINES[k].name).includes(q)).map(k => row(k)));
    group('역과 정류장', ks.flatMap(k => LINES[k].st.flatMap((s, i) => { const n = flat(s.name), w = LINES[k].bus ? q : stem; return n.includes(w) || flat(s.en ?? '').startsWith(w) ? [[n === w ? 0 : n.startsWith(w) ? 1 : 2, k, i]] : []; })).sort((a, b) => a[0] - b[0]).slice(0, 40).map(([, k, i]) => row(k, i)));
    if (!out.length) out.push(Object.assign(document.createElement('p'), { textContent: '찾는 노선이나 역이 없습니다' }));
  } else {
    if (!kind) group('최근 운행', [...new Set([store.read('subway.last')?.id, ...album().map(c => c.id)])].map(id => LINES.findIndex(l => l.id === id)).filter(k => k >= 0).slice(0, 3).map(k => row(k)));
    group('지하철', ks.filter(k => !LINES[k].bus).map(k => row(k))); group('버스', ks.filter(k => LINES[k].bus).map(k => row(k)));
  }
  $('lines').replaceChildren(...out); $('lines').scrollTop = 0;
}
function openPicker() { $('find').value = ''; kind = ''; list(); $('picker').hidden = false; ui(); if (matchMedia('(pointer: fine)').matches) $('find').focus(); }  // 폰에서는 자판이 목록을 가리지 않게 둔다
const best = () => {
  const run = kept(), n = album().length; $('resume').hidden = !run; if (run) { const l = LINES.find(l => l.id === run.id); $('rWay').textContent = `${l.name} ${l.st[(run.from + run.k) % l.st.length].name}부터`; $('rAt').textContent = `${run.k}/${run.n} · ${run.S.total}점`; $('resume').style.setProperty('--line', l.color); }
  $('bAlbum').hidden = !n; $('bAlbum').textContent = `운행 카드 ${n}`;
  const t = daily(), r = record(), { st, name } = LINES[t.k]; if (dare?.day && dare.day !== t.day) dare = null;  // 켜 둔 채 날이 바뀌었다
  $('tDay').textContent = dayText(t.day); paint($('tMark'), LINES[t.k]); $('tWay').textContent = `${name} ${st[t.from].name} → ${st[(t.from + 5) % st.length].name}`;
  $('tRec').textContent = r.day === t.day ? `최고 ${r.best}점${runText(r.streak)}` : r.day === t.day - 1 ? `${r.streak}일 연속` : ''; $('today').setAttribute('aria-pressed', !!isToday());
  const b = store.get(course()); $('best').textContent = b ? `이 코스 최고 기록 ${b}점` : '이 코스는 아직 기록이 없습니다'; const d = dared(); $('dare').hidden = !d; if (d) $('dare').textContent = d.score >= 0 ? `친구 기록 ${d.score}점에 도전합니다. 임무도 똑같이 나옵니다` : '오늘은 모두가 이 구간을 같은 임무로 달립니다';
};
let hourOf = store.read('subway.sky') ?? 'now';  // 바깥의 시간: now 는 지금 서울 시각
function setSky(v) {
  hourOf = v; for (const b of $('sky').children) b.setAttribute('aria-pressed', b.dataset.sky === v);
  sun.time(v);
}
setInterval(() => { if (hourOf === 'now') sun.time('now'); }, 20000);
function setMode(pro) {
  S.pro = pro; document.body.classList.toggle('pro', pro);
  for (const b of $('mode').children) b.setAttribute('aria-pressed', !!b.dataset.pro === pro);
  const on = !!LINES[want].bus; document.body.classList.toggle('bus', on);
  for (const e of document.querySelectorAll('[data-bus]')) { e.dataset.rail ??= e.textContent; e.textContent = on ? e.dataset.bus : e.dataset.rail; }  // 버스에서는 말이 다르다
  $('kSteer').textContent = pro ? '핸들' : '차로 바꾸기';
  $('how').textContent = (on ? pro ? '왼쪽·오른쪽을 누르는 동안 옆으로 갑니다. 놓으면 차로에 맞춰 섭니다.' : '핸들은 스스로 돕니다. 왼쪽·오른쪽을 한 번 누르면 차로를 바꿉니다.' : pro ? '곡선 제한속도와 신호를 지키고 출입문도 직접 엽니다.' : '가속과 제동으로 역에 맞춰 세웁니다.') + ` 화면을 끌면 둘러봅니다. ${on ? '정류장을' : '역을'} 세 번 지나치면 게임오버입니다.`;
}
$('gauge').innerHTML = Array.from({ length: 21 }, (_, k) => `<path d="M0-${k % 2 ? 46 : 43}V-49" transform="rotate(${k * 12 - 120})"/>` + (k % 4 ? '' : `<text transform="rotate(${k * 12 - 120}) translate(0 -34) rotate(${120 - k * 12})">${k * 5}</text>`)).join('') + '<path id="gLim" d="M0-42L-5-52H5Z"/><path id="gV" d="M-1.6 0L0-42L1.6 0Z"/><circle r="4"/>';
const VIEWS = ['cab', 'seat', 'out'], press1 = (id, key, v) => { for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset[key] === String(v)); };
function setView(v) { ride.view = v; look.x = look.y = 0; press1('views', 'v', v); $('bView').lastChild.textContent = { cab: '운전석', seat: '객실', out: '바깥' }[v]; }
function setRate(n) { ride.rate = n; press1('rates', 'r', n); }
let want = 0;  // 지금 고른 노선
async function pick(k) {
  want = k; paint($('lMark'), LINES[k]); $('lName').textContent = LINES[k].name; $('lWay').textContent = ends(LINES[k]);
  setMode(S.pro);
  const id = LINES[k].id, go = (t, off) => { $('start').textContent = t; $('bRide').disabled = $('start').disabled = $('from').disabled = $('len').disabled = off; };
  if (!GEO[id]) {
    go('노선 지도 받는 중', true);
    try { const r = await fetch(`./geo/${id}.json`); if (!r.ok) throw new Error(r.status); GEO[id] = await r.json(); }
    catch (e) { console.warn('노선 지도를 못 받았습니다', e); if (want === k) { go('다시 받기', false); $('from').disabled = $('len').disabled = true; } return; }
    if (want !== k) return;  // 받는 사이에 다른 노선을 골랐다
  }
  go('운전 시작', false); setLine(k); if (line.bus) bus.reset();
  $('about').textContent = line.bus ? '실제 길과 정류장 자리로 달립니다. 신호와 차량은 어림입니다.' : line.id === 63 ? '거리는 지도로 쟀고 시간은 어림입니다.' : geo.high ? '서울교통공사 구간은 실제 운행 시간이고 나머지는 어림입니다.' : '실제 역간거리와 운행 시간으로 달립니다.';
  Object.assign(S, { s: 0, v: 0, t: 0, k: 0, total: 0, combo: 0, plan: [null], ev: null, ref: st[0].time ?? 0, moved: false }); build();
  $('from').innerHTML = (line.loop ? st : st.slice(0, -1)).map((s, i) => `<option value="${i}">${s.name}</option>`).join('');
  $('len').innerHTML = `<option value="5">5개 ${line.bus ? '정류장' : '역'}</option><option value="0">${line.loop ? '한 바퀴' : `${st[N - 1].name}까지`}</option>`;
  if (dare?.k === k) { $('from').value = dare.from; $('len').value = dare.len; }
  best();
}
function evText(left) {  // 화면 위 임무 표시줄
  const [a, b] = S.zone, m = x => Math.ceil(x / 10) * 10;
  if (S.ev === 'lead') return S.fail ? '정지 신호를 지나쳤습니다' : S.t < S.clear ? '앞차가 다음 역에 서 있습니다' : '앞차가 떠났습니다';
  if (S.pro && S.ev === 'slow' && !S.fail && !S.horned && S.s > a - 300 && S.s < a) return `경적을 울리세요 ${m(a - S.s)} m`;
  if (S.ev === 'slow') return S.fail ? '서행 구간에서 속도를 넘겼습니다' : S.s < a ? `서행 45 km/h 시작까지 ${m(a - S.s)} m` : S.s < b ? `서행 45 km/h 해제까지 ${m(b - S.s)} m` : '서행 구간 통과';
  if (S.ev === 'fast') return `지연 회복 ${clock(S.ref)} 안에 도착`;
  if (S.ev === 'rain') return '비 오는 날 1 m 안에 정차';
  return S.pow > POWER ? '전기를 너무 많이 썼습니다' : `전기 아끼기 가속 ${Math.ceil(POWER - S.pow)}초 남음`;
}

function hud() {
  const gone = missed(); $('miss').hidden = !gone; if (gone) $('miss').textContent = `무정차 ${gone}/${LIVES}`;
  if (line.bus) return bus.hud();
  const left = st[S.i].dist - S.s, rem = S.ref - S.t, bd = S.v * S.v / 2 / (BRK * 5 / 7 * (S.ev === 'rain' && dayAt(S.s) > 0.5 ? GRIP : 1)) + S.v * LAG;  // B5로 멈추는 거리
  $('speed').textContent = Math.round(S.v / KMH);
  $('next').textContent = st[nx(S.i)].name;
  $('way').textContent = `${line.name} ${line.way} ${S.k + 1}/${S.plan.length}`;
  const all = lims(), lim = limAt(S.s, all) / KMH; $('lim').textContent = `제한 ${Math.round(lim)} km/h`; $('lim').classList.toggle('late', lim < 80);
  if (S.pro) hudPro(all, lim);
  $('ev').hidden = !S.ev || S.phase !== 'run'; if (S.ev) $('ev').textContent = evText(left);
  $('dist').textContent = left >= 0 ? `${left < 100 ? left.toFixed(1) : Math.round(left)} m` : `+${(-left).toFixed(1)} m`;
  const due = S.phase === 'run' && S.v > 3 && left > 0 && left < bd + S.v; $('bd').textContent = `제동 거리 ${Math.round(bd)} m`; $('bd').classList.toggle('now', due);
  $('time').textContent = (rem < 0 ? '지연 ' : '') + clock(rem);
  $('time').classList.toggle('late', rem < 0);
  $('score').textContent = `${S.total}점${S.combo > 1 ? ` · 정위치 ${S.combo}연속` : ''}`;
  const on = held() + 8;
  cells.forEach((c, k) => c.classList.toggle('on', k === on));
  const short = S.phase === 'run' && S.v === 0 && S.moved && left > 3;
  const red = S.pro && S.s < S.sigs[0] && S.s > (S.sigs[1] ?? 0) && aspect(0) === 0;
  const msg = S.auto ? performance.now() < flashUntil ? flashText : '' : S.phase === 'doors' ? '출입문이 닫히는 중입니다' : S.phase === 'open' ? performance.now() < flashUntil ? flashText : '승강장 쪽 출입문을 여세요'
    : S.atc ? lim ? '속도 초과로 자동 제동 중입니다' : '정지 신호를 지나 비상 제동이 걸렸습니다' : S.phase === 'run' && S.warn ? S.warn > 1 ? '제한속도를 넘었습니다' : '앞의 제한속도에 맞춰 제동하세요'
    : due && !S.pro && S.notch > -3 ? '지금 B5까지 제동하세요' : short && red ? '정지 신호입니다. 바뀔 때까지 기다리세요' : short ? `정차 위치까지 ${left.toFixed(1)} m 남았습니다` : performance.now() < flashUntil ? flashText : S.phase === 'run' && !S.moved && S.notch <= 0 ? '가속(↑)을 여러 번 눌러 출발하세요' : '';
  $('hint').hidden = !msg; $('hint').textContent = msg;
}

function hudPro(all, lim) {  // 기관사 모드 계기판
  const turn = (id, v) => $(id).setAttribute('transform', `rotate(${clamp(v, 0, 100) * 2.4 - 120})`), next = ahead(all, lim * KMH - 0.01), n = held();
  turn('gV', S.v / KMH); turn('gLim', lim);
  $('nlim').textContent = !next || next[0] - S.s > 600 ? '앞 제한 없음' : `${Math.ceil((next[0] - S.s) / 10) * 10} m 앞 ${next[2] ? `${Math.round(next[2] / KMH)} km/h` : '정지'}`;
  const k = S.sigs.findLastIndex(s => s > S.s), [name, , color] = SIG[!lim ? 0 : k < 0 ? 3 : aspect(k)];
  $('pSig').textContent = `신호 ${name}`; $('pSig').style.setProperty('--c', color);
  const shut = S.phase !== 'dwell' && S.phase !== 'doors'; $('pDoor').textContent = shut ? '출입문 닫힘' : '출입문 열림'; $('pDoor').style.setProperty('--c', shut ? '#2ee66b' : '#ffb020');
  $('pBrk').textContent = `제동 ${n < 0 ? Math.round(-n * 50) : 0} kPa`;  // 노치마다 50 kPa. 어림
  $('doors').hidden = S.phase !== 'open'; $('bHorn').hidden = S.phase !== 'run';
}

const look = { x: 0, y: 0, id: null };  // 고개를 오른쪽·위로 돌린 각도와 끄는 손가락
function draw() {
  const w = innerWidth, h = innerHeight;
  if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || camera.aspect !== w / h) {
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 78 : 60; camera.updateProjectionMatrix();
  }
  const day = dayAt(S.s);
  for (const o of town.children) if (o.userData.spot) {  // 멀어서 안 보일 칸은 그리지 않는다
    if (!o.userData.c) { if (o.isInstancedMesh) o.computeBoundingSphere(); else o.geometry.computeBoundingSphere(); const q = o.boundingSphere ?? o.geometry.boundingSphere; o.userData.c = q.center; o.userData.spot += q.radius; }
    o.visible = Math.hypot(o.userData.c.x + town.position.x - camera.position.x, o.userData.c.z + town.position.z - camera.position.z) < o.userData.spot;
  }
  const wet = S.ev === 'rain' ? day : 0, L = st[S.i].dist, dim = tod.night * day;
  scene.background.lerpColors(DARK, sky.copy(SKY).lerp(tod.hor, tod.tone).lerp(gray.copy(GRAY).multiplyScalar(tod.lvl), wet), day); scene.fog.color.copy(scene.background);
  scene.fog.near = 12 + (120 - 80 * wet) * day; scene.fog.far = 330 + (2500 - 1500 * wet) * day;
  skyM.color.setScalar(day).lerp(scene.background, wet * 0.85); hillM.color.copy(tod.tint).multiplyScalar(day).lerp(scene.background, 0.7 * wet);
  const p = pt(S.s);
  if (line.bus) bus.draw(camera); else { camera.position.set(p.x, 2.6, p.z); camera.rotation.set(0, -p.h, 0, 'YXZ'); }
  ride.camera(camera); camera.rotation.y -= look.x; camera.rotation.x += look.y;
  const shut = x => x.up && !x.low, roof = (S.s < 10 && shut(st[S.i])) || (S.s > L - PL && shut(st[nx(S.i)]));  // 승강장 지붕 밑
  rain.visible = wet > 0.05 && !roof;
  if (rain.visible) {
    rain.material.opacity = 0.4 * wet * (0.35 + 0.65 * Math.min(1, tod.lvl)); rain.rotation.set(-Math.min(0.9, Math.atan(S.v / 14)), -p.h, 0);  // 달릴수록 빗줄기가 앞에서 들이친다
    rain.position.copy(camera.position); rain.translateY(-performance.now() / 1000 * 16 % 12);
  }
  sun.size(renderer.domElement.height); { const a = line.bus ? bus.B.th : p.h; sun.beam(Math.sin(a) * 0.997, line.bus ? -0.075 : -0.03, -Math.cos(a) * 0.997, dim * (line.bus ? 1.25 : 1.1)); }
  for (const m of [M.pool, M.ahead]) { m.visible = dim > 0.02; m.color.copy(m.userData.base).multiplyScalar(dim); }
  sun.draw(camera.position.x, camera.position.z, p.h, day, wet, town.position);
  dome.position.copy(camera.position); if (day > 0) { skyline(orig[0] + camera.position.x, orig[1] - camera.position.z); for (const o of LANDS) for (const m of o.g.userData.parts) m.material.color.copy(m.userData.color).multiply(tod.tint).add(gray.copy(m.userData.color).multiplyScalar(0.16 * tod.night)).multiplyScalar(day).lerp(scene.background, Math.max(o.fog, 0.7 * wet)); } BEAM.value = 1 - 0.8 * day * (1 - tod.night);
  for (const [g, m, d] of glares) { g.visible = (S.s - m) * d > 0; g.material.opacity = (1 - smooth(0.02, 0.85, day)) * (1 - tod.night); }  // 터널 안에서만 눈부시게 보인다
  if (!line.bus) { drawOncoming(); drawFore(); } S.heads.forEach((m, k) => { m.material = HEAD[aspect(k)]; });
  renderer.render(scene, camera);
  hud();
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!line) return;  // 첫 노선 지도를 아직 못 받았다
  const dt = Math.min(0.05, (now - last) / 1000); last = now; if (!S.paused) for (let n = S.auto ? ride.rate : 1; n--;) { if (S.auto) ride.drive(dt); step(dt); }
  if (look.id === null && ride.view !== 'seat') { const k = Math.exp(-5 * dt); look.x *= k; look.y *= k; }
  if (snd) drive(snd, snd.c.currentTime);
  draw();
}

const PEDAL = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hard' };  // 버스는 누르고 있는 동안만 듣는다
addEventListener('keyup', e => { if (line?.bus && PEDAL[e.code]) bus.press(PEDAL[e.code], false); });
addEventListener('blur', () => { for (const k in bus.hold) bus.hold[k] = false; });
addEventListener('keydown', e => {
  if (e.code === 'Escape' && (S.paused || S.phase !== 'menu' || top())) { e.preventDefault(); return S.paused ? pause(false) : back(); }
  if (S.paused || top()) return;
  if (e.code === 'KeyV' && S.phase !== 'menu' && S.phase !== 'end') { if (!e.repeat) setView(VIEWS[(VIEWS.indexOf(ride.view) + 1) % 3]); return; }
  if (S.auto && S.phase !== 'end') return;  // 타고 가는 동안 운전 글쇠는 듣지 않는다
  if (line?.bus && (S.phase === 'run' || S.phase === 'open' || S.phase === 'doors' || S.phase === 'late') && (PEDAL[e.code] || e.key === 'Enter')) {
    e.preventDefault(); if (e.repeat) return;
    return PEDAL[e.code] ? bus.press(PEDAL[e.code], true) : bus.door();
  }
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') notch(1);
  else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') notch(-1);
  else if (e.key === ' ') notch('eb');
  else if (S.phase === 'open' && e.key === 'ArrowLeft') door('left');
  else if (S.phase === 'open' && e.key === 'ArrowRight') door('right');
  else if (S.pro && S.phase === 'run' && e.code === 'KeyH') { if (!e.repeat) horn(); }
  else if (e.key === 'Enter' && S.phase === 'dwell') depart();
  else if (e.key === 'Enter' && (S.phase === 'menu' || S.phase === 'end') && e.target.tagName !== 'BUTTON') start();
  else return;
  e.preventDefault();
});
const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); fn(); });
tap('bUp', () => notch(1)); tap('bDown', () => notch(-1)); tap('bEb', () => notch('eb'));
tap('bHorn', horn);
{  // 노치 줄을 손잡이처럼: 누른 칸으로 가고, 누른 채 끌면 한 칸씩 걸린다
  const n = $('notches'), at = e => { const r = n.getBoundingClientRect(); return (e.clientX - r.left) / r.width * 13 - 8.5; };
  n.addEventListener('pointerdown', e => { e.preventDefault(); n.setPointerCapture(e.pointerId); notch(clamp(Math.round(at(e)), -8, 4) - S.notch); });
  n.addEventListener('pointermove', e => { const x = at(e); if (n.hasPointerCapture(e.pointerId) && Math.abs(x - S.notch) > 0.62) notch(clamp(Math.round(x), -7, 4) - S.notch); });  // 끌다가 비상까지 가지는 않는다
}
for (const [id, key] of [['bUp', 'up'], ['bDown', 'down'], ['bEb', 'hard'], ['sL', 'left'], ['sR', 'right']]) {
  $(id).addEventListener('pointerdown', e => { if (!line.bus) return; e.preventDefault(); $(id).setPointerCapture(e.pointerId); bus.press(key, true); });
  for (const off of ['pointerup', 'pointercancel', 'lostpointercapture']) $(id).addEventListener(off, () => bus.press(key, false));
}
{  // 둘러보기: 화면을 끈 만큼 고개를 돌리고 놓으면 다시 앞을 본다. 자기 차체가 없는 뒤쪽은 막는다
  const v = $('view'), TURN = 0.006; let x = 0, y = 0;
  v.addEventListener('pointerdown', e => { if (look.id !== null || e.button) return; look.id = e.pointerId; x = e.clientX; y = e.clientY; v.setPointerCapture(e.pointerId); });
  v.addEventListener('pointermove', e => { if (e.pointerId !== look.id) return; look.x -= (e.clientX - x) * TURN; if (ride.view !== 'seat') look.x = clamp(look.x, -1.75, 1.75); look.y = clamp(look.y + (e.clientY - y) * TURN, -0.5, 0.6); x = e.clientX; y = e.clientY; });
  for (const off of ['pointerup', 'pointercancel', 'lostpointercapture']) v.addEventListener(off, e => { if (e.pointerId === look.id) look.id = null; });
}
{  // 화면 핸들: 옆으로 끈 만큼 돌고 놓으면 풀린다
  const w = $('wheel'); let x0 = 0;
  w.addEventListener('pointerdown', e => { e.preventDefault(); w.setPointerCapture(e.pointerId); x0 = e.clientX; });
  w.addEventListener('pointermove', e => { if (w.hasPointerCapture(e.pointerId)) bus.B.drag = clamp((e.clientX - x0) / 80, -1, 1); });
  for (const off of ['pointerup', 'pointercancel', 'lostpointercapture']) w.addEventListener(off, () => { bus.B.drag = 0; });
}
// 손을 뗄 때 듣는다. click 은 다른 손가락이 브레이크를 누르고 있으면 오지 않는다. click 은 키보드와 화면 읽기에서 온 것(detail 0)만 받는다
const release = (id, fn) => { $(id).addEventListener('pointerup', fn); $(id).addEventListener('click', e => { if (!e.detail) fn(); }); };
release('dL', () => door('left')); release('dR', () => line.bus ? bus.door() : door('right')); release('depart', depart); release('bPause', () => pause());
$('start').onclick = $('eDrive').onclick = () => start(); $('bRide').onclick = () => start(null, true); $('again').onclick = $('pAgain').onclick = () => start(null, S.auto);
$('views').onclick = e => { if (e.target.dataset.v) setView(e.target.dataset.v); }; $('rates').onclick = e => { if (e.target.dataset.r) setRate(+e.target.dataset.r); }; $('bView').onclick = () => setView(VIEWS[(VIEWS.indexOf(ride.view) + 1) % 3]); $('resume').onclick = resume;
$('home').onclick = $('pHome').onclick = $('cHome').onclick = lobby; $('pGo').onclick = () => pause(false);
$('bLine').onclick = openPicker; $('find').oninput = list; $('kind').onclick = e => { if (e.target.tagName === 'BUTTON') { kind = e.target.dataset.t; list(); } };
$('find').onkeydown = e => { if (e.key !== 'Enter') return; e.stopPropagation(); if (!e.isComposing && $('find').value.trim()) $('lines').querySelector('button')?.click(); };  // 이 엔터로 운전이 시작되지 않게 막는다
$('bShare').onclick = openShare; $('shCopy').onclick = e => copy(e.target, home, home); $('shGo').onclick = () => navigator.share({ title: document.title, text: document.querySelector('meta[name=description]').content, url: home }).catch(() => {});  // 보내기 창을 닫은 것은 오류가 아니다
$('mode').onclick = e => { if (e.target.tagName === 'BUTTON') { setMode(!!e.target.dataset.pro); store.set('subway.pro', +S.pro); best(); } };
$('sky').onclick = e => { const v = e.target.dataset.sky; if (v) { setSky(v); store.set('subway.sky', JSON.stringify(v)); } };
$('today').onclick = () => { dare = daily(); S.pro = dare.pro; pick(dare.k); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.phase === 'menu') best(); });
$('from').onchange = $('len').onchange = best;
$('bLink').onclick = $('bDare').onclick = e => sendLink(e.target); $('bCard').onclick = () => openCard(cardOf); $('bSave').onclick = sendCard; $('bAlbum').onclick = openAlbum;
for (const b of document.querySelectorAll('.close')) b.onclick = back;
addEventListener('hashchange', () => location.reload());  // 열린 채로 다른 도전 링크를 누른 경우
const showSound = () => { const t = $('pSound').textContent = `소리 ${S.sound ? '켜짐' : '꺼짐'}`; $('sound').ariaLabel = $('sound').title = t; $('sound').classList.toggle('mute', !S.sound); };
$('sound').onclick = $('pSound').onclick = () => { say([]); S.sound = !S.sound; store.set('subway.mute', +!S.sound); if (S.phase !== 'menu') unlock(); wake(); showSound(); };
S.sound = !store.get('subway.mute'); showSound();

const bus = makeBus({ tod, halos, THREE, S, M, T, $, KMH, clamp, smooth, wrap, rng, tex, mat, box, shade, photo, bright, flatlay, pt, ribbon, boxes, cards, sign, flash, say, GRIP, PRE, BOX, scene, clock, beep, arrive, depart, next, pass, stand, plain, lastSeg, swarm, SBOX, SCYL, solid, within, get orig() { return orig; },
  rise: (s, l) => { const p = pt(s, l); return rise(p.x + orig[0], orig[1] - p.z); }, get POST() { return POST; }, get world() { return world; }, get geo() { return geo; }, get line() { return line; }, get st() { return st; }, get flashText() { return flashText; }, get flashUntil() { return flashUntil; } });
const ride = makeRide({ THREE, S, M, KMH, clamp, mat, photo, bright, tex, box, shade, pt, BOX, CAR, VMAX, BRK, SIDE, scene, bus, cars, front: face, glow, tod, lims, arrive, depart, doorSide, carSize: carO.scale, noseMap: mask(() => line.loop ? '내선순환' : `${st[N - 1].name}행`), dayAt: s => dayAt(s), get line() { return line; }, get st() { return st; }, get side() { return side; }, get CARS() { return CARS; } });
const past = store.read('subway.last'), was = dare ? -1 : LINES.findIndex(l => l.id === past?.id);
setSky(['now', 'day', 'dusk', 'night'].includes(hourOf) ? hourOf : 'now'); setMode(dare ? dare.pro : !!store.get('subway.pro')); await pick(dare ? dare.k : was >= 0 ? was : LINES.findIndex(l => l.id === 2));  // 지난번 코스. 처음에는 지도가 가벼운 2호선
if (was >= 0 && want === was && $('from').options[past.from]) { $('from').value = past.from; $('len').value = past.len === 0 ? 0 : 5; best(); }
[...Object.values(T), ...Object.values(M).map(m => m.map)].forEach(t => t && t.isTexture && renderer.initTexture(t)); renderer.compile(scene, camera);  // 처음 지상으로 나올 때 멈칫하지 않게 미리 올린다
requestAnimationFrame(frame);
window.game = { S, ride, setView, setRate, walked, legs, look, sun, tod, setSky, pass, bus, camera, renderer, pt, get groups() { return [town, world]; }, get win() { return win; }, rise: (s, l) => { const p = pt(s, l); return rise(p.x + orig[0], orig[1] - p.z); }, step, draw, notch, start, depart, begin, pick, makePlan, quick, target, LINES, EV, jingle, get st() { return st; }, makeSound, drive, oncoming, hiss, arriveSnd, departSnd, notice, say, dared, daily, today, saveToday, best, drawCard, sendLink, album, kept, pause, lobby, resume, get depth() { return depth; }, finish, doorSide, door, horn, hornSnd, setMode, lims, limAt, aspect, pace, held, get gap() { return gap; }, get ctx() { return ctx; }, get snd() { return snd; } };  // 시험용
