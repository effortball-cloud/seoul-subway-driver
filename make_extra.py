# 모든 노선이 함께 쓰는 실제 자리: 산봉우리(높이가 적힌 것)와 버스길 옆 지하철 출입구를 지도에서 뽑아 game/data_extra.js 로 만든다.
# 버스길 위를 가로지르는 고가도로·철교·육교 가운데 geo/<노선>.json 에 빠진 것도 채운다.
# 실행: python make_extra.py   (make_geo.py 와 같은 것이 필요. 내려받는 것은 없다. 버스 노선을 새로 만들었으면 다시 돌린다)
# 자료: © OpenStreetMap contributors, ODbL
import json, pathlib, re
import numpy as np
from scipy.spatial import cKDTree
import make_geo as G

GAME = pathlib.Path(__file__).parent / "game"; BUS = (3217, 144, 2211, 145, 2112)
tag = lambda k: f"map_extract(tags,'{k}')[1]"
rows = G.db.execute(f"""SELECT coalesce({tag('natural')}, {tag('railway')}), lon, lat, {tag('ele')}, {tag('ref')}, {tag('name')} FROM ST_ReadOSM('{G.PBF}')
    WHERE kind='node' AND lat BETWEEN 37.25 AND 38.0 AND lon BETWEEN 126.5 AND 127.8 AND ({tag('natural')}='peak' OR {tag('railway')} IN ('subway_entrance','station'))""").fetchall()
at = lambda lon, lat: ((lon - G.LON0) * 111320 * np.cos(np.radians(G.LAT0)), (lat - G.LAT0) * 110950)
peaks = []
for k, lon, lat, ele, _, _ in rows:
    e = re.match(r"\d+(\.\d+)?", ele or "")
    if k == "peak" and e and 60 < float(e[0]) < 1300: peaks.append([*map(round, at(lon, lat)), round(float(e[0]))])
halt = [(at(lon, lat), re.sub(r'\s*\(.*|역$', '', nm)) for k, lon, lat, _, _, nm in rows if k == "station" and nm]; near = cKDTree([p for p, _ in halt])  # 출구에 적을 역 이름은 가장 가까운 역에서
road = cKDTree(np.vstack([np.reshape(json.loads((GAME / f"geo/{n}.json").read_text(encoding="utf-8"))["path"], (-1, 2)) for n in BUS]))
exits = [[round(x, 1), round(y, 1), ref or "", halt[near.query((x, y))[1]][1]] for k, lon, lat, _, ref, _ in rows if k == "subway_entrance" for x, y in [at(lon, lat)] if road.query((x, y))[0] < 45]
towers = {k: [round(float(v)) for v in (*at(lon, lat), base)] for k, (lon, lat, base) in dict(namsan=(126.98823, 37.55117, 243), lotte=(127.10257, 37.51255, 20), sixty3=(126.94018, 37.51985, 12)).items()}
G.load((37.40, 37.70, 126.92, 127.16))
# 버스길 옆 성문과 성벽. [가운데 동, 북, 긴 쪽 방향(라디안), 돌축대 반 길이, 반 폭, 높이, 누각 층들, 옹성]: 자리와 방향과 옹성 모양은 지도, 높이와 누각 크기는 어림
gates = [[849, 2342, 1.648, 21, 7.2, 7, [[9.5, 4.4, 7, 10.4, 3.4, 5, None], [8, 3.4, 13.4, 15.6, 3.4, 4.2, 7]], [861, 2347.5, 21.5, 6.5, 1.48, -1.85, 6]],  # 흥인지문
         [341.5, 4211.5, 1.951, 5.6, 4, 5, [[4.4, 2.5, 5, 7.6, 2.4, 3, 3.6]], None]]  # 혜화문
walls = [[int(v) for v in np.round(G.dp(p, 1)).ravel()] for (r,) in G.db.execute(f"SELECT refs FROM ways WHERE {tag('barrier')}='city_wall' OR {tag('historic')}='citywalls'").fetchall() for p in [G.xy(r)] if len(p) > 1 and road.query(p)[0].min() < 100]
(GAME / "data_extra.js").write_text("// make_extra.py 가 만든다. © OpenStreetMap contributors, ODbL\n"
    f"export const PEAKS = {json.dumps(sorted(peaks), separators=(',', ':'))};  // [동, 북, 높이 m]\n"
    f"export const TOWERS = {json.dumps(towers)};  // [동, 북, 밑동 높이 m]. 자리와 높이는 알려진 값을 적었다\n"
    f"export const EXITS = {json.dumps(sorted(exits), separators=(',', ':'), ensure_ascii=False)};  // [동, 북, 출구 번호, 역]\n"
    f"export const GATES = {json.dumps(gates)};  // 성문. 값의 뜻은 make_extra.py\n"
    f"export const WALLS = {json.dumps(walls, separators=(',', ':'))};  // 성벽 [동, 북, 동, 북, ...]\n", encoding="utf-8", newline="\n")
assert len(peaks) > 100 and len(exits) > 50 and max(p[2] for p in peaks) > 800, (len(peaks), len(exits))
print("봉우리", len(peaks), "출입구", len(exits), "번호 있음", sum(bool(e[2]) for e in exits))
print(exits[::12])

# 버스길 위의 고가도로·철교·육교: 자리와 이어지는 모양은 지도, 높이는 어림
OURS = {(145, 14901): 2, (144, 17698): 2}  # 성수대교와 한남대교는 두 층 높이라 강변북로가 그 아래로 지난다
FOOT = ("footway", "pedestrian", "cycleway"); WIDE = {"motorway": 13, "trunk": 14, "primary": 13, "secondary": 16, "tertiary": 11, "service": 6}
fine = lambda p: np.vstack([a + (b - a) * np.linspace(0, 1, max(2, int(np.hypot(*(b - a)) // 2) + 1))[:, None] for a, b in zip(p, p[1:])])
ways = G.db.execute(f"SELECT tags, refs FROM ways WHERE {tag('bridge')} IS NOT NULL AND {tag('bridge')}<>'no' AND ({tag('highway')} IS NOT NULL OR {tag('railway')} IN ('rail','subway'))").fetchall()
link = {"rail": {}, "road": {}}
for rail, r in G.db.execute(f"SELECT {tag('railway')} IS NOT NULL, refs FROM ways WHERE ({tag('railway')} IN ('rail','subway') OR {tag('highway')} LIKE '%_link') AND coalesce({tag('tunnel')},'no')='no'").fetchall():
    for a in (r, r[::-1]): link["rail" if rail else "road"].setdefault(a[0], []).append(a)
def along(r, net):  # 철교와 진출입로의 양 끝에서 이어지는 길을 300 m 까지 잇는다
    for _ in range(2):
        r = list(r)[::-1]; far = 0
        while far < 300:
            last = G.xy(r[-2:]); go = [(q, G.xy(q[:2])) for q in net.get(r[-1], []) if q[1] not in r]
            go = [(np.dot(last[1] - last[0], p[1] - p[0]) / np.hypot(*(last[1] - last[0])) / max(np.hypot(*(p[1] - p[0])), .1), q) for q, p in go if len(p) == 2]
            if len(last) < 2 or not go or max(go, key=lambda v: v[0])[0] < .9: break
            q = max(go, key=lambda v: v[0])[1]; far += np.hypot(*np.diff(G.xy(q), axis=0).T).sum(); r += q[1:]
    return r
for no in BUS:
    f = GAME / f"geo/{no}.json"; J = json.loads(f.read_text(encoding="utf-8")); P = np.reshape(J["path"], (-1, 2)); T = cKDTree(P); H = np.gradient(P, axis=0); H /= np.hypot(*H.T)[:, None]; new = []
    old = [fine(np.reshape(r[2:], (-1, 2)).astype(float)) for r in J["r"] if r[1]]
    for t, r in ways:
        p = G.xy(r); kind = t.get("highway", "rail").replace("_link", ""); foot = kind in FOOT
        if len(p) < 2 or not (foot or kind in WIDE or kind == "rail"): continue
        z = fine(p); d, k = T.query(z); m = d.argmin(); s = int(k[m] * 2); side = ((z - P[k]) * np.stack([H[k][:, 1], -H[k][:, 0]], 1)).sum(1)[d < 60]
        if d[m] > 3 or min(-side.min(), side.max()) < (4 if foot else 9): continue
        ours = next((OURS.get((no, a), 1) for a, b in J["br"] if a - 15 < s < b + 15), 0)
        if int(G.num(t.get("layer")) or 1) <= ours or any(cKDTree(o).query(z[max(0, m - 8):m + 9])[0].max() < 3 for o in old): continue
        if kind == "rail" or "_link" in t.get("highway", ""): p = G.xy(along(r, link["rail" if kind == "rail" else "road"])); q = np.hypot(*(p - P[k[m]]).T) < 320; p = p[q]
        new.append([3 if foot else 4 if kind == "rail" else 8 if "_link" in t.get("highway", "") else WIDE[kind], 2 if foot else 1, *(int(v) for v in np.round(G.dp(p, .5)).ravel())]); old.append(fine(p)); print(no, "길 위로 지나는 것", s, t.get("name", ""), kind, "길이", round(np.hypot(*np.diff(p, axis=0).T).sum()))
    if new: J["r"] += new; f.write_text(json.dumps(J, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
