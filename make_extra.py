# 모든 노선이 함께 쓰는 실제 자리: 산봉우리(높이가 적힌 것)와 버스길 옆 지하철 출입구를 지도에서 뽑아 game/data_extra.js 로 만든다.
# 실행: python make_extra.py   (make_geo.py 와 같은 것이 필요. 내려받는 것은 없다. 버스 노선을 새로 만들었으면 다시 돌린다)
# 자료: © OpenStreetMap contributors, ODbL
import json, pathlib, re
import numpy as np
from scipy.spatial import cKDTree
import make_geo as G

GAME = pathlib.Path(__file__).parent / "game"
tag = lambda k: f"map_extract(tags,'{k}')[1]"
rows = G.db.execute(f"""SELECT coalesce({tag('natural')}, {tag('railway')}), lon, lat, {tag('ele')}, {tag('ref')}, {tag('name')} FROM ST_ReadOSM('{G.PBF}')
    WHERE kind='node' AND lat BETWEEN 37.25 AND 38.0 AND lon BETWEEN 126.5 AND 127.8 AND ({tag('natural')}='peak' OR {tag('railway')} IN ('subway_entrance','station'))""").fetchall()
at = lambda lon, lat: ((lon - G.LON0) * 111320 * np.cos(np.radians(G.LAT0)), (lat - G.LAT0) * 110950)
peaks = []
for k, lon, lat, ele, _, _ in rows:
    e = re.match(r"\d+(\.\d+)?", ele or "")
    if k == "peak" and e and 60 < float(e[0]) < 1300: peaks.append([*map(round, at(lon, lat)), round(float(e[0]))])
halt = [(at(lon, lat), re.sub(r'\s*\(.*|역$', '', nm)) for k, lon, lat, _, _, nm in rows if k == "station" and nm]; near = cKDTree([p for p, _ in halt])  # 출구에 적을 역 이름은 가장 가까운 역에서
road = cKDTree(np.vstack([np.reshape(json.loads((GAME / f"geo/{n}.json").read_text(encoding="utf-8"))["path"], (-1, 2)) for n in (3217, 144, 2211)]))
exits = [[round(x, 1), round(y, 1), ref or "", halt[near.query((x, y))[1]][1]] for k, lon, lat, _, ref, _ in rows if k == "subway_entrance" for x, y in [at(lon, lat)] if road.query((x, y))[0] < 45]
towers = {k: [round(float(v)) for v in (*at(lon, lat), base)] for k, (lon, lat, base) in dict(namsan=(126.98823, 37.55117, 243), lotte=(127.10257, 37.51255, 20), sixty3=(126.94018, 37.51985, 12)).items()}
(GAME / "data_extra.js").write_text("// make_extra.py 가 만든다. © OpenStreetMap contributors, ODbL\n"
    f"export const PEAKS = {json.dumps(sorted(peaks), separators=(',', ':'))};  // [동, 북, 높이 m]\n"
    f"export const TOWERS = {json.dumps(towers)};  // [동, 북, 밑동 높이 m]. 자리와 높이는 알려진 값을 적었다\n"
    f"export const EXITS = {json.dumps(sorted(exits), separators=(',', ':'), ensure_ascii=False)};  // [동, 북, 출구 번호, 역]\n", encoding="utf-8", newline="\n")
assert len(peaks) > 100 and len(exits) > 50 and max(p[2] for p in peaks) > 800, (len(peaks), len(exits))
print("봉우리", len(peaks), "출입구", len(exits), "번호 있음", sum(bool(e[2]) for e in exits))
print(exits[::12])
