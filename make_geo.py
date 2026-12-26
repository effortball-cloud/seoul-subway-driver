# 실제 선로 모양·터널/지상 구간·물·건물·길을 OpenStreetMap 한국 원본에서 뽑아 game/geo/<노선>.json 으로 만든다.
# 실행: python make_geo.py [노선번호]   (duckdb 와 spatial 확장 필요. 내려받는 것은 없다)
# 자료: © OpenStreetMap contributors, ODbL
import json, math, pathlib, re, sys
import cv2
import duckdb
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

PBF = (pathlib.Path.home() / "데이터창고/지도/OSM/south-korea-latest.osm.pbf").as_posix()  # https://download.geofabrik.de/asia/south-korea.html
HERE = pathlib.Path(__file__).parent
OUT = HERE / "game" / "geo"
ROUTE = {2: 4729409, 4: 2718884, 63: 5993212, 1: 16850861, 3: 443803}   # 내선순환, 불암산 → 오이도, 문산 → 용문, 연천 → 인천, 대화 → 오금
SEOUL = (37.42, 37.74, 126.74, 127.30)  # 한강 조각이 잘리지 않게 넉넉히
BOX = {2: SEOUL, 4: SEOUL, 63: (37.42, 37.92, 126.68, 127.66), 1: (37.42, 38.13, 126.58, 127.12), 3: (37.42, 37.74, 126.70, 127.30)}
LINES = {l["id"]: l for l in json.loads((HERE / "game" / "data.js").read_text(encoding="utf-8").split("export const LINES = ")[1].rstrip().rstrip(";"))}
STEP = 10      # 선로 점 간격(m)
NEAR, FAR = 260, 900  # 건물: 가까운 것은 모두, 먼 것은 30 m 넘는 것만

db = duckdb.connect(); db.execute("LOAD spatial")
LAT0, LON0 = 37.55, 127.0

def load(box):  # 이 네모 안의 점·길·관계를 읽는다
    global ids, NX, NY
    a, b, c, d = box
    db.execute(f"CREATE OR REPLACE TABLE nodes AS SELECT id, lat, lon, tags FROM ST_ReadOSM('{PBF}') WHERE kind='node' AND lat BETWEEN {a} AND {b} AND lon BETWEEN {c} AND {d}")
    db.execute(f"CREATE OR REPLACE TABLE ways AS SELECT id, tags, refs FROM ST_ReadOSM('{PBF}') WHERE kind='way' AND refs[1] IN (SELECT id FROM nodes)")
    db.execute(f"CREATE OR REPLACE TABLE rels AS SELECT id, tags, refs, ref_types, ref_roles FROM ST_ReadOSM('{PBF}') WHERE kind='relation'")
    ids, lat, lon = (np.array(x) for x in zip(*db.execute("SELECT id, lat, lon FROM nodes ORDER BY id").fetchall()))
    NX, NY = (lon - LON0) * 111320 * math.cos(math.radians(LAT0)), (lat - LAT0) * 110950  # 동쪽·북쪽(m)

def xy(refs):
    r = np.asarray(refs); k = np.searchsorted(ids, r); k[k == len(ids)] = 0
    ok = ids[k] == r
    return np.stack([NX[k[ok]], NY[k[ok]]], 1)

def rings(refs):  # 끊어진 조각들을 고리로 잇는다
    parts, out = [list(r) for r in refs if len(r) > 1], []
    while parts:
        cur = parts.pop()
        while cur[0] != cur[-1]:
            k = next((i for i, p in enumerate(parts) if cur[-1] in (p[0], p[-1])), None)
            if k is None: break
            p = parts.pop(k); cur += (p if p[0] == cur[-1] else p[::-1])[1:]
        out.append(cur)
    return out

def dp(p, tol):  # 더글러스-포이커 단순화
    if len(p) < 3: return p
    u, v = p[0], p[-1]; w = v - u; n = math.hypot(*w)
    dist = np.abs(w[0] * (p[:, 1] - u[1]) - w[1] * (p[:, 0] - u[0])) / n if n > 1e-6 else np.hypot(*(p - u).T)
    k = int(dist.argmax())
    return p[[0, -1]] if dist[k] < tol else np.vstack([dp(p[:k + 1], tol)[:-1], dp(p[k:], tol)])

def inside(poly, pts):
    x, y = pts.T; r = np.zeros(len(pts), bool); q = np.roll(poly, 1, 0)
    for (x1, y1), (x2, y2) in zip(poly, q):
        if y1 != y2: r ^= ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
    return r

def spans(o):  # 참인 구간들의 [첫 칸, 마지막 다음 칸]
    e = np.flatnonzero(np.diff(np.r_[0, np.asarray(o).astype(int), 0])); return list(zip(e[::2], e[1::2]))

def tidy(o, hole, bit):  # hole m 보다 짧은 거짓과 bit m 보다 짧은 참을 없앤다(5 m 칸)
    o = o.copy()
    for i, j in spans(~o):
        if (j - i) * 5 < hole and i and j < len(o): o[i:j] = True
    for i, j in spans(o):
        if (j - i) * 5 < bit: o[i:j] = False
    return o

def num(s):
    m = re.match(r"\s*([\d.]+)", s or ""); return float(m[1]) if m else None

def height(t, area):
    h = num(t.get("height"))
    if h: return min(h, 560)
    n = num(t.get("building:levels"))
    if n: return min(n, 130) * 3.1 + 1
    k = t["building"]  # shortcut: 층수가 없는 건물은 쓰임과 넓이로 어림한다. 국토부 건물 높이 자료를 구하면 바꾼다
    if k in ("apartments",) and area > 350: return 42
    if k in ("house", "detached", "hut", "shed", "garage", "roof"): return 6
    return 10 if area < 200 else 14 if area < 600 else 18

def around(no, f, o, ground, close=13.5, mine=(), hits=lambda p: False, skip=lambda i, t, p: False):  # 노선 둘레의 건물·물·녹지·길·옆 선로. 버스는 자기 찻길 자리(mine)를 비우고 같은 길(skip)을 뺀다
    of = f[o]; ot = cKDTree(of); tt = cKDTree(f[~o]); lo, hi = of.min(0) - 1000, of.max(0) + 1000
    def near(poly, r): return ot.query(poly)[0].min() < r
    B, W, G, R = [], [], [], []
    for t, r in db.execute("SELECT tags, refs FROM ways WHERE map_extract(tags,'building')[1] IS NOT NULL AND len(refs) > 3").fetchall():
        poly = xy(r)
        if len(poly) < 4 or (poly[0] < lo).any() or (poly[0] > hi).any() or t["building"] in ("train_station", "no", "roof", "bridge"): continue
        dense = np.vstack([u + (v - u) * np.linspace(0, 1, max(2, int(np.hypot(*(v - u)) // 5) + 1))[:, None] for u, v in zip(poly, poly[1:])])  # 긴 벽이 선로를 가로지르는지도 본다
        dist = ot.query(dense)[0].min()
        if dist > FAR or dist < close or tt.query(dense)[0].min() < 14 or hits(dense): continue  # 터널 바로 위 건물은 뺀다
        x, y = poly[:-1].T; area = abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2
        h = height(t, area)
        if area < 25 or (dist > NEAR and h < 30): continue
        poly = dp(poly, 0.8)[:-1]
        if len(poly) < 3: continue
        kind = 0 if t["building"] in ("apartments", "dormitory") or (h > 36 and t["building"] == "residential") else 1 if h > 32 else 2 if area > 320 or t["building"] in ("commercial", "retail", "office", "public", "school", "industrial") else 3
        B.append([round(h), kind, *(int(v) for v in np.round(poly * 10).ravel())])
    polys = [(t, [r]) for t, r in db.execute("SELECT tags, refs FROM ways WHERE refs[1]=refs[len(refs)] AND (map_extract(tags,'natural')[1] IN ('water','wood') OR map_extract(tags,'waterway')[1]='riverbank' OR map_extract(tags,'leisure')[1] IN ('park','garden','pitch') OR map_extract(tags,'landuse')[1] IN ('grass','forest','recreation_ground'" + (",'farmland','meadow','orchard','cemetery'" if ground else "") + "))").fetchall()]
    for t, rr, ty, ro in db.execute("SELECT tags, refs, ref_types, ref_roles FROM rels WHERE map_extract(tags,'type')[1]='multipolygon' AND (map_extract(tags,'natural')[1]='water' OR map_extract(tags,'leisure')[1]='park')").fetchall():
        outer = [w for r, k, z in zip(rr, ty, ro) if k == "way" and z != "inner" for w in [db.execute(f"SELECT refs FROM ways WHERE id={r}").fetchone()] if w]
        if outer: polys.append((t, rings([w[0] for w in outer])))
    for t, rs in polys:
        water = t.get("natural") == "water" or t.get("waterway") == "riverbank"
        for r in rs:
            poly = xy(r)
            if len(poly) < 4 or not near(poly, 1500 if water else 400): 
                if len(poly) < 4 or not (water and inside(poly, of[::20]).any()): continue
            hit = inside(poly, of) if water else None
            poly = dp(np.vstack([poly, poly[:1]]) if (poly[0] != poly[-1]).any() else poly, 6 if water else 3)[:-1]
            if len(poly) < 3: continue
            (W if water else G).append([int(v) for v in np.round(poly).ravel()])
    WIDTH = {"motorway": 22, "trunk": 24, "primary": 22, "secondary": 16, "tertiary": 11, "residential": 6, "unclassified": 6}
    alley = []
    for t, r, i in db.execute("SELECT tags, refs, id FROM ways WHERE map_extract(tags,'highway')[1] IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified') ORDER BY id").fetchall():
        poly = xy(r)
        if len(poly) < 2 or t.get("tunnel") == "yes" or skip(i, t, poly): continue
        k = t["highway"]
        if not near(poly, 200 if WIDTH[k] < 10 else 600): continue
        w = WIDTH[k] * (0.6 if t.get("oneway") == "yes" else 1)
        R.append([round(w), int(t.get("bridge", "no") != "no"), *(int(v) for v in np.round(dp(poly, 1)).ravel())])
        if not ground and R[-1][0] <= 8 or k == "residential": alley.append(R[-1])  # 시골길에는 집을 늘어세우지 않는다
    Y = []  # 옆에 나란한 다른 선로(차량기지와 역 구내)
    for t, r in db.execute("SELECT tags, refs FROM ways WHERE map_extract(tags,'railway')[1]='rail'").fetchall() if ground else []:
        poly = xy(r)
        if len(poly) < 2 or t.get("tunnel") == "yes" or t.get("bridge", "no") != "no": continue
        z = np.vstack([u + (v - u) * np.linspace(0, 1, max(2, int(np.hypot(*(v - u)) // 10) + 1))[:, None] for u, v in zip(poly, poly[1:])]); far = ot.query(z)[0]
        for i, j in spans((far > 7.5) & (far < 250)):
            if j - i > 3: Y.append([int(v) for v in np.round(dp(z[i:j], .5) * 10).ravel()])
    # 지도에 건물이 안 그려진 주택가 골목은 낮은 건물로 어림해 채운다(실제 건물이 아니다)
    lo2 = of.min(0) - NEAR - 60; dim = ((of.max(0) + NEAR + 60 - lo2) / 2).astype(int) + 1; busy = np.zeros((dim[1], dim[0]), np.uint8)  # 2 m 칸 지도: 이미 쓰는 땅
    px = lambda a: ((np.asarray(a, float).reshape(-1, 2) - lo2) / 2).round().astype(np.int32)
    for z in W + G: cv2.fillPoly(busy, [px(z)], 1)
    for x in B: cv2.fillPoly(busy, [px(np.array(x[2:]) / 10)], 1); cv2.polylines(busy, [px(np.array(x[2:]) / 10)], True, 1, 3)
    for x in R: cv2.polylines(busy, [px(x[2:])], False, 1, max(1, round((x[0] + 3) / 2)))
    for z in mine: cv2.fillPoly(busy, [px(z)], 1)
    rnd, made = np.random.default_rng(no), 0
    for w, _, *z in alley:
        z = np.array(z, float).reshape(-1, 2)
        for u, v in zip(z, z[1:]):
            L = math.hypot(*(v - u)); d = (v - u) / max(L, 1); nrm = np.array([-d[1], d[0]])
            for k in np.arange(7, L - 6, 13):
                for side in (-1, 1):
                    a_, b_ = rnd.uniform(4.6, 5.8), rnd.uniform(4.2, 5.2); c = u + d * k + nrm * side * (w / 2 + 3 + b_)
                    if not 21 < ot.query(c)[0] < NEAR or tt.query(c)[0] < 21: continue
                    box = np.array([c + d * a_ * i + nrm * b_ * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]); q_ = px(box); x0, y0 = q_.min(0); one = np.zeros((q_[:, 1].max() - y0 + 1, q_[:, 0].max() - x0 + 1), np.uint8)
                    cv2.fillPoly(one, [q_ - [x0, y0]], 1); here = busy[y0:y0 + one.shape[0], x0:x0 + one.shape[1]]
                    if here.shape != one.shape or (here & one).any(): continue
                    here |= one; B.append([int(rnd.choice([7, 10, 13, 13, 16])), 3 if rnd.random() < .75 else 2, *(int(v_) for v_ in np.round(box * 10).ravel())]); made += 1
    print("  어림으로 채운 낮은 건물", made)
    return B, W, G, R, Y

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True); loaded = None
    for no, rid in ROUTE.items():
        if sys.argv[1:] and str(no) not in sys.argv[1:]: continue
        if loaded != BOX[no]: loaded = BOX[no]; load(loaded)
        line = LINES[no]; st = line["st"]
        ground = any(x.get("low") for x in st)  # 땅 위를 달리는 노선(1·3호선과 경의중앙선). 나머지 노선의 바깥은 모두 고가다
        refs, ty = db.execute(f"SELECT refs, ref_types FROM rels WHERE id={rid}").fetchone()
        ways = [w for r, t in zip(refs, ty) if t == "way" for w in db.execute(f"SELECT tags, refs FROM ways WHERE id={r}").fetchall() if w[0].get("railway") not in (None, "platform")]
        chain, op, hi = [], [], []
        for k, (t, r) in enumerate(ways):  # 순서대로 이어 붙이며 방향을 맞춘다
            if k == 0: r = r if r[-1] in (ways[1][1][0], ways[1][1][-1]) else r[::-1]
            elif r[0] != chain[-1]: r = r[::-1]
            assert k == 0 or r[0] == chain[-1], (no, k)
            r = r if k == 0 else r[1:]
            chain += r; op += [t.get("tunnel") != "yes"] * len(r); hi += [t.get("bridge", "no") != "no"] * len(r)
        p = xy(chain); assert len(p) == len(chain) or no == 4; op = np.array(op[:len(p)])
        stops = {}
        for r, t in zip(refs, ty):
            if t == "node":
                x = db.execute(f"SELECT tags, lon, lat FROM nodes WHERE id={r}").fetchone()
                if x: stops[re.sub(r"역$|\(.*\)", "", x[0].get("name", ""))] = ((x[1] - LON0) * 111320 * math.cos(math.radians(LAT0)), (x[2] - LAT0) * 110950)
        if ground: assert len(stops) == len(st); stops = dict(zip((x["name"] for x in st), stops.values()))  # 이름이 빠진 정차점(가좌)이 있어 순서로 맞춘다
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        if line["loop"]: total = s[-1]
        q = np.arange(0, s[-1], 5.0)
        f = np.stack([np.interp(q, s, p[:, i]) for i in (0, 1)], 1)
        f = gaussian_filter1d(f, 5, axis=0, mode="wrap" if line["loop"] else "nearest")  # 꺾인 점을 25 m 폭으로 부드럽게
        k = np.minimum(np.searchsorted(s, q, side="left"), len(op) - 1); o = op[k]; h_ = np.array(hi[:len(p)])[k]
        if ground: o = tidy(o, 70, 40)
        tree = cKDTree(f); at = []
        for x in st:
            pos = stops.get(x["name"]) or stops.get(re.sub(r"역$", "", x["name"]))
            if pos is None: print("  정차점 없음", x["name"]); pos = ((x["pos"][1] - LON0) * 111320 * math.cos(math.radians(LAT0)), (x["pos"][0] - LAT0) * 110950)
            dd, k = tree.query(pos); at.append(q[k]); x["off"] = dd
        # 지도의 정차점과 공식 좌표가 서로 100 m쯤 어긋난다. 둘의 가운데를 잡되 역 사이 거리는 공식 역간거리에 맞춘다(최소제곱)
        n = len(st); m = n if line["loop"] else n - 1; D = s[-1]; mark = np.array(at)
        for i, x in enumerate(st):
            c = np.array([(x["pos"][1] - LON0) * 111320 * math.cos(math.radians(LAT0)), (x["pos"][0] - LAT0) * 110950])
            at[i] += ((q[tree.query(c)[1]] - at[i] + D / 2) % D - D / 2) / 2
        un = np.unwrap(np.array(at) * 2 * np.pi / D) * D / 2 / np.pi if line["loop"] else np.array(at)
        A, y = np.zeros((m + n, n)), np.zeros(m + n)
        for i in range(m): A[i, (i + 1) % n] = 1; A[i, i] = -1; y[i] = st[i]["dist"] - (D if i == n - 1 else 0)
        A[m:] = np.eye(n) * 0.35; y[m:] = un * 0.35
        fit = np.linalg.lstsq(A, y, rcond=None)[0]
        print("  정차 위치 옮긴 거리 최대", round(np.abs(fit - un).max()))
        at = [float(v % D) if line["loop"] else float(max(0, v)) for v in fit]
        if ground and no != 3: at = [float(v) for v in mark]  # 공식 역간거리가 거의 없는 노선은 정차점을 그대로 쓴다. 공식 좌표(역 가운데)보다 80 m쯤 앞이라 열차 머리 자리와 맞는다
        diff = [(st[i]["name"], round((at[(i + 1) % n] - at[i]) % D), st[i]["dist"]) for i in range(m)]
        print(line["name"], "선로 길이", round(s[-1]), "역과 정차점 거리 최대", round(max(x["off"] for x in st)), "\n  역간거리와 다른 정도 최대", max(abs(z[1] - z[2]) for z in diff), "m")
        # 지상 구간 [시작, 끝] (선로 거리)
        opens = [[float(q[i]), float(q[j - 1])] for i, j in spans(o)]
        upS = [x["name"] for x, g in zip(st, at) if any(u <= g <= v for u, v in opens)]
        print("  지상 구간", [[round(u), round(v)] for u, v in opens], "\n  지상 역", upS, "\n  손으로 적은 것과 다른 역", set(upS) ^ {x["name"] for x in st if x.get("up")})

        if ground:  # 다리와 고가: 이어진 150 m 이상만. 짧은 것은 땅 위 선로로 본다. 승강장 가운데서 바뀌지 않게 역에 맞춘다
            h_ = tidy(h_ & o, 120, 150) & o
            for x, g in zip(st, at):
                z = (q > g - 185) & (q < g + 25); y_ = h_[(q > g - 165) & (q < g)].mean() > .5
                if x.get("up"): h_[z] = y_
                if x.get("up") and y_ == bool(x.get("low")): print("  고가인지 땅인지 다른 역", x["name"])
            high = [[round(float(q[i])), round(float(q[j - 1]))] for i, j in spans(h_)]; print("  고가 구간", high)
        B, W, G, R, Y = around(no, f, o, ground)
        m = STEP // 5
        J = {"len": round(float(s[-1]), 1), "step": STEP, "path": [round(float(v), 1) for v in f[::m].ravel()], "at": [round(float(v)) for v in at], "open": [[round(u), round(v)] for u, v in opens],
             "b": B, "w": W, "g": G, "r": R}
        if ground: J |= {"high": high, "y": Y}; print("  옆 선로", len(Y))
        fn = OUT / f"{no}.json"; fn.write_text(json.dumps(J, separators=(",", ":")), encoding="utf-8")
        print("  건물", len(B), "꼭짓점", sum(len(x) // 2 - 1 for x in B), "종류", np.bincount([x[1] for x in B]).tolist(), "물", len(W), "녹지", len(G), "길", len(R), "파일", fn.stat().st_size // 1024, "KB")
