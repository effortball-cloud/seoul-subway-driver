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

# 한국철도공사 구간은 공식 역간거리 자료가 없어 지도 선로를 따라 잰 값이다(make_geo.py 가 다시 재서 맞는지 확인한다). 1·3호선의 서울교통공사 구간은 아래에서 공식 값으로 바뀐다.
# [역, 앞 역에서 온 거리(m), 자리]. 자리: 땅 = 땅 위, 고 = 고가나 다리 위, 지 = 지하
KJ = """문산 0 땅|파주 4420 땅|월롱 2150 땅|금촌 4070 고|금릉 2110 땅|운정 3100 땅|야당 1470 땅|탄현 2110 땅|일산 1620 땅|풍산 1950 땅|백마 1720 땅|곡산 1530 땅|대곡 1700 땅
능곡 1750 땅|행신 1410 땅|강매 930 땅|한국항공대 2540 땅|수색 3450 땅|디지털미디어시티 530 땅|가좌 1640 지|홍대입구 1630 지|서강대 970 지|공덕 1960 지|효창공원앞 990 지|용산 1570 땅|이촌 1850 땅
서빙고 1410 땅|한남 2250 땅|옥수 1550 고|응봉 1750 땅|왕십리 1370 땅|청량리 2410 땅|회기 1390 땅|중랑 1770 고|상봉 820 땅|망우 700 땅|양원 1630 땅|구리 3240 땅|도농 1610 땅
양정 3700 고|덕소 2420 땅|도심 1430 고|팔당 4150 땅|운길산 6420 고|양수 1950 땅|신원 4640 땅|국수 2970 땅|아신 4000 땅|오빈 2810 땅|양평 2280 땅|원덕 5810 땅|용문 4590 땅"""

L1 = """연천 0 땅|전곡 8960 땅|청산 3360 고|소요산 5800 고|동두천 2440 땅|보산 1500 고|동두천중앙 1380 고|지행 1040 고|덕정 5560 고|덕계 2840 고|양주 5300 고|녹양 1660 고|가능 1240 고
의정부 1230 땅|회룡 1510 땅|망월사 1530 고|도봉산 2300 땅|도봉 1180 고|방학 1300 고|창동 1640 땅|녹천 960 땅|월계 1500 땅|광운대 1060 땅|석계 1060 땅|신이문 1500 땅|외대앞 660 땅
회기 950 땅|청량리 1600 지|제기동 920 지|신설동 940 지|동묘앞 700 지|동대문 580 지|종로5가 780 지|종로3가 920 지|종각 770 지|시청 1020 지|서울역 1200 지|남영 1700 땅|용산 1480 땅
노량진 2700 땅|대방 1310 땅|신길 800 땅|영등포 1080 땅|신도림 1540 땅|구로 1060 땅|구일 1360 고|개봉 1010 땅|오류동 1340 땅|온수 1840 땅|역곡 1340 땅|소사 1500 땅|부천 1190 땅
중동 1640 땅|송내 1020 땅|부개 1040 땅|부평 1360 땅|백운 1890 땅|동암 1480 땅|간석 1300 땅|주안 1240 땅|도화 980 땅|제물포 960 땅|도원 1380 땅|동인천 1100 땅|인천 1900 땅"""
L3 = """대화 0 지|주엽 1390 지|정발산 1590 지|마두 940 지|백석 1360 지|대곡 2350 땅|화정 2200 지|원당 2650 고|원흥 2910 지|삼송 2000 지|지축 1820 고|구파발 1460 지|연신내 1960 지
불광 1360 지|녹번 1120 지|홍제 1590 지|무악재 890 지|독립문 1100 지|경복궁 1600 지|안국 1150 지|종로3가 940 지|을지로3가 640 지|충무로 690 지|동대입구 1000 지|약수 660 지|금호 890 지
옥수 820 고|압구정 1900 지|신사 1550 지|잠원 840 지|고속터미널 1190 지|교대 1680 지|남부터미널 920 지|양재 1760 지|매봉 1160 지|도곡 860 지|대치 790 지|학여울 640 지|대청 1060 지
일원 1180 지|수서 1740 지|가락시장 1490 지|경찰병원 640 지|오금 860 지"""

def measured(no, text, at, count, **more):
    """at: 역 좌표를 찾을 노선 이름들. 같은 역이 여럿이면 뒤의 것을 쓴다"""
    with open(SRC / "OA-21232_서울시 역사마스터 정보.csv", encoding="cp949", newline="") as f:
        all_ = list(csv.reader(f))
    pos = {r[1].split("(")[0]: (float(r[3]), float(r[4])) for l in at for r in all_ if r[2] == l}
    pos |= {{"서울": "서울역"}.get(r["역명"], r["역명"]): (float(r["위도"]), float(r["경도"])) for r in POS if r["호선"] == str(no)}  # 서울교통공사 역은 2·4호선과 같은 자료로
    if no == 1: pos["청산"] = (37.99515, 127.07434)  # 원본이 1.4 km 남쪽으로 적혀 있어 지도의 역 자리로 바꾼다
    if no == 63: pos["한국항공대"] = pos["화전"]  # 옛 이름으로 들어 있다
    raw = [x.split() for x in text.replace("\n", "|").split("|")]
    own = [r for r in DIST if r["호선"] == str(no)]; known = {frozenset((a["역명"], b["역명"])): (round(float(b["역간거리(km)"]) * 1000), secs(b["소요시간"])) for a, b in zip(own, own[1:])}
    done = [s for l in OFFICIAL for s in l["st"] if "dist" in s]
    k = np.polyfit([s["dist"] for s in done], [s["time"] for s in done], 1)  # 소요시간 어림: 2·4호선 공식 시간이 거리에 따라 늘어나는 만큼
    st = [{"name": n, "pos": pos[n]} | ({"up": 1} if z != "지" else {}) | ({"low": 1} if z == "땅" else {}) for n, _, z in raw]
    for a, b, (_, d, _) in zip(st, st[1:], raw[1:]):
        d = int(d); near = known.pop(frozenset((a["name"], b["name"])), None)
        assert not near or abs(near[0] - d) <= 200, (a["name"], near, d)
        a |= dict(zip(("dist", "time"), near or (d, round(float(np.polyval(k, d)) / 5) * 5)))
        assert km(a["pos"], b["pos"]) <= a["dist"] / 1000 * 1.15, a["name"]
    assert not known and len(st) == count and len({s["name"] for s in st}) == count, known
    print(more["name"], len(st), "역", sum(s.get("dist", 0) for s in st) / 1000, "km", sum(s.get("time", 0) for s in st) // 60, "분, 시간 어림식", k)
    return {"id": no} | more | {"loop": False, "ends": 1, "st": st}

OFFICIAL = [
    line("2", "2호선", "내선순환", "#00a84d", True, 43, 48800,
         ["한양대", "뚝섬", "성수", "건대입구", "구의", "강변", "잠실나루", "신대방", "구로디지털단지", "대림", "당산"]),
    line("4", "4호선", "남태령 방면", "#00a5de", False, 26, 31100,
         ["불암산", "상계", "노원", "창동", "동작"]),
]
LINES = [  # left: 좌측통행(지도에서 반대 방향 선로가 오른쪽에 있다). 63 은 파일 이름용 번호
    measured(1, L1, ["4호선", "중앙선", "경인선", "경부선", "경원선", "1호선"], 65, name="1호선", way="인천 방면", color="#0052a4", left=1),
    OFFICIAL[0],
    measured(3, L3, ["일산선", "3호선"], 44, name="3호선", way="오금 방면", color="#ef7c1c"),
    OFFICIAL[1],
    measured(63, KJ, ["일산선", "경부선", "경원선", "중앙선", "경의중앙선"], 52, mark="중앙", name="경의중앙선", way="용문 방면", color="#77c4a3", left=1, cars=8),
]

# 안내방송 자료. 섬식 승강장(내리는 문이 두 선로 사이 쪽)은 지상역은 지도로 재고 지하역은 위키백과 역 문서(2026-12-24)로 확인했다.
# 1·3호선은 12-27에 같은 방법으로 봤다. 나머지 역은 상대식으로 바깥쪽 문이 열린다. 용문은 양쪽에 승강장이 있어 왼쪽으로 정했다
ISLAND = {1: "연천 전곡 의정부 광운대 석계 외대앞 회기 청량리 서울역 남영 신도림 개봉 오류동 온수 역곡 소사 부천 중동 송내 부개 부평 백운 동암 간석 주안 도화 제물포 도원 동인천 인천",
          3: "대화 백석 지축 구파발 연신내 녹번 홍제 독립문 경복궁 안국 종로3가 을지로3가 충무로 동대입구 약수 금호 교대 대치", 2: "시청 삼성 서울대입구 봉천 신림 신도림 홍대입구 이대 충정로", 4: "길음 한성대입구 동대문 동대문역사문화공원 명동 회현 서울역 사당 남태령", 63: "일산 대곡 행신 강매 왕십리 회기"}
# 환승. 숫자는 호선, 글자는 make_say.py 의 노선 이름
MOVE = {1: "회룡 uj|도봉산 7|창동 4|석계 6|회기 gj gc|청량리 gj sb gc|신설동 2 ui|동묘앞 6|동대문 4|종로3가 3 5|시청 2|서울역 4 gj ap gtx|용산 gj|노량진 9|대방 sl|신길 5|신도림 2|온수 7|소사 sh|부평 i1|주안 i2|인천 sb",
        3: "대곡 gj sh gtx|연신내 6 gtx|불광 6|종로3가 1 5|을지로3가 2|충무로 4|약수 6|옥수 gj|신사 sbd|고속터미널 7 9|교대 2|양재 sbd|도곡 sb|수서 sb gtx|가락시장 8|오금 5", 2: "시청 1|을지로3가 3|을지로4가 5|동대문역사문화공원 4 5|신당 6|왕십리 5 gj sb|건대입구 7|잠실 8|종합운동장 9|선릉 sb|강남 sbd|교대 3|사당 4|신림 sl|대림 7|신도림 1|영등포구청 5|당산 9|합정 6|홍대입구 gj ap|충정로 5",
        4: "노원 7|창동 1|성신여대입구 ui|동대문 1|동대문역사문화공원 2 5|충무로 3|서울역 1 gj ap gtx|삼각지 6|이촌 gj|동작 9|총신대입구 7|사당 2",
        63: "대곡 3 sh gtx|디지털미디어시티 6 ap|홍대입구 2 ap|공덕 5 6 ap|효창공원앞 6|용산 1|이촌 4|옥수 3|왕십리 2 5 sb|청량리 1 sb gc|회기 1|상봉 7 gc|망우 gc|구리 8"}
EN = """시청 City Hall|을지로입구 Euljiro 1-ga|을지로3가 Euljiro 3-ga|을지로4가 Euljiro 4-ga|동대문역사문화공원 Dongdaemun History & Culture Park|신당 Sindang|상왕십리 Sangwangsimni|왕십리 Wangsimni|한양대 Hanyang University|뚝섬 Ttukseom|성수 Seongsu|건대입구 Konkuk University|구의 Guui|강변 Gangbyeon|잠실나루 Jamsillaru|잠실 Jamsil|잠실새내 Jamsilsaenae|종합운동장 Sports Complex|삼성 Samseong|선릉 Seolleung|역삼 Yeoksam|강남 Gangnam|교대 Seoul National University of Education|서초 Seocho|방배 Bangbae|사당 Sadang|낙성대 Nakseongdae|서울대입구 Seoul National University|봉천 Bongcheon|신림 Sillim|신대방 Sindaebang|구로디지털단지 Guro Digital Complex|대림 Daerim|신도림 Sindorim|문래 Mullae|영등포구청 Yeongdeungpo-gu Office|당산 Dangsan|합정 Hapjeong|홍대입구 Hongik University|신촌 Sinchon|이대 Ewha Womans University|아현 Ahyeon|충정로 Chungjeongno
불암산 Buramsan|상계 Sanggye|노원 Nowon|창동 Chang-dong|쌍문 Ssangmun|수유 Suyu|미아 Mia|미아사거리 Miasageori|길음 Gireum|성신여대입구 Sungshin Women's University|한성대입구 Hansung University|혜화 Hyehwa|동대문 Dongdaemun|충무로 Chungmuro|명동 Myeong-dong|회현 Hoehyeon|서울역 Seoul Station|숙대입구 Sookmyung Women's University|삼각지 Samgakji|신용산 Sinyongsan|이촌 Ichon|동작 Dongjak|총신대입구 Chongshin University|남태령 Namtaeryeong
문산 Munsan|파주 Paju|월롱 Wollong|금촌 Geumchon|금릉 Geumneung|운정 Unjeong|야당 Yadang|탄현 Tanhyeon|일산 Ilsan|풍산 Pungsan|백마 Baengma|곡산 Goksan|대곡 Daegok|능곡 Neunggok|행신 Haengsin|강매 Gangmae|한국항공대 Korea Aerospace University|수색 Susaek|디지털미디어시티 Digital Media City|가좌 Gajwa|서강대 Sogang University|공덕 Gongdeok|효창공원앞 Hyochang Park|용산 Yongsan|서빙고 Seobinggo|한남 Hannam|옥수 Oksu|응봉 Eungbong|청량리 Cheongnyangni|회기 Hoegi|중랑 Jungnang|상봉 Sangbong|망우 Mangu|양원 Yangwon|구리 Guri|도농 Donong|양정 Yangjeong|덕소 Deokso|도심 Dosim|팔당 Paldang|운길산 Ungilsan|양수 Yangsu|신원 Sinwon|국수 Guksu|아신 Asin|오빈 Obin|양평 Yangpyeong|원덕 Wondeok|용문 Yongmun
연천 Yeoncheon|전곡 Jeongok|청산 Cheongsan|소요산 Soyosan|동두천 Dongducheon|보산 Bosan|동두천중앙 Dongducheon Jungang|지행 Jihaeng|덕정 Deokjeong|덕계 Deokgye|양주 Yangju|녹양 Nogyang|가능 Ganeung|의정부 Uijeongbu|회룡 Hoeryong|망월사 Mangwolsa|도봉산 Dobongsan|도봉 Dobong|방학 Banghak|녹천 Nokcheon|월계 Wolgye|광운대 Kwangwoon University|석계 Seokgye|신이문 Sinimun|외대앞 Hankuk University of Foreign Studies|제기동 Jegi-dong|신설동 Sinseol-dong|동묘앞 Dongmyo|종로5가 Jongno 5-ga|종로3가 Jongno 3-ga|종각 Jonggak|남영 Namyeong|노량진 Noryangjin|대방 Daebang|신길 Singil|영등포 Yeongdeungpo|구로 Guro|구일 Guil|개봉 Gaebong|오류동 Oryu-dong|온수 Onsu|역곡 Yeokgok|소사 Sosa|부천 Bucheon|중동 Jung-dong|송내 Songnae|부개 Bugae|부평 Bupyeong|백운 Baegun|동암 Dongam|간석 Ganseok|주안 Juan|도화 Dohwa|제물포 Jemulpo|도원 Dowon|동인천 Dongincheon|인천 Incheon
대화 Daehwa|주엽 Juyeop|정발산 Jeongbalsan|마두 Madu|백석 Baekseok|화정 Hwajeong|원당 Wondang|원흥 Wonheung|삼송 Samsong|지축 Jichuk|구파발 Gupabal|연신내 Yeonsinnae|불광 Bulgwang|녹번 Nokbeon|홍제 Hongje|무악재 Muakjae|독립문 Dongnimmun|경복궁 Gyeongbokgung|안국 Anguk|동대입구 Dongguk University|약수 Yaksu|금호 Geumho|압구정 Apgujeong|신사 Sinsa|잠원 Jamwon|고속터미널 Express Bus Terminal|남부터미널 Nambu Bus Terminal|양재 Yangjae|매봉 Maebong|도곡 Dogok|대치 Daechi|학여울 Hangnyeoul|대청 Daecheong|일원 Irwon|수서 Suseo|가락시장 Garak Market|경찰병원 National Police Hospital|오금 Ogeum"""
EN = dict(x.split(" ", 1) for x in EN.replace("\n", "|").split("|"))
for l in LINES:
    isl, move = set(ISLAND[l["id"]].split()), {x.split()[0]: x.split()[1:] for x in MOVE[l["id"]].split("|")}
    assert isl | set(move) <= {s["name"] for s in l["st"]}
    for s in l["st"]:
        s["en"] = EN[s["name"]]
        if s["name"] in isl: s["isl"] = 1
        if s["name"] in move: s["to"] = move[s["name"]]
OUT.write_text("// make_data.py 가 만든 파일. 출처: 서울교통공사 역간거리 및 소요시간(2024-08-10), 1-8호선 역사 좌표(2025-08-14), 서울시 역사마스터(OA-21232). 경의중앙선과 1호선 연천~청량리·서울역~인천, 3호선 대화~지축 거리는 © OpenStreetMap 선로를 잰 값이고 시간은 어림\n"
               "export const LINES = " + json.dumps(LINES, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
