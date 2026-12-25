"""
寫實大廈 atlas（城市版）：hk_real_atlas 上半原封不動 + 下半加彌敦道地標同廣告牌

    python tools/buildings/make_atlas_real.py     # 先有上半（同大廈包共用嘅寫實貼圖）
    python tools/buildings/make_atlas_city.py

輸出：
  atlas/hk_real_city_atlas.webp   2048×4096（版面單位 1024×2048，上半 = hk_real_atlas.webp）
  atlas/real_city_layout.json     atlas_layout.json 全部區域 + 下半新區域；
                                  上層外牆加 bayM（一格窗幾闊）同 family / colour（bake_city.py 按真實牆色揀款）

下半嘅新區域（全部對住相片畫，但招牌、廣告用虛構店名，唔用真實商標）：
  LM_*_UP   地標上層外牆（24m × 3m 一層）：信和中心粉紅瓷磚橫窗、荷李活商業中心灰色橫條窗、
            彌敦中心金色玻璃、灰藍玻璃幕牆、家樂坊白鋁板橫窗、總統商業大廈白紙皮石方窗
  LM_*_POD  地標裙樓（24m × 3m 一層）：信和中心深灰石 + 燈箱、潮流特區白色六角板、家樂坊綠化牆、彌敦道裙樓廣告燈箱
  BB_0..7   大廣告牌（12m × 6m）
  NS_*      大廈名直招牌（2m × 8m）；NEON_* 彌敦道大型霓虹直招牌（2m × 8m）
  HS_*      橫招牌（16m × 1m）
  LM_STEEL  廣告牌鐵架；LM_BB_BACK 廣告牌背面
  LM_TWGH_* 東華三院文物館（廣華醫院舊大堂）外牆同綠琉璃瓦
  RF_*      天台地台同雜物（atlas_roof.py）
"""

import json
import math
import os

import numpy as np
from PIL import Image

import atlas_roof
import make_atlas_real as R
from make_atlas_real import C, Canvas, K, jitter, lum, shade, surface, to255

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS_DIR = os.path.join(HERE, "atlas")
OUT_NAME = "hk_real_city_atlas"
HEIGHT = 2048          # 版面單位（像素 = × K）

PPM_UP = 512 * K / 24.0   # 上層外牆：每米幾多像素（同 make_atlas_real 一樣）


def M(m):
    return m * PPM_UP


def ftext(c, box, s, size, col, kind="kai", shadow=True):
    """橫排字：太闊就縮細到放得落個框（留 6% 邊）"""
    size = int(size)
    while size > 8 and R.font(size, kind).getlength(s) > (box[2] - box[0]) * 0.94:
        size -= 2
    c.text(box, s, size, col, kind=kind, shadow=shadow)


# ---------------------------------------------------------------- 地標上層外牆（24m × 3m）

def lm_sino_up(c):
    """信和中心：粉桃色瓷磚、每 6m 一條闊身壁柱、中間一條過深色橫窗；間中有窗貼燈箱"""
    w, h = c.w, c.h
    tile = C(226, 192, 178)
    c.tex((0, 0, w, h), "tiles", tile, contrast=0.7)
    c.grime(0.10)
    for b in range(4):
        x = M(6.0 * b)
        win = (x + M(0.9), M(0.55), x + M(5.85), M(2.05))
        c.shadow((win[0], win[1] - M(0.12), win[2], win[1] + M(0.1)), blur=1.5 * K, strength=0.45)
        c.window(win, C(148, 150, 150), kind=R.rng.choice(["sky", "dark", "sky"]), mullions=3)
        if R.rng.random() < 0.3:   # 窗貼小燈箱（樓上舖）
            p = R.rng.randrange(4)
            pw = (win[2] - win[0]) / 4
            box = (win[0] + p * pw + M(0.12), win[1] + M(0.25), win[0] + (p + 1) * pw - M(0.12), win[1] + M(0.75))
            bg, fg = R.rng.choice(R.SIGN_COLS)
            c.lightbox(box, bg, t=K)
            ftext(c, box, R.rng.choice(["漫畫", "模型", "電玩", "動漫", "唱片", "精品"]), M(0.36), fg, kind="hei",
                  shadow=False)
        c.fill((win[0], win[3], win[2], win[3] + M(0.08)), shade(tile, 1.1))       # 窗台
        c.shadow((win[0], win[3] + M(0.08), win[2], win[3] + M(0.2)), blur=1.0 * K, strength=0.3)
        # 壁柱（比牆身凸少少：右邊一條影）
        c.tex((x, 0, x + M(0.75), h), "tiles", shade(tile, 1.07), contrast=0.6)
        c.shadow((x + M(0.75), 0, x + M(0.9), h), blur=1.2 * K, strength=0.28)
    c.streaks(0, w, M(2.1), M(0.8), 0.12, n=24)
    c.noise(0.008)


def ribbon(c, glass_kind, frame, spandrel, sp_key="conc", sp_contrast=1.0, mull=1.5, band=(0.45, 2.35),
           rail=None):
    """通用橫條窗：上下層間板 + 一條過玻璃窗帶"""
    w, h = c.w, c.h
    c.tex((0, 0, w, h), sp_key, spandrel, contrast=sp_contrast)
    c.grime(0.12)
    y0, y1 = M(band[0]), M(band[1])
    c.shadow((0, y0 - M(0.1), w, y0 + M(0.12)), blur=1.2 * K, strength=0.4)
    n = int(round(24.0 / mull))
    for i in range(n):
        x0 = M(i * mull)
        c.window((x0, y0, x0 + M(mull) + 1, y1), frame, kind=glass_kind() if callable(glass_kind) else glass_kind,
                 mullions=0)
    if rail is not None:
        c.fill((0, y1 - M(0.5), w, y1 - M(0.45)), rail)
        for i in range(n * 2):
            c.fill((M(i * mull / 2), y1 - M(0.5), M(i * mull / 2) + K, y1), rail)
    c.fill((0, y1, w, y1 + M(0.06)), shade(spandrel, 1.15))
    c.shadow((0, y1 + M(0.06), w, y1 + M(0.2)), blur=1.0 * K, strength=0.25)
    c.noise(0.008)


def lm_holly_up(c):
    """荷李活商業中心：灰色橫條窗大板樓，層間深灰板 + 細欄杆"""
    ribbon(c, lambda: R.rng.choice(["sky", "sky", "dark", "blind"]), C(170, 172, 174), C(96, 98, 102),
           sp_contrast=0.9, mull=1.5, band=(0.5, 2.45), rail=C(150, 152, 150))


def curtain(c, tint, spandrel, mull=1.5, sky=0.18):
    """玻璃幕牆：反光玻璃 + 每層一條層間板"""
    w, h = c.w, c.h
    g = surface("glass", w, h, c.ppm)
    L = lum(g)
    col = np.asarray(tint, np.float32)[None, None, :] * (L / max(1e-4, L.mean()))[..., None]
    c.fill((0, 0, w, h), np.clip(g * 0.25 + col * 0.75, 0, 1))
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    c.a = np.clip(c.a + ((1 - yy) ** 1.6 * sky)[..., None] * C(225, 232, 238)[None, None, :], 0, 1)
    c.tex((0, M(2.4), w, h), "conc", spandrel, contrast=0.6)
    c.shadow((0, M(2.38), w, M(2.48)), blur=0.8 * K, strength=0.3)
    for i in range(int(round(24.0 / mull)) + 1):
        x = M(i * mull)
        c.fill((x - K / 2, 0, x + K / 2 + 1, h), shade(spandrel, 1.25))
    c.noise(0.006)


def lm_gold_up(c):
    """彌敦中心：金啡色反光玻璃幕牆"""
    curtain(c, C(170, 136, 82), C(110, 86, 52), sky=0.12)


def lm_greyglass_up(c):
    """灰藍玻璃幕牆（潮流特區塔樓；亦畀一般玻璃大廈做多一款選擇）"""
    curtain(c, C(92, 112, 130), C(64, 70, 78), sky=0.2)


def lm_gala_up(c):
    """家樂坊：白色鋁板 + 深藍橫條窗 + 每 3m 一條直鰭"""
    w, h = c.w, c.h
    white = C(228, 228, 224)
    c.tex((0, 0, w, h), "conc", white, contrast=0.35)
    c.grime(0.08)
    y0, y1 = M(0.6), M(2.3)
    for i in range(16):
        x0 = M(i * 1.5)
        c.window((x0 + K, y0, x0 + M(1.5), y1), C(200, 202, 204), kind=R.rng.choice(["sky", "dark", "sky"]), mullions=0)
    for i in range(8):
        x = M(i * 3.0)
        c.fill((x, 0, x + M(0.22), h), shade(white, 1.04))
        c.shadow((x + M(0.22), 0, x + M(0.4), h), blur=1.2 * K, strength=0.3)
    c.fill((0, y1, w, y1 + M(0.05)), shade(white, 0.85))
    c.noise(0.006)


def lm_pres_up(c):
    """總統商業大廈：米白紙皮石 + 每 3m 一隻方窗 + 窗頂一條深色橫線"""
    w, h = c.w, c.h
    wall = C(226, 220, 204)
    c.tex((0, 0, w, h), "tiles", wall, contrast=0.6)
    c.grime(0.16)
    for i in range(8):
        x = M(i * 3.0)
        win = (x + M(0.55), M(0.6), x + M(2.45), M(2.2))
        c.window(win, C(120, 126, 132), kind=R.rng.choice(["sky", "blind", "dark", "curtain"]), mullions=1)
        c.streaks(win[0], win[2], win[3], M(0.6), 0.14, n=3)
    c.tex((0, M(0.3), w, M(0.45)), "conc", C(120, 110, 96), contrast=0.6)
    c.noise(0.008)


# ---------------------------------------------------------------- 地標裙樓（24m × 3m 一層）

SINO_SHOPS = ["漫畫", "電玩", "模型", "動漫", "唱片", "玩具", "精品", "影碟"]


def lm_sino_pod(c):
    """信和中心裙樓：深灰麻石 + 每 6m 一個商舖燈箱 + 不銹鋼柱"""
    w, h = c.w, c.h
    granite = C(84, 86, 90)
    c.tex((0, 0, w, h), "oldconc", granite, contrast=0.7)
    c.noise(0.03)
    words = SINO_SHOPS[:]
    R.rng.shuffle(words)
    for b in range(4):
        x = M(6.0 * b)
        box = (x + M(0.6), M(0.35), x + M(5.6), M(1.9))
        bg, fg = R.rng.choice(R.SIGN_COLS)
        c.lightbox(box, bg)
        ftext(c, box, words[b], M(1.0), fg)
        c.window((x + M(0.6), M(2.05), x + M(5.6), M(2.85)), C(120, 120, 122), kind="dark", mullions=3)
        # 不銹鋼柱（圓柱漸層）
        xs = np.linspace(-1, 1, int(M(0.35)), dtype=np.float32)
        prof = 0.6 + 0.4 * np.cos(xs * 1.5)
        x0 = int(x)
        x1 = min(c.w, x0 + len(xs))
        c.a[:, x0:x1] = C(196, 198, 200)[None, None, :] * prof[None, :x1 - x0, None]
    c.noise(0.006)


def lm_trendy_pod(c):
    """潮流特區裙樓：白色六角板 + 一段直坑紋鋁板"""
    w, h = c.w, c.h
    white = C(236, 236, 232)
    c.tex((0, 0, w, h), "conc", white, contrast=0.25)
    rib0, rib1 = M(14.0), M(19.0)
    # 六角板（尖頂排列）：每層兩行 → 行距 1.5m；橫向 24m 放 14 個
    pitch_x = w / 14.0
    R_hex = M(1.5) / 1.5

    def hexes(d, fill_fn):
        for row in range(-1, 3):
            cy = row * M(1.5) + M(0.75)
            off = pitch_x / 2 if row % 2 else 0.0
            for col in range(-1, 16):
                cx = col * pitch_x + off
                if rib0 - pitch_x / 2 < cx < rib1 + pitch_x / 2:
                    continue
                pts = [(cx + R_hex * 0.92 * math.cos(math.radians(60 * k + 30)),
                        cy + R_hex * 0.92 * math.sin(math.radians(60 * k + 30))) for k in range(6)]
                fill_fn(d, pts)
    c.layer(lambda d: hexes(d, lambda dd, p: dd.polygon(p, fill=(120, 124, 130, 255))), blur=0.6 * K)
    c.layer(lambda d: hexes(d, lambda dd, p: dd.polygon([(x - 1, y - 1) for x, y in p],
                                                          fill=to255(jitter(C(240, 240, 236), 0.015)))))
    # 直坑紋段
    c.tex((rib0, 0, rib1, h), "conc", C(214, 212, 206), contrast=0.3)
    for x in np.arange(rib0, rib1, M(0.25)):
        c.fill((x, 0, x + K, h), C(170, 170, 166))
        c.shadow((x + K, 0, x + 2 * K, h), blur=0.6 * K, strength=0.15)
    c.noise(0.005)


def lm_gala_pod(c):
    """家樂坊裙樓：中間綠化牆 + 兩邊古銅色金屬網"""
    w, h = c.w, c.h
    bronze = C(128, 104, 70)
    c.tex((0, 0, w, h), "steel", bronze, contrast=0.8)
    for x in np.arange(0, w, M(0.3)):
        c.fill((x, 0, x + K, h), shade(bronze, 0.7))
    g0, g1 = M(4.0), M(20.0)
    rr = np.random.default_rng(7)
    leaves = []
    for _ in range(int((g1 - g0) * h / (9 * K * K))):
        leaves.append((rr.uniform(g0, g1), rr.uniform(0, h), rr.uniform(2, 6) * K,
                       C(*rr.choice([(52, 96, 44), (78, 126, 58), (40, 74, 36), (106, 150, 70), (64, 112, 52)]))))
    c.fill((g0, 0, g1, h), C(36, 58, 30))

    def draw(d):
        for (x, y, r, col) in leaves:
            d.ellipse((x - r, y - r, x + r, y + r), fill=to255(jitter(col, 0.04)))
    c.layer(draw)
    c.shadow((g0 - M(0.1), 0, g0 + M(0.15), h), blur=1.5 * K, strength=0.4)
    c.shadow((g1 - M(0.15), 0, g1 + M(0.1), h), blur=1.5 * K, strength=0.4)
    c.noise(0.006)


NATHAN_ADS = [("金行", C(186, 32, 40), C(255, 226, 130)), ("名錶", C(24, 40, 86), C(240, 220, 160)),
              ("眼鏡", C(244, 244, 240), C(30, 80, 170)), ("手機", C(30, 30, 34), C(120, 230, 255)),
              ("補習", C(250, 210, 40), C(170, 20, 30)), ("化妝品", C(230, 120, 170), C(255, 255, 255)),
              ("運動鞋", C(24, 24, 26), C(255, 120, 40)), ("酒樓", C(150, 26, 34), C(255, 236, 200))]


def lm_nathan_pod(c):
    """彌敦道裙樓：一格大燈箱廣告、一格窗，交替"""
    w, h = c.w, c.h
    wall = C(176, 170, 160)
    c.tex((0, 0, w, h), "conc", wall, contrast=1.2)
    c.grime(0.2)
    ads = NATHAN_ADS[:]
    R.rng.shuffle(ads)
    for b in range(4):
        x = M(6.0 * b)
        if b % 2 == 0:
            text, bg, fg = ads[b]
            box = (x + M(0.3), M(0.2), x + M(5.7), M(2.75))
            c.lightbox(box, bg)
            ftext(c, box, text, M(1.6), fg)
        else:
            c.window((x + M(0.5), M(0.6), x + M(5.5), M(2.3)), C(150, 150, 148), mullions=3)
            c.streaks(x + M(0.5), x + M(5.5), M(2.3), M(0.6), 0.2)
    c.noise(0.008)


# ---------------------------------------------------------------- 廣告牌（12m × 6m）

def billboard(spec):
    def draw(c):
        w, h = c.w, c.h
        top, bot = spec["bg"]
        c.vgrad((0, 0, w, h), top, bot)
        for shape in spec.get("shapes", []):
            kind, box, col = shape
            bx = (box[0] * w, box[1] * h, box[2] * w, box[3] * h)

            def dr(d, kind=kind, bx=bx, col=col):
                if kind == "circle":
                    d.ellipse(bx, fill=to255(col))
                elif kind == "ring":
                    d.ellipse(bx, outline=to255(col), width=int(0.025 * w))
                else:
                    d.rounded_rectangle(bx, radius=int(0.02 * w), fill=to255(col))
            c.layer(dr, blur=0.5)
        for (s, box, size, col, kind) in spec["texts"]:
            ftext(c, (box[0] * w, box[1] * h, box[2] * w, box[3] * h), s, size * h, col, kind=kind)
        # 光管框 + 底部射燈光暈
        c.fill((0, 0, w, 3 * K), C(60, 60, 62))
        c.fill((0, h - 3 * K, w, h), C(60, 60, 62))
        c.fill((0, 0, 3 * K, h), C(60, 60, 62))
        c.fill((w - 3 * K, 0, w, h), C(60, 60, 62))
        yy = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
        c.a = np.clip(c.a * (0.9 + 0.12 * yy), 0, 1)
        c.noise(0.01)
    return draw


WHITE, GOLD, RED = C(255, 255, 255), C(250, 214, 110), C(200, 30, 40)
BILLBOARDS = [
    dict(bg=(C(176, 24, 34), C(120, 12, 20)), shapes=[("ring", (0.70, 0.14, 0.93, 0.86), GOLD)],
         texts=[("金豪珠寶", (0.04, 0.12, 0.68, 0.62), 0.38, GOLD, "kai"),
                ("足金 ‧ 鑽石", (0.04, 0.60, 0.68, 0.90), 0.18, WHITE, "hei")]),
    dict(bg=(C(20, 30, 64), C(8, 12, 30)), shapes=[("circle", (0.08, 0.12, 0.38, 0.88), C(210, 206, 196)),
                                                  ("ring", (0.10, 0.16, 0.36, 0.84), C(60, 60, 66))],
         texts=[("名錶專門店", (0.40, 0.18, 0.98, 0.60), 0.26, C(236, 214, 150), "kai"),
                ("SWISS MADE", (0.40, 0.60, 0.98, 0.86), 0.14, WHITE, "hei")]),
    dict(bg=(C(30, 22, 18), C(140, 60, 20)), shapes=[("rect", (0.05, 0.1, 0.30, 0.9), C(70, 50, 40)),
                                                    ("rect", (0.32, 0.1, 0.57, 0.9), C(90, 60, 44))],
         texts=[("熱映中", (0.58, 0.10, 0.98, 0.55), 0.30, C(255, 190, 60), "kai"),
                ("全港戲院", (0.58, 0.55, 0.98, 0.88), 0.16, WHITE, "hei")]),
    dict(bg=(C(240, 242, 244), C(200, 206, 212)), shapes=[("rect", (0.10, 0.08, 0.30, 0.92), C(30, 32, 36)),
                                                         ("rect", (0.12, 0.13, 0.28, 0.80), C(80, 160, 220))],
         texts=[("新款手機", (0.34, 0.12, 0.98, 0.56), 0.30, C(20, 60, 140), "hei"),
                ("$1,980 起", (0.34, 0.56, 0.98, 0.88), 0.22, RED, "hei")]),
    dict(bg=(C(240, 170, 196), C(210, 110, 150)), shapes=[("circle", (0.72, 0.10, 0.96, 0.58), C(255, 230, 236))],
         texts=[("纖體美容", (0.04, 0.12, 0.70, 0.60), 0.34, WHITE, "kai"),
                ("首次體驗 $99", (0.04, 0.60, 0.70, 0.90), 0.18, C(150, 20, 70), "hei")]),
    dict(bg=(C(120, 190, 236), C(40, 110, 190)), shapes=[("rect", (0.64, 0.42, 0.96, 0.50), WHITE),
                                                        ("rect", (0.76, 0.30, 0.82, 0.62), WHITE)],
         texts=[("東京來回", (0.04, 0.12, 0.62, 0.58), 0.32, WHITE, "kai"),
                ("機票 $1,280", (0.04, 0.58, 0.62, 0.90), 0.20, C(255, 236, 120), "hei")]),
    dict(bg=(C(252, 216, 60), C(236, 170, 30)), shapes=[("circle", (0.66, 0.16, 0.96, 0.92), C(200, 40, 30)),
                                                       ("circle", (0.70, 0.22, 0.92, 0.86), C(255, 236, 200))],
         texts=[("一碗好麵", (0.04, 0.12, 0.64, 0.60), 0.34, C(180, 20, 24), "kai"),
                ("即食麵新口味", (0.04, 0.60, 0.64, 0.90), 0.16, C(60, 30, 10), "hei")]),
    dict(bg=(C(24, 110, 70), C(10, 60, 40)), shapes=[("rect", (0.70, 0.20, 0.94, 0.85), C(236, 236, 228)),
                                                    ("rect", (0.73, 0.30, 0.91, 0.42), C(24, 110, 70))],
         texts=[("置業按揭", (0.04, 0.12, 0.68, 0.60), 0.34, WHITE, "kai"),
                ("息口低至 2.5%", (0.04, 0.60, 0.68, 0.90), 0.18, C(255, 226, 110), "hei")]),
]


# ---------------------------------------------------------------- 直招牌（2m × 8m）

NAME_SIGNS = [   # (區域, 字, 底色, 字色)
    ("NS_SINO", "信和中心", C(246, 246, 244), C(26, 70, 170)),
    ("NS_TRENDY", "潮流特區", C(120, 20, 40), C(255, 255, 255)),
    ("NS_NATHANC", "彌敦中心", C(96, 64, 50), C(246, 236, 210)),
    ("NS_PRES", "總統商業大廈", C(244, 240, 228), C(160, 24, 30)),
    ("NS_HOLLY", "荷李活商業中心", C(250, 196, 40), C(30, 70, 150)),
    ("NS_GALA", "家樂坊", C(236, 236, 232), C(70, 70, 74)),
    ("NS_GINZA", "銀城廣場", C(150, 168, 156), C(255, 255, 255)),
    ("NS_CALLTON", "駿盈中心", C(30, 60, 120), C(255, 255, 255)),
    ("NS_KOS", "高氏大樓", C(246, 236, 210), C(130, 24, 24)),
    ("NS_HANGLUNG", "恒隆大廈", C(20, 90, 60), C(255, 240, 200)),
]
NEON_SIGNS = [
    ("NEON_0", "珠寶金行", C(180, 20, 30), C(255, 226, 110)),
    ("NEON_1", "鐘錶", C(20, 30, 70), C(120, 230, 255)),
    ("NEON_2", "海鮮酒家", C(150, 20, 30), C(255, 240, 200)),
    ("NEON_3", "眼鏡", C(240, 240, 236), C(20, 80, 170)),
    ("NEON_4", "藥房", C(26, 116, 72), C(255, 255, 255)),
    ("NEON_5", "時裝", C(20, 20, 24), C(255, 110, 200)),
    ("NEON_6", "電器行", C(30, 60, 140), C(255, 230, 90)),
    ("NEON_7", "找換店", C(250, 210, 40), C(160, 20, 24)),
    ("NEON_8", "按摩", C(244, 228, 218), C(190, 26, 66)),
    ("NEON_9", "夜總會", C(24, 14, 44), C(96, 236, 255)),
]


def tall_sign(text, bg, fg):
    def draw(c):
        x0, y0, x1, y1 = 0, 0, c.w, c.h
        c.lightbox((x0, y0, x1, y1), bg, frame=C(58, 58, 60), t=3 * K)
        inner = (x0 + 5 * K, y0 + 5 * K, x1 - 5 * K, y1 - 5 * K)

        def tube(d):
            d.rectangle(inner, outline=to255(fg), width=K)
        c.layer(tube, alpha=0.8, blur=2.5 * K)
        c.layer(tube)
        n = len(text)
        size = int(min((c.w - 16 * K) * 0.92, (c.h - 20 * K) / n * 0.86))
        c.text((x0, y0 + 10 * K, x1, y1 - 10 * K), text, size, fg, kind="kai", vertical=True)
    return draw


# ---------------------------------------------------------------- 橫招牌（16m × 1m）

H_SIGNS = [
    ("HS_GALA", "GALA PLACE  家樂坊", C(232, 232, 228), C(60, 60, 64), "hei"),
    ("HS_GINZA", "銀城廣場", C(150, 168, 156), C(255, 255, 255), "hei"),
    ("HS_TWGH", "東華三院文物館", C(34, 30, 28), C(232, 196, 110), "kai"),
    ("HS_TRENDY", "潮流特區  TRENDY ZONE", C(120, 20, 40), C(255, 255, 255), "hei"),
]


def h_sign(text, bg, fg, kind):
    def draw(c):
        c.lightbox((0, 0, c.w, c.h), bg, frame=C(80, 80, 82), t=2 * K)
        ftext(c, (0, 0, c.w, c.h), text, c.h * 0.62, fg, kind=kind)
    return draw


# ---------------------------------------------------------------- 鐵架、東華三院文物館

def steel(c):
    c.tex((0, 0, c.w, c.h), "steel", C(128, 132, 134), contrast=0.9)
    c.grime(0.25, col=(0.30, 0.16, 0.08))
    c.noise(0.01)


def bb_back(c):
    """廣告牌背面：鐵皮 + 方格鐵架"""
    w, h = c.w, c.h
    c.tex((0, 0, w, h), "steel", C(110, 112, 114), contrast=1.0)
    c.grime(0.3, col=(0.28, 0.15, 0.08))
    for x in np.arange(0, w, M(2.0)):
        c.fill((x, 0, x + M(0.12), h), C(70, 72, 74))
    for y in (M(0.2), M(1.5), M(2.8)):
        c.fill((0, y, w, y + M(0.1)), C(70, 72, 74))
    c.noise(0.01)


def twgh_wall(c):
    """廣華醫院舊大堂（東華三院文物館）：米黃牆、紅柱、正門牌匾、兩邊窗（24m × 6m）"""
    w, h = c.w, c.h
    wall = C(222, 206, 170)
    c.tex((0, 0, w, h), "plaster", wall, contrast=1.2)
    c.grime(0.14)
    red = C(160, 34, 30)
    for i in range(7):
        x = M(2.0 + i * 3.333)
        xs = np.linspace(-1, 1, int(M(0.45)), dtype=np.float32)
        prof = 0.65 + 0.35 * np.cos(xs * 1.4)
        x0 = int(x - M(0.22))
        x1 = min(w, x0 + len(xs))
        c.a[int(M(0.9)):, x0:x1] = red[None, None, :] * prof[None, :x1 - x0, None]
        c.fill((x0 - K, h - M(0.4), x1 + K, h), C(150, 146, 136))       # 柱礎
    # 正門 + 牌匾
    cx = w / 2
    c.fill((cx - M(1.6), M(2.2), cx + M(1.6), h - M(0.1)), C(60, 30, 22))
    c.window((cx - M(1.4), M(2.4), cx + M(1.4), h - M(0.2)), C(90, 50, 30), kind="dark", mullions=1)
    c.lightbox((cx - M(2.2), M(1.0), cx + M(2.2), M(2.0)), C(36, 30, 26), frame=C(150, 110, 50), t=K)
    ftext(c, (cx - M(2.2), M(1.0), cx + M(2.2), M(2.0)), "廣華醫院", M(0.7), C(232, 196, 110), shadow=False)
    for sx in (-1, 1):
        for k in (1, 2):
            wx = cx + sx * M(3.333 * k + 0.2)
            c.window((wx - M(0.8), M(2.6), wx + M(0.8), M(5.0)), C(70, 90, 70), kind="dark", mullions=1)
    # 簷口
    c.tex((0, 0, w, M(0.9)), "conc", C(170, 160, 140), contrast=0.8)
    c.shadow((0, M(0.9), w, M(1.2)), blur=1.5 * K, strength=0.45)
    c.noise(0.008)


def twgh_roof(c):
    """綠琉璃筒瓦（24m × 3m；瓦坑垂直、斜屋面由下向上）"""
    w, h = c.w, c.h
    base = C(56, 120, 84)
    c.fill((0, 0, w, h), base)
    pitch = M(0.3)
    xs = np.arange(w, dtype=np.float32)
    ph = (xs % pitch) / pitch
    prof = 0.55 + 0.45 * np.sin(ph * math.pi)
    c.a = np.clip(c.a * prof[None, :, None], 0, 1)
    for y in np.arange(0, h, M(0.45)):
        c.shadow((0, y, w, y + M(0.06)), blur=0.6 * K, strength=0.25)
    c.grime(0.12, stretch=2.0, col=(0.1, 0.12, 0.1))
    c.noise(0.01)


# ---------------------------------------------------------------- 版面

def regions():
    """[(名, x, y, w, h, metersW, metersH, kind, bayM, 畫法, ppm)]（版面單位）"""
    out = []
    up = [("LM_SINO_UP", lm_sino_up, 6.0), ("LM_HOLLY_UP", lm_holly_up, 1.5),
          ("LM_GOLD_UP", lm_gold_up, 1.5), ("LM_GREYGLASS_UP", lm_greyglass_up, 1.5),
          ("LM_GALA_UP", lm_gala_up, 3.0), ("LM_PRES_UP", lm_pres_up, 3.0),
          ("LM_SINO_POD", lm_sino_pod, 6.0), ("LM_TRENDY_POD", lm_trendy_pod, None),
          ("LM_GALA_POD", lm_gala_pod, None), ("LM_NATHAN_POD", lm_nathan_pod, 6.0)]
    for i, (name, fn, bay) in enumerate(up):
        out.append((name, (i % 2) * 512, 1024 + (i // 2) * 64, 512, 64, 24.0, 3.0, "upper", bay, fn, PPM_UP))
    for i, spec in enumerate(BILLBOARDS):
        out.append((f"BB_{i}", (i % 4) * 256, 1344 + (i // 4) * 128, 256, 128, 12.0, 6.0, "billboard", None,
                    billboard(spec), 256 * K / 12.0))
    for i, (name, text, bg, fg) in enumerate(NAME_SIGNS + NEON_SIGNS):
        out.append((name, i * 48, 1600, 48, 192, 2.0, 8.0, "sign", None, tall_sign(text, bg, fg), 48 * K / 2.0))
    out.append(("LM_STEEL", 960, 1600, 64, 64, 3.0, 3.0, "metal", None, steel, 64 * K / 3.0))
    for i, (name, text, bg, fg, kind) in enumerate(H_SIGNS):
        out.append((name, (i % 2) * 512, 1792 + (i // 2) * 32, 512, 32, 16.0, 1.0, "sign", None,
                    h_sign(text, bg, fg, kind), 512 * K / 16.0))
    out.append(("LM_TWGH_WALL", 0, 1856, 512, 128, 24.0, 6.0, "upper", None, twgh_wall, PPM_UP))
    out.append(("LM_TWGH_ROOF", 512, 1856, 512, 64, 24.0, 3.0, "roof", None, twgh_roof, PPM_UP))
    out.append(("LM_BB_BACK", 512, 1920, 512, 64, 24.0, 3.0, "metal", None, bb_back, PPM_UP))
    out += atlas_roof.regions(1984)
    return out


# 上半上層外牆嘅款式家族（bake_city.py 按真實牆色喺家族入面揀最近嗰款）
FAMILIES = {"TL_cream": "TL", "TL_green": "TL", "TL_yellow": "TL", "TL_pink": "TL",
            "COMP_blue": "COMP", "COMP_grey": "COMP",
            "TOWER_beige": "TOWER", "TOWER_pink": "TOWER", "TOWER_teal": "TOWER",
            "COMM_stone": "COMM", "COMM_glass": "GLASS", "LM_GREYGLASS_UP": "GLASS",
            "ROOF_concrete": "ROOF", "ROOF_green": "ROOF"}
BAYS = {"TL_cream": 3.0, "TL_green": 3.0, "TL_yellow": 3.0, "TL_pink": 3.0,
        "TOWER_beige": 3.0, "TOWER_pink": 3.0, "TOWER_teal": 3.0, "SIGN_1F": 3.0,
        "COMM_glass": 1.5, "COMM_stone": 2.25}


def main():
    base_layout = json.load(open(os.path.join(ATLAS_DIR, "atlas_layout.json"), encoding="utf-8"))
    top = np.asarray(Image.open(os.path.join(ATLAS_DIR, "hk_real_atlas.webp")).convert("RGB"), np.float32) / 255.0
    S = base_layout["size"] * K
    assert top.shape[:2] == (S, S), top.shape
    atlas = np.zeros((HEIGHT * K, S, 3), np.float32)
    atlas[:S] = top
    layout = {"size": base_layout["size"], "height": HEIGHT,
              "note": "hk_real_city_atlas：上半 = hk_real_atlas（atlas_layout.json 版面），下半 = make_atlas_city.py 地標",
              "regions": {}}
    for name, g in base_layout["regions"].items():
        g = dict(g)
        if name in BAYS:
            g["bayM"] = BAYS[name]
        layout["regions"][name] = g

    for (name, x, y, w, h, mw, mh, kind, bay, fn, ppm) in regions():
        R.rng.seed(f"city:{name}")
        c = Canvas(w * K, h * K, ppm)
        fn(c)
        atlas[y * K:(y + h) * K, x * K:(x + w) * K] = c.a
        g = {"x": x, "y": y, "w": w, "h": h, "metersW": mw, "metersH": mh, "kind": kind}
        if bay:
            g["bayM"] = bay
        layout["regions"][name] = g
        print(f"  {name:16s} {w * K}×{h * K}")

    # 家族 + 平均色（揀款用）
    for name, fam in FAMILIES.items():
        g = layout["regions"][name]
        px = atlas[g["y"] * K:(g["y"] + g["h"]) * K, g["x"] * K:(g["x"] + g["w"]) * K]
        mean = np.median(px.reshape(-1, 3), axis=0)
        g["family"] = fam
        g["colour"] = "#%02x%02x%02x" % tuple(int(v * 255 + 0.5) for v in mean)

    img = Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8))
    webp = os.path.join(ATLAS_DIR, OUT_NAME + ".webp")
    img.save(webp, quality=86, method=6)
    with open(os.path.join(ATLAS_DIR, "real_city_layout.json"), "w", encoding="utf-8") as f:
        json.dump(layout, f, ensure_ascii=False, indent=1)
    img.resize((S // 4, HEIGHT * K // 4), Image.LANCZOS).save(os.path.join(ATLAS_DIR, OUT_NAME + "_preview.jpg"),
                                                              quality=85)
    print(f"atlas -> {webp}（{os.path.getsize(webp) // 1024} KB，{S}×{HEIGHT * K}）")


if __name__ == "__main__":
    main()
