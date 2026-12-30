// 한낮 바깥의 빛: 해 방향의 진짜 그림자, 햇빛과 하늘빛, 유리·차·레일·물에 비치는 하늘, 먼 공기.
// 그림자 그림은 매 화면이 아니라 STEP 미터를 갈 때마다 한 번 그린다. 폰에서도 부담이 적다
import * as THREE from './vendor/three.module.min.js';

const AREA = 170, AHEAD = 115, STEP = 14, SIZE = 2048;  // 그림자가 있는 네모의 반 변, 눈앞으로 당긴 거리, 다시 그리는 간격(m), 그림 크기
const DIR = new THREE.Vector3(0.45, 0.8, 0.89).normalize();  // 남남동, 높이 약 39도
const U = {
  sunMap: { value: null }, sunMat: { value: new THREE.Matrix4() }, sunDir: { value: DIR }, sunDay: { value: 0 }, sunWet: { value: 0 }, sunOrg: { value: new THREE.Vector3() }, sunTime: { value: 0 }, sunSky: { value: null },
};
const HEAD = `
uniform highp sampler2DShadow sunMap; uniform mat4 sunMat; uniform vec3 sunDir, sunOrg; uniform float sunDay, sunWet, sunTime; uniform sampler2D sunSky;
varying vec3 sV; varying vec3 sW; varying vec3 sS;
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
  return mix(mix(c, vec3(0.23, 0.29, 0.34), sunWet * 0.85), vec3(0.16, 0.17, 0.17), smoothstep(0.02, -0.12, d.y));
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
    c = mix(c, sSky(r, 1.0) + vec3(1.0, 0.9, 0.7) * pow(max(0.0, dot(r, sunDir)), 300.0) * 3.0 * sh * dry, pane * f);`,
  paint: `
    vec3 r = reflect(e, n); float f = step(0.001, diffuseColor.r + diffuseColor.g + diffuseColor.b) * (0.07 + 0.6 * pow(1.0 - max(0.0, dot(-e, n)), 4.0));  // 새까만 판은 차 밑 그늘이라 비추지 않는다
    c = mix(c, sSky(r, 3.0), f) + vec3(1.0, 0.93, 0.8) * pow(max(0.0, dot(r, sunDir)), 60.0) * 0.7 * sh * dry;`,
  rail: `
    vec3 r = reflect(e, vec3(0.0, 1.0, 0.0)); c = mix(c, sSky(r, 2.0), n.y > 0.5 ? 0.35 + 0.5 * pow(1.0 - max(0.0, -e.y), 6.0) : 0.05) + vec3(1.0, 0.9, 0.7) * pow(max(0.0, dot(r, sunDir)), 24.0) * 0.8 * sh * dry;`,
  water: `
    vec2 q = sG * 0.35, w = vec2(sNoise(q + sunTime * 0.5) - sNoise(q.yx * 1.3 - sunTime * 0.4), sNoise(q * 1.7 + 9.0 - sunTime * 0.6) - sNoise(q.yx * 0.8 + sunTime * 0.3)) * 0.12 / (1.0 + length(sV) * 0.012);
    vec3 m = normalize(vec3(w.x, 1.0, w.y)), r = reflect(e, m); r.y = abs(r.y);
    c = mix(c * vec3(0.5, 0.62, 0.66), sSky(r, 1.5), 0.12 + 0.8 * pow(1.0 - max(0.0, dot(-e, m)), 3.0)) + vec3(1.0, 0.9, 0.7) * pow(max(0.0, dot(r, sunDir)), 90.0) * 1.2 * dry;`,
  // 비가 오면 길바닥이 어두워지고 하늘이 비친다. 고인 자리는 더 또렷하다
  damp: `
    float pool = smoothstep(0.5, 0.72, sNoise(sG * 0.23) * 0.65 + sNoise(sG * 0.9) * 0.35), wetness = sunWet * n.y;
    c = mix(c * (1.0 - 0.42 * wetness), sSky(reflect(e, normalize(vec3(sNoise(sG * 6.0) - 0.5, 14.0 + 40.0 * pool, sNoise(sG.yx * 6.0) - 0.5))), 3.0 - 2.0 * pool), wetness * (0.05 + (0.35 + 0.5 * pool) * pow(1.0 - max(0.0, -e.y), 4.0)));`,
};
const GRAIN = {  // 넓은 바닥이 한 가지 색으로 보이지 않게 섞는 얼룩
  soil: 'float a = sNoise(sG * 0.035), b = sNoise(sG * 0.21 + 5.0); diffuseColor.rgb *= 0.74 + 0.36 * a + 0.2 * b; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.97, 0.68), smoothstep(0.55, 0.8, a * 0.6 + b * 0.5));',
  tar: 'float a = sNoise(sG * 0.05), b = sNoise(sG * 0.5 + 5.0), d = sNoise(sG * 3.0); diffuseColor.rgb *= 0.78 + 0.26 * a + 0.16 * b + 0.12 * d;',
};

// tags: 'leaf' 'glass' 'paint' 'rail' 'water' 'damp' 'soil' 'tar' 를 띄어 쓴다
export function sunlit(m, tags = '') {
  const list = tags.split(' ').filter(Boolean), pick = o => list.map(k => o[k] ?? '').join('\n'), before = m.onBeforeCompile, was = m.userData.key ?? '';
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 sunMat; varying vec3 sV; varying vec3 sW; varying vec3 sS;').replace('#include <project_vertex>', `#include <project_vertex>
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
        float sh = cloud * (ndl > 0.0 && dry > 0.01 ? sShade(n, bias) : 1.0);
        vec3 c = diffuseColor.rgb * (mix(vec3(0.27, 0.25, 0.23), vec3(0.34, 0.42, 0.56), n.y * 0.5 + 0.5) * (1.0 + 0.9 * sunWet) + vec3(1.95, 1.68, 1.28) * ndl * sh * dry);
        ${pick(AFTER)}
        outgoingLight = mix(outgoingLight, c * (1.0 + 0.1 * c) / (1.0 + 0.32 * c), sunDay);
      }
      #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        float far = 1.0 - exp(-pow(vFogDepth / mix(150.0, mix(2000.0, 700.0, sunWet), sunDay), 1.25)); vec3 air = fogColor * (1.0 + vec3(0.28, 0.17, 0.02) * pow(max(0.0, dot(normalize((vec4(sV, 0.0) * viewMatrix).xyz), sunDir)), 5.0) * sunDay * (1.0 - sunWet));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, far);
      #endif`);
  };
  m.customProgramCacheKey = () => `sun ${tags} ${was}`;
  return m;
}
export function sunSky(m) {  // 하늘에 해와 그 둘레의 빛무리
  U.sunSky.value = m.map;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { sunDir: U.sunDir, sunDay: U.sunDay, sunWet: U.sunWet });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sD;').replace('#include <begin_vertex>', '#include <begin_vertex>\nsD = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 sD; uniform vec3 sunDir; uniform float sunDay, sunWet;').replace('#include <opaque_fragment>', `float k = max(0.0, dot(normalize(sD), sunDir)); outgoingLight = mix(outgoingLight, vec3(0.42, 0.45, 0.49) * (0.75 + 0.6 * outgoingLight.r), sunWet * 0.92);  // 비 오는 날은 온통 흐린 구름
      outgoingLight += vec3(1.0, 0.88, 0.66) * (0.16 * pow(k, 6.0) + 0.35 * pow(k, 60.0) + 3.0 * smoothstep(0.99985, 0.99995, k)) * sunDay * (1.0 - sunWet);
      #include <opaque_fragment>`);
  };
}

export function makeSun(renderer, scene) {
  const light = new THREE.DirectionalLight(0xffffff, 1), cam = light.shadow.camera, q = new THREE.Matrix4().lookAt(DIR, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP), inv = q.clone().invert(), c = new THREE.Vector3(), at = new THREE.Vector3(1e9, 0, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  light.castShadow = true; light.shadow.mapSize.set(SIZE, SIZE); Object.assign(cam, { left: -AREA, right: AREA, top: AREA, bottom: -AREA, near: 1, far: 1000 }); cam.updateProjectionMatrix(); scene.add(light, light.target);
  renderer.shadowMap.needsUpdate = true; renderer.render(scene, cam); U.sunMap.value = light.shadow.map.depthTexture; U.sunMat.value = light.shadow.matrix;  // 그림자 그림을 먼저 만들어 둔다. 없는 채로 읽으면 그리기가 막힌다
  let old = true;
  return {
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
