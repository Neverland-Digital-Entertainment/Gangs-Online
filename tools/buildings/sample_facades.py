"""
由政府外牆相片「抽資料」，唔貼相：每棟大廈嘅牆色、有幾多玻璃、天台色 → data/<chunk>_facades.json

    python tools/buildings/sample_facades.py <有貼圖 FBX zip 或者解壓資料夾>
    python tools/buildings/make_atlas.py      # 按真實顏色畫色板外牆（貼圖下半）
    python tools/buildings/bake_gov.py        # 每棟揀最接近嘅色款

點解唔直接貼相：政府相片係飛機斜角航拍，解像度低、有遮擋同陰影，冷氣機同招牌變一笪笪，
轉港漫風格都唔好睇。做法參考 Pocket City：相片只用嚟睇「呢棟係咩色、係咪玻璃幕牆」，
外牆照用港漫款式按每幅牆嘅長度同層高畫，窗永遠啱大細。

<有貼圖 FBX> = 地政總署 3D 空間數據「FBX」（有貼圖版，11-NW-19D 約 2.1GB），入面有
BUILDING/<id>/<id>.fbx + <id>_001.jpg…。編號尾係 A0；體量用嘅 FBX0 版尾係 C0，頭 16 個字相同。
可以直接畀 zip（只會解壓用到嘅大廈去暫存資料夾）。原始相片唔入 repo，只入抽出嚟嘅顏色。

每棟：
1. 牆同 bake_gov.py 一樣（walls_of）；唔計貼住隔籬嘅牆，同埋 5m 以下（招牌、簷篷、行人；矮過 10m 嘅樓由 1m 計）
2. 每面牆投影政府相片（每米 4 像素已經夠計顏色）
3. 只計「牆身」像素：唔要太暗（窗、陰影）同太鮮（招牌、廣告）；每面牆取光嗰 60% 像素，
   再揀成棟最光嗰幾面牆（陰影面會偏暗），計 Lab 中位數 = 相片牆色
4. 玻璃比例 = 有光像素入面偏藍綠、有啲飽和度嘅比例（陰影本身偏藍，暗位唔計）；夠多就當玻璃幕牆，
   玻璃色用嗰啲藍綠像素計
5. 天台由上望落，同樣計中位數
6. 港漫化：先減走成區相片嘅整體色偏（航拍有霧、偏灰綠），再將光暗同色彩差異放大到港漫色域
   （每棟同平均比偏暖定偏冷、偏光定偏暗會保留，但唔會灰濛濛）
裙樓＋塔樓（podium_tower）分開計：裙樓一個色、塔樓一個色；其他大廈成棟一個色，唔會一棟變幾款。
"""

import argparse
import glob
import json
import math
import os
import shutil
import sys
import tempfile
import zipfile

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bake_gov as bg  # noqa: E402
import build_buildings as bb  # noqa: E402
import fbxbin  # noqa: E402

Image.MAX_IMAGE_PIXELS = None

PPM, ROOF_PPM = 4.0, 2.0     # 每米幾多像素（計顏色唔使清）
MIN_Y = 5.0                  # 呢個高度以下唔計（地舖招牌、簷篷）
LOW_BUILDING = 10.0          # 矮過 10m 嘅樓（單層舖、報攤）5m 以上冇乜牆，由 1m 開始計
DARK_V, SIGN_S = 70, 110     # HSV（0–255）：V 低過 = 窗／陰影；S 高過 = 招牌
LIT_SHARE = 0.4              # 揀最光嘅牆，起碼佔有相片牆面面積 40%
GLASS_SHARE = 0.45           # 有光像素入面，偏藍綠超過 45% → 玻璃幕牆（陰影本身偏藍，所以暗位唔計）
GLASS_SHARE_LOW = 0.65       # 唐樓、低矮樓宇好少玻璃幕牆，要更多先算
MIN_LIT = 0.2                # 成面牆八成以上喺陰影入面 → 判斷唔到，唔當玻璃
MIN_PIXELS = 40

# 港漫色域（Lab，L 0–100，a/b 約 -128–127）
WALL_L = (60.0, 86.0)        # 最暗嗰棟 → 60，最光 → 86（按排名，唔受相片曝光影響）
ROOF_L = (52.0, 78.0)
ROOF_GAIN, ROOF_C = 1.8, (4.0, 22.0)   # 天台（石屎、防水漆）冇外牆咁鮮
CHROMA_GAIN, CHROMA_MIN, CHROMA_MAX = 2.8, 7.0, 34.0
# 香港外牆常見色（米白、黃、粉紅、淺綠、淺藍、灰）：按色相（Lab ab 角度，度）限最鮮幾多，
# 免得偏藍嘅陰影面放大做粉藍、紫藍
PAINT_CAP = [(0, 30), (45, 34), (100, 30), (150, 22), (200, 18), (250, 12), (300, 10), (340, 26), (360, 30)]
GLASS_L = (42.0, 62.0)
GLASS_GAIN, GLASS_C = 1.6, (12.0, 30.0)


# ------------------------------------------------------------------ 讀有貼圖模型

class Source:
    """有貼圖 FBX：解壓資料夾，或者 zip（逐棟解壓去暫存資料夾）"""

    def __init__(self, path):
        self.path = path
        self.zip = zipfile.ZipFile(path) if zipfile.is_zipfile(path) else None
        self.tmp = tempfile.mkdtemp(prefix="facades_") if self.zip else None
        if self.zip:
            self.dirs = {}
            for n in self.zip.namelist():
                parts = n.split("/")
                if len(parts) >= 3 and parts[0] == "BUILDING" and parts[2]:
                    self.dirs.setdefault(parts[1][:16], []).append(n)

    def building_dir(self, member_id):
        if not self.zip:
            dirs = [d for d in glob.glob(os.path.join(self.path, "BUILDING", member_id[:16] + "*")) if os.path.isdir(d)]
            return dirs[0] if dirs else None
        names = self.dirs.get(member_id[:16])
        if not names:
            return None
        for n in names:
            # 只解壓 BUILDING/<id>/<檔名>，唔接受其他路徑
            parts = n.split("/")
            if len(parts) != 3 or ".." in parts or not parts[2]:
                continue
            dst = os.path.join(self.tmp, parts[1], parts[2])
            if not os.path.exists(dst):
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                with self.zip.open(n) as fi, open(dst, "wb") as fo:
                    shutil.copyfileobj(fi, fo)
        return os.path.join(self.tmp, names[0].split("/")[1])

    def done(self, member_id):
        if self.zip and member_id[:16] in self.dirs:
            shutil.rmtree(os.path.join(self.tmp, self.dirs[member_id[:16]][0].split("/")[1]), ignore_errors=True)

    def close(self):
        if self.tmp:
            shutil.rmtree(self.tmp, ignore_errors=True)


def load_textured(src, member_ids):
    """合併大廈嘅記錄（C0 編號）→ 有貼圖版（同頭 16 個字）嘅三角形、UV、貼圖"""
    Ts, Us, Xs, texs = [], [], [], []
    for mid in member_ids:
        d = src.building_dir(mid)
        if not d:
            continue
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
        src.done(mid)
    if not Ts:
        return None
    return np.concatenate(Ts), np.concatenate(Us), np.concatenate(Xs), texs


# ------------------------------------------------------------------ 投影相片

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
    """牆面相片 (BGR 圖, 有相片嘅 mask)：搵牆面入面 6m 至出面 4m、面向差唔多嘅三角形，同一位置揀最出嗰個"""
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


# ------------------------------------------------------------------ 計顏色

def to_lab(bgr):
    """BGR uint8 (N,3) → Lab（L 0–100，a/b 有正負）"""
    lab = cv2.cvtColor(bgr.reshape(1, -1, 3).astype(np.uint8), cv2.COLOR_BGR2LAB)[0].astype(np.float64)
    return np.stack([lab[:, 0] * 100 / 255, lab[:, 1] - 128, lab[:, 2] - 128], 1)


def lab_to_hex(lab):
    L, a, b = lab
    px = np.uint8([[[np.clip(L * 255 / 100, 0, 255), np.clip(a + 128, 0, 255), np.clip(b + 128, 0, 255)]]])
    B, G, R = cv2.cvtColor(px, cv2.COLOR_LAB2BGR)[0, 0]
    return f"#{R:02x}{G:02x}{B:02x}"


def wall_stats(panels):
    """panels: [(BGR 圖, mask, 面積)] → dict 或者 None（相片唔夠）"""
    per, glass_cols = [], []
    glass_px = lit_px = total_px = 0
    for img, mask, area in panels:
        px = img[mask]
        if len(px) < MIN_PIXELS:
            continue
        hsv = cv2.cvtColor(px.reshape(1, -1, 3), cv2.COLOR_BGR2HSV)[0].astype(np.int32)
        hue, sat, val = hsv[:, 0] * 2, hsv[:, 1], hsv[:, 2]
        lit = val >= DARK_V
        glassy = lit & (hue > 170) & (hue < 240) & (sat > 35)
        glass_px += int(glassy.sum())
        lit_px += int(lit.sum())
        total_px += len(px)
        if glassy.any():
            glass_cols.append(px[glassy])
        body = px[lit & (sat <= SIGN_S)]
        if len(body) < MIN_PIXELS:
            continue
        lab = to_lab(body)
        lit = lab[lab[:, 0] >= np.percentile(lab[:, 0], 40)]   # 光嗰 60%
        per.append((float(np.percentile(lab[:, 0], 75)), area, lit))
    if not total_px:
        return None
    out = {"glass": glass_px / max(lit_px, 1), "lit": lit_px / total_px, "lab": None,
           "glass_lab": np.median(to_lab(np.concatenate(glass_cols)), 0) if glass_px >= MIN_PIXELS else None}
    if per:
        per.sort(key=lambda r: -r[0])
        need = LIT_SHARE * sum(r[1] for r in per)
        chosen, acc = [], 0.0
        for r in per:
            chosen.append(r[2])
            acc += r[1]
            if acc >= need:
                break
        out["lab"] = np.median(np.concatenate(chosen), 0)
    return out


def roof_stats(img, mask):
    px = img[mask]
    if len(px) < MIN_PIXELS:
        return None
    val = cv2.cvtColor(px.reshape(1, -1, 3), cv2.COLOR_BGR2HSV)[0][:, 2]
    px = px[val >= 40] if (val >= 40).sum() >= MIN_PIXELS else px
    return np.median(to_lab(px), 0)


def comic(labs, L_range, gain=CHROMA_GAIN, chroma=(CHROMA_MIN, CHROMA_MAX), remove_cast=True):
    """
    相片 Lab（N,3）→ 港漫 Lab：減走整體色偏，光暗按排名放入 L_range，色彩差異放大。
    玻璃唔減色偏（本身就係藍綠色），只係加鮮。同一份輸入永遠同一結果
    """
    labs = np.asarray(labs, float)
    if len(labs) == 0:
        return labs
    cast = np.median(labs[:, 1:], 0) if remove_cast else np.zeros(2)
    rank = np.argsort(np.argsort(labs[:, 0], kind="stable"), kind="stable") / max(len(labs) - 1, 1)
    L = L_range[0] + (L_range[1] - L_range[0]) * rank
    ab = (labs[:, 1:] - cast) * gain
    c = np.linalg.norm(ab, axis=1, keepdims=True)
    hi = np.full_like(c, chroma[1])
    if remove_cast:  # 外牆油漆；玻璃唔使
        hue = np.degrees(np.arctan2(ab[:, 1], ab[:, 0])) % 360
        cap = np.interp(hue, [h for h, _ in PAINT_CAP], [v for _, v in PAINT_CAP])
        hi = np.minimum(hi, cap[:, None])
    scale = np.clip(c, chroma[0], hi) / np.maximum(c, 1e-6)
    ab = ab * scale
    return np.column_stack([L, ab])


# ------------------------------------------------------------------ 每棟

def groups_of(bld):
    """(組名, 用到嘅級數)：裙樓＋塔樓分開，其他成棟一組"""
    tiers = bld["tiers"]
    if bg.choose_style(tiers) == "podium_tower":
        return [("podium", {0}), ("body", set(range(1, len(tiers))))]
    return [("body", set(range(len(tiers))))]


def sample(bld, ctx, model):
    walls, roofs = bg.walls_of(bld, ctx)
    res = {}
    for name, ks in groups_of(bld):
        panels = []
        for (A, B, n, y0, y1, kind, k) in walls:
            if k not in ks or kind == "party":
                continue
            lo, hi = max(y0, MIN_Y if bld["tiers"][-1][1] >= LOW_BUILDING else 1.0), y1 - bb.PARAPET_H
            if hi - lo < 1.5 or model is None:
                continue
            img, mask = bake_wall(model, A, B, n, bld["ground"], lo, hi, PPM)
            panels.append((img, mask, float(np.linalg.norm(B - A)) * (hi - lo)))
        res[name] = wall_stats(panels) if panels else None
    roof = None
    if model is not None and roofs:
        p, H = max(roofs, key=lambda r: r[0].area)
        roof = roof_stats(*bake_roof(model, p, bld["ground"], ROOF_PPM))
    return res, roof


def is_glass(bld, s):
    if s["glass_lab"] is None or s["lit"] < MIN_LIT:
        return False
    low = bg.choose_style(bld["tiers"]) in ("tong_lau", "low")
    return s["glass"] >= (GLASS_SHARE_LOW if low else GLASS_SHARE)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", help="有貼圖 FBX：zip 或者解壓資料夾（入面有 BUILDING/）")
    ap.add_argument("--data", default=os.path.join(HERE, "data", "11-NW-19D_gov.json"))
    a = ap.parse_args()
    doc = json.load(open(a.data, encoding="utf-8"))
    chunk = doc["chunkId"]
    map_path = os.path.join(bb.REPO, "packages", "client", "public", "maps", f"{chunk}.glb")
    roads = bb.load_roads(map_path, bb.Frame(dict(originE=0, originN=0, angleDeg=0)))
    buildings, _ = bg.prepare(doc, roads)
    ctx = {"roads": roads, "neigh": bg.Neighbours(buildings)}

    src = Source(a.src)
    raw = []
    try:
        for i, b in enumerate(buildings):
            model = load_textured(src, b["members"])
            groups, roof = sample(b, ctx, model)
            raw.append((b, groups, roof))
            if (i + 1) % 25 == 0:
                print(f"  {i + 1}/{len(buildings)}")
    finally:
        src.close()

    # 港漫化要成區一齊計（排名、整體色偏）：牆、玻璃、天台分開
    walls = [(i, g) for i, (_, gs, _) in enumerate(raw) for g, s in gs.items()
             if s and s["lab"] is not None]
    glass_of = {(i, g): is_glass(raw[i][0], raw[i][1][g]) for i, g in walls}
    plain = [w for w in walls if not glass_of[w]]
    glassy = [w for w in walls if glass_of[w]]
    out_lab = dict(zip(plain, comic([raw[i][1][g]["lab"] for i, g in plain], WALL_L)))
    out_lab.update(zip(glassy, comic([raw[i][1][g]["glass_lab"] for i, g in glassy], GLASS_L,
                                     GLASS_GAIN, GLASS_C, remove_cast=False)))
    roofs = [i for i, (_, _, r) in enumerate(raw) if r is not None]
    roof_lab = dict(zip(roofs, comic([raw[i][2] for i in roofs], ROOF_L, ROOF_GAIN, ROOF_C)))

    result = {"format": "gangs-online/facade-colours@1", "chunkId": chunk,
              "source": "地政總署 3D 空間數據（FBX，有貼圖）外牆相片，只抽顏色", "buildings": {}}
    counts = {}
    missing = 0
    for i, (b, groups, roof) in enumerate(raw):
        style = bg.choose_style(b["tiers"])
        entry = {"style": style}
        for g, s in groups.items():
            if not s or s["lab"] is None:
                continue
            fam = bg.family(style, g, glass_of[(i, g)])
            counts[fam] = counts.get(fam, 0) + 1
            photo = s["glass_lab"] if glass_of[(i, g)] else s["lab"]
            entry[g] = {"family": fam, "colour": lab_to_hex(out_lab[(i, g)]), "photo": lab_to_hex(photo),
                        "glass": round(s["glass"], 2), "lit": round(s["lit"], 2)}
        if i in roof_lab:
            entry["roof"] = {"family": "ROOF", "colour": lab_to_hex(roof_lab[i]), "photo": lab_to_hex(roof)}
            counts["ROOF"] = counts.get("ROOF", 0) + 1
        if "body" not in entry:
            missing += 1
        result["buildings"][b["id"]] = entry

    path = os.path.join(HERE, "data", f"{chunk}_facades.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print(f"{len(raw)} 棟 → {os.path.relpath(path, bb.REPO)}；"
          + "、".join(f"{k} {v}" for k, v in sorted(counts.items()))
          + (f"；{missing} 棟冇相片數據（用返隨機款式）" if missing else ""))


if __name__ == "__main__":
    main()
