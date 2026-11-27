"""
真實外牆相片（地政總署有貼圖 FBX）→ 輕港漫 → 砌入共用貼圖頁，畀 bake_gov.py 用

    python tools/buildings/photo_facades.py <有貼圖 FBX 解壓資料夾> [--near 20 | --ids B…,B…]
    python tools/buildings/bake_gov.py        # 自動用 photos/<chunk>/ 入面嘅相片

<有貼圖 FBX 解壓資料夾> = 地政總署 3D 空間數據「FBX」（有貼圖版，11-NW-19D 約 2.1GB）解壓後，
入面有 BUILDING/<id>/<id>.fbx + <id>_001.jpg…。編號尾係 A0（有貼圖）；體量用嘅 FBX0 版尾係 C0，
頭 16 個字相同，用嚟對返。原始相片唔入 repo，只入處理好嘅貼圖頁。

每棟大廈：
1. 牆、天台同 bake_gov.py 一樣（photo_walls）；每面牆切做街面（12m 以下，每米 12 像素）同高層（每米 5 像素）
2. 烘焙：對住牆面喺政府模型搵面向差唔多、離牆唔遠嘅三角形，投影到牆面逐像素抽相片顏色；
   同一位置有幾個面就揀最出嗰個；冇相片嘅位用附近顏色補
3. 判斷相片清唔清楚（覆蓋率、清晰度、拖影方向、反差），以成棟決定，免得同一棟變幾款：
   成棟有 25%（按面積）清楚 → 有相片數據嘅牆全部用相片轉輕港漫
     （保留招牌字：輕微平滑、色彩鮮啲、少少減色、明顯邊緣加墨線），冇數據嘅位先用港漫款式
   唔夠 → 成棟用返港漫款式（同 bake_gov 一樣嘅外牆貼圖，按樓層砌）
4. 天台由上望落烘焙，同樣處理
5. 每棟嘅所有牆同天台放入同一張 2048×2048 貼圖頁（一棟一個材質，淡出時成棟一齊）

輸出 photos/<chunk>/：page_<n>.webp、index.json（每棟：幾何指紋、貼圖頁、每塊牆／天台位置）
體量或者規則改咗，指紋唔夾，bake_gov.py 會用返港漫款式並提醒重跑。
"""

import argparse
import glob
import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image
from shapely.geometry import Point

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bake_gov as bg  # noqa: E402
import build_buildings as bb  # noqa: E402
import fbxbin  # noqa: E402

Image.MAX_IMAGE_PIXELS = None

LOW_PPM, HIGH_PPM, ROOF_PPM = 12.0, 5.0, 4.0   # 每米幾多像素
SUPER = 2                                       # 先用兩倍解像度烘焙同處理，再縮細（墨線順啲）
PAGE = 2048
PAD = 2
INK = np.array((28, 20, 24), np.float32)        # BGR

# 相片夠唔夠清楚（清晰度以每米 12 像素量度）。實測：街面招牌 6000+、塔樓窗格 400–600、深色玻璃幕牆
# 100–500（直窗框令單一方向梯度高到 7 倍）；真正壞相係貼圖拉長（> 12 倍）同一片灰（反差 < 1）
MIN_COVER, MIN_SHARP, MAX_STREAK, MIN_STD = 0.6, 100.0, 8.0, 8.0
USABLE_COVER, USABLE_STD = 0.3, 4.0   # 起碼有啲相片數據
BUILDING_GOOD = 0.25                  # 一棟有 25% 牆面（按面積）相片清楚 → 成棟用相片，風格統一（深色玻璃幕牆反差低，約 30%）


# ------------------------------------------------------------------ 讀有貼圖模型

def load_textured(src, member_ids):
    """合併大廈嘅記錄（C0 編號）→ 有貼圖版（同頭 16 個字）嘅三角形、UV、貼圖"""
    Ts, Us, Xs, texs = [], [], [], []
    for mid in member_ids:
        dirs = [d for d in glob.glob(os.path.join(src, "BUILDING", mid[:16] + "*")) if os.path.isdir(d)]
        if not dirs:
            continue
        d = dirs[0]
        name = os.path.basename(d)
        T, U, X, files = fbxbin.load_textured(os.path.join(d, name + ".fbx"))
        base = len(texs)
        for f in files:
            p = os.path.join(d, f) if f else ""
            texs.append(np.array(Image.open(p).convert("RGB"))[:, :, ::-1].copy() if os.path.exists(p)
                        else np.full((4, 4, 3), 150, np.uint8))
        Ts.append(T)
        Us.append(U)
        Xs.append(np.where(X >= 0, X + base, base))
    if not Ts:
        return None
    return np.concatenate(Ts), np.concatenate(Us), np.concatenate(Xs), texs


# ------------------------------------------------------------------ 烘焙

def _raster(img, zbuf, P2, depth, UV, tex):
    H, W = zbuf.shape
    x0, y0 = np.floor(P2.min(0)).astype(int)
    x1, y1 = np.ceil(P2.max(0)).astype(int)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W - 1), min(y1, H - 1)
    if x1 < x0 or y1 < y0:
        return
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    (ax, ay), (bx, by), (cx, cy) = P2
    den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(den) < 1e-9:
        return
    w0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
    w1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
    w2 = 1 - w0 - w1
    m = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
    d = w0 * depth[0] + w1 * depth[1] + w2 * depth[2]
    sub = zbuf[y0:y1 + 1, x0:x1 + 1]
    m &= d > sub
    if not m.any():
        return
    u = w0 * UV[0, 0] + w1 * UV[1, 0] + w2 * UV[2, 0]
    v = w0 * UV[0, 1] + w1 * UV[1, 1] + w2 * UV[2, 1]
    th, tw = tex.shape[:2]
    tx = np.clip((u * tw).astype(int), 0, tw - 1)
    ty = np.clip(((1 - v) * th).astype(int), 0, th - 1)
    sub[m] = d[m]
    img[y0:y1 + 1, x0:x1 + 1][m] = tex[ty[m], tx[m]]


def bake_wall(model, A, B, n, ground, y0, y1, ppm, depth_in=6.0, depth_out=4.0):
    """
    牆面相片：(BGR 圖, 有相片嘅 mask)。圖嘅頂 = y1、左 = A
    搵牆面入面 6m（凹入去嘅舖面、騎樓）至出面 4m（露台、招牌）嘅面；同一位置揀最出嗰個
    """
    T, U, X, texs = model
    L = float(np.linalg.norm(B - A))
    d = (B - A) / L
    W, H = max(2, math.ceil(L * ppm)), max(2, math.ceil((y1 - y0) * ppm))
    img = np.zeros((H, W, 3), np.uint8)
    zbuf = np.full((H, W), -1e9)
    nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    nl = np.linalg.norm(nrm, axis=1) + 1e-12
    rel = T[:, :, :2] - A
    s, t, yy = rel @ n, rel @ d, T[:, :, 2] - ground
    ok = ((nrm[:, :2] / nl[:, None]) @ n > 0.35) & (np.abs(nrm[:, 2] / nl) < 0.8) \
        & (s.mean(1) > -depth_in) & (s.mean(1) < depth_out) \
        & (t.max(1) > 0) & (t.min(1) < L) & (yy.max(1) > y0) & (yy.min(1) < y1)
    for i in np.nonzero(ok)[0]:
        _raster(img, zbuf, np.stack([t[i] * ppm, (y1 - yy[i]) * ppm], 1), s[i], U[i], texs[X[i]])
    return img, zbuf > -1e8


def bake_roof(model, poly, ground, ppm):
    """由上望落：每個像素揀最高嘅向上三角形"""
    T, U, X, texs = model
    minE, minN, maxE, maxN = poly.bounds
    W, H = max(2, math.ceil((maxE - minE) * ppm)), max(2, math.ceil((maxN - minN) * ppm))
    img = np.zeros((H, W, 3), np.uint8)
    zbuf = np.full((H, W), -1e9)
    nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    nz = nrm[:, 2] / (np.linalg.norm(nrm, axis=1) + 1e-12)
    ok = (nz > 0.3) & (T[:, :, 0].max(1) > minE) & (T[:, :, 0].min(1) < maxE) \
        & (T[:, :, 1].max(1) > minN) & (T[:, :, 1].min(1) < maxN)
    for i in np.nonzero(ok)[0]:
        P2 = np.stack([(T[i, :, 0] - minE) * ppm, (maxN - T[i, :, 1]) * ppm], 1)
        _raster(img, zbuf, P2, T[i, :, 2] - ground, U[i], texs[X[i]])
    return img, zbuf > -1e8


def fill_holes(img, mask):
    if mask.all() or not mask.any():
        return img
    hole = (~mask).astype(np.uint8) * 255
    k = max(1, int(max(img.shape[:2]) / 256))  # 大圖縮細先補，快好多
    small = cv2.resize(img, (max(1, img.shape[1] // k), max(1, img.shape[0] // k)), interpolation=cv2.INTER_AREA)
    small_hole = cv2.resize(hole, small.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    fix = cv2.resize(cv2.inpaint(small, small_hole, 3, cv2.INPAINT_TELEA), img.shape[1::-1])
    out = img.copy()
    out[~mask] = fix[~mask]
    return out


# ------------------------------------------------------------------ 相片判斷 + 輕港漫

def photo_ok(img, mask, ppm):
    """覆蓋率夠、夠清晰、冇單一方向拖影、有反差。清晰度換算返每米 12 像素"""
    if mask.mean() < MIN_COVER:
        return False
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    g = cv2.resize(g, (max(2, round(g.shape[1] * LOW_PPM / ppm)), max(2, round(g.shape[0] * LOW_PPM / ppm))),
                   interpolation=cv2.INTER_AREA)
    if g.std() < MIN_STD or cv2.Laplacian(g, cv2.CV_32F).var() < MIN_SHARP:
        return False
    ex = (cv2.Sobel(g, cv2.CV_32F, 1, 0) ** 2).mean()
    ey = (cv2.Sobel(g, cv2.CV_32F, 0, 1) ** 2).mean()
    return max(ex, ey) / (min(ex, ey) + 1e-6) < MAX_STREAK


def light_comic(img, sat=1.3, lift=1.2, contrast=1.12, step=24, ink_a=0.85):
    """輕港漫：保留招牌字同細節。平滑 → 色彩鮮啲、暗位提亮 → 每個顏色減少階數 → 明顯邊緣加墨線"""
    sm = cv2.bilateralFilter(img, 7, 25, 5)
    hsv = cv2.cvtColor(sm, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] = np.clip(hsv[..., 1] * sat, 0, 255)
    v = hsv[..., 2] / 255
    hsv[..., 2] = np.clip((v ** (1 / lift) - 0.5) * contrast + 0.5, 0, 1) * 255
    out = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
    out = np.round(out / step) * step
    edges = cv2.Canny(cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY), 70, 160) > 0
    out[edges] = out[edges] * (1 - ink_a) + INK * ink_a
    return np.clip(out, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ 港漫款式（相片唔清楚時用）

class ComicPainter:
    """用 bake_gov 嘅外牆貼圖，按樓層畫一塊牆（同 bake_gov.build 嘅規則一樣）"""

    def __init__(self):
        self.layout = json.load(open(os.path.join(HERE, "atlas", "atlas_layout.json"), encoding="utf-8"))
        self.img = cv2.imread(os.path.join(HERE, "atlas", "hk_comic_atlas.png"))

    def region(self, name, fv0, fv1, w_px, h_px, phase_m, ppm):
        r = self.layout["regions"][name]
        top = r["y"] + round(r["h"] * (1 - fv1))
        bot = max(top + 1, r["y"] + round(r["h"] * (1 - fv0)))
        strip = self.img[top:bot, r["x"]:r["x"] + r["w"]]
        tile_w = max(1, round(r["metersW"] * ppm))
        strip = cv2.resize(strip, (tile_w, max(1, h_px)), interpolation=cv2.INTER_AREA)
        reps = math.ceil((w_px + tile_w) / tile_w) + 1
        row = np.tile(strip, (1, reps, 1))
        off = round((phase_m * ppm) % tile_w)
        return row[:, off:off + w_px]

    def wall(self, bld, wall, y0, y1, ppm):
        A, B, n, start, H, kind, k = wall
        bid, tiers = bld["id"], bld["tiers"]
        style = bg.choose_style(tiers)
        st = bg.STYLES[style]
        upper = bg.pick(st["upper"], bid, "upper")
        region_upper = bg.pick(st["tower"], bid, "tower") if (k >= 1 and style == "podium_tower") else upper
        signage_1f = bg.chance(st["signage_1f"], bid, "1f")
        grid = bg.floor_grid(tiers[-1][1], style)
        L = float(np.linalg.norm(B - A))
        phase = (bg.h32(bid, k, round(A[0], 1), round(A[1], 1)) % 2400) / 100.0
        if kind == "party":
            bands = [(-bg.SKIRT, H, "BLANK", 0.0, 1.0)]
        else:
            ground = bg.pick(st["ground"], bid, k, round(A[0], 1), "g") if kind == "street" else (st["back"] or region_upper)
            bands = [(-bg.SKIRT, 0.0, "INK", 0.0, 1.0)]
            for (g0, g1, idx) in grid:
                gy1 = min(g1, H - bb.PARAPET_H)
                if gy1 <= g0:
                    break
                if idx == 0:
                    reg = ground
                elif kind == "lane" and st["back"]:
                    reg = st["back"]
                elif idx == 1 and signage_1f and kind == "street":
                    reg = "SIGN_1F"
                else:
                    reg = region_upper
                bands.append((g0, gy1, reg, 0.0, (gy1 - g0) / (g1 - g0)))
            bands.append((H - bb.PARAPET_H, H, st["parapet"], 0.0, 1.0))
        W, Hpx = max(2, math.ceil(L * ppm)), max(2, math.ceil((y1 - y0) * ppm))
        img = np.zeros((Hpx, W, 3), np.uint8)
        for (b0, b1, reg, fv0, fv1) in bands:
            c0, c1 = max(b0, y0), min(b1, y1)
            if c1 <= c0:
                continue
            f0 = fv0 + (fv1 - fv0) * (c0 - b0) / (b1 - b0)
            f1 = fv0 + (fv1 - fv0) * (c1 - b0) / (b1 - b0)
            r0, r1 = round((y1 - c1) * ppm), round((y1 - c0) * ppm)
            if r1 > r0:
                img[r0:r1] = self.region(reg, f0, f1, W, r1 - r0, 0.0 if reg == "INK" else phase, ppm)
        return img

    def roof(self, bld, poly, ppm):
        st = bg.STYLES[bg.choose_style(bld["tiers"])]
        minE, minN, maxE, maxN = poly.bounds
        W, H = max(2, math.ceil((maxE - minE) * ppm)), max(2, math.ceil((maxN - minN) * ppm))
        return np.vstack([self.region(st["roof"], 0.0, 1.0, W, max(1, round(3.0 * ppm)), 0.0, ppm)]
                         * (H // max(1, round(3.0 * ppm)) + 1))[:H]


# ------------------------------------------------------------------ 砌貼圖頁

class Pages:
    def __init__(self):
        self.pages = []

    def _try(self, page, sizes):
        x, y, row = page["x"], page["y"], page["row"]
        rects = []
        for w, h in sizes:
            w2, h2 = w + 2 * PAD, h + 2 * PAD
            if w2 > PAGE:
                return None
            if x + w2 > PAGE:
                x, y, row = 0, y + row, 0
            if y + h2 > PAGE:
                return None
            rects.append((x + PAD, y + PAD, w, h))
            x += w2
            row = max(row, h2)
        return rects, (x, y, row)

    def add(self, images):
        """一棟嘅所有圖放入同一頁；放唔落就開新頁（太大就成批縮細）"""
        order = sorted(range(len(images)), key=lambda i: -images[i].shape[0])
        scale = 1.0
        while True:
            sizes = [(max(1, round(images[i].shape[1] * scale)), max(1, round(images[i].shape[0] * scale))) for i in order]
            for page in ([self.pages[-1]] if self.pages else []) + [None]:
                if page is None:
                    page = {"img": np.full((PAGE, PAGE, 3), 128, np.uint8), "x": 0, "y": 0, "row": 0}
                    res = self._try(page, sizes)
                    if res:
                        self.pages.append(page)
                else:
                    res = self._try(page, sizes)
                if res:
                    rects, (page["x"], page["y"], page["row"]) = res
                    out = [None] * len(images)
                    for i, (rx, ry, rw, rh) in zip(order, rects):
                        im = images[i] if (rw, rh) == images[i].shape[1::-1] else \
                            cv2.resize(images[i], (rw, rh), interpolation=cv2.INTER_AREA)
                        page["img"][ry - PAD:ry + rh + PAD, rx - PAD:rx + rw + PAD] = \
                            cv2.copyMakeBorder(im, PAD, PAD, PAD, PAD, cv2.BORDER_REPLICATE)
                        out[i] = [rx, ry, rw, rh]
                    return next(i for i, q in enumerate(self.pages) if q is page), out, scale
            scale *= 0.85


# ------------------------------------------------------------------ 主程式

def _usable(img, mask):
    return mask.mean() >= USABLE_COVER and cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)[mask].std() >= USABLE_STD


def _shrink(img):
    return cv2.resize(img, (max(1, round(img.shape[1] / SUPER)), max(1, round(img.shape[0] / SUPER))),
                      interpolation=cv2.INTER_AREA)


def process(bld, ctx, model, painter):
    walls, roofs = bg.photo_walls(bld, ctx)
    panels = bg.photo_panels(walls)
    baked = []
    good_area = total_area = 0.0
    for wi, y0, y1, band in panels:
        A, B, n = walls[wi][:3]
        ppm = LOW_PPM if band == "low" else HIGH_PPM
        area = float(np.linalg.norm(B - A)) * (y1 - y0)
        total_area += area
        if model is None:
            baked.append((None, None, ppm))
            continue
        img, mask = bake_wall(model, A, B, n, bld["ground"], y0, y1, ppm * SUPER)
        if photo_ok(img, mask, ppm * SUPER):
            good_area += area
        baked.append((img, mask, ppm))
    use_photo = model is not None and total_area > 0 and good_area / total_area >= BUILDING_GOOD

    images, kinds = [], []
    for (wi, y0, y1, band), (img, mask, ppm) in zip(panels, baked):
        if use_photo and _usable(img, mask):
            images.append(_shrink(light_comic(fill_holes(img, mask))))
            kinds.append("photo")
        else:
            images.append(painter.wall(bld, walls[wi], y0, y1, ppm))
            kinds.append("comic")
    roof_imgs = []
    for p, H in roofs:
        if use_photo:
            img, mask = bake_roof(model, p, bld["ground"], ROOF_PPM * SUPER)
            if mask.mean() >= MIN_COVER:
                roof_imgs.append(_shrink(light_comic(fill_holes(img, mask))))
                continue
        roof_imgs.append(painter.roof(bld, p, ROOF_PPM))
    return walls, roofs, images, kinds, roof_imgs, good_area / max(total_area, 1e-9)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", help="有貼圖 FBX 解壓資料夾（入面有 BUILDING/）")
    ap.add_argument("--data", default=os.path.join(HERE, "data", "11-NW-19D_gov.json"))
    ap.add_argument("--near", type=int, default=20, help="出生點最近幾多棟")
    ap.add_argument("--ids", default="", help="指定大廈編號（逗號分隔），代替 --near")
    a = ap.parse_args()
    doc = json.load(open(a.data, encoding="utf-8"))
    chunk = doc["chunkId"]
    map_path = os.path.join(bb.REPO, "packages", "client", "public", "maps", f"{chunk}.glb")
    roads = bb.load_roads(map_path, bb.Frame(dict(originE=0, originN=0, angleDeg=0)))
    buildings, _ = bg.prepare(doc, roads)
    ctx = {"roads": roads, "neigh": bg.Neighbours(buildings)}
    if a.ids:
        want = set(a.ids.split(","))
        chosen = [b for b in buildings if b["id"] in want]
    else:
        sp = Point(bg.SPAWN)
        chosen = sorted(buildings, key=lambda b: b["tiers"][0][0].distance(sp))[:a.near]

    painter = ComicPainter()
    pages = Pages()
    index = {"format": "gangs-online/photo-facades@1", "chunkId": chunk,
             "source": "地政總署 3D 空間數據（FBX，有貼圖）", "pages": [], "pageSize": [], "buildings": {}}
    n_photo = n_comic = 0
    for b in chosen:
        model = load_textured(a.src, b["members"])
        walls, roofs, images, kinds, roof_imgs, good = process(b, ctx, model, painter)
        page, rects, scale = pages.add(images + roof_imgs)
        index["buildings"][b["id"]] = {
            "hash": bg.photo_hash(b, walls, roofs), "page": page,
            "panels": rects[:len(images)], "roofs": rects[len(images):],
            "photo": kinds.count("photo"), "comic": kinds.count("comic"), "goodShare": round(good, 2),
        }
        n_photo += kinds.count("photo")
        n_comic += kinds.count("comic")
        print(f"  {b['id']}  清楚 {good:4.0%}  相片 {kinds.count('photo'):2d} 塊、港漫款式 {kinds.count('comic'):2d} 塊"
              f"{'' if model else '（冇有貼圖數據）'}  → 第 {page} 頁{f'（縮到 {scale:.2f}）' if scale < 1 else ''}")

    out_dir = os.path.join(HERE, "photos", chunk)
    os.makedirs(out_dir, exist_ok=True)
    for old in glob.glob(os.path.join(out_dir, "page_*.webp")):
        os.remove(old)
    total = 0
    for i, page in enumerate(pages.pages):
        used = page["y"] + page["row"]
        h = 1 << max(6, math.ceil(math.log2(max(used, 1))))  # 冇用到嘅下半截切走
        name = f"page_{i}.webp"
        ok, buf = cv2.imencode(".webp", page["img"][:h], [cv2.IMWRITE_WEBP_QUALITY, 82])
        with open(os.path.join(out_dir, name), "wb") as f:
            f.write(buf.tobytes())
        index["pages"].append(name)
        index["pageSize"].append([PAGE, h])
        total += len(buf)
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    print(f"{len(chosen)} 棟：牆面相片 {n_photo} 塊、港漫款式 {n_comic} 塊；{len(pages.pages)} 張貼圖頁合共 "
          f"{total / 1024:.0f} KB → {os.path.relpath(out_dir, bb.REPO)}")


if __name__ == "__main__":
    main()
