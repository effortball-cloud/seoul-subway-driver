# 안내방송 문장과 음성을 만든다. 결과: game/snd/say/<이름>.mp3
# 문장은 직접 썼고 목소리는 글로 설명해서 만든 합성음이다(Qwen3-TTS 1.7B VoiceDesign, Apache-2.0). 실제 성우나 운영사 음원을 쓰거나 흉내 내지 않았다.
# 실행: python make_say.py            → 만들 문장 목록을 화면에 JSON 으로
#       python make_say.py <wav 폴더> → 고른 녹음 <이름>.wav 를 앞뒤 자르고 크기를 맞춰 mp3 로 바꾼다 (ffmpeg 필요)
import json, pathlib, re, subprocess, sys

HERE = pathlib.Path(__file__).parent
OUT = HERE / "game" / "snd" / "say"
LINES = json.loads((HERE / "game" / "data.js").read_text(encoding="utf-8").split("export const LINES = ")[1].rstrip().rstrip(";"))
NUM = "영일이삼사오육칠팔구"
RAIL = {**{str(n): (NUM[n] + "호선", f"Line {n}") for n in range(1, 10)}, "gj": ("경의중앙선", "the Gyeongui Jungang Line"), "sb": ("수인분당선", "the Suin Bundang Line"),
        "sbd": ("신분당선", "the Shinbundang Line"), "sl": ("신림선", "the Sillim Line"), "ap": ("공항철도", "the Airport Railroad"), "ui": ("우이신설선", "the Ui Sinseol Line"),
        "sh": ("서해선", "the Seohae Line"), "gc": ("경춘선", "the Gyeongchun Line"), "gtx": ("지티엑스 에이 노선", "G T X A")}
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", s["en"].lower()).strip("-")  # game.js 의 slug 와 같다

def texts():
    t = {"ko-left": "내리실 문은 왼쪽입니다.", "ko-right": "내리실 문은 오른쪽입니다.", "en-left": "The doors are on your left.", "en-right": "The doors are on your right.",
         "ko-last": "이 열차의 마지막 역입니다.", "en-last": "This is the last stop of this train.", "ko-close": "출입문을 닫습니다."}
    for l in LINES:
        for s in l["st"]:
            n = re.sub(r"\d", lambda m: NUM[int(m[0])], s["name"])
            t["ko-" + slug(s)] = f"이번 역은 {n}입니다." if n.endswith("역") else f"이번 역은 {n}, {n}역입니다."
            t["en-" + slug(s)] = f"This stop is {s['en'].replace('&', 'and') if ' ' in s['en'] and not s['en'].endswith('-ga') else n.replace('을지로입구', '을지로일가')}."  # City Hall 처럼 옮긴 이름은 영어로. 소리대로 적은 이름은 한글로 줘야 한국어 발음으로 읽는다
            if "to" in s:
                k, e = zip(*(RAIL[x] for x in s["to"])); code = "-".join(s["to"])
                t["ko-to-" + code] = ", ".join(k) + (" 열차로" if k[-1].endswith("노선") else "로" if k[-1][-1] in "도" else "으로") + " 갈아타실 분은 이번 역에서 내리시기 바랍니다."
                t["en-to-" + code] = "You can transfer to " + (", ".join(e[:-1]) + " and " + e[-1] if len(e) > 1 else e[0]) + "."
    return t

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True); T = texts()
    if len(sys.argv) < 2:
        print(json.dumps(T, ensure_ascii=False, indent=0)); sys.exit()
    trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.03"
    for k in T:  # 앞뒤 빈 소리를 자르고 차내 스피커처럼 아주 낮은 소리와 높은 소리를 줄인다
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(pathlib.Path(sys.argv[1]) / f"{k}.wav"), "-af", f"{trim},areverse,{trim},areverse,highpass=f=170,lowpass=f=7500,loudnorm=I=-18:TP=-2:LRA=7,aresample=24000", "-ac", "1", "-b:a", "48k", str(OUT / f"{k}.mp3")], check=True)
    print(len(T), "개", round(sum(f.stat().st_size for f in OUT.glob("*.mp3")) / 1e6, 1), "MB")
