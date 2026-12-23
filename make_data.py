# 노선별 역간거리·소요시간·좌표를 game/data.js 로 뽑는다.
# 실행: python make_data.py
import csv, json, math, pathlib

SRC = pathlib.Path.home() / "데이터창고" / "국내공공" / "서울_지하철"  # 서울 열린데이터광장 OA-12034, OA-22534
OUT = pathlib.Path(__file__).parent / "game" / "data.js"
RENAMED = {"당고개": "불암산"}  # 2024년 10월 역 이름 변경. 원본은 8월 자료
ALIAS = {"서울역": "서울"}      # 좌표 파일에서 다르게 적힌 이름

def rows(name):
    with open(SRC / name, encoding="cp949", newline="") as f:
        return list(csv.DictReader(f))

DIST = rows("서울교통공사 역간거리 및 소요시간_240810.csv")
POS = rows("서울교통공사_1-8호선 역사 좌표(위경도) 정보_20250814.csv")

def secs(t):
    m, s = t.split(":")
    return int(m) * 60 + int(s)

def km(a, b):
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return 6371 * math.hypot(x, math.radians(b[0] - a[0]))

def line(no, name, way, color, loop, count, total, up):
    """up: 지상(고가) 역. 원본에 없어 손으로 적었고 make_geo.py 가 지도와 맞는지 확인한다"""
    raw = [r for r in DIST if r["호선"] == no]
    if loop:  # 2호선은 시청 … 시청까지가 순환선이고 그 뒤는 지선
        raw = raw[: next(i for i, r in enumerate(raw) if i and r["역명"] == raw[0]["역명"]) + 1]
    coord = {r["역명"]: (float(r["위도"]), float(r["경도"])) for r in POS if r["호선"] == no}
    st = []
    for i, r in enumerate(raw):
        n = r["역명"].strip()
        s = {"name": RENAMED.get(n, n), "pos": coord[ALIAS.get(n, n)]}
        if i + 1 < len(raw):
            s |= {"dist": round(float(raw[i + 1]["역간거리(km)"]) * 1000), "time": secs(raw[i + 1]["소요시간"])}
        if s["name"] in up:
            s["up"] = 1
        st.append(s)
    if loop:
        st.pop()

    # 원본 좌표 오류 거르기: 직선거리가 실제 선로 거리보다 길 수는 없다(잠실새내가 잠실나루 좌표로 들어 있음)
    n, fixed = len(st), []
    pairs = [(st[i], st[(i + 1) % n]) for i in range(n if loop else n - 1)]
    far = lambda a, b: km(a["pos"], b["pos"]) > a["dist"] / 1000 * 1.15
    for (a, s), (_, b) in zip(pairs, pairs[1:]):
        if (far(a, s) or far(s, b)) and any(o is not s and km(o["pos"], s["pos"]) < 0.1 for o in st):
            s["pos"] = ((a["pos"][0] + b["pos"][0]) / 2, (a["pos"][1] + b["pos"][1]) / 2)
            fixed.append(s["name"])

    assert n == count, n
    assert abs(sum(a["dist"] for a, _ in pairs) - total) < 1, sum(a["dist"] for a, _ in pairs)
    assert not [a["name"] for a, b in pairs if far(a, b)]
    names = [s["name"] for s in st]
    assert set(up) <= set(names) and len(set(names)) == n
    print(name, n, "역", total / 1000, "km, 좌표 고침:", fixed)
    return {"id": int(no), "name": name, "way": way, "color": color, "loop": loop, "st": st}

LINES = [
    line("2", "2호선", "내선순환", "#00a84d", True, 43, 48800,
         ["한양대", "뚝섬", "성수", "건대입구", "구의", "강변", "잠실나루", "신대방", "구로디지털단지", "대림", "당산"]),
    line("4", "4호선", "남태령 방면", "#00a5de", False, 26, 31100,
         ["불암산", "상계", "노원", "창동", "동작"]),
]
OUT.write_text("// make_data.py 가 만든 파일. 출처: 서울교통공사 역간거리 및 소요시간(2024-08-10), 1-8호선 역사 좌표(2025-08-14)\n"
               "export const LINES = " + json.dumps(LINES, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
