"""
街道道具 atlas（寫實風格）：休憩處、街市檔、空地圍欄用

    python tools/buildings/make_props_atlas.py

寫：
  atlas/hk_props_atlas.webp   1024×1024
  atlas/props_layout.json     區域表（格式同 atlas_layout.json：x、y、w、h、metersW）

地面類區域（GRASS、VACANT、PAVE_PARK、SOIL）可以無縫重複：build_open.py 按 metersW 將地面切格貼。
其餘區域（樹葉、帆布、貨品、鐵檔）唔使重複，原圖貼上一塊面。
貼圖來源：tools/buildings/cc0/（ambientCG，CC0）+ 程序生成；字型用 Windows 嘅微軟正黑體。
"""

import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
CC0 = os.path.join(HERE, "cc0")
SIZE = 1024
rng = np.random.default_rng(31)

FONT_PATHS = ["C:/Windows/Fonts/msjhbd.ttc", "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"]


def font(px):
    for p in FONT_PATHS:
        if os.path.exists(p):
            return ImageFont.truetype(p, px)
    return ImageFont.load_default()


# ------------------------------------------------------------------ 工具

def tile_noise(w, h, beta=2.0, seed=None):
    """可無縫重複嘅 1/f 噪聲（FFT 濾波白噪聲），輸出 0..1"""
    g = np.random.default_rng(seed) if seed is not None else rng
    white = g.standard_normal((h, w))
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1.0
    spec = np.fft.fft2(white) / (f ** (beta / 2.0))
    spec[0, 0] = 0
    n = np.real(np.fft.ifft2(spec))
    n -= n.min()
    return n / max(n.max(), 1e-9)


def lerp(a, b, t):
    a = np.array(a, float)
    b = np.array(b, float)
    return a + (b - a) * t[..., None]


def to_img(arr):
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def cc0_tiled(name, w, h, reps_x, reps_y):
    """CC0 圖按 reps 重複填滿 w×h（原圖本身係無縫，所以結果都係無縫）"""
    src = Image.open(os.path.join(CC0, name)).convert("RGB")
    tw, th = max(1, round(w / reps_x)), max(1, round(h / reps_y))
    t = src.resize((tw, th), Image.LANCZOS)
    out = Image.new("RGB", (w, h))
    for y in range(0, h, th):
        for x in range(0, w, tw):
            out.paste(t, (x, y))
    return out


def tint(img, color, keep=0.35):
    """按亮度染色：keep = 保留原本對比嘅比例"""
    a = np.asarray(img, float)
    lum = a.mean(axis=2, keepdims=True) / 255.0
    lum = (lum - lum.mean()) * keep + 0.5
    return to_img(np.array(color, float)[None, None, :] * lum * 2.0)


def speckle(arr, n, color, size=(1, 3), alpha=0.8, wrap=True):
    h, w = arr.shape[:2]
    for _ in range(n):
        x, y = rng.integers(0, w), rng.integers(0, h)
        r = rng.integers(size[0], size[1] + 1)
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if dx * dx + dy * dy <= r * r:
                    yy, xx = (y + dy) % h, (x + dx) % w
                    arr[yy, xx] = arr[yy, xx] * (1 - alpha) + np.array(color) * alpha
    return arr


# ------------------------------------------------------------------ 地面

def grass(w, h):
    lo = tile_noise(w, h, 3.0)
    hi = tile_noise(w, h, 1.2)
    base = lerp((70, 92, 46), (118, 128, 70), lo * 0.7 + hi * 0.3)
    dirt = np.clip((0.32 - lo) * 6, 0, 1)                      # 踩禿咗嘅泥位
    base = base * (1 - dirt[..., None]) + lerp((112, 98, 74), (140, 124, 96), hi) * dirt[..., None]
    base = speckle(base, 900, (150, 160, 96), (0, 1), 0.6)     # 草尖反光
    base = speckle(base, 500, (48, 64, 34), (0, 1), 0.6)
    return to_img(base)


def vacant(w, h):
    """空置地：碎石 + 唔規則嘅雜草 + 水漬（一格 8m，雜草用低頻噪聲，避免睇到重複）"""
    lo = tile_noise(w, h, 3.6)
    mid = tile_noise(w, h, 2.2)
    hi = tile_noise(w, h, 0.8)
    base = lerp((118, 110, 96), (150, 142, 126), hi * 0.6 + mid * 0.4)
    base = speckle(base, 2600, (88, 82, 72), (0, 1), 0.6)      # 碎石陰影
    base = speckle(base, 1200, (178, 172, 158), (0, 1), 0.5)
    weeds = np.clip((lo * 0.65 + mid * 0.35 - 0.52) * 4.0, 0, 1) * (0.55 + 0.45 * hi)
    wd = lerp((92, 96, 58), (78, 104, 52), mid)                 # 乾黃同青綠混埋
    base = base * (1 - weeds[..., None] * 0.85) + wd * weeds[..., None] * 0.85
    base = speckle(base, 500, (70, 92, 46), (0, 1), 0.55)       # 零星草
    stain = np.clip((0.3 - tile_noise(w, h, 3.0)) * 1.2, 0, 0.12)
    base = base * (1 - stain[..., None])
    return to_img(base)


def soil(w, h):
    lo = tile_noise(w, h, 2.8)
    hi = tile_noise(w, h, 0.9)
    base = lerp((62, 50, 38), (96, 80, 60), hi * 0.6 + lo * 0.4)
    base = speckle(base, 700, (128, 104, 60), (0, 2), 0.7)     # 落葉
    base = speckle(base, 300, (74, 84, 44), (0, 2), 0.6)
    return to_img(base)


def pave_park(w, h):
    """休憩處地磚：Tiles038 染暖色（紅灰磚），2×4 格無縫"""
    t = cc0_tiled("Tiles038_1K-JPG_Color.jpg", w, h, 2, 4)
    t = tint(t, (150, 112, 96), keep=0.6)
    a = np.asarray(t, float)
    a *= (0.92 + 0.12 * tile_noise(w, h, 2.5))[..., None]
    return to_img(a)


# ------------------------------------------------------------------ 樹、灌木

def foliage(w, h, dark, light, n=900):
    img = Image.new("RGB", (w, h), tuple(int(c * 0.55) for c in dark))
    d = ImageDraw.Draw(img)
    for _ in range(n):
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        r = rng.uniform(4, 11)
        t = rng.uniform(0, 1) * (1 - y / h * 0.5)               # 上面受光多啲
        col = tuple(int(dark[i] + (light[i] - dark[i]) * t) for i in range(3))
        d.ellipse((x - r, y - r * 0.8, x + r, y + r * 0.8), fill=col)
        d.ellipse((x - r * 0.45, y - r * 0.6, x + r * 0.2, y - r * 0.1),
                  fill=tuple(min(255, int(c * 1.18)) for c in col))
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    a = np.asarray(img, float) * (0.85 + 0.3 * tile_noise(w, h, 2.2))[..., None]
    return to_img(a)


def bark(w, h):
    n = tile_noise(w, h * 4, 1.5)[:h * 4:4, :]                  # 直紋
    base = lerp((58, 50, 42), (104, 94, 80), n)
    return to_img(base)


# ------------------------------------------------------------------ 街市檔

def canvas(w, h, kind):
    y = np.linspace(0, 1, h)[:, None]
    folds = 0.5 + 0.5 * np.sin(np.linspace(0, 9 * np.pi, w))[None, :] * 0.5
    wr = tile_noise(w, h, 2.0)
    shade = 0.78 + 0.16 * folds + 0.12 * wr - 0.06 * y
    if kind == "white":
        base = np.full((h, w, 3), (214, 212, 204), float)
    elif kind == "blue":
        base = np.full((h, w, 3), (70, 104, 146), float)
    elif kind == "green":
        base = np.full((h, w, 3), (80, 112, 88), float)
    else:  # 紅白間條
        stripes = ((np.arange(w) // (w // 8)) % 2)[None, :].repeat(h, 0)
        base = np.where(stripes[..., None] == 0, np.array((158, 66, 58), float), np.array((208, 204, 194), float))
    a = base * shade[..., None]
    dirt = np.clip((tile_noise(w, h, 2.6) - 0.62) * 2.2, 0, 0.35)    # 污漬、雨水痕
    a *= (1 - dirt[..., None])
    return to_img(a)


PALETTE = [(196, 52, 56), (40, 88, 160), (230, 196, 64), (60, 140, 92), (220, 120, 150), (30, 30, 34),
           (236, 232, 222), (150, 96, 60), (110, 70, 150), (220, 140, 56)]


def goods(w, h, kind):
    img = Image.new("RGB", (w, h), (70, 64, 58))
    d = ImageDraw.Draw(img)
    if kind == "cloth":            # 摺好嘅衫、掛住嘅衫
        for x in range(0, w, 14):
            for y in range(0, h, 10):
                c = PALETTE[rng.integers(len(PALETTE))]
                d.rectangle((x + 1, y + 1, x + 12, y + 8), fill=c)
                d.line((x + 1, y + 8, x + 12, y + 8), fill=tuple(int(v * 0.6) for v in c))
    elif kind == "fruit":          # 生果、乾貨一籮籮
        for x in range(0, w, 32):
            c = PALETTE[rng.integers(len(PALETTE))]
            d.rectangle((x + 1, 2, x + 30, h - 2), fill=(120, 90, 56))
            for _ in range(28):
                cx, cy = x + rng.uniform(5, 27), rng.uniform(6, h - 6)
                r = rng.uniform(3, 5)
                d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=c)
                d.ellipse((cx - r * 0.5, cy - r * 0.6, cx, cy - r * 0.1), fill=tuple(min(255, v + 50) for v in c))
    elif kind == "toys":           # 玩具、精品、手機殼
        for _ in range(520):
            x, y = rng.uniform(0, w), rng.uniform(0, h)
            s = rng.uniform(4, 10)
            c = PALETTE[rng.integers(len(PALETTE))]
            d.rectangle((x, y, x + s, y + s * rng.uniform(0.6, 1.4)), fill=c, outline=(20, 20, 20))
    else:                          # 手袋、鞋
        for x in range(0, w, 22):
            for y in range(0, h, 26):
                c = PALETTE[rng.integers(len(PALETTE))]
                c = tuple(int(v * 0.75) for v in c)
                d.rounded_rectangle((x + 2, y + 6, x + 19, y + 23), 4, fill=c)
                d.arc((x + 5, y, x + 16, y + 12), 180, 360, fill=(30, 30, 30), width=2)
    img = img.filter(ImageFilter.GaussianBlur(0.4))
    a = np.asarray(img, float) * (0.9 + 0.15 * tile_noise(w, h, 2.0))[..., None]
    lum = a.mean(axis=2, keepdims=True)
    a = (a * 0.7 + lum * 0.3) * 0.9                                 # 降飽和，唔好似玩具
    return to_img(a)


def stall_body(w, h):
    """小販檔綠色鐵櫃：門板、坑紋、底部銹漬"""
    base = np.full((h, w, 3), (44, 98, 72), float)
    base *= (0.85 + 0.2 * tile_noise(w, h, 2.0))[..., None]
    img = to_img(base)
    d = ImageDraw.Draw(img)
    pw = w // 2
    for i in range(2):
        x0 = i * pw
        d.rectangle((x0 + 3, 6, x0 + pw - 4, h - 8), outline=(26, 62, 44), width=2)
        for yy in range(16, h - 12, 10):
            d.line((x0 + 8, yy, x0 + pw - 9, yy), fill=(36, 82, 60))
        d.rectangle((x0 + pw // 2 - 10, h // 2 - 3, x0 + pw // 2 + 10, h // 2 + 3), fill=(180, 180, 170))  # 鎖
    a = np.asarray(img, float)
    rust = np.clip((np.linspace(0, 1, h)[:, None] - 0.7) * 3, 0, 1) * tile_noise(w, h, 1.6)
    a = a * (1 - rust[..., None] * 0.6) + np.array((120, 70, 40), float) * rust[..., None] * 0.6
    d2 = ImageDraw.Draw(img := to_img(a))
    d2.rectangle((w - 52, 10, w - 10, 26), fill=(230, 226, 210))       # 牌照號碼
    d2.text((w - 31, 18), "HK-" + str(rng.integers(100, 999)), font=font(10), fill=(30, 30, 30), anchor="mm")
    return img


# ------------------------------------------------------------------ 其他材質

def stripes(w, h, cols, n):
    """膠布帳篷：直間條（紅白藍、黃、藍白…）+ 摺痕"""
    x = (np.arange(w) * n // w) % len(cols)
    base = np.array(cols, float)[x][None].repeat(h, 0)
    folds = 0.5 + 0.5 * np.sin(np.linspace(0, 7 * np.pi, w))[None, :]
    sh = 0.80 + 0.14 * folds + 0.14 * tile_noise(w, h, 2.0) - 0.08 * np.linspace(0, 1, h)[:, None]
    dirt = np.clip((tile_noise(w, h, 2.6) - 0.66) * 2, 0, 0.25)
    return to_img(base * sh[..., None] * (1 - dirt[..., None]))


def clothes(w, h):
    """掛住賣嘅衫：衣架一件貼一件，上面有竿"""
    img = Image.new("RGB", (w, h), (46, 42, 40))
    d = ImageDraw.Draw(img)
    x = 0
    while x < w:
        ww = int(rng.integers(13, 22))
        c = PALETTE[rng.integers(len(PALETTE))]
        c = tuple(int(v * 0.82 + 16) for v in c)
        dk = tuple(int(v * 0.68) for v in c)
        hh = int(h * rng.uniform(0.70, 0.96))
        d.polygon([(x + ww / 2, 8), (x + ww, 20), (x + ww, 40), (x + ww - 3, 38), (x + ww - 2, hh), (x + 2, hh), (x + 3, 38), (x, 40), (x, 20)], fill=c)
        d.line((x + ww * .5, 20, x + ww * .5, hh), fill=dk, width=1)
        if rng.uniform() < 0.4:
            d.rectangle((x + ww * .3, 40, x + ww * .7, 56), fill=PALETTE[rng.integers(len(PALETTE))])
        x += ww
    d.rectangle((0, 3, w, 7), fill=(170, 170, 166))
    return img.filter(ImageFilter.GaussianBlur(0.4))


def carton(w, h):
    img = flat(w, h, (172, 134, 90), 0.07)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w - 1, h - 1), outline=(120, 90, 58), width=3)
    d.rectangle((w * .42, 0, w * .58, h), fill=(198, 170, 124))
    d.line((0, h * .5, w, h * .5), fill=(132, 100, 64), width=2)
    for k in range(3):
        d.rectangle((w * .08, h * (.62 + k * .08), w * .34, h * (.65 + k * .08)), fill=(110, 82, 54))
    return img


def news(w, h):
    """報紙檔正面：雜誌、報紙排排放（抽象封面，冇真名）"""
    img = Image.new("RGB", (w, h), (74, 62, 50))
    d = ImageDraw.Draw(img)
    for r_ in range(4):
        y = 4 + r_ * 31
        for k in range(13):
            x = 4 + k * 19.4
            c = PALETTE[rng.integers(len(PALETTE))] if r_ < 3 else (206, 202, 190)
            d.rectangle((x, y, x + 16, y + 26), fill=c)
            d.rectangle((x + 2, y + 2, x + 14, y + 6), fill=(236, 230, 214) if r_ < 3 else (50, 50, 50))
            if r_ < 3:
                d.ellipse((x + 4, y + 9, x + 12, y + 18), fill=(214, 176, 148))
            else:
                for q in range(3):
                    d.line((x + 2, y + 11 + q * 5, x + 14, y + 11 + q * 5), fill=(120, 118, 110), width=2)
        d.rectangle((0, y + 27, w, y + 30), fill=(110, 92, 70))
    return img


def street_sign(zh, en):
    """街名牌：白底黑字，英文喺上、中文喺下"""
    def f(w, h):
        img = Image.new("RGB", (w, h), (232, 230, 220))
        d = ImageDraw.Draw(img)
        d.rectangle((1, 1, w - 2, h - 2), outline=(40, 40, 40), width=2)
        px = 13
        while font(px).getlength(en) > w - 14:
            px -= 1
        d.text((w // 2, 12), en, font=font(px), fill=(24, 24, 24), anchor="mm")
        d.text((w // 2, 32), "　".join(zh) if len(zh) <= 4 else " ".join(zh), font=font(20), fill=(24, 24, 24), anchor="mm")
        return img
    return f


def elec_box(w, h):
    img = flat(w, h, (134, 142, 126), 0.1)
    d = ImageDraw.Draw(img)
    d.rectangle((1, 1, w - 2, h - 2), outline=(84, 90, 80), width=2)
    d.line((w // 2, 4, w // 2, h - 6), fill=(78, 84, 74), width=2)
    for y in range(12, 28, 5):
        d.line((8, y, w // 2 - 6, y), fill=(84, 90, 80), width=2)
        d.line((w // 2 + 6, y, w - 8, y), fill=(84, 90, 80), width=2)
    d.polygon([(w * .74, 40), (w * .60, 62), (w * .88, 62)], fill=(236, 200, 50), outline=(30, 30, 30))
    d.rectangle((w // 2 - 8, 50, w // 2 - 5, 62), fill=(40, 40, 40))
    d.rectangle((0, h - 7, w, h), fill=(88, 88, 82))
    return img


def post_box(w, h):
    img = flat(w, h, (30, 104, 74), 0.06)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w, 12), fill=(24, 84, 60))
    d.rectangle((10, 22, w - 10, 29), fill=(18, 22, 20))
    d.rectangle((14, 38, w - 14, 60), fill=(226, 222, 206))
    d.text((w // 2, 49), "郵筒", font=font(14), fill=(30, 80, 60), anchor="mm")
    d.rectangle((0, h - 12, w, h), fill=(20, 62, 46))
    return img


def bin_orange(w, h):
    img = flat(w, h, (208, 104, 40), 0.06)
    d = ImageDraw.Draw(img)
    d.rectangle((8, 8, w - 8, 22), fill=(36, 34, 32))
    d.rectangle((14, 30, w - 14, 48), fill=(232, 226, 208))
    d.text((w // 2, 39), "廢紙", font=font(12), fill=(60, 60, 60), anchor="mm")
    d.rectangle((0, h - 6, w, h), fill=(120, 62, 30))
    return img


def bin_dark(w, h):
    img = flat(w, h, (52, 56, 60), 0.08)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w, 10), fill=(34, 36, 40))
    d.rectangle((0, 16, w, 20), fill=(92, 96, 100))
    d.ellipse((w * .34, h * .46, w * .66, h * .74), fill=(196, 74, 56))
    return img


def traffic(w, h):
    img = Image.new("RGB", (w, h), (28, 30, 30))
    d = ImageDraw.Draw(img)
    for k, c in enumerate([(204, 54, 42), (92, 72, 24), (26, 70, 44)]):
        y = h * (k + .5) / 3
        d.ellipse((w / 2 - 9, y - 9, w / 2 + 9, y + 9), fill=c, outline=(10, 10, 10))
    return img


def hydrant(w, h):
    img = flat(w, h, (184, 40, 34), 0.06)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w, 8), fill=(140, 28, 24))
    d.ellipse((w / 2 - 8, 18, w / 2 + 8, 34), fill=(210, 190, 90), outline=(90, 20, 18))
    d.rectangle((0, h - 7, w, h), fill=(120, 24, 20))
    return img


def phone_booth(w, h):
    img = flat(w, h, (84, 120, 140), 0.05)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w, 11), fill=(196, 112, 40))
    d.text((w // 2, 6), "電話", font=font(9), fill=(250, 244, 230), anchor="mm")
    d.rectangle((4, 15, w - 5, h - 8), fill=(112, 146, 160), outline=(54, 70, 78), width=2)
    d.rectangle((w * .30, h * .40, w * .70, h * .66), fill=(44, 50, 54))
    d.line((8, 20, 26, 50), fill=(170, 196, 204), width=3)
    return img


def bus_stop(w, h):
    img = Image.new("RGB", (w, h), (236, 232, 220))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, w, 20), fill=(170, 34, 34))
    d.text((w // 2, 10), "巴士站", font=font(15), fill=(250, 246, 230), anchor="mm")
    for k, t in enumerate(("1", "6", "9")):
        d.rectangle((5, 25 + k * 13, 21, 35 + k * 13), fill=(30, 30, 34))
        d.text((13, 30 + k * 13), t, font=font(9), fill=(240, 200, 60), anchor="mm")
        d.line((26, 30 + k * 13, w - 6, 30 + k * 13), fill=(120, 116, 108), width=2)
    return img


def no_stop(w, h):
    """禁止停車牌（圓牌畫喺牌身中間）"""
    img = flat(w, h, (150, 152, 150), 0.05)
    d = ImageDraw.Draw(img)
    d.ellipse((4, 4, w - 5, h - 5), fill=(36, 74, 150), outline=(196, 40, 36), width=8)
    d.line((14, 14, w - 15, h - 15), fill=(196, 40, 36), width=8)
    return img


def flat(w, h, color, var=0.08):
    a = np.full((h, w, 3), color, float) * (1 - var + 2 * var * tile_noise(w, h, 2.0))[..., None]
    return to_img(a)


def wood(w, h):
    img = flat(w, h, (132, 92, 58), 0.1)
    d = ImageDraw.Draw(img)
    for y in range(0, h, 12):
        d.line((0, y, w, y), fill=(84, 58, 36), width=2)
    return img


def concrete(w, h):
    t = cc0_tiled("Concrete034_1K-JPG_Color.jpg", w, h, 2, 4)
    return tint(t, (168, 164, 154), keep=0.6)


def park_sign(w, h):
    img = Image.new("RGB", (w, h), (36, 96, 64))
    d = ImageDraw.Draw(img)
    d.rectangle((3, 3, w - 4, h - 4), outline=(220, 220, 210), width=2)
    d.text((w // 2, h // 2), "休憩處", font=font(int(h * 0.5)), fill=(240, 240, 232), anchor="mm")
    return img


# ------------------------------------------------------------------ 版面

# 街名牌（真實街名；SIGN_ST_<次序>，bake_props.py 用）
STREET_NAMES = [("彌敦道", "NATHAN ROAD"), ("上海街", "SHANGHAI STREET"), ("砵蘭街", "PORTLAND STREET"),
                ("西洋菜南街", "SAI YEUNG CHOI STREET SOUTH"), ("通菜街", "TUNG CHOI STREET"),
                ("登打士街", "DUNDAS STREET"), ("豉油街", "SOY STREET")]

REGIONS = {
    # 名稱: (x, y, w, h, metersW, 畫法)
    "GRASS": (0, 0, 256, 256, 4.0, lambda w, h: grass(w, h)),
    "VACANT": (256, 0, 256, 256, 8.0, lambda w, h: vacant(w, h)),
    "PAVE_PARK": (512, 0, 256, 256, 4.84, lambda w, h: pave_park(w, h)),
    "SOIL": (768, 0, 256, 256, 3.0, lambda w, h: soil(w, h)),
    "FOLIAGE_A": (0, 256, 256, 256, 4.0, lambda w, h: foliage(w, h, (40, 70, 34), (108, 146, 70))),
    "FOLIAGE_B": (256, 256, 256, 256, 4.0, lambda w, h: foliage(w, h, (52, 78, 30), (140, 160, 76))),
    "SHRUB": (512, 256, 256, 256, 2.0, lambda w, h: foliage(w, h, (36, 64, 36), (92, 132, 64), 1400)),
    "CANVAS_WHITE": (768, 256, 128, 128, 2.0, lambda w, h: canvas(w, h, "white")),
    "CANVAS_BLUE": (896, 256, 128, 128, 2.0, lambda w, h: canvas(w, h, "blue")),
    "CANVAS_STRIPE": (768, 384, 128, 128, 2.0, lambda w, h: canvas(w, h, "stripe")),
    "CANVAS_GREEN": (896, 384, 128, 128, 2.0, lambda w, h: canvas(w, h, "green")),
    "GOODS_CLOTH": (0, 512, 256, 128, 2.0, lambda w, h: goods(w, h, "cloth")),
    "GOODS_TOYS": (256, 512, 256, 128, 2.0, lambda w, h: goods(w, h, "toys")),
    "GOODS_FRUIT": (512, 512, 256, 128, 2.0, lambda w, h: goods(w, h, "fruit")),
    "GOODS_BAGS": (768, 512, 256, 128, 2.0, lambda w, h: goods(w, h, "bags")),
    "STALL_BODY": (0, 640, 256, 128, 2.0, lambda w, h: stall_body(w, h)),
    "BARK": (256, 640, 64, 128, 0.6, lambda w, h: bark(w, h)),
    "METAL_GREEN": (320, 640, 64, 64, 1.0, lambda w, h: flat(w, h, (40, 84, 60))),
    "METAL_GREY": (320, 704, 64, 64, 1.0, lambda w, h: flat(w, h, (150, 152, 150))),
    "INK": (384, 640, 64, 64, 1.0, lambda w, h: flat(w, h, (44, 44, 46), 0.03)),
    "WOOD": (448, 640, 128, 64, 2.0, lambda w, h: wood(w, h)),
    "CONCRETE": (576, 640, 128, 128, 2.0, lambda w, h: concrete(w, h)),
    "SIGN_PARK": (704, 640, 192, 64, 1.5, lambda w, h: park_sign(w, h)),
    "LAMP": (896, 640, 64, 64, 1.0, lambda w, h: flat(w, h, (250, 240, 200), 0.02)),
    # ---- 街道雜物（bake_props.py）。加喺最後：前面嘅圖用同一個隨機數序列，次序一變就會全部變樣
    "METAL_BLUE": (384, 704, 64, 64, 1.0, lambda w, h: flat(w, h, (104, 130, 142))),
    "METAL_RED": (448, 704, 64, 64, 1.0, lambda w, h: flat(w, h, (176, 44, 38))),
    "METAL_LAMP": (512, 704, 64, 64, 1.0, lambda w, h: flat(w, h, (150, 142, 128))),
    "BUS_STOP": (704, 704, 64, 64, 1.0, lambda w, h: bus_stop(w, h)),
    "NO_STOP": (768, 704, 64, 64, 1.0, lambda w, h: no_stop(w, h)),
    "CANVAS_RWB": (0, 768, 128, 128, 2.0, lambda w, h: stripes(w, h, [(178, 58, 54), (222, 218, 206), (64, 98, 160), (222, 218, 206)], 12)),
    "CANVAS_YELLOW": (128, 768, 128, 128, 2.0, lambda w, h: stripes(w, h, [(226, 178, 44), (210, 158, 34)], 10)),
    "CANVAS_CYAN": (256, 768, 128, 128, 2.0, lambda w, h: stripes(w, h, [(82, 140, 178), (214, 222, 220)], 10)),
    "CLOTHES": (384, 768, 256, 128, 3.6, lambda w, h: clothes(w, h)),
    "CARTON": (640, 768, 128, 128, 1.0, lambda w, h: carton(w, h)),
    "NEWS": (768, 768, 256, 128, 3.0, lambda w, h: news(w, h)),
    **{f"SIGN_ST_{i}": ((i % 4) * 192, 896 + (i // 4) * 48, 192, 48, 2.4, street_sign(zh, en))
       for i, (zh, en) in enumerate(STREET_NAMES)},
    "ELEC_BOX": (768, 896, 64, 96, 1.4, lambda w, h: elec_box(w, h)),
    "POST_BOX": (832, 896, 64, 96, 1.0, lambda w, h: post_box(w, h)),
    "BIN_ORANGE": (896, 896, 64, 64, 1.0, lambda w, h: bin_orange(w, h)),
    "BIN_DARK": (960, 896, 64, 64, 1.0, lambda w, h: bin_dark(w, h)),
    "TRAFFIC": (896, 960, 32, 64, 0.5, lambda w, h: traffic(w, h)),
    "HYDRANT": (928, 960, 32, 64, 0.5, lambda w, h: hydrant(w, h)),
    "PHONE": (960, 960, 64, 64, 1.5, lambda w, h: phone_booth(w, h)),
}


def main():
    atlas = Image.new("RGB", (SIZE, SIZE), (128, 128, 128))
    layout = {"size": SIZE, "regions": {}}
    for name, (x, y, w, h, mw, fn) in REGIONS.items():
        atlas.paste(fn(w, h), (x, y))
        layout["regions"][name] = {"x": x, "y": y, "w": w, "h": h, "metersW": mw}
    out = os.path.join(HERE, "atlas")
    atlas.save(os.path.join(out, "hk_props_atlas.webp"), quality=88, method=6)
    with open(os.path.join(out, "props_layout.json"), "w", encoding="utf-8") as f:
        json.dump(layout, f, ensure_ascii=False, indent=1)
    print("ok", os.path.getsize(os.path.join(out, "hk_props_atlas.webp")) // 1024, "KB")


if __name__ == "__main__":
    main()
