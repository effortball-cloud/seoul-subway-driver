# 버스 노선 하나의 달리는 길·차로·신호등·정류장·둘레 풍경을 OpenStreetMap 한국 원본에서 뽑아 game/geo/<노선>.json 으로 만든다.
# 실행: python make_bus.py <노선번호> [그림.png]   (make_geo.py 와 같은 것이 필요. 내려받는 것은 없다. 그림을 적으면 모퉁이 점검 그림을 그린다)
# 자료: © OpenStreetMap contributors, ODbL
import heapq, json, math, re, sys
import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.spatial import cKDTree
import make_geo as G

NO = int(sys.argv[1])
# 노선: (지도의 노선 번호, 방면, 색, 읽을 네모, 정류장). 정류장을 적지 않으면 지도의 노선에 적힌 것을 쓴다
# 정류장 차례와 이름은 서울시 버스 정보(2026-12-27)에서 옮겼고 자리는 지도의 정류장 점(뒤의 번호)이다. (중)은 중앙차로 정류장, 번호 앞의 -는 지도에 길 건너편 점만 있어 맞은편에 세운 곳
ROUTES = {
    3217: (14767429, "복정역 방면", "#5bb025", (37.44, 37.57, 127.02, 127.18), None),
    # 종로중부새마을금고는 유턴해야 들를 수 있어 뺐다. 차고지 안의 기점도 뺐다
    144: (2894583, "교대역 방면", "#3d5bab", (37.47, 37.68, 126.98, 127.06), """우이동도선사입구.북한산우이역|357827689 우이동성원아파트|357864743 강북씨앤지|357871445 서라벌중학교.우이동대우아파트|357825582 덕성여대.솔밭근린공원|357862784
        4.19민주묘지역|357824155 인수동장미원|357825588 가오리역|357821651 우이초교정문입구|357867688 수유보건지소|12302341965 빨래골입구.수유1동주민센터|357821661 롯데마트삼양점.래미안1차아파트|357839495 삼양초등학교|357871509 삼양사거리역|357825637
        삼양동사거리|357825636 성암국제무역고.성암여중|357825607 삼양입구사거리|357864844 미아사거리역(중)|357828647 성가복지병원|357825609 종암경찰서|357824036 종암동주민센터|357826607 숭례초교|14200466472 고대앞|357825620 우신향병원|357949503
        안암오거리|357821090 대광초교|357821089 신설동역오거리|13459716598 동묘앞.서울혜화경찰서(중)|12234274266 동대문역.흥인지문(중)|12234274246 동대문역사문화공원|5516872730 동대문역사문화공원역8번출구|357825542 장충동.동국대입구|357825497
        장충체육관앞|357835183 약수역10번출구|12766791601 약수역8번출구.신당사회복지관|357839431 송도병원건너|357914728 다산동.버티고개역1번출구|357825403 장충단로입구|357843104 서울시기술교육원중부.블루스퀘어|357839327 순천향대학병원.한남오거리|9796331105
        신사역.푸른저축은행(중)|4867334986 논현역(중)|357840336 지하철2호선강남역(중)|357966956 수협서초지점|357826011 서초청소년도서관|9320549484 서초동신동아아파트|357825574 창신교회앞.서리풀노리학교|357836950 서울교대정문앞|357825570 교대역13번출구|9316523343 교대역2번출구|357854831"""),
    2211: (None, "회기역 방면", "#5bb025", (37.53, 37.62, 127.03, 127.12), """중곡초등학교|357881525 면곡시장|-357875179 국민은행장안동지점|357875453 장안동삼성쉐르빌아파트|357875451 현대벤처빌.현대썬앤빌|357875480 우리은행장안지점앞|357875482 장한평역2번출구|357875483
        청년회의소앞|357875485 하나은행장안동지점|357864187 동아·위더스빌아파트|357864178 동답한신·동아아파트|357825787 동답초등학교|357825785 동대문구·성동구선거관리위원회|357875938 장안동삼성쉐르빌아파트앞|-357876231 새서울병원|9589492050
        NH농협장안평지점|357875880 장안동근린공원|357875882 장안2동주민센터|8721382302 장안동현대아파트앞|8721382306 휘경여중고.휘경주공아파트|357875347 서울준법지원센터.동성빌라|8721382308 동일스위트리버앞.휘봉고교|8721382288
        휘경2동주민센터|8721382299 휘경미소지움아파트|8721382287 삼육서울병원|8721382312 회기역종점|357875323"""),
    # 번호 대신 숫자 둘(동, 북 m)을 적은 네 곳은 지도에 정류장 점이 없어 이름에 나오는 건물이나 출구 옆 길가에 어림으로 세웠다. 2112번의 (중) 세 곳은 지도의 중앙 정류장 점을 우리 쪽 찻길로 7 m 당겨 적은 것이다
    145: (None, "강남역 방면", "#3d5bab", (37.46, 37.69, 126.94, 127.14), """북부수도사업소|11453890925 강북보건소|357863523 번동주공4단지|357863525 번동주공3단지|357863794 번동주공1단지|357826116 월계2교.참누리아파트|357829665 광운초교앞|357863826 남대문중학교|13149240923
        성북청소년센터|357826648 장위자이레디언트아파트|357826646 장위사거리|357826081 석관중고등학교앞|357872168 석관동코오롱아파트|357872045 한천로쌍용아파트앞|357872049 이문동삼익아파트|357832738 동일스위트리버아파트.휘봉고교|8721382310
        서울준법지원센터.동성빌라|8721382309 휘경여중고.휘경주공아파트앞|8721382307 배봉산입구|8721382292 전곡시장앞|357880335 답십리래미안엘파인아파트|5938,2850 촬영소사거리.우성그린아파트|357863914 동답초교.대림아파트|13149188132 동답한신·동아아파트|357826151
        답십리2동주민센터|357826153 고미술상가|357872279 답십리역.동부시장|357826149 신답역앞|8721382305 청계한신휴플러스|3844,2491 동대문구청.용두역|357876501 마장축산물시장|357823698 도선사거리|357826141 성동구청|357825923
        무학여고|357831870 행당신동아.행당푸르지오아파트|357825935 뚝섬서울숲|357839219 압구정파출소|357835192 한양아파트.압구정로데오역|357837839 일지아트홀|357845255 씨네시티앞|357825951 도산공원사거리|9139145034 신사동교회|357881580
        신사동고개|357827419 신사역8번출구.가로수길|357825988 신사역.푸른저축은행(중)|4867334986 논현역(중)|357840336 지하철2호선강남역(중)|357966956 강남역7번출구|3721274229 수협서초지점|357826011 서초청소년도서관|9320549484 래미안에스티지에스|357826014 롯데칠성|357826020"""),
    2112: (None, "성북동 방면", "#5bb025", (37.52, 37.64, 126.95, 127.12), """중곡초등학교|11826595305 방약국앞|7592,2890 면목7동주민센터.면남초등학교|13132847723 사가정역.국민건강보험공단중랑지사|11682001307 사가정역|357832325 면목두산아파트2차|357872476 사가정센트럴아이파크아파트|357880028 장안교앞|8721382300 장안2동주민센터|8721382302
        장안동현대아파트앞|8721382306 휘경여중고.휘경주공아파트|357875347 서울반도체고교.휘경주공아파트|357880061 한국산업인력공단서울지역본부|357879979 동부아동보호전문기관.동대부중고|357876282 장안삼성래미안2차아파트|357876291 장안삼성래미안2차아파트.성복교회|357879960 장안현대홈타운앞|357880024
        동대문구민체육센터|357880026 파라브아파트|357875912 장한평역4번출구|5853,1277 장한평역3번출구|357875908 북한연구소앞|357875894 우리은행장안지점앞|357875415 장평중학교앞|357876219 래미안장안1차아파트앞|357876221 장안치안센터|357876233 장안현대홈타운상가|357876235
        국민은행장안동지점|357875453 장안사거리|357876231 동대문구·성동구선거관리위원회|357832336 촬영소사거리.세양청마루아파트앞|357832231 답십리2동한양아파트앞|357876097 답십리시장.청솔우성아파트후문|357876123 답십리래미안미드카운티|357876211 답십리1동주민센터.래미안위브|357869959
        신답역앞|8721382305 청계한신휴플러스|3844,2491 동대문구청(중)|3520,2615 서울시동부병원(중)|2728,2661 신설동역.서울풍물시장(중)|2267,2712 동묘앞.서울혜화경찰서(중)|12234274266 동대문역.흥인지문(중)|12234274246 충신동|357835156 이화동.이화장|357835154 방송통신대.이화장|5809701437
        혜화역2번출구.마로니에공원|357876015 혜화역.동성중고|357822827 한성대입구역6번출구.삼선교|357862879 성북동주민센터.서울동구고|357862877 경신중고입구|357862875 홍익대부속중고등학교입구|6251301530 성북초교.성북선잠박물관|357862995 성북구립미술관.쌍다리앞|357862997 동방문화대학원대학교|357862999 서울다원학교.한용운활동터|14211705305"""),
}
RID, WAY, COLOR, AREA, LIST = ROUTES[NO]
W, GUT, WALK = 3.2, 0.5, 4.0   # 차로 폭, 바깥 차로와 연석 사이, 보도 폭(m). 어림
STEP = 2                       # 길 점 간격(m)
RIGHT, LEFT = 13, 17           # 모퉁이를 도는 반지름(m). 어림
DRIVE = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street")
WIDTH = {"motorway": 22, "trunk": 24, "primary": 22, "secondary": 16, "tertiary": 11, "residential": 6, "unclassified": 6, "living_street": 6}

G.load(AREA); db = G.db
_, refs, ty = db.execute(f"SELECT tags, refs, ref_types FROM rels WHERE id={RID}").fetchone() if RID else ({}, [], [])
ways = {w[0]: w[1:] for w in db.execute("SELECT id, tags, refs FROM ways WHERE map_extract(tags,'highway')[1] IS NOT NULL").fetchall()}
kind = lambda t: t["highway"].replace("_link", "")
stops = []
for r, nm in [(x.rsplit("|", 1)[1], x.rsplit("|", 1)[0]) for x in LIST.split()] if LIST else [(r, None) for r, t in zip(refs, ty) if t == "node"]:
    if "," in str(r): stops.append((nm, np.array([float(v) for v in r.split(",")]), False)); continue  # 지도에 정류장 점이 없어 어림한 자리(동, 북 m)
    r = int(r); x = db.execute(f"SELECT tags, lon, lat FROM nodes WHERE id={abs(r)}").fetchone()
    stops.append((nm or x[0]["name"], np.array([(x[1] - G.LON0) * 111320 * math.cos(math.radians(G.LAT0)), (x[2] - G.LAT0) * 110950]), r < 0))

# ── 1. 노선에 적힌 길들을 일방통행을 지키며 가장 짧게 잇는다(원본은 순서가 섞이고 끊긴 곳이 있다) ──
mine = [r for r, t in zip(refs, ty) if t == "way" and r in ways]
edge = {}
for i, (t, r) in ways.items():  # 노선에 빠진 토막은 다른 찻길로 메운다. 노선에 적힌 길을 먼저 쓰게 다른 길은 5배로 센다
    if i not in mine and kind(t) not in DRIVE[1:6]: continue
    p = G.xy(r)
    for a, b, d in zip(r, r[1:], np.hypot(*np.diff(p, axis=0).T) * (1 if i in mine else 5 if mine else 3 if kind(t) == "residential" else 1)):
        edge.setdefault(a, []).append((b, d, i))
        if t.get("oneway") != "yes": edge.setdefault(b, []).append((a, d, i))
def go(a, z):  # a 에서 z 까지 가장 짧은 길
    best, back, heap = {a: 0}, {}, [(0, a)]
    while heap:
        d, x = heapq.heappop(heap)
        if x == z: break
        if d > best[x]: continue
        for y, w, i in edge.get(x, []):
            if d + w < best.get(y, 1e18): best[y] = d + w; back[y] = (x, i); heapq.heappush(heap, (d + w, y))
    out = []
    while z != a: z, i = back[z]; out.append((z, i))
    return out[::-1]
tip = lambda i: {ways[i][1][0], ways[i][1][-1]}
link = [bool(tip(a) & tip(b)) for a, b in zip(mine, mine[1:])]  # 원본 순서에서 이어지는 토막만 거쳐 갈 곳으로 쓴다
if LIST:  # 차례대로 정류장 옆 찻길 토막을 지나게 한다. 길가 정류장은 가는 방향의 오른쪽에, 중앙 정류장은 일반 차로의 왼쪽에 있다
    cut = [(a, b, i, p, q) for a, es in edge.items() for b, _, i in es for z in [G.xy([a, b])] if len(z) == 2 for p, q in [z]]; A_, B_ = (np.array([c[k] for c in cut]) for k in (3, 4)); D_ = B_ - A_
    way1 = np.array([ways[c[2]][0].get("oneway") == "yes" for c in cut]); far = np.array([25 * (bool(mine) and c[2] not in mine) + 20 * (kind(ways[c[2]][0]) == "residential") for c in cut])
    def beside(nm, p, flip):
        f = np.clip(((p - A_) * D_).sum(1) / np.maximum((D_ ** 2).sum(1), 1e-9), 0, 1); r = p - A_ - D_ * f[:, None]; right = r[:, 0] * D_[:, 1] - r[:, 1] * D_[:, 0] > 0
        k = int(np.argmin(np.hypot(*r.T) + far * ("(중)" not in nm) + np.where(~right & way1 if "(중)" in nm else right != flip, 0, 1e3))); return cut[k][:3]
    gate = [beside(*x) for x in stops]; legs = [(gate[0][0], gate[0][2])]
    for u, w in zip(gate, gate[1:]):
        if u != w: legs += [*go(u[1], w[0]), (w[0], w[2])]
    last = gate[-1][1]
    for (nm, p, _), g_, h_ in zip(stops, gate, [None, *gate]):  # 자리를 잘못 잡으면 여기서 돌아가는 길이 길게 나온다
        w = h_ and go(h_[1], g_[0]); z = w and G.xy([a for a, _ in w] + [g_[0]]); print("  ", nm, ways[g_[2]][0].get("name"), "돌아온 길" if w is None else f"{np.hypot(*np.diff(z, axis=0).T).sum() if len(w) else 0:.0f} m, 곧장 {np.hypot(*(p - was)):.0f} m"); was = p
else:  # 노선에 적힌 토막의 가운데를 지나게 한다
    first, last = ways[mine[0]][1][0], ways[mine[-1]][1][-1]; via = [ways[i][1][len(ways[i][1]) // 2] for k, i in enumerate(mine) if all(link[max(0, k - 3):k + 3]) and len(ways[i][1]) > 2]
    legs = [e for a, z in zip([first, *via], [*via, last]) if a != z for e in go(a, z)]
chain, own = [a for a, _ in legs] + [last], [i for _, i in legs]
raw = G.xy(chain)
if LIST: raw = np.vstack([raw, raw[-1] + 26 * (raw[-1] - raw[-2]) / np.hypot(*(raw[-1] - raw[-2]))]); own.append(own[-1]); raw = np.vstack([raw[0] - 20 * (raw[1] - raw[0]) / np.hypot(*(raw[1] - raw[0])), raw]); own.insert(0, own[0])  # 첫 정류장 뒤에도 버스가 설 자리를 둔다. 모퉁이를 돌자마자 끝나는 2211번 종점에서 버스가 바로 설 자리
cum = np.r_[0, np.cumsum(np.hypot(*np.diff(raw, axis=0).T))]
print("길", round(cum[-1]), "m, 쓴 길 조각", len(set(own)), "/", len(mine), "메운 길", [ways[i][0].get("name") for i in dict.fromkeys(own) if i not in mine])

# ── 2. 1 m 마다의 길 모양과 차로 자료 ──
q = np.arange(0, cum[-1], 1.0); w0 = np.stack([np.interp(q, cum, raw[:, c]) for c in (0, 1)], 1)
seg = np.clip(np.searchsorted(cum, q, side="right") - 1, 0, len(own) - 1); T = [ways[own[k]][0] for k in seg]
def lanes(t):  # 우리 쪽 차로 수
    one = t.get("oneway") == "yes"; v = G.num(t.get("lanes:forward")) or (G.num(t.get("lanes")) or 0) / (1 if one else 2)
    if one and v > 6 and NO != 3217: v /= 2  # 일방통행 토막에 양쪽 차로를 더해 적은 곳(강남대로 8)
    if v >= 1: return min(6, max(2, int(v)))
    return 2 if "_link" in t["highway"] or not one else {"primary": 4, "secondary": 3}.get(kind(t), 2)  # shortcut: 차로 수가 없는 길은 등급으로 어림한다
def speed(t):  # 적혀 있지 않으면 서울 시내 기본 제한
    return int(G.num(t.get("maxspeed")) or (50 if kind(t) in ("primary", "secondary") else 30))
one = np.array([t.get("oneway") == "yes" for t in T]); n = median_filter(np.array([lanes(t) for t in T]), 161, mode="nearest")
v = np.array([speed(t) for t in T]); br = np.array([t.get("bridge", "no") != "no" for t in T]); lay = np.array([int(G.num(t.get("layer")) or 0) for t in T])
bus = np.array(["designated" in t.get("bus:lanes", "") for t in T])

def heads(p, k=1): d = np.roll(p, -k, 0) - np.roll(p, k, 0); d[:k] = d[k]; d[-k:] = d[-k - 1]; return np.unwrap(np.arctan2(d[:, 0], d[:, 1]))  # 북에서 시계 방향
h0 = heads(gaussian_filter1d(w0, 4, axis=0, mode="nearest"), 2)
turn = np.zeros(len(q)); turn[20:-20] = h0[40:] - h0[:-40]
corner = []
for k in np.argsort(-np.abs(turn)):
    if abs(turn[k]) < math.radians(44): break
    if all(abs(k - c) > 45 for c in corner): corner.append(int(k))
corner.sort(); bend = [c for c in corner if any(0 < abs(c - x) < 75 for x in corner)]; corner = [c for c in corner if c not in bend]  # 둥글게 이을 자리가 없게 붙은 모퉁이들은 길을 부드럽게 만든 것만으로 돈다
print("붙은 모퉁이", bend, "모퉁이", [(c, round(math.degrees(turn[c]))) for c in corner])

# ── 3. 반대쪽 찻길: 왼쪽 45 m 안에서 반대로 가는 같은 등급의 길을 찾는다 ──
BIG = [(i, t, G.xy(r)) for i, (t, r) in ways.items() if kind(t) in DRIVE[:5] and t.get("tunnel") != "yes"]
dense = lambda p, s=3: np.vstack([a + (b - a) * np.linspace(0, 1, max(2, int(np.hypot(*(b - a)) // s) + 1))[:, None] for a, b in zip(p, p[1:])])
pts, dirs, ln = [], [], []
for i, t, p in BIG:
    if len(p) < 2 or t.get("oneway") != "yes" or "_link" in t["highway"]: continue
    z = dense(p); d = np.gradient(z, axis=0); pts.append(z); dirs.append(np.arctan2(d[:, 0], d[:, 1])); ln.append(np.full(len(z), lanes(t)))
pts, dirs, ln = np.vstack(pts), np.concatenate(dirs), np.concatenate(ln); tree = cKDTree(pts)
opp, med = np.where(one, 0, n), np.zeros(len(q))
if one.any():
    found = np.full(len(q), np.nan); cnt = np.zeros(len(q))
    for k in np.flatnonzero(one)[::10]:
        near = [j for j in tree.query_ball_point(w0[k], 48) if math.cos(dirs[j] - h0[k]) < -0.9]
        rel = pts[near] - w0[k]; lat = rel[:, 0] * math.cos(h0[k]) - rel[:, 1] * math.sin(h0[k]) if near else np.zeros(0)
        ok = [(-a, ln[j]) for a, j, r in zip(lat, near, rel) if a < -5 and abs(r[0] * math.sin(h0[k]) + r[1] * math.cos(h0[k])) < 6]
        if ok: found[k], cnt[k] = min(ok)
    for k in np.flatnonzero(one)[::10]:
        win = slice(max(0, k - 150), k + 151); f = found[win][::1]; f = f[~np.isnan(f)]; tried = one[win].sum() / 10
        if len(f) > 0.4 * tried:
            c = cnt[win]; m = int(np.median(c[c > 0])); opp[k:k + 10] = np.where(one[k:k + 10], m, opp[k:k + 10]); med[k:k + 10] = np.clip(np.median(f) - (n[k] + m) * W / 2, 0.6, 14)

# ── 4. 버스가 달리는 선: 보통은 맨 오른쪽 차로, 중앙버스차로와 좌회전 앞에서는 맨 왼쪽 차로 ──
wt = cKDTree(w0); halt = [int(wt.query(p)[1]) for _, p, _ in stops]
assert (np.diff(halt) > 0).all(), [(stops[k][0], stops[k + 1][0]) for k in np.flatnonzero(np.diff(halt) <= 0)]
runs_, central = [], np.zeros(len(q), bool)  # 중앙 정류장이 이어지는 구간들(송파대로, 도봉로, 종로, 강남대로)의 [첫 정류장, 끝 정류장]
for j, (nm, *_) in enumerate(stops):
    if "(중)" in nm: runs_ = runs_[:-1] + [[runs_[-1][0], halt[j]]] if j and "(중)" in stops[j - 1][0] else runs_ + [[halt[j]] * 2]
for a, b in runs_: central[a - 220:b + 30] = True
if LIST: n = np.where(central & ~bus, np.minimum(6, n + 1), n)  # 버스차로를 따로 그린 곳은 한 차로를 더한다
pick = np.where(central, 0, n - 1).astype(float)
ends = [0, *corner, len(q)]
for c in corner:
    if turn[c] < 0: a = max([c - 110] + [x + 25 for x in corner if x < c] + [y + 24 for y in halt if y < c]); pick[a:c] = 0  # 정류장을 떠난 뒤에 옮긴다
for c in corner:  # 중앙차로에서 나온 뒤 정류장 없이 좌회전하면 왼쪽 차로로 그대로 간다
    b = max((b for _, b in runs_ if b < c), default=None)
    if turn[c] < 0 and b and not any(b < y < c for y in halt): pick[b:c] = 0
line, info = [], []
for a, b in zip(ends, ends[1:]):
    i, j = a + (18 if a else 0), b - (18 if b < len(q) else 0)
    z = gaussian_filter1d(w0[i:j], 10, axis=0, mode="nearest"); h = gaussian_filter1d(heads(z, 3), 6, mode="nearest")
    def ease(y, k=20):  # 차로가 늘고 줄거나 차로를 옮기는 곳을 80 m(중앙차로로 건너갈 때는 200 m)에 걸쳐 잇는다
        for _ in range(2): y = np.convolve(np.pad(y.astype(float), k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), "valid")
        return y
    L_ = ease(np.where(one[i:j], -n[i:j] * W / 2, 0)); R_ = ease(np.where(one[i:j], n[i:j] * W / 2, n[i:j] * W)); t = ease(pick[i:j] == 0, 50 if central[i:j].any() else 20)
    off = (1 - t) * (R_ - W / 2) + t * (L_ + W / 2)
    o = z + np.stack([np.cos(h), -np.sin(h)], 1) * off[:, None]
    line.append(o); info.append(np.stack([n[i:j], L_ - off, opp[i:j], med[i:j], v[i:j], br[i:j], central[i:j], R_ - off], 1).astype(float))  # 둘째와 마지막: 달리는 선에서 우리 찻길 왼쪽·오른쪽 끝까지
out, att = [line[0]], [info[0]]; arcs = []
for c, o, f in zip(corner, line[1:], info[1:]):
    p = out[-1]; u = p[-1] - p[-9]; u /= np.hypot(*u); w = o[8] - o[0]; w /= np.hypot(*w)
    cr = u[0] * w[1] - u[1] * w[0]; th = math.atan2(cr, u @ w); d = o[0] - p[-1]; x = p[-1] + u * (d[0] * w[1] - d[1] * w[0]) / cr   # 두 길을 곧게 늘려 만나는 점. th > 0 이면 좌회전
    r = LEFT if th > 0 else RIGHT; t = r * math.tan(abs(th) / 2)
    ext = np.vstack([p, p[-1] + u * np.arange(1, 90)[:, None]]); e2 = np.vstack([o[0] - w * np.arange(89, 0, -1)[:, None], o])
    k1 = int(np.argmin(np.hypot(*(ext - (x - u * t)).T))); k2 = int(np.argmin(np.hypot(*(e2 - (x + w * t)).T)))
    N1 = np.array([-u[1], u[0]]) * np.sign(th); mid_ = x - u * t + N1 * r; phi = np.linspace(0, th, max(4, int(abs(th) * r)))[1:-1]
    base = -N1 * r; arc = np.stack([mid_[0] + base[0] * np.cos(phi) - base[1] * np.sin(phi), mid_[1] + base[0] * np.sin(phi) + base[1] * np.cos(phi)], 1)
    a1 = np.vstack([att[-1], np.repeat(att[-1][-1:], 89, 0)])[:k1 + 1]; a2 = np.vstack([np.repeat(f[:1], 89, 0), f])[k2:]
    s0 = sum(len(z) for z in out[:-1]) + k1; arcs.append((s0, s0 + len(arc), th > 0))
    lam = np.linspace(0, 1, len(arc))[:, None]; mix = a1[-1] * (1 - lam) + a2[0] * lam; mix[:, [0, 2, 4, 5, 6]] = np.where(lam < 0.5, a1[-1], a2[0])[:, [0, 2, 4, 5, 6]]
    out[-1], att[-1] = ext[:k1 + 1], a1; out += [arc, e2[k2:]]; att += [mix, a2]
P, A = np.vstack(out), np.vstack(att); s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
g = np.arange(0, s[-1], 0.5); P = np.stack([np.interp(g, s, P[:, c]) for c in (0, 1)], 1); P = gaussian_filter1d(P, 5, axis=0, mode="nearest")
near = np.clip(np.searchsorted(s, g), 0, len(s) - 1); A = np.stack([np.interp(g, s, A[:, c]) if c in (1, 3, 7) else A[near, c] for c in range(8)], 1); arcs = [(s[a], s[b], l) for a, b, l in arcs]
H = heads(P, 2); R0 = 1 / np.maximum(1e-6, np.abs(np.gradient(gaussian_filter1d(H, 4), 0.5)))
for a, b in G.spans(R0 < 45):
    if bend and any(abs(cKDTree(P[a:b]).query(w0[c])[0]) < 25 for c in bend): arcs.append((g[a], g[b - 1], bool(H[b - 1] < H[a])))
arcs.sort(); print("달리는 선", round(g[-1]), "m, 가장 좁게 도는 곳", round(R0.min(), 1), "m, 반지름 11 m 아래", int((R0 < 11).sum() / 2), "m")
ptree = cKDTree(P); at = lambda k, lat: P[k] + np.stack([np.cos(H[k]), -np.sin(H[k])], -1) * np.asarray(lat)[..., None]
nn, lf, mm, md = A[:, 0], A[:, 1], A[:, 2], gaussian_filter1d(A[:, 3], 20)
rt = A[:, 7] + GUT  # 우리 찻길 오른쪽 연석
for z in (lf, rt): z[:] = gaussian_filter1d(z, 12, mode="nearest")
outer = np.where(mm > 0, lf - md - mm * W, lf) - GUT  # 왼쪽 끝 연석

# ── 5. 정류장: 지도의 정류장 자리를 달리는 선에 내린다 ──
stop = [float(g[ptree.query(p)[1]]) for _, p, _ in stops]
print("정류장 사이", np.diff(stop).round().astype(int).tolist()); assert (np.diff(stop) > 60).all()

# ── 6. 만나는 길, 교차로, 신호 ──
corridor = [np.vstack([at(k, rt[k] + WALK), at(k + 20, rt[k + 20] + WALK), at(k + 20, outer[k + 20] - WALK), at(k, outer[k] - WALK)]) for k in range(0, len(g) - 21, 20)]
road = [np.vstack([at(k, rt[k]), at(k + 20, rt[k + 20]), at(k + 20, outer[k + 20]), at(k, outer[k])]) for k in range(0, len(g) - 21, 20)]
def locate(z):  # 점마다 (선에서 가장 가까운 칸, 오른쪽으로 떨어진 거리)
    d, k = ptree.query(z); r = z - P[k]; return d, k, r[:, 0] * np.cos(H[k]) - r[:, 1] * np.sin(H[k])
def same(i, t, p):  # 우리 길이나 나란한 반대쪽 길: 따로 그리지 않는다
    if i in own: return True
    if len(p) < 2: return False
    z = dense(p, 4); d, k, lat = locate(z); a = np.gradient(z, axis=0); along = np.abs(np.cos(np.arctan2(a[:, 0], a[:, 1]) - H[k])) > 0.9
    return ((lat > outer[k] - 3) & (lat < rt[k] + 3) & along & (d < 60)).mean() > 0.55
cross = []
for i, (t, r) in ways.items():
    if kind(t) not in DRIVE or t.get("tunnel") == "yes": continue
    p = G.xy(r)
    if len(p) < 2 or ptree.query(p)[0].min() > 70 or same(i, t, p): continue
    z = dense(p, 1.5); d, k, lat = locate(z)
    if ((lat > outer[k] - 1) & (lat < rt[k] + 1) & (np.abs(lat) < d + 0.5) & (d < 60)).any() and (lay_ := int(G.num(t.get("layer")) or 0)) == 0 and t.get("bridge", "no") == "no":
        a = np.gradient(z, axis=0); cross.append((z, np.full(len(z), (WIDTH[kind(t)] * (0.6 if t.get("oneway") == "yes" else 1)) / 2), np.full(len(z), kind(t) in DRIVE[:5] and "_link" not in t["highway"]), np.arctan2(a[:, 0], a[:, 1])))
twice = [int(k) for k in range(0, len(g), 20) if any(abs(j - k) > 600 for j in ptree.query_ball_point(P[k], 90))]  # 같은 사거리를 두 번 지나는 곳(2211번 장안사거리)의 우리 길
cs = np.concatenate([np.full(len(c[0]), -1e9) for c in cross] + [np.array(twice) / 2.0])  # 그 점이 우리 길이면 달린 거리
cross.append((np.array([at(k, lf[k]) for k in twice]).reshape(-1, 2), np.full(len(twice), 10.0), np.ones(len(twice), bool), H[twice]))
cz, cw, cb, ch = (np.concatenate([c[j] for c in cross]) for j in range(4)); ct = cKDTree(cz)
def hit(p, extra, big=False):  # 그 점이 만나는 길 위인가
    out = np.zeros(len(p), bool)
    for k, js in enumerate(ct.query_ball_point(p, 16)):
        js = [j for j in js if abs(cs[j] - k) > 300 and (cb[j] or not big) and (not big or abs(math.sin(ch[j] - H[k * 2])) > 0.6)]
        out[k] = any(np.hypot(*(cz[j] - p[k])) < cw[j] + extra for j in js)
    return out
K = np.arange(0, len(g), 2)  # 1 m 칸
def runs(o, join=0, bit=0):
    o = o.copy()
    for i, j in G.spans(~o):
        if j - i < join and i and j < len(o): o[i:j] = True
    return [[int(i), int(j)] for i, j in G.spans(o) if j - i > bit]
inner = np.zeros(len(K), bool)
for a, b, l in arcs: inner[max(0, int(a) - 4):int(b) + 4] = True
bridge = A[K, 5] > 0
X = [x for x in runs((hit(at(K, np.zeros(len(K))), 1, True) | hit(at(K, lf[K] + 1.6), 1, True) | inner) & ~bridge, 14, 5)]
openR = runs((hit(at(K, rt[K] + 1.5), 3) | (inner & hit(at(K, rt[K] + 1.5), 6))) & ~bridge, 6, 2); openL = runs((hit(at(K, outer[K] - 1.5), 3) | (inner & hit(at(K, outer[K] - 1.5), 6))) & ~bridge, 6, 2)
lamp = sorted({float(g[ptree.query(p)[1]]) for c in chain for t in [db.execute(f"SELECT tags FROM nodes WHERE id={c}").fetchone()] if t and t[0] and t[0].get("highway") == "traffic_signals" for p in [G.xy([c])[0]] if len(p)})
walk = sorted({float(g[ptree.query(p)[1]]) for c in chain for t in [db.execute(f"SELECT tags FROM nodes WHERE id={c}").fetchone()] if t and t[0] and t[0].get("highway") == "crossing" for p in [G.xy([c])[0]] if len(p)})
light, used = [], set()   # [정지선, 교차로 시작, 끝, 0 직진·1 좌회전]
for a, b in X:
    near_ = [x for x in lamp if a - 45 < x < b + 18]; used |= set(near_)
    way = next((l for u, w, l in arcs if u < b and w > a), None)
    if way is False: continue  # 우회전은 신호 없이 돈다
    if not near_ and (not LIST or light and a - light[-1][2] < 150 or any(0 < x - b < 150 for x in lamp)): continue  # 새 노선은 지도에 신호등이 빠진 큰 교차로에도 세운다(어림)
    light.append([a - 7, a, b, int(way is True)])
for x in lamp:
    if x not in used and all(abs(x - y[0]) > 45 and not (y[1] - 40 < x < y[2] + 40) for y in light): light.append([int(x) - 5, int(x), int(x) + 4, 0]); used.add(x)  # 횡단보도 신호
light = sorted(z for z in light if z[0] > 20); light = [z for k, z in enumerate(light) if k == 0 or z[0] - light[k - 1][2] > 12]
for k in range(len(stop)):  # 정류장이 교차로나 정지선에 걸리면 가까운 빈 자리로 민다
    bad = lambda y: any(u - 6 < y < w + 13 for u, w in X) or any(z[0] - 4 < y < z[2] + 13 for z in light) or LIST and (y > g[-1] - 4 or any(u - 2 < y < w + 32 for u, w, _ in arcs) or "(중)" not in stops[k][0] and rt[int(y * 2) - 24:int(y * 2) + 4].max() > 2.2)  # 모퉁이를 막 돈 자리, 찻길이 넓어지기 시작하는 자리도 피한다
    if bad(stop[k]): was = stop[k]; stop[k] = min((y for y in np.arange(was - 60, was + 61) if not bad(y)), key=lambda y: abs(y - was)); print("  옮긴 정류장", stops[k][0], round(stop[k] - was), "m")
stop = [round(x) for x in stop]; print("정류장 옆 연석까지", [round(float(rt[min(x * 2, len(rt) - 1)]), 1) for x, (nm, *_) in zip(stop, stops) if "(중)" not in nm])
print("교차로", len(X), "신호", len(light), "좌회전 신호", sum(z[3] for z in light), "오른쪽 트임", len(openR), "제한속도", sorted(set(A[:, 4].astype(int))), "차로", np.unique(nn.astype(int), return_counts=True))

# ── 7. 둘레 풍경 ──
rtree = cKDTree(np.vstack([P[::4]]))
def hits(z):
    d, k, lat = locate(z); return bool(((d < 60) & (np.abs(lat) > d - 1) & (lat < rt[k] + 2.2) & (lat > outer[k] - 2.2)).any())
B, Wt, Gr, R, _ = G.around(NO, P[::10], np.ones(len(P[::10]), bool), False, close=5, mine=corridor, hits=hits, skip=same)
for a, b in G.spans(np.diff(twice) == 20) if twice else []: R.append([13, 0, *(int(v_) for k in twice[a:b + 1] for v_ in np.round(at(k, lf[k])))])
for r in R:  # 우리가 다리 위일 때 그 밑을 지나는 길은 넘어가지 않게
    if r[1]:
        z = dense(np.array(r[2:], float).reshape(-1, 2), 5); d, k, lat = locate(z)
        if (d < 8).any() and A[k[d < 8], 5].any(): r[1] = 0
J = K[::10]; f1 = lambda a: [round(float(x), 2) for x in a[J]]
part = lambda n: re.split(r"(?<!\d)\.|\.(?!\d)", n.replace("(중)", ""))  # 4.19민주묘지역의 점에서는 나누지 않는다
data = {"len": round(float(g[-1]), 1), "step": STEP, "path": [round(float(x), 2) for x in P[::4].ravel()], "at": stop, "open": [[0, round(float(g[-1]))]], "high": [],
        "names": [part(n_)[0] for n_, *_ in stops], "sub": [", ".join(part(n_)[1:]) for n_, *_ in stops], "mid": ["(중)" in n_ for n_, *_ in stops],
        "rt": f1(rt), "lf": f1(lf), "n": [int(x) for x in nn[J]], "m": [int(x) for x in mm[J]], "md": f1(md), "v": [int(x) for x in A[J, 4]], "br": runs(bridge, 20, 20), "bus": runs(A[K, 6] > 0),
        "x": X, "or": openR, "ol": openL, "sig": light, "turn": [[round(a), round(b), int(l)] for a, b, l in arcs], "b": B, "w": Wt, "g": Gr, "r": R}
fn = G.OUT / f"{NO}.json"; fn.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("건물", len(B), "물", len(Wt), "녹지", len(Gr), "길", len(R), "다리", data["br"], "버스차로", data["bus"], "파일", fn.stat().st_size // 1024, "KB")
st = [{"name": a, "sub": b, **({"dist": stop[k + 1] - stop[k]} if k + 1 < len(stop) else {})} for k, (a, b) in enumerate(zip(data["names"], data["sub"]))]
js = G.HERE / "game" / "data_bus.js"; all_ = {x["id"]: x for x in json.loads(js.read_text(encoding="utf-8").split("export const BUSES = ")[1].rstrip().rstrip(";"))}
all_[NO] = {"id": NO, "name": f"{NO}번 버스", "way": WAY, "color": COLOR, "bus": 1, "st": st}
js.write_text("// make_bus.py 가 만든다. 정류장 자리와 거리는 지도에서 잰 값. © OpenStreetMap contributors, ODbL\nexport const BUSES = " + json.dumps([all_[k] for k in ROUTES if k in all_], ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")

if len(sys.argv) > 2:  # 모퉁이마다 잘라 본 그림
    cells = []
    for a, b, l in arcs:
        c = P[int((a + b))]; S_ = 5; im = np.full((480, 480, 3), 245, np.uint8); px = lambda z: ((np.atleast_2d(z) - c) * [S_, -S_] + 240).round().astype(np.int32)
        for r in R: cv2.polylines(im, [px(np.array(r[2:], float).reshape(-1, 2))], False, (200, 200, 200), max(1, int(r[0] * S_)))
        for z in road[max(0, int(a) // 10 - 12):int(b) // 10 + 12]: cv2.fillPoly(im, [px(z)], (170, 170, 170))
        for z in B: cv2.fillPoly(im, [px(np.array(z[2:], float).reshape(-1, 2) / 10)], (150, 180, 220))
        for k in range(max(0, int(a) - 110), min(len(K) - 1, int(b) + 110)):
            i = K[k]; cv2.circle(im, px(P[i])[0].tolist(), 1, (0, 0, 220), -1)
            for iv, lt in ((openR, rt[i]), (openL, outer[i])):
                if not any(u <= k <= w for u, w in iv): cv2.circle(im, px(at(i, lt))[0].tolist(), 1, (0, 120, 0), -1)
        for z in light:
            i = min(len(P) - 1, z[0] * 2); cv2.line(im, px(at(i, lf[i]))[0].tolist(), px(at(i, rt[i]))[0].tolist(), (255, 0, 0), 2)
        cv2.putText(im, f"{a:.0f} {'L' if l else 'R'}", (8, 24), 0, .8, (0, 0, 0), 2); cells.append(im)
    while len(cells) % 5: cells.append(np.full((480, 480, 3), 255, np.uint8))
    cv2.imencode(".png", np.vstack([np.hstack(cells[i:i + 5]) for i in range(0, len(cells), 5)]))[1].tofile(sys.argv[2])
