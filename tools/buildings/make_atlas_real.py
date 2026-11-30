"""
寫實風格大廈共用貼圖（atlas）產生器 —— CC0 貼圖版（試驗）

同 make_atlas.py 用**同一個版面**（atlas/atlas_layout.json，區域名、位置、實際尺寸完全一樣），
只係解像度加倍（2048×2048），畫法由「港漫描邊 + 網點」改做寫實：
  - 牆身用 tools/buildings/cc0/ 入面 ambientCG 嘅 CC0 貼圖（公有領域，可商用，唔使署名）
  - 冇黑色描邊；窗、冷氣機、晾衫竹、水漬、樓板陰影用柔和陰影同漸層畫
  - 招牌字用系統中文字型（Windows：標楷體 / 微軟正黑體）

輸出：
  tools/buildings/atlas/hk_real_atlas.webp   （有損 WebP，嵌入 GLB 用）

用法：
  python tools/buildings/make_atlas_real.py
  然後喺大廈 data JSON 加 "atlas": "hk_real_atlas"，再跑 build_buildings.py

CC0 來源（https://ambientcg.com）：PaintedPlaster017、Concrete036、Tiles054、Concrete034、
CorrugatedSteel005、Facade001（另外 Tiles038、Asphalt015 係地面用，唔喺 atlas 入面）。
"""

import json
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
CC0_DIR = os.path.join(HERE, "cc0")
OUT_DIR = os.path.join(HERE, "atlas")
OUT_NAME = "hk_real_atlas"

K = 2                      # 相對 atlas_layout.json（1024）嘅像素倍率
BAY = 64 * K               # 上層外牆一個 3m 開間嘅闊度（像素）

rng = random.Random(23)

# 每張 CC0 貼圖成張代表幾多米（闊, 高）
TEX = {
    "plaster": ("PaintedPlaster017_1K-JPG_Color.jpg", 2.0, 1.0),
    "oldconc": ("Concrete036_1K-JPG_Color.jpg", 2.5, 2.5),
    "tiles": ("Tiles054_1K-JPG_Color.jpg", 1.2, 1.2),
    "conc": ("Concrete034_1K-JPG_Color.jpg", 1.1, 0.55),
    "steel": ("CorrugatedSteel005_1K-JPG_Color.jpg", 2.0, 2.0),
    "glass": ("Facade001_1K-JPG_Color.jpg", 12.0, 12.0),
}

FONT_CANDIDATES = {
    "kai": [r"C:\Windows\Fonts\kaiu.ttf", r"C:\Windows\Fonts\msjhbd.ttc",
            "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"],
    "hei": [r"C:\Windows\Fonts\msjhbd.ttc", r"C:\Windows\Fonts\msjh.ttc",
            "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"],
}
_font_cache = {}


def font(px, kind="hei"):
    key = (px, kind)
    if key not in _font_cache:
        for p in FONT_CANDIDATES[kind]:
            if os.path.exists(p):
                _font_cache[key] = ImageFont.truetype(p, px)
                break
        else:
            raise FileNotFoundError(f"搵唔到中文字型：{FONT_CANDIDATES[kind]}")
    return _font_cache[key]


# ---------------------------------------------------------------- 顏色工具（0..1 浮點）

def C(r, g, b):
    return np.array([r, g, b], np.float32) / 255.0


def shade(c, f):
    return np.clip(np.asarray(c, np.float32) * f, 0, 1)


def jitter(c, amount=0.04):
    return np.clip(np.asarray(c, np.float32) + np.array([rng.uniform(-amount, amount) for _ in range(3)],
                                                        np.float32), 0, 1)


def to255(c, a=255):
    c = np.clip(np.asarray(c, np.float32), 0, 1)
    return (int(c[0] * 255), int(c[1] * 255), int(c[2] * 255), a)


def lum(a):
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114


# ---------------------------------------------------------------- CC0 貼圖鋪砌

_tex_cache = {}


def _tex_scaled(key, ppm):
    ck = (key, round(ppm, 3))
    if ck not in _tex_cache:
        fname, mw, mh = TEX[key]
        im = Image.open(os.path.join(CC0_DIR, fname)).convert("RGB")
        tw, th = max(8, round(mw * ppm)), max(8, round(mh * ppm))
        _tex_cache[ck] = np.asarray(im.resize((tw, th), Image.LANCZOS), np.float32) / 255.0
    return _tex_cache[ck]


def surface(key, w, h, ppm, tint=None, contrast=1.0):
    """按實際尺寸鋪 CC0 貼圖；tint 唔係 None 就用亮度變化 × 指定顏色（保留質感、換色）"""
    t = _tex_scaled(key, ppm)
    th, tw = t.shape[:2]
    ox, oy = rng.randrange(tw), rng.randrange(th)
    reps = (math.ceil((h + oy) / th) + 1, math.ceil((w + ox) / tw) + 1, 1)
    big = np.tile(t, reps)[oy:oy + h, ox:ox + w]
    if tint is None:
        return big.copy()
    L = lum(big)
    d = L / max(1e-4, float(L.mean()))
    base = np.asarray(tint, np.float32)
    return np.clip(base[None, None, :] * (1.0 + (d[..., None] - 1.0) * contrast), 0, 1)


# ---------------------------------------------------------------- 畫布

class Canvas:
    def __init__(self, w, h, ppm):
        self.w, self.h, self.ppm = w, h, ppm
        self.a = np.zeros((h, w, 3), np.float32)

    def _box(self, b):
        x0, y0, x1, y1 = [int(round(v)) for v in b]
        return max(0, x0), max(0, y0), min(self.w, x1), min(self.h, y1)

    # 基本填色 / 貼圖
    def fill(self, b, col):
        x0, y0, x1, y1 = self._box(b)
        if x1 <= x0 or y1 <= y0:
            return
        if isinstance(col, np.ndarray) and col.ndim == 3:
            self.a[y0:y1, x0:x1] = col[:y1 - y0, :x1 - x0]
        else:
            self.a[y0:y1, x0:x1] = np.asarray(col, np.float32)

    def tex(self, b, key, tint=None, contrast=1.0):
        x0, y0, x1, y1 = self._box(b)
        if x1 <= x0 or y1 <= y0:
            return
        self.fill((x0, y0, x1, y1), surface(key, x1 - x0, y1 - y0, self.ppm, tint, contrast))

    def vgrad(self, b, top, bottom, gamma=1.0):
        x0, y0, x1, y1 = self._box(b)
        if x1 <= x0 or y1 <= y0:
            return
        t = (np.linspace(0, 1, y1 - y0, dtype=np.float32) ** gamma)[:, None, None]
        g = np.asarray(top, np.float32) * (1 - t) + np.asarray(bottom, np.float32) * t
        self.a[y0:y1, x0:x1] = np.broadcast_to(g, (y1 - y0, x1 - x0, 3))

    # 遮罩 / 陰影 / 合成
    def mask(self, draw_fn, blur=0.0):
        m = Image.new("L", (self.w, self.h), 0)
        draw_fn(ImageDraw.Draw(m))
        if blur:
            m = m.filter(ImageFilter.GaussianBlur(blur))
        return np.asarray(m, np.float32) / 255.0

    def tint_mask(self, m, strength, col=(0, 0, 0)):
        k = np.clip(m * strength, 0, 1)[..., None]
        self.a = self.a * (1 - k) + np.asarray(col, np.float32) * k

    def shadow(self, b, blur=3.0, strength=0.4):
        bb = [int(round(v)) for v in b]
        self.tint_mask(self.mask(lambda d: d.rectangle(bb, fill=255), blur), strength, (0.02, 0.02, 0.03))

    def layer(self, draw_fn, alpha=1.0, blur=0.0):
        lay = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        draw_fn(ImageDraw.Draw(lay))
        if blur:
            lay = lay.filter(ImageFilter.GaussianBlur(blur))
        arr = np.asarray(lay, np.float32) / 255.0
        al = arr[..., 3:4] * alpha
        self.a = self.a * (1 - al) + arr[..., :3] * al

    def noise(self, amount=0.02):
        self.a = np.clip(self.a + np.random.default_rng(rng.randrange(1 << 30)).normal(
            0, amount, self.a.shape[:2])[..., None].astype(np.float32), 0, 1)

    # 污漬
    def grime(self, strength=0.25, stretch=5.0, col=(0.16, 0.14, 0.11)):
        """用舊石屎貼圖嘅暗位做污漬，垂直拉長 → 似雨水沖落嚟嘅漬"""
        sh = max(8, int(self.h / stretch))
        g = surface("oldconc", self.w, sh, self.ppm * 0.6)
        L = lum(g)
        m = np.clip((L.mean() - L) / max(1e-4, L.std()) * 0.45 + 0.15, 0, 1)
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((self.w, self.h), Image.BILINEAR),
                       np.float32) / 255.0
        self.tint_mask(m, strength, col)

    def streaks(self, x0, x1, y0, length, strength=0.3, n=None, col=(0.10, 0.09, 0.07)):
        """由窗台 / 冷氣機向下流嘅水漬"""
        x0, x1 = int(x0), int(x1)
        if x1 <= x0:
            return
        n = n or max(2, (x1 - x0) // 12)
        specs = []
        for _ in range(n):
            specs.append((rng.uniform(x0, x1), length * rng.uniform(0.3, 1.0), rng.uniform(1.0, 4.5) * K / 2,
                          rng.uniform(0.4, 1.0)))

        def draw(d):
            for (x, L, wp, a) in specs:
                steps = 10
                for s in range(steps):
                    ya = y0 + L * s / steps
                    yb = y0 + L * (s + 1) / steps
                    d.rectangle((x - wp / 2, ya, x + wp / 2, yb), fill=int(255 * a * (1 - s / steps)))
        self.tint_mask(self.mask(draw, blur=1.2 * K / 2), strength, col)

    # 窗
    def glass(self, b, kind="sky"):
        x0, y0, x1, y1 = self._box(b)
        w, h = x1 - x0, y1 - y0
        if w <= 0 or h <= 0:
            return
        yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
        xx = np.linspace(0, 1, w, dtype=np.float32)[None, :]
        if kind == "sky":
            top, bot = jitter(C(150, 166, 180), 0.04), jitter(C(46, 54, 64), 0.03)
            g = top * (1 - yy[..., None]) ** 1.3 + bot * (1 - (1 - yy[..., None]) ** 1.3)
            off = rng.uniform(-0.5, 1.0)
            band = np.exp(-(((xx + yy * 0.7) - off) / 0.18) ** 2) * 0.10
            g = g + band[..., None]
        elif kind == "curtain":
            col = rng.choice([C(214, 204, 180), C(196, 206, 200), C(220, 196, 178), C(200, 190, 200),
                              C(232, 226, 210)])
            freq = rng.uniform(5, 10)
            folds = 0.86 + 0.14 * np.sin(xx * freq * 2 * math.pi + rng.uniform(0, 6))
            g = col * folds[..., None] * (0.92 + 0.08 * (1 - yy[..., None]))
            g = g * 0.85 + C(120, 135, 150) * 0.15 * (1 - yy[..., None])
            g = np.broadcast_to(g, (h, w, 3))
        elif kind == "blind":
            col = rng.choice([C(200, 200, 196), C(176, 186, 196), C(214, 206, 186)])
            stripes = 0.85 + 0.15 * (np.sin(yy * h / (1.6 * K) * math.pi) > 0)
            g = np.broadcast_to(col * stripes[..., None], (h, w, 3))
        else:  # dark：開咗窗 / 室內暗
            top, bot = C(70, 76, 84), C(18, 20, 24)
            g = top * (1 - yy[..., None]) ** 0.6 * 0.6 + bot
            g = np.broadcast_to(g, (h, w, 3))
        self.fill((x0, y0, x1, y1), np.ascontiguousarray(g, np.float32))

    def window(self, b, frame, kind=None, mullions=1, t=None, transom=False):
        x0, y0, x1, y1 = b
        t = t if t is not None else 2 * K
        # 窗洞凹入嘅陰影（上面同左邊深啲）
        self.shadow((x0 - 2, y0 - 2, x1 + 2, y0 + 3 * K), blur=2.0, strength=0.4)
        self.fill(b, frame)
        n = mullions + 1
        pw = (x1 - x0 - t) / n
        ty = y0 + (y1 - y0) * 0.28 if transom else None
        for i in range(n):
            px0 = x0 + t + i * pw
            px1 = x0 + (i + 1) * pw
            k = kind or rng.choice(["sky", "sky", "sky", "curtain", "curtain", "dark", "blind"])
            if transom:
                self.glass((px0, y0 + t, px1, ty - t / 2), "sky")
                self.glass((px0, ty + t / 2, px1, y1 - t), k)
            else:
                self.glass((px0, y0 + t, px1, y1 - t), k)
        # 窗框反光一條細亮線
        self.fill((x0, y0, x1, y0 + 1), shade(frame, 1.15))

    def grille(self, b, col):
        x0, y0, x1, y1 = [int(v) for v in b]
        bars = []
        for gx in range(x0 + 3 * K, x1 - K, 5 * K // 2 + 2):
            bars.append((gx, y0 + K, gx + max(1, K // 2), y1 - K))
        bars.append((x0 + K, (y0 + y1) // 2, x1 - K, (y0 + y1) // 2 + K))

        def draw(d):
            for bb in bars:
                d.rectangle(bb, fill=to255(col))
        self.layer(draw)

    def cage(self, b):
        """凸出嘅鐵窗花籠"""
        x0, y0, x1, y1 = [int(v) for v in b]
        self.shadow((x0 - K, y1, x1 + 2 * K, y1 + 4 * K), blur=2.5, strength=0.45)
        col = jitter(C(70, 76, 78), 0.03)

        def draw(d):
            for gx in range(x0, x1 + 1, 4 * K):
                d.rectangle((gx, y0 - 2 * K, gx + K - 1, y1 + K), fill=to255(col))
            for gy in range(y0 - 2 * K, y1 + 2, 6 * K):
                d.rectangle((x0 - K, gy, x1 + K, gy + K - 1), fill=to255(col))
            d.rectangle((x0 - K, y1, x1 + K, y1 + 2 * K), fill=to255(shade(col, 0.8)))
        self.layer(draw)

    def ac(self, x, y, w=None, h=None):
        """窗口式冷氣機（香港街景必備）+ 下面嘅銹水漬"""
        w = w or 17 * K
        h = h or 11 * K
        body = jitter(C(206, 204, 196), 0.03)
        self.shadow((x + K, y + h - K, x + w + 3 * K, y + h + 4 * K), blur=2.5, strength=0.5)
        self.fill((x, y, x + w, y + h), body)
        self.fill((x, y, x + w, y + K), shade(body, 1.08))
        self.fill((x + w - 2 * K, y, x + w, y + h), shade(body, 0.78))
        for gy in range(y + 3 * K, y + h - 2 * K, max(2, 3 * K // 2)):
            self.fill((x + 2 * K, gy, x + w - 4 * K, gy + max(1, K // 2)), shade(body, 0.62))
        self.streaks(x + K, x + w - K, y + h + 2 * K, 18 * K, 0.35, n=2, col=(0.24, 0.13, 0.06))

    def laundry(self, x0, x1, y):
        """晾衫竹 + 衫"""
        pole = C(160, 136, 88)
        clothes = []
        x = x0 + 2 * K
        while x < x1 - 4 * K:
            cw = rng.randint(3 * K, 8 * K)
            ch = rng.randint(6 * K, 15 * K)
            col = jitter(rng.choice([C(196, 60, 52), C(236, 234, 226), C(66, 96, 160), C(226, 192, 80),
                                     C(84, 140, 96), C(180, 110, 150), C(60, 60, 64), C(150, 170, 190)]), 0.05)
            clothes.append((x, cw, ch, col))
            x += cw + rng.randint(1, 3 * K)
        # 影
        self.shadow((x0, y + K, x1, y + 14 * K), blur=3, strength=0.18)

        def draw(d):
            d.rectangle((x0, y, x1, y + K), fill=to255(pole))
            for (cx, cw, ch, col) in clothes:
                d.rectangle((cx, y + K, cx + cw, y + K + ch), fill=to255(col))
                d.rectangle((cx, y + K + ch - K, cx + cw, y + K + ch), fill=to255(shade(col, 0.75)))
        self.layer(draw)

    def pipe(self, x, y0, y1, wpx=None, col=None):
        """排水渠管（圓柱漸層）"""
        wpx = wpx or 4 * K
        col = col if col is not None else C(150, 150, 144)
        xs = np.linspace(-1, 1, wpx, dtype=np.float32)
        prof = 0.55 + 0.45 * np.cos(xs * 1.4)
        self.shadow((x + wpx - K, y0, x + wpx + 2 * K, y1), blur=1.5, strength=0.3)
        x0, yy0, x1, yy1 = self._box((x, y0, x + wpx, y1))
        if x1 > x0 and yy1 > yy0:
            self.a[yy0:yy1, x0:x1] = (np.asarray(col)[None, None, :] * prof[None, :x1 - x0, None])
        for by in range(int(y0) + 10 * K, int(y1), 24 * K):
            self.fill((x - K, by, x + wpx + K, by + K), shade(col, 0.7))

    def text(self, box, s, size, fg, kind="kai", vertical=False, shadow=True):
        if not s:
            return
        x0, y0, x1, y1 = box
        f = font(size, kind)
        chars = (["卡", "拉", "OK"] if s == "卡拉OK" else list(s)) if vertical else [s]

        def draw(d):
            if vertical:
                step = (y1 - y0) / len(chars)
                for i, ch in enumerate(chars):
                    cy = y0 + step * (i + 0.5)
                    if shadow:
                        d.text(((x0 + x1) / 2 + K, cy + K), ch, font=f, fill=(0, 0, 0, 90), anchor="mm")
                    d.text(((x0 + x1) / 2, cy), ch, font=f, fill=to255(fg), anchor="mm")
            else:
                if shadow:
                    d.text(((x0 + x1) / 2 + K, (y0 + y1) / 2 + K), s, font=f, fill=(0, 0, 0, 90), anchor="mm")
                d.text(((x0 + x1) / 2, (y0 + y1) / 2), s, font=f, fill=to255(fg), anchor="mm")
        self.layer(draw)

    def lightbox(self, b, bg, frame=C(70, 70, 72), t=None):
        """燈箱底：金屬框 + 中間光啲嘅漸層"""
        x0, y0, x1, y1 = [int(v) for v in b]
        t = t or 2 * K
        self.shadow((x0 + K, y1 - K, x1 + 2 * K, y1 + 4 * K), blur=3, strength=0.45)
        self.fill(b, frame)
        w, h = x1 - x0 - 2 * t, y1 - y0 - 2 * t
        if w <= 0 or h <= 0:
            return
        yy = np.linspace(-1, 1, h, dtype=np.float32)[:, None]
        xx = np.linspace(-1, 1, w, dtype=np.float32)[None, :]
        glow = 1.0 + 0.10 * (1 - np.clip(xx ** 2 * 0.6 + yy ** 2, 0, 1))
        g = np.asarray(bg, np.float32)[None, None, :] * glow[..., None]
        self.fill((x0 + t, y0 + t, x1 - t, y1 - t), np.clip(g, 0, 1))
        self.fill((x0 + t, y0 + t, x1 - t, y0 + t + K), shade(bg, 1.15))


# ---------------------------------------------------------------- 上層外牆（1024×128 = 24m × 3m）

PPM_UP = 512 * K / 24.0


def strip_tonglau(tint, frame, laundry_p=0.0, grille=None):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "plaster", tint, contrast=1.8)
        c.grime(0.22)
        for b in range(w // BAY):
            x = b * BAY
            c.shadow((x, -8 * K, x + BAY, 5 * K), blur=4 * K, strength=0.5)      # 上一層露台底
            c.fill((x + 9 * K, 4 * K, x + 55 * K, 7 * K), shade(tint, 1.06))     # 窗頂遮陽
            c.shadow((x + 9 * K, 7 * K, x + 55 * K, 10 * K), blur=1.5 * K, strength=0.4)
            win = (x + 12 * K, 9 * K, x + 52 * K, 46 * K)
            c.window(win, frame, mullions=1, transom=True)
            if grille is not None:
                c.grille(win, grille)
            # 露台實心欄河
            par = (x + 3 * K, 40 * K, x + 61 * K, 58 * K)
            c.tex(par, "plaster", shade(tint, 1.04), contrast=1.6)
            c.fill((x + 2 * K, 38 * K, x + 62 * K, 41 * K), shade(tint, 1.14))
            c.shadow((x + 2 * K, 41 * K, x + 62 * K, 43 * K), blur=1.2 * K, strength=0.3)
            c.streaks(x + 4 * K, x + 60 * K, 41 * K, 16 * K, 0.22)
            if rng.random() < laundry_p:
                c.laundry(x + 4 * K, x + 60 * K, rng.randint(16, 22) * K)
        for b in range(w // BAY + 1):
            c.shadow((b * BAY - 2 * K, 0, b * BAY + 2 * K, h), blur=3 * K, strength=0.15)
        c.tex((0, 58 * K, w, h), "conc", shade(tint, 0.82), contrast=1.4)       # 樓板邊
        c.shadow((0, 57 * K, w, 59 * K), blur=1.0 * K, strength=0.35)
        c.streaks(0, w, 0, 18 * K, 0.18, n=30)
        c.noise(0.012)
    return draw


def strip_composite(tint, frame, cages=False):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "plaster", tint, contrast=2.0)
        c.grime(0.32)
        x = 0
        while x < w:
            seg = BAY if rng.random() < 0.7 else BAY // 2
            c.shadow((x + 2 * K, 8 * K, x + seg - 2 * K, 13 * K), blur=1.5 * K, strength=0.35)
            win = (x + 4 * K, 12 * K, x + seg - 4 * K, 41 * K)
            c.window(win, frame, mullions=max(1, seg // (22 * K)))
            if cages and rng.random() < 0.5:
                c.cage(win)
            c.fill((x + 2 * K, 41 * K, x + seg - 2 * K, 44 * K), shade(tint, 1.12))   # 窗台
            c.shadow((x + 2 * K, 44 * K, x + seg - 2 * K, 47 * K), blur=1.2 * K, strength=0.35)
            c.streaks(x + 3 * K, x + seg - 3 * K, 44 * K, 14 * K, 0.22)
            if rng.random() < 0.55:
                c.ac(x + rng.randint(3, max(4, seg // K - 22)) * K, 46 * K)
            x += seg
        c.tex((0, 57 * K, w, h), "conc", shade(tint, 0.86), contrast=1.4)
        c.shadow((0, 56 * K, w, 58 * K), blur=1.0 * K, strength=0.3)
        c.streaks(0, w, 0, 16 * K, 0.2, n=26)
        c.noise(0.012)
    return draw


def strip_tower(tint):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "tiles", tint, contrast=0.9)
        c.grime(0.14)
        for b in range(w // BAY):
            x = b * BAY
            c.shadow((x + 7 * K, 46 * K, x + 58 * K, 52 * K), blur=2.5 * K, strength=0.45)   # 凸窗底影
            c.fill((x + 7 * K, 7 * K, x + 57 * K, 46 * K), jitter(C(222, 222, 216), 0.02))   # 凸窗外殼
            c.shadow((x + 55 * K, 7 * K, x + 58 * K, 46 * K), blur=1.0 * K, strength=0.3)
            c.window((x + 10 * K, 10 * K, x + 54 * K, 43 * K), C(196, 198, 196), mullions=2)
            c.fill((x + 6 * K, 44 * K, x + 58 * K, 47 * K), C(186, 186, 180))                # 窗台板
            c.streaks(x + 8 * K, x + 56 * K, 47 * K, 12 * K, 0.14)
            if rng.random() < 0.6:
                c.ac(x + rng.choice([11, 37]) * K, 49 * K, 16 * K, 10 * K)
        c.shadow((0, 62 * K, w, 63 * K + 1), blur=0.8 * K, strength=0.22)
        c.noise(0.01)
    return draw


def strip_glass():
    def draw(c):
        w, h = c.w, c.h
        g = surface("glass", w, h, c.ppm)
        L = lum(g)
        cool = C(84, 110, 128)[None, None, :] * (L / max(1e-4, L.mean()))[..., None]
        g = np.clip(g * 0.45 + cool * 0.55, 0, 1)
        c.fill((0, 0, w, h), g)
        yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
        sky = (1 - yy) ** 1.5 * 0.18
        c.a = np.clip(c.a + sky[..., None] * C(200, 220, 235)[None, None, :], 0, 1)
        c.tex((0, 52 * K, w, h), "conc", C(70, 76, 82), contrast=0.8)                  # 層間鋁板
        for x in range(0, w + 1, 32 * K):
            c.fill((x, 0, x + K, h), C(150, 156, 160))
        c.shadow((0, 51 * K, w, 53 * K), blur=0.8 * K, strength=0.3)
        c.noise(0.008)
    return draw


def strip_stone():
    def draw(c):
        w, h = c.w, c.h
        stone = C(190, 182, 166)
        c.tex((0, 0, w, h), "conc", stone, contrast=1.6)
        c.grime(0.16)
        for x in range(0, w, 48 * K):
            c.fill((x, 0, x + max(1, K // 2), h), shade(stone, 0.72))
        c.shadow((0, 11 * K, w, 15 * K), blur=1.5 * K, strength=0.35)
        c.window((0, 14 * K, w, 40 * K), C(120, 124, 128), kind="sky", mullions=w // (32 * K) - 1)
        c.fill((0, 40 * K, w, 43 * K), shade(stone, 1.1))
        c.shadow((0, 43 * K, w, 46 * K), blur=1.2 * K, strength=0.35)
        c.streaks(0, w, 43 * K, 14 * K, 0.18, n=30)
        c.noise(0.01)
    return draw


SIGN_WORDS_1F = ["麻雀", "按摩", "補習", "律師", "牙科", "影樓", "髮廊", "桌球"]
SIGN_COLS = [(C(196, 36, 44), C(255, 228, 120)), (C(244, 238, 224), C(190, 26, 36)),
             (C(36, 86, 160), C(255, 255, 255)), (C(240, 196, 52), C(40, 30, 26)),
             (C(30, 120, 80), C(255, 250, 226))]


def strip_signage():
    def draw(c):
        w, h = c.w, c.h
        wall = C(206, 198, 180)
        c.tex((0, 0, w, h), "plaster", wall, contrast=1.8)
        c.grime(0.22)
        words = SIGN_WORDS_1F[:]
        rng.shuffle(words)
        for i in range(w // BAY):
            x = i * BAY
            c.window((x + 12 * K, 40 * K, x + 52 * K, 56 * K), C(170, 170, 166), mullions=1)
            bg, fg = rng.choice(SIGN_COLS)
            box = (x + 3 * K, 5 * K, x + 61 * K, 38 * K)
            c.lightbox(box, bg)
            c.text(box, words[i % len(words)], 21 * K, fg, kind="kai")
        c.tex((0, 58 * K, w, h), "conc", shade(wall, 0.82), contrast=1.4)
        c.shadow((0, 57 * K, w, 59 * K), blur=1.0 * K, strength=0.3)
        c.noise(0.01)
    return draw


def strip_blank(wall):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "plaster", wall, contrast=2.0)
        c.grime(0.3)
        for x in (90 * K, 300 * K, 430 * K):
            c.streaks(x - 4 * K, x + 8 * K, 0, h, 0.15, n=3)
            c.pipe(x, 0, h)
        c.noise(0.012)
    return draw


def strip_back(wall):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "oldconc", wall, contrast=1.1)
        c.grime(0.35)
        for b in range(w // (48 * K)):
            x = b * 48 * K + rng.randint(0, 10) * K
            win = (x + 6 * K, 14 * K, x + 26 * K, 36 * K)
            c.window(win, C(150, 150, 146), kind=rng.choice(["dark", "sky", "blind"]), mullions=1)
            c.grille(win, C(96, 98, 96))
            c.streaks(x + 6 * K, x + 26 * K, 36 * K, 20 * K, 0.3)
            if rng.random() < 0.7:
                c.ac(x + 27 * K, 28 * K, 15 * K, 10 * K)
        for x in (40 * K, 200 * K, 360 * K):
            c.pipe(x, 0, h, 3 * K, C(120, 120, 112))
        c.tex((0, 58 * K, w, h), "conc", shade(wall, 0.85), contrast=1.4)
        c.noise(0.014)
    return draw


UPPER = [
    ("TL_cream", strip_tonglau(C(226, 214, 182), C(70, 112, 86), laundry_p=0.3)),
    ("TL_green", strip_tonglau(C(170, 196, 164), C(112, 70, 48), laundry_p=0.4)),
    ("TL_yellow", strip_tonglau(C(228, 204, 140), C(54, 86, 120), laundry_p=0.5)),
    ("TL_pink", strip_tonglau(C(220, 176, 170), C(80, 80, 80), laundry_p=0.25, grille=C(40, 110, 110))),
    ("COMP_blue", strip_composite(C(168, 190, 204), C(190, 192, 190))),
    ("COMP_grey", strip_composite(C(176, 172, 162), C(170, 170, 166), cages=True)),
    ("TOWER_beige", strip_tower(C(226, 212, 182))),
    ("TOWER_pink", strip_tower(C(222, 188, 180))),
    ("TOWER_teal", strip_tower(C(166, 200, 194))),
    ("COMM_glass", strip_glass()),
    ("COMM_stone", strip_stone()),
    ("SIGN_1F", strip_signage()),
    ("BLANK", strip_blank(C(206, 198, 182))),
    ("BACK", strip_back(C(172, 168, 158))),
]


# ---------------------------------------------------------------- 地舖（1024×256 = 18m × 4.5m）

PPM_GROUND = 512 * K / 18.0


def shutter(c, b, graffiti=False, half=1.0):
    x0, y0, x1, y1 = [int(v) for v in b]
    ys = int(y0 + (y1 - y0) * half)
    if ys > y0:
        steel = surface("steel", x1 - x0, ys - y0, c.ppm, C(170, 172, 174), contrast=1.2)
        yy = np.arange(ys - y0, dtype=np.float32)[:, None]
        slats = 0.86 + 0.14 * np.sin(yy / (2.2 * K) * math.pi) ** 2
        c.fill((x0, y0, x1, ys), np.clip(steel * slats[..., None], 0, 1))
        c.fill((x0, ys - 3 * K, x1, ys), C(110, 112, 114))
        c.fill((x0, y0, x0 + 2 * K, ys), C(120, 122, 124))
        c.fill((x1 - 2 * K, y0, x1, ys), C(120, 122, 124))
        if graffiti:
            lines = []
            for _ in range(5):
                col = rng.choice([C(220, 50, 70), C(40, 40, 40), C(50, 110, 210), C(240, 200, 40)])
                pts = [(rng.randint(x0 + 6 * K, x1 - 6 * K), rng.randint(y0 + 10 * K, ys - 8 * K)) for _ in range(5)]
                lines.append((pts, col))

            def draw(d):
                for pts, col in lines:
                    d.line(pts, fill=to255(col, 200), width=3 * K, joint="curve")
            c.layer(draw, alpha=0.75, blur=0.6)
    if half < 1.0:
        interior(c, (x0, ys, x1, y1))


def interior(c, b, light=C(248, 232, 188), goods=True):
    x0, y0, x1, y1 = [int(v) for v in b]
    c.vgrad(b, shade(light, 0.98), shade(light, 0.52))
    for ty in (y0 + 4 * K,):
        c.fill((x0 + 4 * K, ty, x1 - 4 * K, ty + K), C(255, 255, 248))
    if goods:
        items = []
        shelf_y = y0 + 14 * K
        while shelf_y < y1 - 10 * K:
            x = x0 + 3 * K
            while x < x1 - 6 * K:
                gw = rng.randint(3, 10) * K
                gh = rng.randint(4, 9) * K
                col = jitter(rng.choice([C(190, 70, 60), C(70, 120, 190), C(220, 180, 60), C(90, 150, 100),
                                         C(230, 230, 224), C(150, 110, 80)]), 0.06)
                # 降飽和 + 壓暗少少，貨架先唔會似玩具
                col = (col * 0.6 + lum(col[None, :])[0] * 0.4) * rng.uniform(0.7, 0.95)
                items.append((x, shelf_y - gh, x + gw, shelf_y, col))
                x += gw + rng.randint(0, 2) * K
            items.append((x0 + 2 * K, shelf_y, x1 - 2 * K, shelf_y + K, C(120, 100, 80)))
            shelf_y += rng.randint(12, 16) * K

        def draw(d):
            for (a, bb, cc, dd, col) in items:
                d.rectangle((a, bb, cc, dd), fill=to255(col))
        c.layer(draw, alpha=0.9, blur=0.5)
    c.shadow((x0, y0, x1, y0 + 4 * K), blur=2 * K, strength=0.35)


def shop_glass_overlay(c, b):
    x0, y0, x1, y1 = [int(v) for v in b]
    for gx in range(x0, x1, 12 * K):
        c.fill((gx, y0, gx + K, y1), C(176, 180, 182))
    m = c.mask(lambda d: d.polygon([(x0 + (x1 - x0) * 0.2, y0), (x0 + (x1 - x0) * 0.38, y0),
                                     (x0 + (x1 - x0) * 0.18, y1), (x0, y1)], fill=255), blur=4 * K)
    c.tint_mask(m, 0.18, (1, 1, 1))


def pawn_symbol(c, cx, cy, r):
    def draw(d):
        gold, red, dark = to255(C(220, 180, 70)), to255(C(170, 30, 36)), to255(C(36, 30, 28))
        d.polygon([(cx - r - 5 * K, cy - r - 2 * K), (cx, cy - r + K), (cx + r + 5 * K, cy - r - 2 * K),
                   (cx, cy - r - 5 * K)], fill=dark)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=gold)
        d.rectangle((cx - r // 3, cy - r // 3, cx + r // 3, cy + r // 3), fill=red)
    c.layer(draw)


def make_shopstrip(shops):
    def draw(c):
        w, h = c.w, c.h
        c.tex((0, 0, w, h), "conc", C(170, 164, 154), contrast=1.6)
        c.grime(0.2)
        x = 0
        for spec in shops:
            sw = spec.get("w", 128) * K
            fas = (x + 4 * K, 6 * K, x + sw - 4 * K, 40 * K)
            if spec["name"]:
                c.lightbox(fas, spec["bg"])
                c.text(fas, spec["name"], int(spec.get("size", 22) * K * 1.05), spec["fg"], kind="kai")
            body = (x + 7 * K, 47 * K, x + sw - 7 * K, 120 * K)
            kind = spec.get("kind", "open")
            if kind == "shutter":
                shutter(c, body, graffiti=spec.get("graffiti", False))
            elif kind == "half":
                shutter(c, body, half=0.45)
            elif kind == "glass":
                interior(c, body, light=C(236, 240, 236))
                shop_glass_overlay(c, body)
            elif kind == "lobby":
                c.tex(body, "oldconc", C(70, 64, 60), contrast=1.2)
                door = (body[0] + 20 * K, body[1] + 8 * K, body[2] - 20 * K, body[3])
                interior(c, door, light=C(214, 224, 228), goods=False)
                c.fill((door[0], door[1], door[2], door[1] + 2 * K), C(170, 172, 174))
                mid = (door[0] + door[2]) // 2
                c.fill((mid - K, door[1], mid + K, door[3]), C(170, 172, 174))
                c.fill((door[0], door[1], door[0] + 2 * K, door[3]), C(170, 172, 174))
                c.fill((door[2] - 2 * K, door[1], door[2], door[3]), C(170, 172, 174))
                shop_glass_overlay(c, door)
            elif kind == "pawn":
                interior(c, body, light=C(222, 206, 170))
                scr = (body[0] + 10 * K, body[1] + 6 * K, body[2] - 10 * K, body[3])
                c.tex(scr, "oldconc", C(96, 46, 34), contrast=0.8)
                c.shadow((scr[0], scr[1], scr[2], scr[1] + 3 * K), blur=1.5 * K, strength=0.35)
                pawn_symbol(c, (body[0] + body[2]) // 2, body[1] + 30 * K, 12 * K)
            elif kind == "neon":
                c.vgrad(body, C(40, 26, 50), C(12, 8, 16))
                stair = (body[0] + 24 * K, body[1] + 14 * K, body[2] - 24 * K, body[3])
                c.vgrad(stair, C(120, 50, 70), C(50, 20, 30))
                for gy in range(stair[1] + 6 * K, stair[3], 6 * K):
                    c.fill((stair[0] + 3 * K, gy, stair[2] - 3 * K, gy + K), C(30, 14, 20))
                neon = rng.choice([C(255, 90, 190), C(90, 230, 255), C(255, 220, 90)])

                def glow(d, s=stair, col=neon):
                    d.rectangle(s, outline=to255(col), width=2 * K)
                c.layer(glow, blur=4 * K)
                c.layer(glow)
            else:
                interior(c, body)
            c.shadow((x + 4 * K, 41 * K, x + sw - 4 * K, 52 * K), blur=3 * K, strength=0.45)   # 招牌底影
            c.tex((x, 0, x + 4 * K, h), "conc", C(186, 180, 170), contrast=1.4)                   # 舖與舖之間嘅柱
            c.shadow((x + 4 * K, 0, x + 6 * K, h), blur=1.2 * K, strength=0.3)
            x += sw
        c.tex((0, 120 * K, w, h), "oldconc", C(78, 74, 70), contrast=1.0)                       # 地腳
        c.shadow((0, 119 * K, w, 121 * K), blur=1.0 * K, strength=0.3)
        c.noise(0.01)
    return draw


SHOPS = [
    ("SHOP_old", make_shopstrip([
        dict(name="永昌五金", bg=C(30, 104, 62), fg=C(250, 244, 214), kind="half"),
        dict(name="和記士多", bg=C(244, 236, 216), fg=C(190, 26, 34), kind="open"),
        dict(name="", bg=C(150, 150, 150), fg=C(0, 0, 0), kind="shutter", graffiti=True),
        dict(name="福壽涼茶", bg=C(46, 34, 32), fg=C(240, 200, 90), kind="open"),
    ])),
    ("SHOP_cafe", make_shopstrip([
        dict(name="金鳳冰室", bg=C(186, 34, 42), fg=C(255, 226, 110), kind="glass"),
        dict(name="新華茶餐廳", bg=C(236, 190, 50), fg=C(170, 24, 24), kind="glass", w=192, size=26),
        dict(name="大利粥麵", bg=C(244, 240, 226), fg=C(36, 60, 136), kind="open", w=192),
    ])),
    ("SHOP_pawn", make_shopstrip([
        dict(name="大押", bg=C(170, 26, 34), fg=C(250, 214, 80), kind="pawn", size=28),
        dict(name="金行", bg=C(186, 32, 40), fg=C(255, 226, 130), kind="glass", size=28),
        dict(name="百福藥房", bg=C(26, 120, 76), fg=C(255, 255, 255), kind="open"),
        dict(name="找換", bg=C(26, 62, 140), fg=C(255, 226, 90), kind="glass", size=28),
    ])),
    ("SHOP_lobby", make_shopstrip([
        dict(name="置業地產", bg=C(246, 246, 244), fg=C(24, 62, 156), kind="open"),
        dict(name="大廈入口", bg=C(66, 56, 46), fg=C(232, 196, 100), kind="lobby", w=192, size=26),
        dict(name="髮型屋", bg=C(214, 84, 140), fg=C(255, 255, 255), kind="glass", w=192),
    ])),
    ("SHOP_mall", make_shopstrip([
        dict(name="大減價", bg=C(214, 36, 44), fg=C(255, 255, 255), kind="glass", w=170, size=28),
        dict(name="時裝", bg=C(28, 28, 32), fg=C(255, 255, 255), kind="glass", w=170, size=28),
        dict(name="商場入口", bg=C(44, 62, 92), fg=C(250, 226, 130), kind="lobby", w=172, size=26),
    ])),
    ("SHOP_night", make_shopstrip([
        dict(name="卡拉OK", bg=C(36, 16, 54), fg=C(255, 110, 210), kind="neon", size=26),
        dict(name="夜總會", bg=C(24, 14, 36), fg=C(110, 236, 255), kind="neon", size=26),
        dict(name="桌球會", bg=C(24, 62, 36), fg=C(255, 236, 130), kind="neon", size=26),
        dict(name="麻雀館", bg=C(140, 24, 34), fg=C(255, 226, 100), kind="neon", size=26),
    ])),
]


# ---------------------------------------------------------------- 雜項

SIGNS = [
    ("大押", C(170, 26, 34), C(250, 214, 80)),
    ("麻雀", C(24, 24, 32), C(255, 96, 130)),
    ("夜總會", C(24, 14, 44), C(96, 236, 255)),
    ("桌球", C(24, 80, 44), C(255, 236, 130)),
    ("卡拉OK", C(44, 14, 64), C(255, 130, 230)),
    ("按摩", C(244, 228, 218), C(190, 26, 66)),
    ("酒家", C(186, 34, 44), C(255, 226, 110)),
    ("金行", C(214, 160, 44), C(150, 24, 24)),
    ("藥房", C(26, 116, 72), C(255, 255, 255)),
    ("冰室", C(244, 244, 236), C(36, 80, 176)),
    ("酒店", C(34, 34, 84), C(255, 206, 96)),
    ("地產", C(246, 246, 246), C(24, 62, 156)),
    ("涼茶", C(46, 34, 32), C(240, 196, 90)),
    ("跌打", C(226, 206, 156), C(146, 24, 24)),
    ("押", C(180, 26, 34), C(255, 226, 90)),
    ("茶樓", C(150, 26, 34), C(255, 236, 200)),
]


def draw_vsign(c, b, text, bg, fg):
    """直招牌：金屬框燈箱 + 霓虹光管邊"""
    x0, y0, x1, y1 = b
    c.lightbox(b, bg, frame=C(58, 58, 60), t=3 * K)
    inner = (x0 + 6 * K, y0 + 6 * K, x1 - 6 * K, y1 - 6 * K)

    def tube(d):
        d.rectangle(inner, outline=to255(fg), width=K)
    c.layer(tube, alpha=0.8, blur=2.5 * K)
    c.layer(tube)
    n = 3 if text == "卡拉OK" else len(text)
    size = 30 * K if n <= 2 else (22 * K if n == 3 else 20 * K)
    if n == 1:
        size = 46 * K
    c.text((x0, y0 + 8 * K, x1, y1 - 8 * K), text, size, fg, kind="kai", vertical=True)
    if text in ("大押", "押"):
        pawn_symbol(c, (x0 + x1) // 2, y1 - 9 * K, 5 * K)


def render(name, w, h, ppm, fn):
    c = Canvas(w, h, ppm)
    fn(c)
    return c.a


def main():
    layout = json.load(open(os.path.join(OUT_DIR, "atlas_layout.json"), encoding="utf-8"))
    R = layout["regions"]
    S = layout["size"] * K
    atlas = np.zeros((S, S, 3), np.float32)

    def put(name, arr):
        g = R[name]
        x, y = g["x"] * K, g["y"] * K
        hh, ww = arr.shape[:2]
        assert (ww, hh) == (g["w"] * K, g["h"] * K), (name, ww, hh)
        atlas[y:y + hh, x:x + ww] = arr

    for name, fn in UPPER:
        put(name, render(name, 512 * K, 64 * K, PPM_UP, fn))
        print("upper", name)
    for name, fn in SHOPS:
        put(name, render(name, 512 * K, 128 * K, PPM_GROUND, fn))
        print("ground", name)

    # 女兒牆（24m × 1m）
    def parapet(base, key):
        def fn(c):
            c.tex((0, 0, c.w, c.h), key, base, contrast=1.6 if key == "plaster" else 0.9)
            c.grime(0.2)
            c.fill((0, 0, c.w, 3 * K), shade(base, 1.12))
            c.shadow((0, 3 * K, c.w, 5 * K), blur=1.0 * K, strength=0.3)
            c.streaks(0, c.w, 3 * K, c.h, 0.2, n=30)
            c.noise(0.01)
        return fn
    put("PARAPET_plain", render("PARAPET_plain", 512 * K, 16 * K, PPM_UP, parapet(C(206, 200, 186), "plaster")))
    put("PARAPET_tiled", render("PARAPET_tiled", 512 * K, 16 * K, PPM_UP, parapet(C(222, 208, 180), "tiles")))

    # 天台
    def roof(base):
        def fn(c):
            # 注意：build_buildings.py 嘅天台 UV 喺深度方向成塊拉闊（唔會重複），
            # 所以天台只可以有好輕嘅質感，否則會拉成一條條直紋
            c.tex((0, 0, c.w, c.h), "conc", base, contrast=0.45)
            c.grime(0.08, stretch=1.0, col=(0.12, 0.12, 0.10))
            for x in range(0, c.w, 64 * K):
                c.fill((x, 0, x + max(1, K // 2), c.h), shade(base, 0.8))
            c.noise(0.012)
        return fn
    put("ROOF_concrete", render("ROOF_concrete", 512 * K, 64 * K, PPM_UP, roof(C(150, 148, 142))))
    put("ROOF_green", render("ROOF_green", 512 * K, 64 * K, PPM_UP, roof(C(104, 132, 112))))

    # 簷篷邊（24m × 0.5m）
    def canopy(c):
        base = C(200, 198, 190)
        c.tex((0, 0, c.w, c.h), "conc", base, contrast=1.4)
        c.grime(0.25)
        c.fill((0, c.h - 3 * K, c.w, c.h), shade(base, 0.6))
        c.streaks(0, c.w, 0, c.h, 0.2, n=40)
    put("CANOPY", render("CANOPY", 512 * K, 16 * K, PPM_UP * 2, canopy))

    # 「墨色」區：寫實版改做深灰石屎（牆角線、地腳、招牌側邊用）
    def ink(c):
        c.tex((0, 0, c.w, c.h), "oldconc", C(74, 72, 68), contrast=0.7)
    put("INK", render("INK", 512 * K, 16 * K, PPM_UP, ink))

    # 直招牌（1.6m × 2.4m）
    for i, (text, bg, fg) in enumerate(SIGNS):
        name = f"SIGN_{i:02d}"

        def fn(c, text=text, bg=bg, fg=fg):
            draw_vsign(c, (0, 0, c.w, c.h), text, bg, fg)
        put(name, render(name, 64 * K, 96 * K, 64 * K / 1.6, fn))

    img = Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8))
    webp = os.path.join(OUT_DIR, OUT_NAME + ".webp")
    img.save(webp, quality=88, method=6)
    print(f"atlas -> {webp} ({os.path.getsize(webp) // 1024} KB, {S}×{S})")


if __name__ == "__main__":
    main()
