"""
天台貼圖（畫喺 hk_real_city_atlas 最底嗰條；make_atlas_city.py 會叫呢度）

天台係俯視鏡頭見得最多嘅面，所以：
  RF_SLAB_A/B/C  天台地台，6m 一格、無縫（bake_city.py 將天台切格貼，唔再成幅拉長）
  其餘           冷氣機、風喉、水箱、梯屋、鐵皮屋、晾衫、盆栽（roof_clutter.py 用）
全部程序畫，唔使外來圖。
"""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from make_props_atlas import cc0_tiled, font, lerp, tile_noise, tint, to_img


def _seed(*k):
    return sum(ord(c) * (i + 7) for i, c in enumerate("".join(map(str, k)))) % 100000


def slab(color, seam, stain, name):
    """天台石屎／瀝青：3m 一塊伸縮縫 + 水漬 + 補過嘅位（6m 一格，四邊無縫）"""
    def f(w, h):
        t = np.asarray(tint(cc0_tiled("Concrete036_1K-JPG_Color.jpg", w, h, 1, 1), color, keep=0.55), float)
        lo = tile_noise(w, h, 3.2, _seed(name, "lo"))
        hi = tile_noise(w, h, 1.4, _seed(name, "hi"))
        t *= (0.80 + 0.30 * lo + 0.12 * hi)[..., None]
        wet = np.clip((0.40 - lo) * 3.0, 0, 1)[..., None]                    # 積水留低嘅深色漬
        t = t * (1 - wet * stain) + np.array((48, 50, 44), float) * wet * stain
        for p in (0, w // 2):                                               # 伸縮縫（喺格邊同格中，接得返）
            t[:, p:p + 1] *= seam
            t[p:p + 1, :] *= seam
            t[:, (p + 1) % w:(p + 1) % w + 1] *= 1.06
        return to_img(t)
    return f


def _metal(w, h, color, name, beta=2.2):
    n = tile_noise(w, h, beta, _seed(name))
    return np.array(color, float)[None, None, :] * (0.88 + 0.22 * n)[..., None]


def fan_top(w, h):
    """冷氣主機頂：圓形風扇網"""
    img = to_img(_metal(w, h, (186, 186, 176), "fan"))
    d = ImageDraw.Draw(img)
    d.rectangle((2, 2, w - 3, h - 3), outline=(120, 120, 114), width=3)
    c, r = w / 2, w * 0.40
    d.ellipse((c - r, c - r, c + r, c + r), fill=(44, 46, 48), outline=(110, 110, 106), width=3)
    for k in range(5):                                                      # 扇葉
        a = 72 * k + 10
        d.pieslice((c - r * .88, c - r * .88, c + r * .88, c + r * .88), a, a + 34, fill=(82, 86, 88))
    for q in range(1, 5):
        rr = r * q / 5
        d.ellipse((c - rr, c - rr, c + rr, c + rr), outline=(142, 144, 140), width=1)
    d.line((c - r, c, c + r, c), fill=(142, 144, 140), width=2)
    d.line((c, c - r, c, c + r), fill=(142, 144, 140), width=2)
    d.ellipse((c - 7, c - 7, c + 7, c + 7), fill=(170, 170, 162))
    return img


def grille(w, h):
    """冷氣主機側面：散熱片"""
    img = to_img(_metal(w, h, (196, 194, 182), "grille"))
    d = ImageDraw.Draw(img)
    for k in range(2):
        x0, x1 = 7 + k * (w // 2 - 1), w // 2 - 4 + k * (w // 2 - 1)
        d.rectangle((x0, 14, x1, h - 22), fill=(62, 64, 64))
        for y in range(16, h - 24, 6):
            d.line((x0 + 1, y, x1 - 1, y), fill=(150, 150, 142), width=2)
    d.rectangle((0, h - 10, w, h), fill=(96, 94, 88))
    return img.filter(ImageFilter.GaussianBlur(0.4))


def ac_box(w, h):
    """分體冷氣室外機正面"""
    img = to_img(_metal(w, h, (214, 210, 196), "acbox"))
    d = ImageDraw.Draw(img)
    d.rectangle((3, 6, w - 4, h - 8), outline=(150, 146, 134), width=2)
    c, cy, r = w * 0.40, h * 0.5, w * 0.32
    d.ellipse((c - r, cy - r, c + r, cy + r), fill=(52, 54, 56), outline=(128, 126, 118), width=3)
    for q in range(1, 5):
        rr = r * q / 5
        d.ellipse((c - rr, cy - rr, c + rr, cy + rr), outline=(134, 134, 128), width=1)
    for y in range(24, h - 24, 8):
        d.line((w * 0.80, y, w * 0.93, y), fill=(140, 138, 128), width=2)
    a = np.asarray(img, float)                                              # 銹水
    rust = np.clip((np.linspace(0, 1, h)[:, None] - 0.62) * 2.2, 0, 1) * tile_noise(w, h, 1.6, 71)
    return to_img(a * (1 - rust[..., None] * 0.5) + np.array((132, 92, 58), float) * rust[..., None] * 0.5)


def duct(w, h):
    """鍍鋅風喉：每節有凸緣"""
    a = _metal(w, h, (166, 170, 170), "duct")
    img = to_img(a)
    d = ImageDraw.Draw(img)
    for x in range(0, w, w // 4):
        d.rectangle((x, 0, x + 4, h), fill=(126, 130, 130))
        d.line((x + 5, 0, x + 5, h), fill=(206, 208, 206), width=1)
        d.line((x + 6, 4, x + w // 4, h - 4), fill=(152, 156, 156), width=1)
    return img


def plaster(w, h, door=False):
    """梯屋／水箱牆身：批盪 + 雨水黑漬；door = 有鐵門"""
    t = np.asarray(tint(cc0_tiled("Concrete034_1K-JPG_Color.jpg", w, h, 1, 1), (176, 170, 154), keep=0.6), float)
    streak = tile_noise(w, 8, 1.4, 11)[0:1, :] * np.linspace(1, 0.25, h)[:, None]
    t *= (1.04 - 0.42 * np.clip(streak - 0.35, 0, 1))[..., None]
    img = to_img(t)
    if door:
        d = ImageDraw.Draw(img)
        x0, x1, y0 = int(w * .34), int(w * .66), int(h * .30)
        d.rectangle((x0 - 4, y0 - 4, x1 + 4, h), fill=(96, 94, 88))
        d.rectangle((x0, y0, x1, h), fill=(84, 98, 92))
        d.rectangle((x0 + 5, y0 + 6, x1 - 5, y0 + 34), fill=(66, 78, 74))
        d.rectangle((x0 + 5, y0 + 40, x1 - 5, h - 6), fill=(74, 88, 82))
        d.ellipse((x1 - 9, h * .66, x1 - 4, h * .66 + 5), fill=(190, 186, 170))
        d.rectangle((int(w * .74), int(h * .40), int(w * .88), int(h * .56)), fill=(58, 62, 64))
    return img


def tank(w, h):
    """不銹鋼水箱：四方拼板"""
    img = to_img(_metal(w, h, (182, 190, 194), "tank"))
    d = ImageDraw.Draw(img)
    n = w // 2
    for i in range(2):
        for k in range(2):
            x, y = i * n, k * n
            d.rectangle((x + 1, y + 1, x + n - 2, y + n - 2), outline=(120, 128, 132), width=2)
            d.line((x + 6, y + 6, x + n - 8, y + n - 8), fill=(206, 212, 214), width=3)
            d.line((x + n - 8, y + 6, x + 6, y + n - 8), fill=(150, 158, 162), width=3)
    return img


def zinc(color, name, rust):
    """鐵皮（坑紋）"""
    def f(w, h):
        x = np.arange(w)
        rib = 0.80 + 0.22 * (0.5 + 0.5 * np.sin(x / w * 2 * np.pi * 14))
        a = np.array(color, float)[None, None, :] * rib[None, :, None] * (0.86 + 0.24 * tile_noise(w, h, 2.0, _seed(name)))[..., None]
        r = np.clip((tile_noise(w, h, 2.2, _seed(name, "r")) - (1 - rust)) * 4, 0, 1)[..., None]
        a = a * (1 - r * 0.75) + np.array((122, 74, 46), float) * rib[None, :, None] * r * 0.75
        img = to_img(a)
        d = ImageDraw.Draw(img)
        for y in (h // 2, h - 2):
            d.line((0, y, w, y), fill=tuple(int(c * 0.62) for c in color), width=2)
        return img
    return f


def pipe(w, h):
    y = np.linspace(-1, 1, h)[:, None]
    a = _metal(w, h, (150, 146, 136), "pipe") * (0.62 + 0.45 * np.cos(y * 1.3))[..., None]
    return to_img(a)


def laundry(w, h):
    """晾衫：竹竿 + 衫褲（單面，道具會畫兩面）"""
    img = Image.new("RGB", (w, h), (120, 116, 104))
    d = ImageDraw.Draw(img)
    cols = [(196, 70, 64), (232, 228, 214), (74, 104, 158), (226, 196, 96), (94, 134, 104), (206, 206, 212), (140, 96, 140)]
    x = 0
    k = 0
    while x < w:
        ww = 17 + (k * 7) % 9
        c = cols[(k * 3) % len(cols)]
        hh = int(h * (0.74 + 0.22 * ((k * 5) % 4) / 3))
        d.rectangle((x, 4, x + ww, hh), fill=c)
        d.line((x + ww * 0.5, 10, x + ww * 0.45, hh), fill=tuple(int(v * 0.82) for v in c), width=2)
        d.rectangle((x, hh, x + ww, h), fill=tuple(int(v * 0.72) for v in c))
        x += ww + 1
        k += 1
    d.rectangle((0, 0, w, 5), fill=(150, 130, 84))
    return img.filter(ImageFilter.GaussianBlur(0.5))


def plants(w, h):
    """盆栽：上面係葉、下面係盆"""
    img = Image.new("RGB", (w, h), (62, 92, 48))
    d = ImageDraw.Draw(img)
    r = np.random.default_rng(5)
    for _ in range(260):
        x, y, s = r.uniform(0, w), r.uniform(0, h * .72), r.uniform(3, 8)
        g = r.uniform(0.7, 1.3)
        d.ellipse((x - s, y - s * .7, x + s, y + s * .7), fill=(int(70 * g), int(108 * g), int(50 * g)))
    for i in range(3):
        x0 = int(w * (i + .08) / 3)
        d.rectangle((x0, int(h * .70), x0 + int(w * .28), h), fill=[(158, 92, 62), (196, 190, 176), (96, 112, 128)][i])
        d.line((x0, int(h * .72), x0 + int(w * .28), int(h * .72)), fill=(230, 210, 180), width=2)
    return img


REGIONS = [
    # 名, metersW, kind, 畫法（每個 64×64 版面單位）
    ("RF_SLAB_A", 6.0, "slab", slab((142, 136, 122), 0.74, 0.42, "a")),
    ("RF_SLAB_B", 6.0, "slab", slab((106, 104, 98), 0.78, 0.35, "b")),
    ("RF_SLAB_C", 6.0, "slab", slab((112, 124, 106), 0.76, 0.40, "c")),
    ("RF_FAN", 2.0, "roofprop", fan_top),
    ("RF_GRILLE", 2.0, "roofprop", grille),
    ("RF_ACBOX", 1.4, "roofprop", ac_box),
    ("RF_DUCT", 3.0, "roofprop", duct),
    ("RF_WALL", 3.0, "roofprop", plaster),
    ("RF_DOOR", 3.0, "roofprop", lambda w, h: plaster(w, h, True)),
    ("RF_TANK", 2.4, "roofprop", tank),
    ("RF_ZINC", 3.0, "roofprop", zinc((132, 150, 158), "z", 0.34)),
    ("RF_ZINC_RUST", 3.0, "roofprop", zinc((150, 132, 112), "zr", 0.52)),
    ("RF_PIPE", 1.0, "roofprop", pipe),
    ("RF_LAUNDRY", 3.0, "roofprop", laundry),
    ("RF_PLANT", 2.0, "roofprop", plants),
]


def regions(y):
    """make_atlas_city.regions() 格式；y = 版面起點"""
    def wrap(fn):
        def draw(c):
            c.a = np.asarray(fn(c.w, c.h), np.float32) / 255.0
        return draw
    return [(n, i * 64, y, 64, 64, mw, mw, kind, None, wrap(fn), 64 * 2 / mw) for i, (n, mw, kind, fn) in enumerate(REGIONS)]


if __name__ == "__main__":        # 預覽
    im = Image.new("RGB", (len(REGIONS) * 132, 150), (30, 30, 30))
    for i, (n, _, _, fn) in enumerate(REGIONS):
        im.paste(fn(128, 128), (i * 132, 20))
        ImageDraw.Draw(im).text((i * 132 + 2, 3), n[3:], font=font(12), fill="white")
    im.save("atlas_roof_preview.png")
