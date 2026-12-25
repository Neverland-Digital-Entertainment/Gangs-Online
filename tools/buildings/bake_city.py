"""
地政總署真實大廈體量 → 寫實大廈（彌敦道地標特製）→ 獨立 GLB（lookdev 用）或者直接寫入遊戲底圖

    python tools/buildings/make_atlas_real.py      # 寫實貼圖上半（如果未有）
    python tools/buildings/make_atlas_city.py      # 寫實貼圖下半：地標、廣告牌、招牌
    python tools/buildings/bake_city.py [data/11-NW-19D_city.json] [--game | --hscale 0.55] [--bake-map]

讀：
  data/11-NW-19D_city.json      範圍、彌敦道位置、地標清單（邊棟用咩外牆、招牌、廣告牌）
  data/11-NW-19D_gov.json       extract_gov.py 抽出嘅體量（HK1980 E/N + 逐級高度）
  data/11-NW-19D_facades.json   每棟真實牆色（揀色最近嘅寫實外牆款）
  atlas/hk_real_city_atlas.webp + atlas/real_city_layout.json
  底圖 GLB                      搵馬路（判斷臨街面、彌敦道）同街段

寫：out/11-NW-19D-city/
  city.glb（--game 係 city_game.glb、--hscale 係 city_h55.glb 之類）
                                               每棟一個 B<政府編號> node，全部共用一個材質、一張貼圖；
                                               座標同底圖一樣（glTF (E, y, -N)），所以可以直接疊喺底圖上面
  footprints.json   每棟地面輪廓（本地 u/v）：build_open.py 用嚟判斷邊啲街段已經有樓（唔使圍欄）
  report.json       每棟風格、外牆、高度、面數、地標名
  plan.png          平面預覽（深色 = 高；紅色 = 地標）

--bake-map：改為寫入底圖 packages/client/public/maps/<chunk>.glb（先清走舊 B node），遊戲會即刻用到。
  冇俾 --hscale 就用設定檔 gameHeight（仿原裝樓高，見 game_height）。底圖有 B node 之後，遊戲嘅
  MapOverrideSystem 會跳過 Firestore 入面同一 chunk 嘅舊試點擺放（<chunk>-pilot），免得重疊。

同 bake_gov.py（港漫版，直接寫底圖）嘅分別：
  - 寫實貼圖；每棟喺款式家族入面揀最接近真實牆色嗰款（色板 = real_city_layout.json 入面有 family 嘅區域）
  - 只砌 roi 入面嘅街段（成個街段一齊砌）
  - 彌敦道臨街面：大型霓虹直招牌、裙樓頂（或者矮樓天台）鐵架廣告牌、裙樓燈箱廣告
  - 地標：指定外牆、裙樓、地舖、大廈名直招牌、橫招牌、廣告牌；東華三院文物館砌綠琉璃瓦四坡頂
"""

import argparse
import hashlib
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_buildings as bb  # noqa: E402
import bake_gov as bg  # noqa: E402
from build_buildings import (  # noqa: E402
    GROUND_FLOOR_H, MAX_TRIS, PARAPET_H, SKIRT, TRIM_W, CANOPY_Y, CANOPY_DEPTH, SIGN, STYLES,
    Atlas, Frame, MeshData, add_box, add_wall, chance, h32, pick, load_roads, read_glb,
)
from bake_gov import (  # noqa: E402
    MIN_EDGE, PARTY_WINDOWS, MIN_BAY, CAP_Y, CAP_MIN, LODS,
    prepare, choose_style, floor_grid, Neighbours, classify, straighten, roof_tris, real_region, polys_of,
)
from glbio import Glb, compact  # noqa: E402
from roof_clutter import build_roofs  # noqa: E402

MAX_TRIS_LANDMARK = 1600     # 地標多咗招牌、廣告牌
NEON = dict(out=2.0, h=8.0, t=0.3, gap=0.3)   # 彌敦道大型霓虹直招牌（貼圖 2m × 8m）
BILLBOARD_MIN_W = 6.0
NEON_REGIONS = [f"NEON_{i}" for i in range(10)]
BILLBOARD_REGIONS = [f"BB_{i}" for i in range(8)]
NATHAN_POD_P = 0.45          # 彌敦道一般裙樓用燈箱廣告外牆嘅機會


# ------------------------------------------------------------------ 範圍：成個街段

def load_blocks(terrain_path, frame):
    """底圖 walk − road → 街段多邊形（本地 u/v；同 build_open.py 一樣）"""
    j, bin_ = read_glb(terrain_path)
    tri = {}
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        Rm = bb.quat_mat(node.get("rotation", [0, 0, 0, 1]))
        S = np.array(node.get("scale", [1, 1, 1]))
        T = np.array(node.get("translation", [0, 0, 0]))
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            mat = j["materials"][prim["material"]]["name"] if "material" in prim else ""
            if mat not in ("road", "walk", "Material.001", "Material.002"):
                continue
            P = bb.accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
            W = (Rm @ (P * S).T).T + T
            u, v = frame.EN_to_uv(W[:, 0], -W[:, 2])
            for t in bb.accessor(j, bin_, prim["indices"]).reshape(-1, 3):
                p = Polygon(np.c_[u[t], v[t]])
                if p.area > 1e-6:
                    tri.setdefault("road" if mat != "walk" else "walk", []).append(p)
    roads = unary_union(tri["road"]).buffer(0.01)
    walk = unary_union(tri["walk"]).buffer(0.01).difference(roads)
    return [b for b in polys_of(walk) if b.area > 50]


def to_uv(frame, g):
    """E/N 多邊形 → 本地 u/v 多邊形"""
    out = []
    for p in polys_of(g):
        ext = [frame.EN_to_uv(x, y) for x, y in p.exterior.coords]
        holes = [[frame.EN_to_uv(x, y) for x, y in r.coords] for r in p.interiors]
        out.append(Polygon(ext, holes))
    return unary_union(out)


def select_roi(buildings, blocks, frame, roi):
    """街段中心喺 roi 入面 → 成個街段嘅大廈都要；唔喺任何街段（例如醫院大地盤）就睇大廈自己中心"""
    u0, u1, v0, v1 = roi

    def inside(pt):
        return u0 <= pt.x <= u1 and v0 <= pt.y <= v1
    chosen = [b for b in blocks if inside(b.centroid)]
    out = []
    for b in buildings:
        c = to_uv(frame, b["tiers"][0][0]).centroid
        blk = next((k for k in blocks if k.contains(c)), None)
        if (blk is not None and any(blk is k for k in chosen)) or (blk is None and inside(c)):
            out.append(b)
    return out


def linear_height(k):
    """樓高壓縮：地舖 4.5m 唔變，以上 × k（lookdev 比較用）"""
    return lambda H: H if H <= GROUND_FLOOR_H else GROUND_FLOOR_H + (H - GROUND_FLOOR_H) * k


def game_height(cfg):
    """
    仿原裝樓高：地舖唔變，以上 rise × (1 − e^(−(H − 4.5) / scale))。
    原裝 TeddyBoy 旺角（由 client 地圖量出嚟）：大廈中位數 5.7 個角色高、最高 7.8 個，畫面三分一係街。
    照比例壓（× 0.55）矮樓啱，但高樓仲有 14–16 個角色高，成條街俾佢哋遮住；飽和曲線先壓到高樓，高低次序唔變
    """
    rise, scale = cfg["rise"], cfg["scale"]
    return lambda H: H if H <= GROUND_FLOOR_H else GROUND_FLOOR_H + rise * (1 - math.exp(-(H - GROUND_FLOOR_H) / scale))


ROOF_BOX_STEP = 1.2          # 天台梯屋／機房：壓矮之後最少仲高過天台幾多米（唔好俾曲線壓到冇）


def reshape(buildings, fn):
    """
    每級高度改做 fn(H)；real = 真實高度，判斷大廈類型、裙樓、招牌用（唔可以用壓矮咗嘅高度判斷，
    唔係成區塔樓都會變咗做唐樓）
    """
    out = []
    for b in buildings:
        tiers = []
        for k, (g, H) in enumerate(b["tiers"]):
            h = fn(H)
            if k and g.area < 0.4 * b["tiers"][k - 1][0].area:
                h = max(h, tiers[-1][1] + min(ROOF_BOX_STEP, H - b["tiers"][k - 1][1]))
            tiers.append((g, max(h, tiers[-1][1]) if tiers else h))
        out.append({**b, "tiers": tiers, "real": [H for _, H in b["tiers"]]})
    return out


def enlarge_floors(layout, cfg):
    """仿原裝：一層高過個角色少少（原裝 1.16 倍），窗跟住放大（貼圖 × texScale，保持窗嘅比例）"""
    for s in STYLES.values():
        s["floor_h"] = cfg["floorH"]
    for g in layout["regions"].values():
        if g.get("kind") == "upper" and g["metersH"] == 3.0:
            g["metersW"] *= cfg["texScale"]
            if g.get("bayM"):
                g["bayM"] *= cfg["texScale"]


# ------------------------------------------------------------------ 彌敦道

class Nathan:
    def __init__(self, cfg, frame, roads):
        self.c0, self.k = cfg["centre"]
        self.half = cfg["halfWidth"]
        self.frame, self.roads = frame, roads

    def faces(self, Aw, Bw, n):
        """呢幅牆（E/N）係咪面向彌敦道"""
        p = (Aw + Bw) / 2 + n * 5.0
        u, v = self.frame.EN_to_uv(p[0], p[1])
        return self.roads.contains(Point(p)) and abs(u - (self.c0 + self.k * v)) < self.half


# ------------------------------------------------------------------ 加件

def neon_sign(mesh, A, d, n, t, y0, region, s=1.0):
    """凸出牆身嘅大型直招牌（兩面都係字）；s = 縮細幾多"""
    c = A + d * t + n * (NEON["gap"] + NEON["out"] * s / 2)
    add_box(mesh, ATLAS[0], c, d, n, (NEON["t"] / 2, NEON["out"] * s / 2), y0, y0 + NEON["h"] * s,
            {"+u": (region, False), "-u": (region, False),
             "+n": ("INK", False), "top": ("INK", False), "bottom": ("INK", False)})


def billboard(mesh, mid, d, n, width, base, region):
    """鐵架廣告牌：正面廣告、背面鐵皮、三支腳；企喺裙樓頂（或者矮樓天台）近街邊"""
    atlas = ATLAS[0]
    hgt = width / 2.0
    c = mid - n * 0.7
    y0 = base + 1.2
    add_box(mesh, atlas, c, d, n, (width / 2, 0.15), y0, y0 + hgt,
            {"+n": (region, False), "-n": ("LM_BB_BACK", False), "+u": ("LM_STEEL", False),
             "-u": ("LM_STEEL", False), "top": ("LM_STEEL", False), "bottom": ("LM_STEEL", False)})
    for s in (-0.42, 0.0, 0.42):
        lc = c + d * (width * s) - n * 0.45
        add_box(mesh, atlas, lc, d, n, (0.12, 0.12), base, y0 + hgt * 0.7,
                {"+n": ("LM_STEEL", False), "-n": ("LM_STEEL", False), "+u": ("LM_STEEL", False),
                 "-u": ("LM_STEEL", False)})


ATLAS = [None]   # build() 開頭設定（neon_sign / billboard 用）


# ------------------------------------------------------------------ 每棟

def build(bld, ctx, lod=0):
    atlas, neigh, roads, nathan = ctx["atlas"], ctx["neigh"], ctx["roads"], ctx["nathan"]
    ATLAS[0] = atlas
    bid = bld["id"]
    lm = ctx["lm_of"].get(bid) or {}
    tiers, real = bld["tiers"], bld["real"]
    fit_signs = ctx["fit_signs"]     # 仿原裝樓高：招牌掛唔落就縮細，唔好成個唔見咗
    with_trims, tol, merge = LODS[lod]
    if tol:
        tiers = [(g.simplify(tol, preserve_topology=True), H) for g, H in tiers]
    style = choose_style([(g, Hr) for (g, _), Hr in zip(tiers, real)])
    st = STYLES[style]
    colours = ctx["colours"].get(bid)
    upper = pick(st["upper"], bid, "upper")
    tower_upper = pick(st["tower"], bid, "tower") if "tower" in st else upper
    if style == "podium_tower":
        upper = real_region(atlas, colours, style, "podium") or upper
        tower_upper = real_region(atlas, colours, style, "body") or tower_upper
    else:
        upper = tower_upper = real_region(atlas, colours, style, "body") or upper
    roof_region = real_region(atlas, colours, style, "roof") or st["roof"]

    H_top = tiers[-1][1]
    # 裙樓：30m 以下、面積有地面一級一半以上嘅最高一級（政府數據常見：簷篷級 5–9m → 裙樓頂 17–18m → 塔樓）
    k_pod = -1
    for kk, (g_, _) in enumerate(tiers[:-1]):
        if real[kk] <= 30.0 and g_.area >= 0.5 * tiers[0][0].area:
            k_pod = kk
    multi = k_pod >= 0
    podium_top = tiers[k_pod][1] if multi else min(H_top - PARAPET_H, GROUND_FLOOR_H + 6.0)
    pod_region = lm.get("podium")
    if lm.get("upper"):
        tower_upper = lm["upper"]
        if not multi:
            upper = lm["upper"]
    if multi and not pod_region:
        pod_region = upper
    ground_lm = lm.get("ground")

    signage_1f = chance(st["signage_1f"], bid, "1f")
    grid = floor_grid(H_top, style, merge=merge)
    c = tiers[0][0].centroid
    origin = (c.x, c.y)
    mesh = MeshData()
    sign_count = 0
    street_walls = []   # (L, 係咪彌敦道, A, B, d, n, k)

    def local(p):
        return np.array([p[0] - origin[0], p[1] - origin[1]])

    for k, (geom, H) in enumerate(tiers):
        y_base = tiers[k - 1][1] if k else -SKIRT
        region_upper = tower_upper if (k > k_pod if multi else k >= 1) else upper
        rings = []
        for p in polys_of(geom):
            p = orient(p, 1.0)
            rings.append(straighten(p.exterior.coords))
            rings += [straighten(r.coords) for r in p.interiors]
        for ri, ring in enumerate(rings):
            for ei in range(len(ring)):
                a, b2 = ring[ei], ring[(ei + 1) % len(ring)]
                Aw, Bw = np.array(a[:2], float), np.array(b2[:2], float)
                L = float(np.linalg.norm(Bw - Aw))
                if L < MIN_EDGE:
                    continue
                d = (Bw - Aw) / L
                n = np.array([d[1], -d[0]])
                kind, nh = classify(Aw, Bw, n, bid, neigh, roads)
                on_nathan = kind == "street" and nathan.faces(Aw, Bw, n)
                start = y_base
                A, B = local(Aw), local(Bw)
                if kind == "party":
                    h0, h1 = max(y_base, CAP_Y), min(nh, H)
                    if h1 - h0 > 0.05:
                        add_wall(mesh, atlas, A, B, n, h0, h1, "BLANK", (h32(bid, k, ri, ei, "p") % 2400) / 100.0)
                    if nh >= H - 0.05:
                        continue
                    start = max(start, nh)
                    if H - start > PARTY_WINDOWS:
                        kind = "lane"
                phase = (h32(bid, k, ri, ei) % 2400) / 100.0
                phase_i = h32(bid, k, ri, ei)
                if kind == "street" and k == 0:
                    street_walls.append((L, on_nathan, A, B, d, n, k))

                # 呢幅牆嘅裙樓款：地標指定；彌敦道一般裙樓有機會用燈箱廣告外牆
                pod_here = pod_region
                if on_nathan and not lm and multi and chance(NATHAN_POD_P, bid, ri, ei, "npod"):
                    pod_here = "LM_NATHAN_POD"

                if kind == "party":
                    bands = [(start, H, "BLANK", 0.0, 1.0, 0)]
                else:
                    if kind == "street":
                        ground = ground_lm or pick(st["ground"], bid, k, ri, ei, "g")
                    else:
                        ground = st["back"] or region_upper
                    bands = [(-SKIRT, 0.0, "INK", 0.0, 1.0, 0)] if k == 0 else []
                    for (g0, g1, idx) in grid:
                        y1 = min(g1, H - PARAPET_H)
                        if y1 <= g0:
                            break
                        if idx == 0:
                            reg = ground
                        elif kind == "lane" and st["back"] and not lm:
                            reg = st["back"]
                        elif pod_here and g0 < podium_top - 0.5 and (k <= k_pod or not multi) and kind != "lane":
                            reg = pod_here
                        elif idx == 1 and signage_1f and kind == "street" and not lm:
                            reg = "SIGN_1F"
                        else:
                            reg = region_upper
                        bands.append((g0, y1, reg, 0.0, (y1 - g0) / (g1 - g0), idx))
                    bands.append((H - PARAPET_H, H, st["parapet"], 0.0, 1.0, 0))

                trim = TRIM_W if (with_trims and L > 2 * TRIM_W + 0.2) else 0.0
                trims = [(0.0, trim)] if (trim and a[2]) else []
                trims += [(L - trim, L)] if (trim and b2[2]) else []
                t_lo = trim if (trim and a[2]) else 0.0
                t_hi = L - trim if (trim and b2[2]) else L
                for (y0, y1, reg, fv0, fv1, fidx) in bands:
                    if y1 <= start + 1e-3:
                        continue
                    if y0 < start:
                        fv0 += (fv1 - fv0) * (start - y0) / (y1 - y0)
                        y0 = start
                    bay = atlas.bay_m(reg)
                    width = t_hi - t_lo
                    per_tile = max(1, round(atlas.meters_w(reg) / bay)) if bay else 1
                    # 裙樓燈箱：每層錯開一格，唔會成棟上落都係同一個招牌
                    shift = fidx if reg.endswith("_POD") else 0
                    if bay and width >= MIN_BAY * bay:
                        bays = max(1, round(width / bay))
                        add_wall(mesh, atlas, A, B, n, y0, y1, reg, ((phase_i + shift) % per_tile) * bay,
                                 fv=(fv0, fv1), t_range=(t_lo, t_hi), stretch=width / (bays * bay), t_origin=t_lo)
                    elif bay:
                        add_wall(mesh, atlas, A, B, n, y0, y1, reg, (phase_i % per_tile + 1) * bay - width / 2,
                                 fv=(fv0, fv1), t_range=(t_lo, t_hi), t_origin=t_lo)
                    else:
                        ph = 0.0 if reg == "INK" else phase
                        add_wall(mesh, atlas, A, B, n, y0, y1, reg, ph, fv=(fv0, fv1), t_range=(t_lo, t_hi))
                for (ta, tb) in trims:
                    add_wall(mesh, atlas, A, B, n, start, H, "INK", 0.0, t_range=(ta, tb))

                # 簷篷 + 招牌：只限地面一級、臨街、睇得到地面
                if k == 0 and kind == "street" and start <= 0.0 and L >= 3.0 and H >= 6.0:
                    cc = (A + B) / 2 + n * (CANOPY_DEPTH / 2)
                    add_box(mesh, atlas, cc, d, n, (L / 2 - 0.3, CANOPY_DEPTH / 2), CANOPY_Y[0], CANOPY_Y[1],
                            {"+n": ("CANOPY", False), "top": ("ROOF_concrete", False),
                             "bottom": ("CANOPY", False), "+u": ("INK", False), "-u": ("INK", False)})
                    if on_nathan and real[0] >= 13.5 and L >= 5.0 and lod <= 3:
                        # 彌敦道：大型霓虹直招牌（地標自己有名牌，少啲）
                        count = min(1 if lm else 2, int(L // 9) or 1)
                        for s in range(count):
                            t = (s + 0.5) * L / count + ((h32(bid, ri, ei, s, "nt") % 200) / 100.0 - 1.0)
                            t = min(max(t, 1.2), L - 1.2)
                            y0 = 4.8 + (h32(bid, ri, ei, s, "ny") % 3) * 1.5
                            sc_ = 1.0
                            if fit_signs:
                                sc_ = min(1.0, (H - PARAPET_H - 4.8) / NEON["h"])
                                y0 = min(y0, H - PARAPET_H - NEON["h"] * sc_)
                            if sc_ < 0.45 or y0 + NEON["h"] * sc_ > H - PARAPET_H + 1e-6:
                                continue
                            neon_sign(mesh, A, d, n, t, y0, NEON_REGIONS[h32(bid, ri, ei, s, "nr") % 10], sc_)
                    elif st["signs"] and len(grid) >= (2 if fit_signs else 3) and L >= 5.0 and not lm:
                        count = min(3, int(L // 6) or 1)
                        for s in range(count):
                            if sign_count >= 6:
                                break
                            t = (s + 0.5) * L / count + ((h32(bid, ri, ei, s, "t") % 200) / 100.0 - 1.0)
                            t = min(max(t, 1.0), L - 1.0)
                            level = h32(bid, ri, ei, s, "y") % 2 if len(grid) >= 4 else 0
                            y0 = 4.6 + level * 2.8
                            y1 = y0 + SIGN["h"]
                            if y1 > H - PARAPET_H:
                                continue
                            sc = A + d * t + n * (SIGN["gap"] + SIGN["out"] / 2)
                            region = f"SIGN_{h32(bid, ri, ei, s, 's') % 16:02d}"
                            add_box(mesh, atlas, sc, d, n, (SIGN["t"] / 2, SIGN["out"] / 2), y0, y1,
                                    {"+u": (region, False), "-u": (region, False),
                                     "+n": ("INK", False), "top": ("INK", False), "bottom": ("INK", False)})
                            sign_count += 1

        if (tiers[k - 1][1] if k else 0.0) <= CAP_Y and H > CAP_Y + CAP_MIN:
            for p in polys_of(geom):
                if p.area > 0.5:
                    roof_tris(mesh, atlas, p, CAP_Y, roof_region, origin)

    clear = []        # 廣告牌腳附近唔好擺天台雜物
    features = add_features(mesh, bld, tiers, lm, street_walls, k_pod, origin, lod, clear)
    # 天台（地台、女兒牆、雜物）唔計入面數上限：減細節只係減外牆
    wall_tris = mesh.tris
    build_roofs(mesh, atlas, tiers, origin, bid, style, roof_region, clear)
    mesh.wall_tris = wall_tris
    return mesh, origin, style, (tower_upper if multi else upper), features


def add_features(mesh, bld, tiers, lm, street_walls, k_pod, origin, lod, clear):
    """大廈名直招牌、橫招牌、廣告牌（揀最長嘅彌敦道臨街面，冇就最長臨街面）"""
    atlas = ATLAS[0]
    bid = bld["id"]
    done = []
    if not street_walls:
        return done
    nathan_walls = [w for w in street_walls if w[1]]
    main = max(nathan_walls or street_walls, key=lambda w: w[0])
    L, on_nathan, A, B, d, n, _ = main
    multi = k_pod >= 0
    H0 = tiers[k_pod][1] if multi else tiers[0][1]
    H_top, real_top = tiers[-1][1], bld["real"][-1]

    if lm.get("band") and L >= 6.0:
        width = min(16.0, L - 1.0)
        c = (A + B) / 2 + n * 0.25
        hh = 1.0 if width >= 12 else 0.8
        add_box(mesh, atlas, c, d, n, (width / 2, 0.12), 4.6, 4.6 + hh,
                {"+n": (lm["band"], False), "top": ("INK", False), "bottom": ("INK", False),
                 "+u": ("INK", False), "-u": ("INK", False)})
        done.append("band")
    if lm.get("nameSign") and real_top >= 15.0:
        t = min(max(L * 0.5 + (2.5 if lm.get("band") else 0.0), 1.2), L - 1.2)
        y0 = 6.0
        if y0 + NEON["h"] <= H_top - PARAPET_H:
            neon_sign(mesh, A, d, n, t, y0, lm["nameSign"])
            done.append("nameSign")

    # 廣告牌：地標指定；彌敦道一般大廈（有裙樓、或者矮過 30m）有機會
    region = lm.get("billboard")
    if not region and on_nathan and not lm and lod <= 3 and chance(0.55, bid, "bb"):
        region = BILLBOARD_REGIONS[h32(bid, "bbr") % len(BILLBOARD_REGIONS)]
    if region and on_nathan:
        base = H0 if multi else (H_top if real_top <= 30.0 else None)
        width = min(12.0, L - 1.0)
        if base is not None and width >= BILLBOARD_MIN_W:
            mid = (A + B) / 2
            # 廣告牌腳要企喺呢一級嘅天台上面（唔可以企喺上一級塔樓入面）
            probe_w = Point(mid[0] + origin[0] - n[0] * 1.2, mid[1] + origin[1] - n[1] * 1.2)
            upper_geom = tiers[k_pod + 1][0] if multi else None
            if upper_geom is None or not upper_geom.buffer(0.3).contains(probe_w):
                billboard(mesh, mid, d, n, width, base, region)
                clear.append(LineString([mid - d * width / 2, mid + d * width / 2]).buffer(2.4))
                done.append("billboard")
    return done


# ------------------------------------------------------------------ 東華三院文物館

def build_twgh(bld, ctx):
    """單層中式大堂：米黃牆紅柱（6m）+ 綠琉璃瓦四坡頂（最高去到政府數據嘅高度）"""
    atlas = ctx["atlas"]
    ATLAS[0] = atlas
    geom, H = bld["tiers"][0]
    geom = geom.simplify(0.4, preserve_topology=True)
    c = geom.centroid
    origin = (c.x, c.y)
    mesh = MeshData()
    EAVE = min(6.0, H - 2.0)
    for p in polys_of(geom):
        p = orient(p, 1.0)
        ring = straighten(p.exterior.coords)
        for i in range(len(ring)):
            Aw = np.array(ring[i][:2]) - origin
            Bw = np.array(ring[(i + 1) % len(ring)][:2]) - origin
            L = float(np.linalg.norm(Bw - Aw))
            if L < MIN_EDGE:
                continue
            d = (Bw - Aw) / L
            n = np.array([d[1], -d[0]])
            add_wall(mesh, atlas, Aw, Bw, n, -SKIRT, 0.0, "INK", 0.0)
            add_wall(mesh, atlas, Aw, Bw, n, 0.0, EAVE, "LM_TWGH_WALL", (h32(bld["id"], i) % 1200) / 100.0)
    # 四坡頂：用最細外框長方形（出簷 0.8m），屋脊沿長邊
    rect = geom.minimum_rotated_rectangle.buffer(0.8, join_style="mitre")
    pts = np.array(rect.exterior.coords[:4]) - origin
    e0, e1 = pts[1] - pts[0], pts[2] - pts[1]
    if np.linalg.norm(e0) < np.linalg.norm(e1):
        pts = np.roll(pts, -1, axis=0)
        e0, e1 = pts[1] - pts[0], pts[2] - pts[1]
    Lr, Wr = float(np.linalg.norm(e0)), float(np.linalg.norm(e1))
    ax, ay = e0 / Lr, e1 / Wr
    ctr = pts[0] + e0 / 2 + e1 / 2
    ridge_half = max(0.0, Lr / 2 - Wr / 2)
    R0, R1 = ctr - ax * ridge_half, ctr + ax * ridge_half
    top = H

    def V(p, y):
        return bb.to3(p[0], p[1], y)

    def roof_face(corners2d, ys):
        """斜屋面：貼圖橫向沿屋簷、縱向沿斜面（拉伸），法線由叉積計"""
        P3 = [np.array(V(p, y)) for p, y in zip(corners2d, ys)]
        nrm = np.cross(P3[1] - P3[0], P3[-1] - P3[0])
        nrm = nrm / max(1e-9, np.linalg.norm(nrm))
        if nrm[1] < 0:
            P3, corners2d, ys = P3[::-1], corners2d[::-1], ys[::-1]
            nrm = -nrm
        uv = atlas.uv_rect("LM_TWGH_ROOF")
        (u0, v0), (u1, _), (_, v1) = uv[0], uv[1], uv[2]
        base = P3[0]
        ex = P3[1] - P3[0]
        ex = ex / max(1e-9, np.linalg.norm(ex))
        uvs = []
        for q in P3:
            s = float(np.dot(q - base, ex))
            f = (q[1] - EAVE) / max(1e-6, top - EAVE)
            uvs.append((u0 + (u1 - u0) * min(1.0, max(0.0, s / 24.0)), v0 + (v1 - v0) * f))
        mesh.tri_fan([tuple(q) for q in P3], tuple(nrm), uvs)

    c0, c1, c2, c3 = pts
    roof_face([c0, c1, R1, R0], [EAVE, EAVE, top, top])
    roof_face([c2, c3, R0, R1], [EAVE, EAVE, top, top])
    roof_face([c1, c2, R1], [EAVE, EAVE, top])
    roof_face([c3, c0, R0], [EAVE, EAVE, top])
    # 簷底（由下望）
    soffit = Polygon([tuple(p + origin) for p in pts])
    for tri in polys_of(bg.constrained_delaunay_triangles(soffit)):
        q = [np.array(xy) - origin for xy in list(orient(tri, -1.0).exterior.coords)[:3]]
        uv = atlas.uv_rect("CANOPY")
        mesh.tri_fan([V(p, EAVE) for p in q], (0.0, -1.0, 0.0), [uv[0], uv[1], uv[2]])
    # 牌匾：長邊正中，簷下
    mid = (c0 + c1) / 2
    d = ax
    n = -ay if np.dot(mid - ctr, -ay) > 0 else ay
    wall_pt = mid - n * 0.8
    add_box(mesh, atlas, wall_pt + n * 0.15, d, n, (min(6.0, Lr / 3), 0.1), EAVE - 1.3, EAVE - 0.4,
            {"+n": ("HS_TWGH", False), "+u": ("INK", False), "-u": ("INK", False), "bottom": ("INK", False)})
    return mesh, origin, "twgh", "LM_TWGH_WALL", ["twgh"]


def build_within_budget(bld, ctx):
    lm = ctx["lm_of"].get(bld["id"]) or {}
    if lm.get("special") == "twgh":
        mesh, origin, style, facade, feats = build_twgh(bld, ctx)
        return mesh, origin, style, facade, 0, feats
    budget = MAX_TRIS_LANDMARK if lm else MAX_TRIS
    for lod in range(len(LODS)):
        mesh, origin, style, facade, feats = build(bld, ctx, lod)
        if mesh.wall_tris <= budget:
            return mesh, origin, style, facade, lod, feats
    raise SystemExit(f"{bld['id']}: 簡化到盡都仲有 {mesh.tris} 三角面")


# ------------------------------------------------------------------ 輸出

def write_glb(path, baked, image_bytes, image_name, base_map=None):
    """baked: [(名, mesh, (E, N))]；base_map 有就寫入底圖（先清走舊 B node），冇就寫獨立 GLB"""
    if base_map:
        j, bin_ = read_glb(base_map)
        g = Glb(*compact(j, bin_, keep_node=lambda nd: not nd.get("name", "").upper().startswith("B")))
    else:
        g = Glb({"asset": {"version": "2.0", "generator": "Gangs-Online tools/buildings/bake_city.py"},
                 "scene": 0, "scenes": [{"nodes": []}]}, bytearray())
    mat = g.material(image_name.split(":")[1], texture=g.texture(image_bytes, image_name, wrap=33071))
    for name, mesh, (E, N) in baked:
        prim = g.primitive(mesh.pos, mesh.nrm, mesh.uv, mesh.idx, mat)
        g.node(name, [prim], translation=(round(E, 3), 0.0, round(-N, 3)))
    g.save(path)


def draw_plan(path, buildings, report, roads_uv, frame, roi):
    u0, u1, v0, v1 = roi
    pad = 25
    ppm = 3
    W, Hh = int((u1 - u0 + 2 * pad) * ppm), int((v1 - v0 + 2 * pad) * ppm)
    img = Image.new("RGB", (W, Hh), (245, 242, 235))
    dr = ImageDraw.Draw(img, "RGBA")

    def P(u, v):
        return ((u - u0 + pad) * ppm, (v1 + pad - v) * ppm)

    def poly(g, **kw):
        for p in polys_of(g):
            dr.polygon([P(*c) for c in p.exterior.coords], **kw)
    poly(roads_uv, fill=(130, 130, 130))
    Hmax = max(b["tiers"][-1][1] for b in buildings)
    lm_ids = {r["id"] for r in report if r.get("landmark")}
    for b in buildings:
        for g, H in b["tiers"]:
            v = int(235 - 190 * min(H / Hmax, 1.0))
            fill = (255, v, v, 255) if b["id"] in lm_ids else (v, v, 255, 255)
            poly(to_uv(frame, g), fill=fill, outline=(20, 30, 90))
    cx, cy = P(0, 0)
    dr.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], outline=(255, 0, 200), width=3)
    img.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="?", default=os.path.join(HERE, "data", "11-NW-19D_city.json"))
    ap.add_argument("--hscale", type=float, default=None,
                    help="樓高照比例壓縮（地舖以上 × hscale），lookdev 比較用；唔俾就獨立 GLB 用真實樓高，"
                         "--bake-map 用設定檔 gameHeight")
    ap.add_argument("--game", action="store_true", help="獨立 GLB 都用設定檔 gameHeight（city_game.glb，lookdev city=game）")
    ap.add_argument("--bake-map", action="store_true", help="寫入底圖 GLB（遊戲即刻用到），唔係獨立 GLB")
    a = ap.parse_args()
    cfg = json.load(open(a.data, encoding="utf-8"))
    game = (a.game or a.bake_map) and a.hscale is None and cfg.get("gameHeight")
    if a.hscale is None:
        a.hscale = 1.0
    ddir = os.path.dirname(os.path.abspath(a.data))
    chunk = cfg["chunkId"]
    frame = Frame(cfg["frame"])
    map_path = os.path.join(bb.REPO, cfg["terrain"])

    layout = json.load(open(os.path.join(HERE, "atlas", cfg["layout"]), encoding="utf-8"))
    if game:
        enlarge_floors(layout, game)
    atlas = Atlas(layout)
    image_bytes = open(os.path.join(HERE, "atlas", cfg["atlas"] + ".webp"), "rb").read()
    image_name = f"shared:{cfg['atlas']}:" + hashlib.sha1(image_bytes).hexdigest()[:10]
    roads = load_roads(map_path, Frame(dict(originE=0, originN=0, angleDeg=0)))   # E/N
    doc = json.load(open(os.path.join(ddir, cfg["massing"]), encoding="utf-8"))
    colours = json.load(open(os.path.join(ddir, cfg["colours"]), encoding="utf-8"))["buildings"]

    allb, notes = prepare(doc, roads)
    blocks = load_blocks(map_path, frame)
    buildings = reshape(select_roi(allb, blocks, frame, cfg["roi"]),
                        game_height(game) if game else linear_height(a.hscale))

    lm_of = {}
    for lm in cfg["landmarks"]:
        hit = [b for b in buildings if set(b["members"]) & set(lm["ids"])]
        if not hit:
            print(f"⚠ 地標 {lm['name']}：範圍入面搵唔到 {lm['ids']}")
        for b in hit:
            lm_of[b["id"]] = lm
    ctx = {"atlas": atlas, "roads": roads, "neigh": Neighbours(buildings), "colours": colours,
           "lm_of": lm_of, "nathan": Nathan(cfg["nathan"], frame, roads), "fit_signs": bool(game)}

    out_dir = os.path.join(HERE, "out", f"{chunk}-city")
    os.makedirs(out_dir, exist_ok=True)
    suffix = "_game" if game else "" if a.hscale == 1.0 else f"_h{round(a.hscale * 100):02d}"
    baked, report, footprints = [], [], []
    lods = [0] * len(LODS)
    for b in buildings:
        mesh, origin, style, facade, lod, feats = build_within_budget(b, ctx)
        lods[lod] += 1
        baked.append((b["id"], mesh, origin))
        lm = lm_of.get(b["id"])
        report.append({"id": b["id"], "members": b["members"], "style": style, "facade": facade,
                       "height": round(b["tiers"][-1][1], 1), "tiers": len(b["tiers"]), "tris": mesh.tris,
                       "lod": lod, "features": feats, **({"landmark": lm["name"]} if lm else {})})
        g0 = to_uv(frame, b["tiers"][0][0])
        footprints += [[[round(x, 2), round(y, 2)] for x, y in p.exterior.coords] for p in polys_of(g0)]

    if a.bake_map:
        write_glb(map_path, baked, image_bytes, image_name, base_map=map_path)
        glb_path = map_path
    else:
        glb_path = os.path.join(out_dir, f"city{suffix}.glb")
        write_glb(glb_path, baked, image_bytes, image_name)
    with open(os.path.join(out_dir, f"report{suffix}.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    if not suffix:
        with open(os.path.join(out_dir, "footprints.json"), "w", encoding="utf-8") as f:
            json.dump({"format": "gangs-online/footprints@1", "chunkId": chunk, "frame": cfg["frame"],
                       "note": "bake_city.py 砌咗嘅大廈地面輪廓（本地 u/v）；build_open.py 用嚟判斷邊啲街段唔使圍",
                       "polygons": footprints}, f, ensure_ascii=False)
        draw_plan(os.path.join(out_dir, "plan.png"), buildings, report, to_uv(frame, roads), frame, cfg["roi"])

    tris = [r["tris"] for r in report]
    print(f"{len(baked)} 棟（{sum(len(r['members']) for r in report)} 筆政府記錄）→ "
          f"{os.path.relpath(glb_path, bb.REPO)}（{os.path.getsize(glb_path) / 1024 / 1024:.1f} MB）")
    print(f"三角面：最多 {max(tris)}、平均 {sum(tris) / len(tris):.0f}、合共 {sum(tris)}；"
          f"要減細節 {sum(lods[1:])} 棟")
    feats = {}
    for r in report:
        for f_ in r["features"]:
            feats[f_] = feats.get(f_, 0) + 1
    print("加件：" + "、".join(f"{k} {v}" for k, v in sorted(feats.items())))
    for r in report:
        if r.get("landmark"):
            print(f"  地標 {r['landmark']}：{r['id']} {r['height']}m {r['tris']} 面 {r['facade']} {r['features']}")


if __name__ == "__main__":
    main()
