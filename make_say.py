# 안내방송 문장과 음성을 만든다. 결과: game/snd/say/<이름>.mp3
# 문장은 직접 썼고 목소리는 글로 설명해서 만든 합성음이다(Qwen3-TTS 1.7B VoiceDesign, Apache-2.0). 실제 성우나 운영사 음원을 쓰거나 흉내 내지 않았다.
# 실행: python make_say.py            → 만들 문장 목록을 화면에 JSON 으로
#       python make_say.py <wav 폴더> → 고른 녹음 <이름>.wav 를 앞뒤 자르고 크기를 맞춰 mp3 로 바꾼다 (ffmpeg 필요)
import json, pathlib, re, subprocess, sys

HERE = pathlib.Path(__file__).parent
OUT = HERE / "game" / "snd" / "say"
LINES = json.loads((HERE / "game" / "data.js").read_text(encoding="utf-8").split("export const LINES = ")[1].rstrip().rstrip(";"))
BUSES = json.loads((HERE / "game" / "data_bus.js").read_text(encoding="utf-8").split("export const BUSES = ")[1].rstrip().rstrip(";"))
STOP = {  # 이름과 읽는 말이 다른 정류장. 나머지는 이름과 부이름을 그대로 읽는다
    "봉은사": "봉은사, 삼성일파출소 앞",
    "잠실새내역4번출구": "잠실새내역 사번 출구",
    "잠실트리지움아파트앞": "잠실트리지움아파트 앞",
    "문정1동주민센터": "문정일동주민센터, 로데오거리",
    "가락현대1차아파트정문": "가락현대 일차아파트정문",
    "가락쌍용1차아파트": "가락쌍용 일차아파트",
    "개롱역3번출구": "개롱역 삼번 출구",
    "거여역5번출구": "거여역 오번 출구",
    "위례포레샤인18단지": "위례포레샤인 십팔단지",
    "위례포레샤인": "위례포레샤인, 위례 삼십일단지후문",
    "4.19민주묘지역": "사일구 민주묘지역",
    "빨래골입구": "빨래골입구, 수유일동주민센터",
    "롯데마트삼양점": "롯데마트삼양점, 래미안 일차아파트",
    "동대문역사문화공원역8번출구": "동대문역사문화공원역 팔번 출구",
    "장충체육관앞": "장충체육관 앞",
    "약수역10번출구": "약수역 십번 출구",
    "약수역8번출구": "약수역 팔번 출구, 신당사회복지관",
    "송도병원건너": "송도병원 건너",
    "다산동": "다산동, 버티고개역 일번 출구",
    "지하철2호선강남역": "지하철 이호선 강남역",
    "창신교회앞": "창신교회 앞, 서리풀노리학교",
    "서울교대정문앞": "서울교대정문 앞",
    "교대역13번출구": "교대역 십삼번 출구",
    "교대역2번출구": "교대역 이번 출구",
    "고대앞": "고대 앞",
    "우리은행장안지점앞": "우리은행장안지점 앞",
    "장한평역2번출구": "장한평역 이번 출구",
    "청년회의소앞": "청년회의소 앞",
    "동아·위더스빌아파트": "동아, 위더스빌아파트",
    "동답한신·동아아파트": "동답한신, 동아아파트",
    "동대문구·성동구선거관리위원회": "동대문구, 성동구선거관리위원회",
    "장안동삼성쉐르빌아파트앞": "장안동삼성쉐르빌아파트 앞",
    "NH농협장안평지점": "엔에이치농협 장안평지점",
    "장안2동주민센터": "장안이동주민센터",
    "장안동현대아파트앞": "장안동현대아파트 앞",
    "휘경2동주민센터": "휘경이동주민센터",
}
NUM = "영일이삼사오육칠팔구"
RAIL = {**{str(n): (NUM[n] + "호선", f"Line {n}") for n in range(1, 10)}, "gj": ("경의중앙선", "the Gyeongui Jungang Line"), "sb": ("수인분당선", "the Suin Bundang Line"),
        "sbd": ("신분당선", "the Shinbundang Line"), "sl": ("신림선", "the Sillim Line"), "ap": ("공항철도", "the Airport Railroad"), "ui": ("우이신설선", "the Ui Sinseol Line"),
        "sh": ("서해선", "the Seohae Line"), "gc": ("경춘선", "the Gyeongchun Line"), "gtx": ("지티엑스 에이 노선", "G T X A"),
        "uj": ("의정부경전철", "the Uijeongbu Light Rail"), "i1": ("인천 일호선", "Incheon Line 1"), "i2": ("인천 이호선", "Incheon Line 2")}
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", s["en"].lower()).strip("-")  # game.js 의 slug 와 같다

def texts():
    t = {"ko-left": "내리실 문은 왼쪽입니다.", "ko-right": "내리실 문은 오른쪽입니다.", "en-left": "The doors are on your left.", "en-right": "The doors are on your right.",
         "ko-last": "이 열차의 마지막 역입니다.", "en-last": "This is the last stop of this train.", "ko-close": "출입문을 닫습니다."}
    for l in LINES:
        for s in l["st"]:
            n = re.sub(r"\d", lambda m: NUM[int(m[0])], s["name"])
            t["ko-" + slug(s)] = f"이번 역은 {n}입니다." if n.endswith("역") else f"이번 역은 {n}, {n}역입니다."
            t["en-" + slug(s)] = f"This stop is {s['en'].replace('&', 'and') if ' ' in s['en'] and not s['en'].endswith(('-ga', 'Jungang')) else n.replace('을지로입구', '을지로일가')}."  # City Hall 처럼 옮긴 이름은 영어로. 소리대로 적은 이름은 한글로 줘야 한국어 발음으로 읽는다
            if "to" in s:
                k, e = zip(*(RAIL[x] for x in s["to"])); code = "-".join(s["to"])
                t["ko-to-" + code] = ", ".join(k) + (" 열차로" if k[-1].endswith("노선") else "로" if k[-1][-1] in "도철" else "으로") + " 갈아타실 분은 이번 역에서 내리시기 바랍니다."
                t["en-to-" + code] = "You can transfer to " + (", ".join(e[:-1]) + " and " + e[-1] if len(e) > 1 else e[0]) + "."
    t["3217/doors"] = "문이 닫힙니다."; t["3217/final"] = "이 버스의 마지막 정류장입니다. 두고 내리시는 물건이 없는지 확인해 주시기 바랍니다."
    for b in BUSES:
        for i, s in enumerate(b["st"]):
            n = STOP.get(s["name"], ", ".join(filter(None, (s["name"], s["sub"])))); t[f"{b['id']}/now-{i}"] = f"이번 정류장은 {n}입니다."
            if i: t[f"{b['id']}/next-{i}"] = f"다음 정류장은 {n}입니다."
    return t

if __name__ == "__main__":
    T = texts()
    for b in BUSES: (OUT / str(b["id"])).mkdir(parents=True, exist_ok=True)
    if len(sys.argv) < 2:
        print(json.dumps(T, ensure_ascii=False, indent=0)); sys.exit()
    trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.03"
    T = {k: v for k, v in T.items() if (pathlib.Path(sys.argv[1]) / f"{k}.wav").exists()}  # 폴더에 있는 녹음만
    for k in T:  # 앞뒤 빈 소리를 자르고 차내 스피커처럼 아주 낮은 소리와 높은 소리를 줄인다
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(pathlib.Path(sys.argv[1]) / f"{k}.wav"), "-af", f"{trim},areverse,{trim},areverse,highpass=f=170,lowpass=f=7500,loudnorm=I=-18:TP=-2:LRA=7,aresample=24000", "-ac", "1", "-b:a", "48k", str(OUT / f"{k}.mp3")], check=True)
    print(len(T), "개", round(sum(f.stat().st_size for f in OUT.rglob("*.mp3")) / 1e6, 1), "MB")
