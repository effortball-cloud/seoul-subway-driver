# 로컬 Z-Image 로 뽑은 원본(tex/*.png)을 이어 붙는 재질 그림 game/img/*.webp 로 다듬는다.
# 실행: python make_img.py <원본 폴더>
import pathlib, sys
import cv2
import numpy as np

SRC = pathlib.Path(sys.argv[1]); OUT = pathlib.Path(__file__).parent / "game" / "img"; OUT.mkdir(exist_ok=True)
def load(n): return cv2.imdecode(np.fromfile(SRC / f"{n}.png", np.uint8), cv2.IMREAD_COLOR).astype(np.float32)
def save(n, a, q=82):
    ok, b = cv2.imencode(".webp", np.clip(a, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q]); b.tofile(OUT / f"{n}.webp"); print(n, a.shape, len(b) // 1024, "KB")
def wrap(a, x0, y0, w, h, mx, my):  # x0,y0 에서 w×h 를 잘라 끝 mx,my 만큼을 앞쪽 바깥과 섞어 이음매를 없앤다
    c = a[y0:y0 + h, x0:x0 + w].copy()
    if mx:
        t = np.linspace(0, 1, mx)[None, :, None]; c[:, w - mx:] = c[:, w - mx:] * (1 - t) + a[y0:y0 + h, x0 - mx:x0] * t
    if my:
        t = np.linspace(0, 1, my)[:, None, None]; up = a[y0 - my:y0, x0:x0 + w].copy()
        if mx: s = np.linspace(0, 1, mx)[None, :, None]; up[:, w - mx:] = up[:, w - mx:] * (1 - s) + a[y0 - my:y0, x0 - mx:x0] * s
        c[h - my:] = c[h - my:] * (1 - t) + up * t
    return c
def even(a, k=0.8):  # 넓은 얼룩(밝기 차이)을 눌러 반복이 덜 보이게
    g = cv2.GaussianBlur(a.mean(2), (0, 0), a.shape[1] / 7)[..., None]; return a * (1 - k + k * g.mean() / g)
def tone(a, sat=1.0, gain=1.0): m = a.mean(2, keepdims=True); return (m + (a - m) * sat) * gain
def size(a, w, h): return cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA)

# 건물 겉면: 창문 주기에 맞춰 자른다
save("apt", size(wrap(even(load("apt"), .5), 22, 362, 545, 582, 6, 6), 512, 512))
save("brick", size(tone(wrap(even(load("brick"), .5), 62, 238, 762, 639, 12, 8), .55, 1.05), 512, 512))
save("office", size(wrap(even(load("office"), .5), 106, 488, 680, 496, 0, 6), 512, 512))
save("shop", size(wrap(even(load("shop"), .5), 66, 176, 765, 630, 10, 6), 512, 512))
# 바닥과 벽
save("tile", size(wrap(even(load("tile"), .7), 111, 163, 670, 632, 6, 6), 512, 512))      # 5칸 × 8칸
save("floor", size(wrap(even(load("floor"), .9), 390, 640, 260, 260, 60, 40), 256, 256))    # 화강석 알갱이만. 줄눈은 코드로 긋는다
for n, k, s in (("wall", .9, .7), ("ballast", .9, .7), ("roof", .9, .6), ("ground", .9, 1), ("water", .95, .35), ("grass", .9, .8)):
    a = tone(even(load(n), k), s); save(n, size(wrap(a, 200, 200, 800, 800, 180, 180), 512, 512), 80)
save("sky", size(load("sky"), 1024, 585), 88)

def cut(a, key):  # 배경 지우기: key(그림) → 0..1 배경일 확률
    al = 1 - np.clip(key(a), 0, 1); return al
def bleed(rgb, al):  # 투명한 곳에 가까운 색을 채워 가장자리 색 번짐을 막는다
    w = (al > .9).astype(np.float32)[..., None]; r = rgb * w; out = rgb.copy(); f = w.copy()
    for s in (2, 4, 8, 16, 32):
        b = cv2.GaussianBlur(r, (0, 0), s); q = cv2.GaussianBlur(w, (0, 0), s)
        q = q if q.ndim == 3 else q[..., None]; m = (f < .5) & (q > 1e-3); out = np.where(m, b / np.maximum(q, 1e-3), out); f = np.where(m, 1, f)
    return out
def green(a):  # 발밑 그림자는 초록이 옅어 문턱을 낮춘다
    d = a[..., 1] - np.maximum(a[..., 0], a[..., 2]); foot = (np.arange(len(a)) > len(a) * .9)[:, None]; return np.where(foot, (d - 3) / 9, (d - 16) / 14)
white = lambda a: (a.min(2) - 165) / 30 * (a.max(2) - a.min(2) < 45)  # 잎 가장자리의 흰 테까지 지운다

def people(names):
  cells = []
  for n in names:
    a = load(n); al = cv2.erode(cut(a, green), np.ones((3, 3))); a[..., 1] = np.minimum(a[..., 1], np.maximum(a[..., 0], a[..., 2]) + 2)  # 초록 번짐 제거
    top = np.array([(np.flatnonzero(c > .5)[:1].tolist() or [9999])[0] for c in al.T]); band = top < np.sort(top)[60] + 70   # 머리가 있는 열
    e = np.flatnonzero(np.diff(np.r_[0, band.astype(int), 0])); head = [(p + q) / 2 for p, q in zip(e[::2], e[1::2]) if q - p > 25]
    edge = [0, *((p + q) / 2 for p, q in zip(head, head[1:])), al.shape[1]]
    for p, q in zip(edge, edge[1:]):  # 팔이 맞닿은 사람은 머리 사이 가운데에서 가른다
        m = al[:, int(p):int(q)]; k, lab, st, _ = cv2.connectedComponentsWithStats((m > .5).astype(np.uint8)); i = 1 + st[1:, 4].argmax(); x, y, w, h, _ = st[i]
        one = np.where(lab[y:y + h, x:x + w] == i, m[y:y + h, x:x + w], 0); s = 380 / h
        c = np.dstack([bleed(a[y:y + h, int(p) + x:int(p) + x + w], one), one * 255]); cells.append((n, w / h, cv2.resize(c, (round(w * s), 380), interpolation=cv2.INTER_AREA)))
  print("사람", len(cells), [round(c[1], 2) for c in cells]); return cells
def sheet(name, cells):
    W = 1536 // 8; sheet = np.zeros((384, 1536, 4), np.float32)
    for i, (_, _, c) in enumerate(cells): c = c[:, max(0, (c.shape[1] - W) // 2):][:, :W]; x = i * W + (W - c.shape[1]) // 2; sheet[4:, x:x + c.shape[1]] = c
    save(name, sheet, 86)
cells = people(("people1", "people2")); sheet("people", [cells[k] for k in (0, 1, 3, 4, 5, 6, 8, 9)])

a = tone(load("tree"), .6, .92); al = cut(a, white); ys, xs = np.nonzero(al > .5); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
save("tree", cv2.resize(np.dstack([bleed(a, al), al * 255])[y0:y1, x0:x1], (256, 256), interpolation=cv2.INTER_AREA), 84)
a = load("ridge"); sk = a.min(2) > 188; top = np.array([np.flatnonzero(np.convolve(~sk[:, x], np.ones(12), "valid") > 10)[0] for x in range(sk.shape[1])], np.float32)
top = cv2.medianBlur(top[None].repeat(3, 0).astype(np.uint16), 5)[1].astype(np.float32); al = np.clip(np.arange(sk.shape[0])[:, None] - top[None], 0, 1)
y0 = int(np.percentile(top, 2)); save("ridge", cv2.resize(np.dstack([a, al * 255])[y0:], (1024, 256), interpolation=cv2.INTER_AREA), 84)

# 버스길 풍경(12-27): 가게 칸 셋, 빌라 창 3 × 3, 숲, 나무 셋, 걷는 사람(뒷모습 넷과 왼쪽으로 가는 옆모습 넷)
a = load("store"); save("store", np.hstack([size(a[448:700, p:q], 256, 256) for p, q in ((22, 360), (362, 753), (756, 1078))]), 84)
save("villa", size(even(load("villa"), .4)[145:1023, 53:986], 512, 512))
a = tone(even(load("forest"), .8), .75, .95); save("forest", size(wrap(a, 200, 200, 800, 800, 180, 180), 512, 512), 80)
for n in ("zelkova", "ginkgo", "pine"):
    a = tone(load(n), .62, .9); al = cut(a, white); k, lab, st, _ = cv2.connectedComponentsWithStats((al > .3).astype(np.uint8)); x, y, w, h, _ = st[1 + st[1:, 4].argmax()]; al = np.where(lab == 1 + st[1:, 4].argmax(), al, 0)
    side = max(w, h); c = np.zeros((side, side, 4), np.float32); c[side - h:, (side - w) // 2:(side - w) // 2 + w] = np.dstack([bleed(a, al), al * 255])[y:y + h, x:x + w]; save(n, cv2.resize(c, (256, 256), interpolation=cv2.INTER_AREA), 84)
cells = people(("walk1", "walk2", "walk3")); sheet("walk", [cells[k] for k in (0, 1, 2, 3, 4, 7, 8, 11)])

# 풍경 고도화(12-30): 흰 아파트 둘, 석재 상가, 아스팔트, 콘크리트 마당, 맑은 하늘. 원본은 1024 그림이고 자리는 500 으로 줄인 그림에서 쟀다
def flat(n, q, W=512, H=512):  # 네 귀퉁이 [왼위, 오른위, 오른아래, 왼아래]를 펴서 정면으로 만든다
    a = load(n); k = a.shape[0] / 500; m = cv2.getPerspectiveTransform(np.float32(q) * k, np.float32([[0, 0], [W, 0], [W, H], [0, H]])); f = a.shape[0] / 1024
    return cv2.warpPerspective(cv2.GaussianBlur(a, (0, 0), 0.7 * f), m, (W, H), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
save("apt2", even(flat("apt2", [[4, 63], [490, 63], [501, 365], [-4, 365]]), .5))
save("aptb", even(flat("apt2b", [[75, 22], [375, 22], [375, 431], [75, 431]]), .5))
save("mall", tone(even(flat("mall", [[13, 23], [475, 23], [485, 478], [9, 478]]), .4), .9, .95))
a = tone(even(load("asphalt"), .95), .4); save("asphalt", size(wrap(a * (138 / a.mean()), 200, 120, 400, 400, 90, 90), 512, 512), 80)
a = tone(even(load("yard"), .8), .8); save("ground", size(wrap(a * (142 / a.mean()), 260, 260, 640, 640, 150, 150), 512, 512), 80)
a = tone(size(load("sky2"), 1024, 585), .82, 1.06); t = np.clip((np.linspace(0, 1, 585) - .45) / .55, 0, 1)[:, None, None] ** 1.5 * .82; save("sky", a * (1 - t) + np.array([232, 218, 204], np.float32) * t, 88)
