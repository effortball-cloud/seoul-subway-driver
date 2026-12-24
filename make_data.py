# 노선별 역간거리·소요시간·좌표를 game/data.js 로 뽑는다.
# 실행: python make_data.py
import csv, json, math, pathlib
import numpy as np

SRC = pathlib.Path.home() / "데이터창고" / "국내공공" / "서울_지하철"  # 서울 열린데이터광장 OA-12034, OA-22534, OA-21232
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

# 경의중앙선은 공식 역간거리 자료가 없어 지도 선로를 따라 잰 값이다(make_geo.py 가 다시 재서 맞는지 확인한다).
# [역, 앞 역에서 온 거리(m), 자리]. 자리: 땅 = 땅 위, 고 = 고가나 다리 위, 지 = 지하
KJ = """문산 0 땅|파주 4420 땅|월롱 2150 땅|금촌 4070 고|금릉 2110 땅|운정 3100 땅|야당 1470 땅|탄현 2110 땅|일산 1620 땅|풍산 1950 땅|백마 1720 땅|곡산 1530 땅|대곡 1700 땅
능곡 1750 땅|행신 1410 땅|강매 930 땅|한국항공대 2540 땅|수색 3450 땅|디지털미디어시티 530 땅|가좌 1640 지|홍대입구 1630 지|서강대 970 지|공덕 1960 지|효창공원앞 990 지|용산 1570 땅|이촌 1850 땅
서빙고 1410 땅|한남 2250 땅|옥수 1550 고|응봉 1750 땅|왕십리 1370 땅|청량리 2410 땅|회기 1390 땅|중랑 1770 고|상봉 820 땅|망우 700 땅|양원 1630 땅|구리 3240 땅|도농 1610 땅
양정 3700 고|덕소 2420 땅|도심 1430 고|팔당 4150 땅|운길산 6420 고|양수 1950 땅|신원 4640 땅|국수 2970 땅|아신 4000 땅|오빈 2810 땅|양평 2280 땅|원덕 5810 땅|용문 4590 땅"""

def measured():
    with open(SRC / "OA-21232_서울시 역사마스터 정보.csv", encoding="cp949", newline="") as f:
        pos = {r[1].split("(")[0]: (float(r[3]), float(r[4])) for r in csv.reader(f) if r[2] in ("경의중앙선", "경원선", "중앙선") or (r[1], r[2]) in (("용산", "경부선"), ("대곡", "일산선"))}
    pos["한국항공대"] = pos["화전"]  # 옛 이름으로 들어 있다
    raw = [x.split() for x in KJ.replace("\n", "|").split("|")]
    done = [s for l in LINES for s in l["st"] if "dist" in s]
    k = np.polyfit([s["dist"] for s in done], [s["time"] for s in done], 1)  # 소요시간 어림: 2·4호선 공식 시간이 거리에 따라 늘어나는 만큼
    st = [{"name": n, "pos": pos[n]} | ({"up": 1} if z != "지" else {}) | ({"low": 1} if z == "땅" else {}) for n, _, z in raw]
    for a, b, (_, d, _) in zip(st, st[1:], raw[1:]):
        a |= {"dist": int(d), "time": round(float(np.polyval(k, int(d))) / 5) * 5}
        assert km(a["pos"], b["pos"]) <= a["dist"] / 1000 * 1.15, a["name"]
    assert len(st) == 52 and len({s["name"] for s in st}) == 52
    print("경의중앙선", len(st), "역", sum(s.get("dist", 0) for s in st) / 1000, "km", sum(s.get("time", 0) for s in st) // 60, "분, 시간 어림식", k)
    # left: 좌측통행(지도에서 반대 방향 선로가 전 구간 오른쪽에 있다). id 는 파일 이름용 번호
    return {"id": 63, "mark": "중앙", "name": "경의중앙선", "way": "용문 방면", "color": "#77c4a3", "loop": False, "left": 1, "ends": 1, "cars": 8, "st": st}

LINES = [
    line("2", "2호선", "내선순환", "#00a84d", True, 43, 48800,
         ["한양대", "뚝섬", "성수", "건대입구", "구의", "강변", "잠실나루", "신대방", "구로디지털단지", "대림", "당산"]),
    line("4", "4호선", "남태령 방면", "#00a5de", False, 26, 31100,
         ["불암산", "상계", "노원", "창동", "동작"]),
]
LINES.append(measured())

# 안내방송 자료. 섬식 승강장(내리는 문이 두 선로 사이 쪽)은 지상역은 지도로 재고 지하역은 위키백과 역 문서(2026-12-24)로 확인했다.
# 나머지 역은 상대식으로 바깥쪽 문이 열린다. 용문은 양쪽에 승강장이 있어 왼쪽으로 정했다
ISLAND = {2: "시청 삼성 서울대입구 봉천 신림 신도림 홍대입구 이대 충정로", 4: "길음 한성대입구 동대문 동대문역사문화공원 명동 회현 서울역 사당 남태령", 63: "일산 대곡 행신 강매 왕십리 회기"}
# 환승. 숫자는 호선, 글자는 make_say.py 의 노선 이름
MOVE = {2: "시청 1|을지로3가 3|을지로4가 5|동대문역사문화공원 4 5|신당 6|왕십리 5 gj sb|건대입구 7|잠실 8|종합운동장 9|선릉 sb|강남 sbd|교대 3|사당 4|신림 sl|대림 7|신도림 1|영등포구청 5|당산 9|합정 6|홍대입구 gj ap|충정로 5",
        4: "노원 7|창동 1|성신여대입구 ui|동대문 1|동대문역사문화공원 2 5|충무로 3|서울역 1 gj ap gtx|삼각지 6|이촌 gj|동작 9|총신대입구 7|사당 2",
        63: "대곡 3 sh gtx|디지털미디어시티 6 ap|홍대입구 2 ap|공덕 5 6 ap|효창공원앞 6|용산 1|이촌 4|옥수 3|왕십리 2 5 sb|청량리 1 sb gc|회기 1|상봉 7 gc|망우 gc|구리 8"}
EN = """시청 City Hall|을지로입구 Euljiro 1-ga|을지로3가 Euljiro 3-ga|을지로4가 Euljiro 4-ga|동대문역사문화공원 Dongdaemun History & Culture Park|신당 Sindang|상왕십리 Sangwangsimni|왕십리 Wangsimni|한양대 Hanyang University|뚝섬 Ttukseom|성수 Seongsu|건대입구 Konkuk University|구의 Guui|강변 Gangbyeon|잠실나루 Jamsillaru|잠실 Jamsil|잠실새내 Jamsilsaenae|종합운동장 Sports Complex|삼성 Samseong|선릉 Seolleung|역삼 Yeoksam|강남 Gangnam|교대 Seoul National University of Education|서초 Seocho|방배 Bangbae|사당 Sadang|낙성대 Nakseongdae|서울대입구 Seoul National University|봉천 Bongcheon|신림 Sillim|신대방 Sindaebang|구로디지털단지 Guro Digital Complex|대림 Daerim|신도림 Sindorim|문래 Mullae|영등포구청 Yeongdeungpo-gu Office|당산 Dangsan|합정 Hapjeong|홍대입구 Hongik University|신촌 Sinchon|이대 Ewha Womans University|아현 Ahyeon|충정로 Chungjeongno
불암산 Buramsan|상계 Sanggye|노원 Nowon|창동 Chang-dong|쌍문 Ssangmun|수유 Suyu|미아 Mia|미아사거리 Miasageori|길음 Gireum|성신여대입구 Sungshin Women's University|한성대입구 Hansung University|혜화 Hyehwa|동대문 Dongdaemun|충무로 Chungmuro|명동 Myeong-dong|회현 Hoehyeon|서울역 Seoul Station|숙대입구 Sookmyung Women's University|삼각지 Samgakji|신용산 Sinyongsan|이촌 Ichon|동작 Dongjak|총신대입구 Chongshin University|남태령 Namtaeryeong
문산 Munsan|파주 Paju|월롱 Wollong|금촌 Geumchon|금릉 Geumneung|운정 Unjeong|야당 Yadang|탄현 Tanhyeon|일산 Ilsan|풍산 Pungsan|백마 Baengma|곡산 Goksan|대곡 Daegok|능곡 Neunggok|행신 Haengsin|강매 Gangmae|한국항공대 Korea Aerospace University|수색 Susaek|디지털미디어시티 Digital Media City|가좌 Gajwa|서강대 Sogang University|공덕 Gongdeok|효창공원앞 Hyochang Park|용산 Yongsan|서빙고 Seobinggo|한남 Hannam|옥수 Oksu|응봉 Eungbong|청량리 Cheongnyangni|회기 Hoegi|중랑 Jungnang|상봉 Sangbong|망우 Mangu|양원 Yangwon|구리 Guri|도농 Donong|양정 Yangjeong|덕소 Deokso|도심 Dosim|팔당 Paldang|운길산 Ungilsan|양수 Yangsu|신원 Sinwon|국수 Guksu|아신 Asin|오빈 Obin|양평 Yangpyeong|원덕 Wondeok|용문 Yongmun"""
EN = dict(x.split(" ", 1) for x in EN.replace("\n", "|").split("|"))
for l in LINES:
    isl, move = set(ISLAND[l["id"]].split()), {x.split()[0]: x.split()[1:] for x in MOVE[l["id"]].split("|")}
    assert isl | set(move) <= {s["name"] for s in l["st"]}
    for s in l["st"]:
        s["en"] = EN[s["name"]]
        if s["name"] in isl: s["isl"] = 1
        if s["name"] in move: s["to"] = move[s["name"]]
OUT.write_text("// make_data.py 가 만든 파일. 출처: 서울교통공사 역간거리 및 소요시간(2024-08-10), 1-8호선 역사 좌표(2025-08-14), 서울시 역사마스터(OA-21232). 경의중앙선 거리는 © OpenStreetMap 선로를 잰 값이고 시간은 어림\n"
               "export const LINES = " + json.dumps(LINES, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
