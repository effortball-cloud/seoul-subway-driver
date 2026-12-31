// 바깥의 빛: 해 방향의 진짜 그림자, 햇빛과 하늘빛, 유리·차·레일·물에 비치는 하늘, 먼 공기. 해 높이에 따라 낮·노을·밤이 이어지고 어두우면 창과 등이 켜진다.
// 그림자 그림은 매 화면이 아니라 STEP 미터를 갈 때마다 한 번 그린다. 폰에서도 부담이 적다
import * as THREE from './vendor/three.module.min.js';

const AREA = 170, AHEAD = 115, STEP = 14, SIZE = 2048;  // 그림자가 있는 네모의 반 변, 눈앞으로 당긴 거리, 다시 그리는 간격(m), 그림 크기
const DIR = new THREE.Vector3(0.45, 0.8, 0.89).normalize();  // 낮으로 고르면 남남동, 높이 약 39도
const V3 = (...v) => new THREE.Vector3(...v), RAD = Math.PI / 180;
const U = {
  sunMap: { value: null }, sunMat: { value: new THREE.Matrix4() }, sunDir: { value: DIR }, sunDay: { value: 0 }, sunWet: { value: 0 }, sunOrg: { value: new THREE.Vector3() }, sunTime: { value: 0 }, sunSky: { value: null },
  sunCol: { value: V3() }, sunUp: { value: V3() }, sunDn: { value: V3() }, sunHor: { value: V3() }, sunZen: { value: V3() }, sunGlow: { value: V3() }, sunHead: { value: new THREE.Vector4() },
  sunTone: { value: 0 }, sunNight: { value: 0 }, sunLvl: { value: 1 }, sunDisc: { value: 1 }, sunLit: { value: 0 }, sunOpen: { value: 0 }, sunView: { value: 800 },
};
// 해 높이(도)마다의 빛: 햇빛, 위에서 오는 하늘빛, 아래에서 되비친 빛, 지평선, 천정, 해 쪽 노을빛, 하늘 그림을 덮는 정도. 눈으로 맞춘 값이다
const PAL = [
  [-12, [0, 0, 0], [0.050, 0.058, 0.092], [0.082, 0.062, 0.044], [0.034, 0.036, 0.056], [0.003, 0.006, 0.019], [0, 0, 0], 1],
  [-6, [0, 0, 0], [0.090, 0.115, 0.210], [0.090, 0.076, 0.075], [0.135, 0.130, 0.215], [0.016, 0.032, 0.105], [0.20, 0.075, 0.03], 1],
  [-0.5, [0, 0, 0], [0.200, 0.205, 0.310], [0.165, 0.135, 0.125], [0.400, 0.285, 0.290], [0.055, 0.095, 0.225], [0.75, 0.27, 0.07], 1],
  [3, [1.75, 0.78, 0.29], [0.290, 0.285, 0.375], [0.240, 0.190, 0.160], [0.640, 0.450, 0.350], [0.090, 0.165, 0.340], [0.85, 0.42, 0.12], 1],
  [9, [1.95, 1.28, 0.74], [0.320, 0.370, 0.480], [0.262, 0.232, 0.205], [0.660, 0.620, 0.590], [0.080, 0.190, 0.420], [0.40, 0.26, 0.11], 0.45],
  [18, [1.95, 1.68, 1.28], [0.340, 0.420, 0.560], [0.270, 0.250, 0.230], [0.620, 0.680, 0.740], [0.080, 0.200, 0.440], [0, 0, 0], 0],
];
const ramp = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const tod = { night: 0, lvl: 1, tone: 0, tint: new THREE.Color(1, 1, 1), hor: new THREE.Color() };  // 다른 파일이 보는 지금의 밝기
function solar(ms) {  // 서울(북위 37.57, 동경 126.98)에서 본 해의 높이와 방위(도). 기기의 시간대와 상관없다
  const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD, dec = Math.asin(Math.sin(e) * Math.sin(L));
  const H = ((18.697374558 + 24.06570982441908 * d) * 15 + 126.98) * RAD - Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), f = 37.57 * RAD;
  return [Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)) / RAD, (Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(f) - Math.tan(dec) * Math.cos(f)) / RAD + 180 + 360) % 360];
}
const FIXED = { day: [39.2, 153.2, 13], dusk: [2.6, 247, 18], night: [-20, 290, 20.5] };
function daylight(mode, ms = Date.now()) {  // 고른 시간의 빛으로 바꾼다. 해가 눈에 띄게 움직였으면 true
  const [alt, az, hour] = FIXED[mode] ?? [...solar(ms), (ms / 36e5 + 9) % 24], k = Math.max(1, PAL.findIndex(p => p[0] >= alt)), top = alt >= PAL.at(-1)[0], [a, b] = top ? [PAL.at(-1), PAL.at(-1)] : [PAL[k - 1], PAL[k]], t = top ? 0 : Math.max(0, Math.min(1, (alt - a[0]) / (b[0] - a[0])));
  ['sunCol', 'sunUp', 'sunDn', 'sunHor', 'sunZen', 'sunGlow'].forEach((n, i) => U[n].value.set(...a[i + 1]).lerp(V3(...b[i + 1]), t)); U.sunTone.value = tod.tone = a[7] + (b[7] - a[7]) * t;
  const up = U.sunUp.value, day = PAL.at(-1)[2]; tod.lvl = U.sunLvl.value = up.y / day[1]; tod.tint.setRGB(up.x / day[0], up.y / day[1], up.z / day[2]); tod.hor.setRGB(...U.sunHor.value); tod.night = U.sunNight.value = 1 - ramp(-4, 4.5, alt); U.sunDisc.value = ramp(-0.6, 1.5, alt);
  const at = (...p) => { const n = p.findIndex(q => q[0] >= hour), [x, y] = [p[n - 1] ?? p[0], p[n]]; return x === y ? y[1] : x[1] + (y[1] - x[1]) * (hour - x[0]) / (y[0] - x[0]); };  // 시각마다 불 켜진 창의 몫. 어림
  U.sunLit.value = at([0, 0.3], [1.5, 0.12], [4.5, 0.08], [6.5, 0.3], [17, 0.3], [19, 0.5], [22.5, 0.5], [24, 0.3]); U.sunOpen.value = at([0, 0.35], [2, 0.18], [6, 0.2], [9, 0.8], [21.5, 0.85], [24, 0.35]);
  const h = Math.max(alt, 4.5) * RAD, dir = V3(Math.sin(az * RAD) * Math.cos(h), Math.sin(h), -Math.cos(az * RAD) * Math.cos(h)), moved = dir.angleTo(DIR) > 0.004; if (moved) DIR.copy(dir); return moved;
}
const TINT = `
uniform vec3 sunHor, sunZen, sunGlow; uniform float sunTone, sunNight, sunLvl;
vec3 sWarm(vec3 d) { return sunGlow * pow(max(0.0, dot(normalize(d.xz + 1e-5), normalize(sunDir.xz))), 2.5) * exp(-max(d.y, 0.0) * 5.0); }  // 해가 진 쪽 하늘
vec3 sTint(vec3 d, vec3 c) {  // 낮 하늘 그림에서 구름만 남기고 그 시각의 하늘색으로 바꾼다
  if (sunTone <= 0.0) return c;
  float cloud = smoothstep(0.5, 0.95, c.r / max(c.b, 0.001)) * smoothstep(0.02, 0.2, d.y), h = pow(clamp(d.y, 0.0, 1.0), 0.55);
  vec3 g = mix(sunHor, sunZen, h), w = sWarm(d); g += w; g = mix(g, (sunHor * 0.8 + sunZen * 0.5 + w * 0.7) * (0.35 + 0.9 * c.r), cloud * 0.6);
  return mix(c, g, sunTone);
}`;
const HEAD = `
uniform highp sampler2DShadow sunMap; uniform mat4 sunMat; uniform vec3 sunDir, sunOrg; uniform float sunDay, sunWet, sunTime; uniform sampler2D sunSky, sunLamp;
uniform vec3 sunCol, sunUp, sunDn; uniform vec4 sunHead; uniform float sunLit, sunOpen;
${TINT}
varying vec3 sV; varying vec3 sW; varying vec3 sS;
#ifdef USE_COLOR
varying vec3 sB;
#endif
vec2 sG;  // 지도 자리. 구간이 바뀌어도 얼룩이 그대로 있게 원점을 뺀다
float sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + 1.0), f.x), f.y); }
float sShade(vec3 n, float bias) {  // 면에서 조금 띄운 자리로 재야 제 그림자가 얼룩지지 않는다
  vec3 p = sS + (sunMat * vec4(n * 0.14, 0.0)).xyz; p.z -= bias; float edge = smoothstep(0.42, 0.495, max(abs(p.x - 0.5), abs(p.y - 0.5)));
  if (edge >= 1.0 || p.z > 1.0) return 1.0;
  const float t = 0.8 / ${SIZE.toFixed(1)};
  float v = texture(sunMap, p + vec3(-t, -t, 0.0)) + texture(sunMap, p + vec3(t, -t, 0.0)) + texture(sunMap, p + vec3(-t, t, 0.0)) + texture(sunMap, p + vec3(t, t, 0.0));
  return mix(v * 0.25, 1.0, edge);
}
vec3 sSky(vec3 d, float lod) {  // 하늘 그림(둥근 천장)을 그 방향으로 읽는다
  vec3 c = textureLod(sunSky, vec2(atan(d.z, -d.x) / 6.2831853 * 4.0, clamp(asin(clamp(d.y, 0.0, 1.0)) / 0.95, 0.0, 1.0)), lod).rgb;
  return mix(mix(sTint(d, c), vec3(0.23, 0.29, 0.34) * sunLvl, sunWet * 0.85), vec3(0.16, 0.17, 0.17) * sunLvl, smoothstep(0.02, -0.12, d.y));
}`;
// 재질마다 다른 부분. n 면 방향, e 눈에서 그 자리로 가는 방향, sh 그림자(1 이면 해가 든다)
const KIND = {
  // 그림의 밝고 어두운 자리를 높낮이로 보고 면을 기울인다. 자갈과 벽돌에 해가 비스듬히 드는 느낌이 난다. 멀면 끈다
  bump: `
    float amp = 0.1 * smoothstep(34.0, 5.0, -sV.z), h0 = dot(texel, vec3(0.33)), hx = dot(texture2D(map, vMapUv + dFdx(vMapUv)).rgb, vec3(0.33)) - h0, hy = dot(texture2D(map, vMapUv + dFdy(vMapUv)).rgb, vec3(0.33)) - h0;
    vec3 px = dFdx(sW), py = dFdy(sW), r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1);
    vec3 up = abs(det) * n - sign(det) * amp * (hx * r1 + hy * r2); if (dot(up, up) > 0.0) n = normalize(up); ndl = max(0.0, dot(n, sunDir));`,
  leaf: 'n = normalize(vec3(0.0, 1.0, 0.0) + sunDir * 0.6); ndl = 0.62 + 0.3 * max(0.0, dot(e, -sunDir)); bias = 0.0009;',
};
const AFTER = {
  glass: `
    vec3 g = texel; float lum = dot(g, vec3(0.3, 0.6, 0.1)), pane = max(smoothstep(0.26, 0.08, lum) * smoothstep(1.35, 1.05, g.r / max(g.b, 0.002)), smoothstep(0.02, 0.09, g.b - g.r));
    vec2 cell = floor(vMapUv * vec2(12.0, 8.0)); vec3 m = normalize(n + (vec3(sHash(cell), sHash(cell + 7.0), sHash(cell + 3.0)) - 0.5) * 0.05), r = reflect(e, m);
    float f = 0.12 + 0.78 * pow(1.0 - max(0.0, dot(-e, n)), 3.0);
    c = mix(c, sSky(r, 1.0) + sunCol * 0.5 * pow(max(0.0, dot(r, sunDir)), 300.0) * 3.0 * sh * dry, pane * f);`,
  paint: `
    vec3 r = reflect(e, n); float f = step(0.001, diffuseColor.r + diffuseColor.g + diffuseColor.b) * (0.07 + 0.6 * pow(1.0 - max(0.0, dot(-e, n)), 4.0));  // 새까만 판은 차 밑 그늘이라 비추지 않는다
    c = mix(c, sSky(r, 3.0), f) + sunCol * 0.5 * pow(max(0.0, dot(r, sunDir)), 60.0) * 0.7 * sh * dry;
    #ifdef USE_COLOR
      c += sB * smoothstep(1.16, 1.19, max(sB.r, max(sB.g, sB.b))) * 1.6 * sunNight;  // 전조등과 후미등. 1.16 보다 밝게 칠한 자리
    #endif`,
  rail: `
    vec3 r = reflect(e, vec3(0.0, 1.0, 0.0)); c = mix(c, sSky(r, 2.0), n.y > 0.5 ? 0.35 + 0.5 * pow(1.0 - max(0.0, -e.y), 6.0) : 0.05) + sunCol * 0.5 * pow(max(0.0, dot(r, sunDir)), 24.0) * 0.8 * sh * dry;`,
  water: `
    vec2 q = sG * 0.35, w = vec2(sNoise(q + sunTime * 0.5) - sNoise(q.yx * 1.3 - sunTime * 0.4), sNoise(q * 1.7 + 9.0 - sunTime * 0.6) - sNoise(q.yx * 0.8 + sunTime * 0.3)) * 0.12 / (1.0 + length(sV) * 0.012);
    vec3 m = normalize(vec3(w.x, 1.0, w.y)), r = reflect(e, m); r.y = abs(r.y);
    c = mix(c * vec3(0.5, 0.62, 0.66), sSky(r, 1.5), 0.12 + 0.8 * pow(1.0 - max(0.0, dot(-e, m)), 3.0)) + sunCol * 0.5 * pow(max(0.0, dot(r, sunDir)), 90.0) * 1.2 * dry;`,
  // 불 켜진 창. 등 그림: 빨강 창 자리, 초록 창 번호(0 은 늘 켜짐), 파랑 가게. 건물마다 켜진 창이 다르다
  home: `
    vec2 gx = dFdx(vMapUv), gy = dFdy(vMapUv);  // 미분을 밖에서 해야 낮에 이 토막을 정말로 건너뛴다
    if (sunNight > 0.0) {
      vec3 k = textureGrad(sunLamp, vMapUv, gx, gy).rgb; float id = floor(k.g / max(k.r, 0.02) * 63.75 + 0.5), b = 0.0;
      #ifdef USE_COLOR
        b = floor(vColor.r / max(vColor.g, 0.01) * 260.0 + 0.5) + step(0.5, k.b) * floor(sB.r * 97.3);
      #endif
      float shop = step(0.5, k.b / max(k.r, 0.02)), part = mix(sunLit, sunOpen, shop), q = sHash(vec2(id * 3.7 + b * 1.3, b) + floor(vMapUv) * vec2(13.0, 7.0)), w = max(abs(gx.x) + abs(gy.x), abs(gx.y) + abs(gy.y));
      float on = id < 0.5 ? 1.0 : mix(step(q, part), part, smoothstep(0.06, 0.25, w)); vec3 tone = mix(vec3(1.0, 0.66, 0.33), vec3(0.86, 0.94, 1.0), max(step(0.62, fract(q * 17.0)), shop * 0.8));
      c += tone * k.r * on * (0.16 + 1.5 * dot(texel, vec3(0.33))) * (0.55 + 0.75 * fract(q * 41.0) + 0.3 * shop) * sunNight;
    }`,
  neon: 'c += diffuseColor.rgb * 0.95 * sunNight * step(0.0626, vMapUv.y) * step(sHash(floor(vMapUv * vec2(4.0, 16.0))), sunOpen);',  // 간판. 맨 아랫줄은 아파트 동 번호라 켜지 않는다
  porch: 'c += diffuseColor.rgb * vec3(0.55, 0.52, 0.46) * sunNight;',  // 승강장 불빛을 받는 지붕 안쪽
  glow: 'c = mix(c, diffuseColor.rgb * mix(1.5, 0.7, sunNight), sunTone);',  // 어두워도 보여야 하는 안내 표시
  bulb: 'c += texel * smoothstep(0.4, 0.75, dot(texel, vec3(0.33))) * 1.2 * sunNight;',  // 그림에서 하얀 자리가 등이다
  // 비가 오면 길바닥이 어두워지고 하늘이 비친다. 고인 자리는 더 또렷하다
  damp: `
    float pool = smoothstep(0.5, 0.72, sNoise(sG * 0.23) * 0.65 + sNoise(sG * 0.9) * 0.35), wetness = sunWet * n.y;
    c = mix(c * (1.0 - 0.42 * wetness), sSky(reflect(e, normalize(vec3(sNoise(sG * 6.0) - 0.5, 14.0 + 40.0 * pool, sNoise(sG.yx * 6.0) - 0.5))), 3.0 - 2.0 * pool), wetness * (0.05 + (0.35 + 0.5 * pool) * pow(1.0 - max(0.0, -e.y), 4.0)));`,
};
const GRAIN = {  // 넓은 바닥이 한 가지 색으로 보이지 않게 섞는 얼룩
  soil: 'float a = sNoise(sG * 0.035), b = sNoise(sG * 0.21 + 5.0); diffuseColor.rgb *= 0.74 + 0.36 * a + 0.2 * b; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.97, 0.68), smoothstep(0.55, 0.8, a * 0.6 + b * 0.5));',
  tar: 'float a = sNoise(sG * 0.05), b = sNoise(sG * 0.5 + 5.0), d = sNoise(sG * 3.0); diffuseColor.rgb *= 0.78 + 0.26 * a + 0.16 * b + 0.12 * d;',
};

// tags: 'leaf' 'glass' 'paint' 'rail' 'water' 'damp' 'soil' 'tar' 'home'(m.userData.lamp 가 등 그림) 'neon' 'bulb' 'porch' 'glow' 를 띄어 쓴다
export function sunlit(m, tags = '') {
  const list = tags.split(' ').filter(Boolean), pick = o => list.map(k => o[k] ?? '').join('\n'), before = m.onBeforeCompile, was = m.userData.key ?? '';
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); Object.assign(s.uniforms, U); if (m.userData.lamp) s.uniforms.sunLamp = { value: m.userData.lamp };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 sunMat; varying vec3 sV; varying vec3 sW; varying vec3 sS;\n#ifdef USE_COLOR\nvarying vec3 sB;\n#endif').replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_COLOR
        sB = color.rgb;
      #endif
      vec4 sq = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        sq = instanceMatrix * sq;
      #endif
      sq = modelMatrix * sq; sV = mvPosition.xyz; sW = sq.xyz; sS = (sunMat * sq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', '#include <map_fragment>\nvec3 texel = diffuseColor.rgb;').replace('#include <color_fragment>', '#include <color_fragment>\nsG = sW.xz - sunOrg.xz;\n{' + pick(GRAIN) + '}')
      .replace('#include <opaque_fragment>', `if (sunDay > 0.0) {
        vec3 n = normalize((vec4(normalize(cross(dFdx(sV), dFdy(sV))), 0.0) * viewMatrix).xyz), e = normalize((vec4(sV, 0.0) * viewMatrix).xyz); float ndl = max(0.0, dot(n, sunDir)), bias = 0.0001, dry = 1.0 - sunWet;
        ${pick(KIND)}
        float cloud = mix(0.62, 1.0, smoothstep(0.24, 0.46, sNoise(sG * 0.0021 + sunTime * 0.004) * 0.7 + sNoise(sG * 0.007) * 0.3));  // 구름 그늘
        float sh = cloud * (ndl > 0.0 && dry > 0.01 && sunCol.r > 0.0 ? sShade(n, bias) : 1.0);
        vec3 c = diffuseColor.rgb * (mix(sunDn, sunUp, n.y * 0.5 + 0.5) * (1.0 + 0.9 * sunWet) + sunCol * ndl * sh * dry);
        if (sunNight > 0.0) { vec3 q = sW - cameraPosition; float d = length(q); c += diffuseColor.rgb * vec3(1.0, 0.93, 0.8) * sunHead.w * smoothstep(0.80, 0.995, dot(q / d, sunHead.xyz)) * smoothstep(0.1, -0.03, q.y / d) / (1.0 + d * d / 420.0); }  // 우리 전조등
        ${pick(AFTER)}
        outgoingLight = mix(outgoingLight * mix(1.0, sunLvl, sunNight), c * (1.0 + 0.1 * c) / (1.0 + 0.32 * c), sunDay);
      }
      #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        float far = 1.0 - exp(-pow(vFogDepth / mix(150.0, mix(2000.0, 700.0, sunWet), sunDay), 1.25)); vec3 look = normalize((vec4(sV, 0.0) * viewMatrix).xyz), air = fogColor * (1.0 + vec3(0.28, 0.17, 0.02) * pow(max(0.0, dot(look, sunDir)), 5.0) * sunDay * (1.0 - sunWet) * (1.0 - sunTone)); if (sunTone > 0.0) air += sWarm(look) * sunTone * sunDay * (1.0 - sunWet);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, far);
      #endif`);
  };
  m.customProgramCacheKey = () => `sun ${tags} ${was}`;
  return m;
}
export function sunSky(m) {  // 하늘에 해와 그 둘레의 빛무리
  U.sunSky.value = m.map;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sD;').replace('#include <begin_vertex>', '#include <begin_vertex>\nsD = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 sD; uniform vec3 sunDir; uniform float sunDay, sunWet, sunDisc; uniform vec3 sunCol;' + TINT).replace('#include <opaque_fragment>', `vec3 d = normalize(sD); float k = max(0.0, dot(d, sunDir)); outgoingLight = sTint(d, outgoingLight / max(sunDay, 0.001)) * sunDay;
      { vec2 q = vec2(atan(d.z, d.x) * cos(floor(asin(d.y) * 90.0) / 90.0), asin(d.y)) * 90.0, i = floor(q); float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5); outgoingLight += vec3(0.5, 0.55, 0.65) * step(0.988, h) * smoothstep(0.22, 0.0, length(fract(q) - 0.5)) * smoothstep(0.15, 0.6, d.y) * smoothstep(0.7, 1.0, sunNight) * sunDay * (1.0 - sunWet); }  // 서울 하늘이라 별은 드물다
      outgoingLight = mix(outgoingLight, vec3(0.42, 0.45, 0.49) * sunLvl * (0.75 + 0.6 * outgoingLight.r) * sunDay, sunWet * 0.92);  // 비 오는 날은 온통 흐린 구름
      outgoingLight += sunCol * 0.51 * (0.16 * pow(k, 6.0) + 0.35 * pow(k, 60.0) + 3.0 * smoothstep(0.99985, 0.99995, k)) * sunDisc * sunDay * (1.0 - sunWet);
      #include <opaque_fragment>`);
  };
}

export function makeSun(renderer, scene) {
  const light = new THREE.DirectionalLight(0xffffff, 1), cam = light.shadow.camera, q = new THREE.Matrix4(), inv = new THREE.Matrix4(), c = new THREE.Vector3(), at = new THREE.Vector3(1e9, 0, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  light.castShadow = true; light.shadow.mapSize.set(SIZE, SIZE); Object.assign(cam, { left: -AREA, right: AREA, top: AREA, bottom: -AREA, near: 1, far: 1000 }); cam.updateProjectionMatrix(); scene.add(light, light.target);
  renderer.shadowMap.needsUpdate = true; renderer.render(scene, cam); U.sunMap.value = light.shadow.map.depthTexture; U.sunMat.value = light.shadow.matrix;  // 그림자 그림을 먼저 만들어 둔다. 없는 채로 읽으면 그리기가 막힌다
  let old = true; const aim = () => { q.lookAt(DIR, V3(), THREE.Object3D.DEFAULT_UP); inv.copy(q).invert(); old = true; }; aim(); daylight('day');
  return {
    time(mode, ms) { if (daylight(mode, ms)) aim(); },
    beam(x, y, z, w) { U.sunHead.value.set(x, y, z, w); },  // 우리 전조등의 방향과 세기
    size(h) { U.sunView.value = h; },
    redo() { old = true; },
    draw(x, z, h, day, wet, org) {  // 눈 자리와 달리는 방향
      U.sunDay.value = day; U.sunOrg.value = org; U.sunWet.value = wet; U.sunTime.value = performance.now() / 1000 % 1000;
      if (!day || !old && Math.hypot(x - at.x, z - at.z) < STEP) return;
      old = false; at.set(x, 0, z); c.set(x + Math.sin(h) * AHEAD, 0, z - Math.cos(h) * AHEAD).applyMatrix4(inv);
      const t = 2 * AREA / SIZE; c.x = Math.round(c.x / t) * t; c.y = Math.round(c.y / t) * t; c.applyMatrix4(q);  // 그림 칸에 맞춰 옮겨야 다시 그릴 때 가장자리가 안 떨린다
      light.target.position.copy(c); light.position.copy(c).addScaledVector(DIR, 560); light.target.updateMatrixWorld(); light.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
    },
  };
}

// 등불의 번진 빛. list: [x, y, z, 지름(m), 색]. 어두울 때만 보인다
const HALO = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float size; attribute vec3 color; uniform float sunNight, sunView, sunDay; varying vec3 vC;
    void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float px = size * projectionMatrix[1][1] * sunView * 0.5 / max(0.5, -p.z); gl_PointSize = clamp(px, 2.0, 220.0); vC = color * sunNight * sunDay * min(1.0, px / 2.0) * exp(p.z / 900.0) * smoothstep(1.0, 6.0, -p.z); if (sunNight * sunDay < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
  fragmentShader: `varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (0.9 * smoothstep(0.24, 0.06, r) + 0.3 * pow(max(0.0, 1.0 - r), 2.2)), 1.0);
    #include <colorspace_fragment>
  }`,
});
export function halos(list, max = list.length) {
  const g = new THREE.BufferGeometry(), c = new THREE.Color(); for (const [n, k] of [['position', 3], ['color', 3], ['size', 1]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(max * k), k));
  const o = new THREE.Points(g, HALO); o.userData.set = v => { v.forEach(([x, y, z, d, color], i) => { g.attributes.position.setXYZ(i, x, y, z); c.set(color); g.attributes.color.setXYZ(i, c.r, c.g, c.b); g.attributes.size.setX(i, d); }); g.setDrawRange(0, v.length); for (const n in g.attributes) g.attributes[n].needsUpdate = true; };
  o.userData.set(list); return o;
}
