"""
街道雜物 → 寫入遊戲底圖（街燈、欄杆、街名牌、交通燈、垃圾桶、電箱、郵筒、報紙檔、紙皮箱、女人街排檔、公園樹木長椅）

    python tools/buildings/bake_props.py [data/11-NW-19D_city.json]            # → out/<chunk>-city/props.glb（lookdev props=1）
    python tools/buildings/bake_props.py [data/11-NW-19D_city.json] --bake-map # 寫入 packages/client/public/maps/<chunk>.glb

要先有：make_props_atlas.py 嘅貼圖、bake_city.py 嘅 footprints.json、packages/shared 已 build（讀 NPC 位、設施、行人路線嚟避開）。
同 bake_city.py / bake_ground.py 次序唔拘，重覆跑冇問題（只換 IP_ / IC_ / IS_ 開頭嘅 node）。

原裝量度（client 地圖，旺角）：每個 800×600 畫面約 24 件街道物件，主要係街燈、欄杆、排檔、路牌、垃圾。
角色 3.4m 高（真人兩倍），所以道具都放大到 1.5 倍左右，同原裝嘅角色比例差唔多。

node（ChunkLoaderSystem 按名處理）：
  IP_<i>_<j>  睇到嘅道具，40m 一格；冇碰撞、點擊會穿過去（街燈欄杆唔會勾住人）
  IC_<i>_<j>  擋人嘅隱形方塊：排檔、報紙檔、電箱、電話亭、巴士站
  IS_<i>_<j>  道具影（半透明貼地）
"""

import argparse
import hashlib
import json
import math
import os
import subprocess
import sys

import numpy as np
import shapely
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import unary_union
from shapely.prepared import prep

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_buildings as bb  # noqa: E402
import build_open as bo  # noqa: E402
from build_open import h01, polys_of  # noqa: E402
from glbio import Glb, compact  # noqa: E402

CELL = 40.0
WALK_Y, ROAD_Y = 0.2, 0.0
STREETS = [("彌敦道", "NS", -12), ("上海街", "NS", -141), ("砵蘭街", "NS", -81), ("西洋菜南街", "NS", 51), ("通菜街", "NS", 108),
           ("登打士街", "EW", -62), ("豉油街", "EW", 73)]            # 次序 = make_props_atlas.STREET_NAMES
SHADOW_DIR = np.array([0.5, 0.5])                                    # 每高 1m，影向東北拉幾多（同遊戲方向光一樣）


# ------------------------------------------------------------------ 遊戲入面唔可以擋住嘅位

def game_points():
    """由 packages/shared/dist 攞：任務 NPC、設施、速遞、地盤中心 → [(u, v, 半徑)]；行人路線 → [LineString]"""
    dist = os.path.join(bb.REPO, "packages", "shared", "dist", "index.js")
    if not os.path.exists(dist):
        raise SystemExit("搵唔到 packages/shared/dist：先喺 packages/shared 跑 npx tsc")
    js = ("import(process.argv[1]).then(S=>process.stdout.write(JSON.stringify({"
          "spots:Object.values(S.QUEST_SPOTS).map(s=>[s.u,s.v]),fac:S.FACILITIES.map(f=>[f.u,f.v]),"
          "courier:S.COURIER_DESTINATIONS.map(f=>[f.u,f.v]),dz:S.DANGER_ZONE_CANDIDATES.map(f=>[f.u,f.v]),"
          "bf:S.WAR_BATTLEFIELDS.map(f=>[f.u,f.v]),terr:S.DEFAULT_TERRITORY_BOXES.map(f=>[f.u,f.v]),lanes:S.AMBIENT_LANES})))")
    d = json.loads(subprocess.run(["node", "-e", js, "file:///" + dist.replace("\\", "/")], capture_output=True, check=True).stdout)
    pts = ([(u, v, 1.7) for u, v in d["spots"]] + [(u, v, 3.0) for u, v in d["fac"] + d["courier"]] +
           [(u, v, 2.5) for u, v in d["dz"] + d["bf"] + d["terr"]] + [(0.0, 0.0, 3.0)])
    return pts, [LineString(x) for x in d["lanes"]]


# ------------------------------------------------------------------ 擺位

class World:
    def __init__(self, roads, blocks, built, pts, lanes):
        self.roads, self.blocks, self.built = roads, blocks, built
        self.pts = pts
        self.near_built = prep(built.buffer(0.35))
        self.lanes = unary_union(lanes)
        self.game = unary_union([Point(u, v).buffer(r) for u, v, r in pts])
        self.taken = []
        self.geos, self.cols, self.shadows, self.count = {}, {}, {}, {}

    def cell(self, u, v):
        return math.floor(u / CELL), math.floor(v / CELL)

    def geo(self, u, v):
        k = self.cell(u, v)
        if k not in self.geos:
            self.geos[k] = bo.Geo(ATLAS[0], ((k[0] + 0.5) * CELL, (k[1] + 0.5) * CELL))
        return self.geos[k]

    def free(self, foot, lane_gap=0.75, wall=True, pad=0.25):
        """foot（多邊形）擺唔擺得：唔入大廈、唔貼其他道具、唔擋 NPC 位同行人路線"""
        if wall and self.near_built.intersects(foot):
            return False
        if self.game.intersects(foot) or self.lanes.distance(foot) < lane_gap:
            return False
        return not any(t.distance(foot) < pad for t in self.taken)

    def place(self, name, foot, height=0.0, solid=None, base=WALK_Y, lift=0.0):
        """登記一件：佔位、碰撞方塊、影"""
        self.taken.append(foot)
        self.count[name] = self.count.get(name, 0) + 1
        c = foot.centroid
        k = self.cell(c.x, c.y)
        if solid:
            self.cols.setdefault(k, []).append((foot, base - 0.3, base + solid))
        if height:
            s = SHADOW_DIR
            a = shapely.affinity.translate(foot, *(s * lift))
            b = shapely.affinity.translate(foot, *(s * height))
            self.shadows.setdefault(k, []).append(unary_union([a, b]).convex_hull)


ATLAS = [None]


def rect(c, d, w, dep):
    """中心 c、沿 d 闊 w、垂直深 dep"""
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    c = np.array(c, float)
    return Polygon([c + d * sx * w / 2 + n * sy * dep / 2 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


SIDES = ("+n", "-n", "+u", "-u")


def bx(g, c, d, w, dep, y0, y1, side, top=None, front=None, back=None, bottom=False):
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    f = {"+n": (front or side, False), "-n": (back or front or side, False), "+u": (side, False), "-u": (side, False), "top": (top or side, False)}
    if bottom:
        f["bottom"] = (top or side, False)
    g.box(tuple(c), d, n, (w / 2, dep / 2), y0, y1, f)


# ------------------------------------------------------------------ 道具（d = 沿路邊方向；n = d 向右轉 90°，向馬路）

def street_lamp(W, c, d, y=WALK_Y):
    n = np.array([d[1], -d[0]])
    f = rect(c, d, 0.5, 0.5)
    g = W.geo(*c)
    bx(g, c, d, 0.5, 0.5, y, y + 0.9, "METAL_LAMP")
    bx(g, c, d, 0.24, 0.24, y + 0.9, y + 10.0, "METAL_LAMP")
    a, b = np.array(c), np.array(c) + n * 2.6                       # 燈臂伸出馬路，微微向上
    for y0, y1, t0, t1 in ((9.8, 10.2, 0.0, 0.5), (10.1, 10.4, 0.45, 1.0)):
        m = a + (b - a) * (t0 + t1) / 2
        bx(g, m, n, 2.6 * (t1 - t0), 0.14, y + y0, y + y1, "METAL_LAMP")
    bx(g, b + n * 0.35, n, 1.3, 0.5, y + 10.15, y + 10.45, "METAL_LAMP", bottom=True)
    W.place("街燈", f, 0)
    k = W.cell(*c)
    s = SHADOW_DIR
    p = np.array(c, float)
    top = p + s * 10.2
    W.shadows.setdefault(k, []).append(LineString([p, top]).buffer(0.11, cap_style="flat"))
    W.shadows[k].append(LineString([top, top + n * 3.2]).buffer(0.13, cap_style="flat"))


def railing(W, a, b, y=WALK_Y):
    """路邊欄杆（藍灰色）；冇碰撞"""
    a, b = np.array(a), np.array(b)
    L = float(np.linalg.norm(b - a))
    d = (b - a) / L
    m = (a + b) / 2
    g = W.geo(*m)
    H = 1.55
    for y0, y1 in ((H - 0.09, H), (0.22, 0.30)):
        bx(g, m, d, L, 0.08, y + y0, y + y1, "METAL_BLUE")
    np_ = max(1, round(L / 2.0))
    for i in range(np_ + 1):
        bx(g, a + d * L * i / np_, d, 0.12, 0.12, y, y + H + 0.06, "METAL_BLUE")
    t = 0.2
    while t < L - 0.1:
        g.vquad(tuple(a + d * (t - 0.02)), tuple(a + d * (t + 0.02)), y + 0.3, y + H - 0.09, "METAL_BLUE")
        t += 0.25
    W.place("欄杆", rect(m, d, L, 0.2), 0)
    s = SHADOW_DIR
    k = W.cell(*m)
    for hh in (0.26, H):
        W.shadows.setdefault(k, []).append(LineString([a + s * hh, b + s * hh]).buffer(0.05, cap_style="flat"))
    for i in range(np_ + 1):
        p = a + d * L * i / np_
        W.shadows[k].append(LineString([p, p + s * H]).buffer(0.05, cap_style="flat"))


def street_sign(W, c, d, idx, y=WALK_Y):
    g = W.geo(*c)
    d = np.array(d, float)
    for s in (-1, 1):
        bx(g, np.array(c) + d * s * 1.25, d, 0.10, 0.10, y, y + 3.0, "METAL_LAMP")
    r = f"SIGN_ST_{idx}"
    n = np.array([d[1], -d[0]])
    g.box(tuple(c), d, n, (1.4, 0.05), y + 2.2, y + 2.95, {"+n": (r, False), "-n": (r, False), "+u": ("INK", False), "-u": ("INK", False), "top": ("INK", False)})
    W.place("街名牌", rect(c, d, 2.8, 0.3), 3.0, lift=2.2)


def traffic_light(W, c, d, y=WALK_Y):
    g = W.geo(*c)
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    bx(g, c, d, 0.26, 0.26, y, y + 4.4, "METAL_GREY")
    for s in (1, -1):
        bx(g, np.array(c) + n * s * 0.28, d, 0.5, 0.3, y + 3.1, y + 4.4, "INK", front="TRAFFIC")
    bx(g, np.array(c) + d * 0.28, d, 0.3, 0.44, y + 1.9, y + 2.7, "INK")
    W.place("交通燈", rect(c, d, 0.8, 0.8), 4.4)


def bin_(W, c, d, k, y=WALK_Y):
    r, w, h = (("BIN_ORANGE", 0.9, 1.45) if h01(k, "b") < 0.6 else ("BIN_DARK", 0.85, 1.35))
    g = W.geo(*c)
    bx(g, c, d, w, w * 0.8, y, y + h, r, "METAL_GREY" if r == "BIN_ORANGE" else "INK")
    W.place("垃圾桶", rect(c, d, w, w * 0.8), h)


def hydrant(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    bx(g, c, d, 0.5, 0.5, y, y + 1.15, "HYDRANT", "METAL_RED")
    W.place("消防栓", rect(c, d, 0.5, 0.5), 1.1)


def post_box(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    bx(g, c, d, 1.0, 0.9, y, y + 2.1, "POST_BOX", "METAL_GREEN")
    W.place("郵筒", rect(c, d, 1.0, 0.9), 2.1, solid=2.0)


def elec_box(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    w = 1.7
    bx(g, c, d, w, 0.9, y, y + 2.2, "ELEC_BOX", "CONCRETE")
    W.place("電箱", rect(c, d, w, 0.9), 2.2, solid=2.0)


def phone(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    bx(g, c, d, 1.6, 1.6, y, y + 3.6, "PHONE", "METAL_GREY")
    W.place("電話亭", rect(c, d, 1.6, 1.6), 3.6, solid=3.0)


def no_stop(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    bx(g, c, d, 0.1, 0.1, y, y + 3.6, "METAL_GREY")
    g.box(tuple(c), np.array(d, float), np.array([d[1], -d[0]]), (0.5, 0.05), y + 2.7, y + 3.7,
          {"+n": ("NO_STOP", False), "-n": ("NO_STOP", False), "+u": ("METAL_GREY", False), "-u": ("METAL_GREY", False)})
    W.place("路牌", rect(c, d, 1.0, 0.2), 3.6, lift=2.7)


def cartons(W, c, d, k, y=WALK_Y):
    """紙皮箱一疊 + 垃圾袋"""
    g = W.geo(*c)
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    m = 2 + int(h01(k, "n") * 3)
    for i in range(m):
        s = 0.75 + 0.35 * h01(k, "s", i)
        p = np.array(c) + d * (i - (m - 1) / 2) * 0.95 + n * (h01(k, "o", i) - 0.5) * 0.2
        bx(g, p, d, s, s * 0.85, y, y + s * 0.9, "CARTON")
        if h01(k, "up", i) < 0.45:
            s2 = s * 0.8
            bx(g, p + d * 0.06, d, s2, s2 * 0.8, y + s * 0.9, y + s * 0.9 + s2 * 0.75, "CARTON")
    W.place("紙皮箱", rect(c, d, m * 0.95, 1.0), 1.0)


def planter(W, c, d, k, y=WALK_Y):
    g = W.geo(*c)
    bx(g, c, d, 1.9, 0.9, y, y + 0.7, "CONCRETE", "SOIL")
    for i in (-0.55, 0.0, 0.55):
        p = np.array(c) + np.array(d) * i
        bo.blob(g, tuple(p), y + 1.0, 0.5, 0.5, "SHRUB", sub=0)
    W.place("花槽", rect(c, d, 1.9, 0.9), 1.2)


def news_stand(W, c, d, k, y=WALK_Y):
    """報紙檔：木櫃、雜誌架、綠帆布頂"""
    g = W.geo(*c)
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    bx(g, c, d, 4.2, 1.5, y, y + 1.3, "STALL_BODY", "NEWS", front="NEWS")
    bx(g, np.array(c) - n * 0.55, d, 4.2, 0.35, y + 1.3, y + 2.9, "STALL_BODY", front="NEWS")
    roof(g, np.array(c) + n * 0.15, d, 4.8, 2.6, y + 3.0, y + 3.35, "CANVAS_GREEN")
    for s in (-1, 1):
        bx(g, np.array(c) + d * s * 2.2 + n * 1.2, d, 0.08, 0.08, y, y + 3.05, "METAL_GREY")
    W.place("報紙檔", rect(c, d, 4.6, 2.4), 3.0, solid=2.5)


def roof(g, c, d, w, dep, y0, y1, region):
    """兩斜帳篷頂：脊沿 d，兩邊向下；連垂邊"""
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    c = np.array(c, float)
    for s in (1, -1):
        A, B = c - d * w / 2 * s + n * s * dep / 2, c + d * w / 2 * s + n * s * dep / 2     # 簷（由外面睇，左 → 右）
        C, D = c + d * w / 2 * s, c - d * w / 2 * s                                          # 脊
        nn = np.array([n[0] * s * (y1 - y0), dep / 2, -n[1] * s * (y1 - y0)])
        g.m.quad([g.P(*A, y0), g.P(*B, y0), g.P(*C, y1), g.P(*D, y1)], tuple(nn / np.linalg.norm(nn)), g.atlas.uv_rect(region))
        g.vquad(tuple(A), tuple(B), y0 - 0.38, y0, region, (0.0, 1.0), (0.0, 0.2))
    for s in (1, -1):                                                                        # 山牆三角
        e = c + d * s * w / 2
        a, b = e - n * s * dep / 2, e + n * s * dep / 2
        g.tri([g.P(*b, y0), g.P(*a, y0), g.P(*e, y1)], [(d[0] * s, 0.0, -d[1] * s)] * 3,
              [g.uvp(region, 0.0, 0.0), g.uvp(region, 0.5, 0.0), g.uvp(region, 0.25, 0.3)])


CANVASES = [("CANVAS_RWB", .26), ("CANVAS_YELLOW", .2), ("CANVAS_CYAN", .18), ("CANVAS_GREEN", .14), ("CANVAS_STRIPE", .12), ("CANVAS_BLUE", .10)]


def stall(W, c, s, L, k, y=ROAD_Y):
    """女人街排檔：一檔一個帳篷，前面掛衫、枱面擺貨。c = 檔中心，s = 向東(+1)／西(−1)"""
    d = np.array([0.0, float(s)])            # n = d 向右轉 = (s, 0) → 向住行人通道
    n = np.array([float(s), 0.0])
    c = np.array(c, float)
    g = W.geo(*c)
    canvas = bo.weighted(CANVASES, h01(k, "c"))[0]
    goods, _, hang = bo.weighted(bo.GOODS, h01(k, "g"))
    if hang and h01(k, "cl") < 0.6:
        goods = "CLOTHES"
    top = goods if goods != "CLOTHES" else "GOODS_CLOTH"
    bx(g, c - n * 0.1, d, L - 0.2, 1.7, y, y + 1.35, "STALL_BODY", top, front="GOODS_CLOTH" if h01(k, "f") < .35 else "STALL_BODY")
    if hang:
        A, B = c + n * 1.0 - d * (L / 2 - 0.15), c + n * 1.0 + d * (L / 2 - 0.15)
        g.vquad(tuple(A), tuple(B), y + 1.45, y + 3.15, goods)
        for e in (-1, 1):                    # 兩側都掛
            p = c + d * e * (L / 2 - 0.12)
            a, b = (p - n * 0.8 * e, p + n * 0.9 * e)
            g.vquad(tuple(a), tuple(b), y + 1.45, y + 3.0, goods, (0.0, 0.5))
    h = 3.55 + 0.35 * h01(k, "h")
    roof(g, c + n * 0.15, d, L + 0.1, 2.9, y + h, y + h + 0.75, canvas)
    for e in (-1, 1):
        bx(g, c + n * 1.45 + d * e * (L / 2 - 0.1), d, 0.09, 0.09, y, y + h, "METAL_GREY")
    W.place("排檔", box(min(c[0] - .95, c[0] + .95), c[1] - L / 2, max(c[0] - .95, c[0] + .95), c[1] + L / 2), h + .3, solid=2.6, base=ROAD_Y)


def market(W, mk):
    """真實位置（通菜街行車線中間），四檔一組、組同組之間留通道行得過去"""
    runs = bo.market_slots(mk, W.roads)
    L = 3.5
    for ri, run in enumerate(runs):
        v0, v1 = run[0][0], run[-1][1]
        cu = float(np.median([r[2] for r in run]))
        v, i = v0 + 1.0, 0
        while v + L <= v1 - 0.5:
            if i % 4 == 0 and i:
                v += 3.6
                if v + L > v1 - 0.5:
                    break
            for s in (-1, 1):
                c = (cu + s * 1.05, v + L / 2)
                foot = box(c[0] - 1.6, v, c[0] + 1.6, v + L)
                if not W.game.intersects(foot) and W.lanes.distance(foot) > 0.9 and h01("mk", ri, i, s) > 0.06:
                    stall(W, c, s, L - 0.12, f"mk{ri}:{i}:{s}")
            v += L
            i += 1


def bus_shelter(W, c, d, y=WALK_Y):
    g = W.geo(*c)
    d = np.array(d, float)
    n = np.array([d[1], -d[0]])
    c = np.array(c, float)
    bx(g, c, d, 6.4, 2.1, y + 3.7, y + 3.95, "METAL_GREY", "METAL_GREEN", bottom=True)
    for s in (-1, 1):
        for t in (-1, 1):
            bx(g, c + d * s * 3.0 + n * t * 0.9, d, 0.14, 0.14, y, y + 3.7, "METAL_GREY")
    bx(g, c - n * 0.95, d, 5.6, 0.08, y + 0.9, y + 3.1, "METAL_BLUE", front="NEWS")
    bx(g, c - n * 0.45, d, 4.6, 0.5, y + 0.7, y + 0.82, "WOOD")
    p = c + d * 4.0 + n * 0.5
    bx(g, p, d, 0.12, 0.12, y, y + 3.5, "METAL_GREY")
    g.box(tuple(p), n, np.array([n[1], -n[0]]), (0.65, 0.05), y + 2.2, y + 3.5, {k: ("BUS_STOP", False) for k in ("+n", "-n")} | {"+u": ("INK", False), "-u": ("INK", False)})
    W.place("巴士站", rect(c, d, 6.4, 2.1), 3.9, solid=None, lift=3.7)
    W.place("巴士站牌", rect(p, d, 1.0, 1.0), 3.5)


# ------------------------------------------------------------------ 沿路邊

def kerb_runs(block, roads):
    """街段四邊：[(起點, 終點, 沿邊方向 d, 向馬路法線 n)]，只要貼住馬路嘅直邊"""
    p = shapely.geometry.polygon.orient(block.simplify(1.2), 1.0)
    cs = np.array(p.exterior.coords)
    segs = []
    for a, b in zip(cs[:-1], cs[1:]):
        L = np.linalg.norm(b - a)
        if L < 6:
            continue
        d = (b - a) / L
        n = np.array([d[1], -d[0]])          # 逆時針 → 右手邊 = 外面 = 馬路
        hits = sum(roads.contains(Point(*(a + d * L * t + n * 1.2))) for t in (0.15, 0.35, 0.5, 0.65, 0.85))
        if hits >= 3:
            segs.append((a, b, d, n, L))
    return segs


def dress_block(W, bi, block):
    for si, (a, b, d, n, L) in enumerate(kerb_runs(block, W.roads)):
        key = f"{bi}:{si}"
        at = lambda t, inset: a + d * t - n * inset

        def ok(foot, **kw):
            return block.contains(foot.centroid) and W.free(foot, **kw)

        # 街角：街名牌、交通燈、欄杆
        for e, t0, sgn in (("a", 0.0, 1), ("b", L, -1)):
            if L < 12:
                break
            mid = a + d * t0
            st = [(i, k) for i, (nm, kind, c) in enumerate(STREETS) for k in [kind]
                  if (abs(d[1]) > .7 if kind == "NS" else abs(d[0]) > .7) and abs((mid[0] if kind == "NS" else mid[1]) - c) < (17 if nm == "彌敦道" else 9)]
            if st and h01(key, e, "sg") < 0.8:
                c = at(t0 + sgn * 3.4, 1.0)
                f = rect(c, d, 2.8, 0.3)
                if ok(f):
                    street_sign(W, c, d, st[0][0])
            on_nathan = abs(mid[0] + 12) < 17
            c = at(t0 + sgn * 1.4, 0.7)
            if (on_nathan or h01(key, e, "tl") < 0.25) and ok(rect(c, d, 0.8, 0.8)):
                traffic_light(W, c, d)
            if L > 26 and h01(key, e, "rl") < 0.78:
                g0, g1 = t0 + sgn * 6.0, t0 + sgn * (6.0 + 2.0 * (3 + h01(key, e, "ln") // 0.34))
                p, q = at(min(g0, g1), 0.35), at(max(g0, g1), 0.35)
                if ok(rect((p + q) / 2, d, abs(g1 - g0), 0.2), lane_gap=0.55):
                    railing(W, p, q)
        # 街燈：約 19m 一支
        cnt = max(1, round(L / 19.0)) if L > 14 else 0
        for i in range(cnt):
            t = (i + 0.5) * L / cnt + (h01(key, i, "lj") - 0.5) * 3
            c = at(t, 0.95)
            if ok(rect(c, d, 0.5, 0.5), lane_gap=0.6):
                street_lamp(W, c, d)
        # 長欄杆（中段）
        if L > 60:
            for i in range(int(L // 22)):
                t = 20 + i * 22 + h01(key, i, "mr") * 6
                if t + 8 < L - 16 and h01(key, i, "mrp") < 0.7:
                    p, q = at(t, 0.35), at(t + 8, 0.35)
                    if ok(rect((p + q) / 2, d, 8, 0.2), lane_gap=0.55):
                        railing(W, p, q)
        # 其他路邊嘢：約 5m 一件
        kit = [(bin_, .24, 1.0), (hydrant, .10, .6), (no_stop, .17, 1.0), (elec_box, .13, 1.7), (post_box, .06, 1.0), (phone, .07, 1.6), (planter, .15, 1.9), (cartons, .08, 2.6)]
        for i in range(int(L // 5.0)):
            k = f"{key}:k{i}"
            t = 4 + i * 5.0 + h01(k, "t") * 2.5
            if t > L - 5:
                break
            fn, _, w = bo.weighted(kit, h01(k, "w"))
            for inset in (0.95, 1.25):
                c = at(t, inset)
                if ok(rect(c, d, w + 0.1, 1.0 if fn is not phone else 1.7)):
                    fn(W, c, d, k)
                    break
    # 舖頭門口：紙皮箱、花槽，貼住大廈外牆
    facade = W.built.intersection(block.buffer(1)).boundary
    for li, ln in enumerate(bo.lines_of(shapely.line_merge(facade)) if not facade.is_empty else []):
        for i in range(int(ln.length // 9)):
            k = f"{bi}:f{li}:{i}"
            if h01(k, "p") > 0.42:
                continue
            s = (i + h01(k, "s")) * 9
            p0, p1 = ln.interpolate(s), ln.interpolate(min(ln.length, s + 0.6))
            e = np.array([p1.x - p0.x, p1.y - p0.y])
            if np.linalg.norm(e) < 0.3:
                continue
            e /= np.linalg.norm(e)
            for sg in (1, -1):
                o = np.array([e[1], -e[0]]) * sg
                c = np.array([p0.x, p0.y]) + o * 1.05
                q = Point(*(c + o * 1.2))
                if W.built.contains(Point(*c)) or not block.contains(q) or W.built.distance(q) < 1.0 or W.roads.distance(q) > 9:
                    continue
                f = rect(c, e, 2.6, 1.1)
                if W.free(f, lane_gap=0.9) or (W.free(rect(c, e, 1.9, .9), lane_gap=0.9)):
                    (cartons if h01(k, "w") < 0.72 else planter)(W, c, e, k)
                break


def news_and_bus(W):
    """報紙檔、巴士站：試彌敦道同橫街口幾個位，擺得落先擺"""
    want = [(news_stand, 4.6, 2.4, 6)] * 1 + [(bus_shelter, 6.6, 2.3, 3)]
    for fn, w, dep, n_want in want:
        cand = []
        for bi, b in enumerate(W.blocks):
            for si, (a, e, d, n, L) in enumerate(kerb_runs(b, W.roads)):
                if L < 30 or (fn is bus_shelter and abs((a[0] + e[0]) / 2 + 12) > 17):
                    continue
                for i in range(int(L // 12)):
                    cand.append((h01(fn.__name__, bi, si, i), a + d * (8 + i * 12) - n * 2.1, d, b))
        got = []
        for r, c, d, b in sorted(cand, key=lambda t: t[0]):
            f = rect(c, d, w, dep)
            if len(got) < n_want and b.contains(f) and W.free(f, lane_gap=0.9) and all(np.hypot(*(c - o)) > 38 for o in got):
                fn(W, c, d, "n") if fn is news_stand else fn(W, c, d)
                got.append(c)


def parks(W, data):
    """真實休憩處嘅樹、長椅、花槽、草地（data/11-NW-19D_open.json）；圍欄唔放，玩家行得入"""
    walk = unary_union([b.buffer(-1.5) for b in W.blocks])
    for pk in data.get("parks", []):
        r = pk["rect"]
        area = box(r[0], r[2], r[1], r[3]).intersection(walk).difference(W.built.buffer(0.8))
        for i, (u, v, rr) in enumerate(pk.get("trees", [])):
            f = Point(u, v).buffer(0.5)
            if area.contains(Point(u, v)) and not W.game.intersects(Point(u, v).buffer(1.0)) and W.lanes.distance(Point(u, v)) > 1.0:
                raise_y(W, u, v, lambda g: bo.tree(g, u, v, rr * 1.15, f"{pk['id']}:{i}"))
                W.place("樹", f, 0)
                W.shadows.setdefault(W.cell(u, v), []).append(Point(u + rr * .9, v + rr * .9).buffer(rr * .95))
        for u, v, deg in pk.get("benches", []):
            f = Point(u, v).buffer(1.2)
            if area.contains(Point(u, v)) and W.free(f):
                raise_y(W, u, v, lambda g: bo.bench(g, u, v, deg))
                W.place("長椅", f, 0)
        if "round" in pk:
            u, v, rr = pk["round"]
            if W.free(Point(u, v).buffer(rr), pad=0.0):
                raise_y(W, u, v, lambda g: bo.round_planter(g, u, v, rr, pk["id"] + ":round"))
                W.place("圓花槽", Point(u, v).buffer(rr), 0.6, solid=1.2)
        for bd in pk.get("beds", []):
            p = box(bd[0], bd[2], bd[1], bd[3]).intersection(area).difference(W.game.buffer(0.5)).difference(W.lanes.buffer(1.0))
            for q in polys_of(p):
                if q.area > 6:
                    c = q.centroid
                    raise_y(W, c.x, c.y, lambda g: bo.ground(g, q, "GRASS", 0.05))


def raise_y(W, u, v, fn):
    """build_open 嘅道具由 y=0 起，抬高到行人路面；佢自己嘅碰撞方塊唔用"""
    g = W.geo(u, v)
    n0 = len(g.m.pos)
    fn(g)
    g.m.pos[n0:] = [(x, y + WALK_Y, z) for x, y, z in g.m.pos[n0:]]
    g.cols.clear()


# ------------------------------------------------------------------ 輸出

def to_world(frame, pos, nrm):
    """本地街道座標（x = u, z = −v）→ E/N 方向（x = E, z = −N）"""
    P, N = np.array(pos, float), np.array(nrm, float)
    out = []
    for A in (P, N):
        u, v = A[:, 0], -A[:, 2]
        out.append(np.c_[u * frame.c - v * frame.s, A[:, 1], -(u * frame.s + v * frame.c)])
    return out


def write(path, W, frame, image_bytes, image_name, base):
    if base:
        j, bin_ = bb.read_glb(base)
        g = Glb(*compact(j, bin_, keep_node=lambda nd: not nd.get("name", "").startswith(("IP_", "IC_", "IS_"))))
    else:
        g = Glb({"asset": {"version": "2.0", "generator": "Gangs-Online tools/buildings/bake_props.py"},
                 "scene": 0, "scenes": [{"nodes": []}]}, bytearray())
    mat = g.material("hk_props", texture=g.texture(image_bytes, image_name, wrap=33071))
    g.g["materials"][mat]["doubleSided"] = True

    def tint(name, a):
        m = g.material(name, color=(0.0, 0.0, 0.0))
        g.g["materials"][m]["pbrMetallicRoughness"]["baseColorFactor"][3] = a
        g.g["materials"][m]["alphaMode"] = "BLEND"
        return m
    m_shadow, m_col = tint("prop_shadow", 0.28), tint("prop_collider", 0.0)
    tris = {"IP": 0, "IS": 0, "IC": 0}

    def node(kind, k, pos, nrm, uv, idx, m):
        o = ((k[0] + 0.5) * CELL, (k[1] + 0.5) * CELL)
        P, N = to_world(frame, pos, nrm)
        E0, N0 = frame.uv_to_EN(*o)
        g.node(f"{kind}_{k[0]}_{k[1]}", [g.primitive(P, N, uv, idx, m)], translation=(round(E0, 3), 0.0, round(-N0, 3)))
        tris[kind] += len(idx) // 3

    for k, geo in sorted(W.geos.items()):
        if geo.m.idx:
            node("IP", k, geo.m.pos, geo.m.nrm, geo.m.uv, geo.m.idx, mat)
    solid = W.built.buffer(0.05)
    for k, shapes in sorted(W.shadows.items()):
        s = unary_union(shapes).difference(solid)
        o = ((k[0] + 0.5) * CELL, (k[1] + 0.5) * CELL)
        pos, idx = [], []
        for part, y in ((s.difference(W.roads), WALK_Y + 0.03), (s.intersection(W.roads), ROAD_Y + 0.03)):
            for p in polys_of(part):
                if p.area < 0.01:
                    continue
                for t in polys_of(shapely.constrained_delaunay_triangles(p)):
                    pts = list(shapely.geometry.polygon.orient(t, 1.0).exterior.coords)[:3]
                    idx += [len(pos), len(pos) + 1, len(pos) + 2]
                    pos += [(x - o[0], y, -(yy - o[1])) for x, yy in pts]
        if idx:
            node("IS", k, pos, [(0, 1, 0)] * len(pos), None, idx, m_shadow)
    for k, cols in sorted(W.cols.items()):
        o = ((k[0] + 0.5) * CELL, (k[1] + 0.5) * CELL)
        md = bb.MeshData()
        for foot, y0, y1 in cols:
            c = [np.array(p) - o for p in list(shapely.geometry.polygon.orient(foot, 1.0).exterior.coords)[:-1]]
            for i in range(len(c)):
                a, b = c[i], c[(i + 1) % len(c)]
                e = (b - a) / max(np.linalg.norm(b - a), 1e-6)
                md.quad([bb.to3(*a, y0), bb.to3(*b, y0), bb.to3(*b, y1), bb.to3(*a, y1)], (e[1], 0, e[0]), [(0, 0)] * 4)
        node("IC", k, md.pos, md.nrm, None, md.idx, m_col)
    g.save(path)
    return tris


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="?", default=os.path.join(HERE, "data", "11-NW-19D_city.json"))
    ap.add_argument("--bake-map", action="store_true", help="寫入底圖 GLB（遊戲即刻用到）")
    a = ap.parse_args()
    cfg = json.load(open(a.data, encoding="utf-8"))
    chunk = cfg["chunkId"]
    frame = bb.Frame(cfg["frame"])
    map_path = os.path.join(bb.REPO, cfg["terrain"])
    layout = json.load(open(os.path.join(HERE, "atlas", "props_layout.json"), encoding="utf-8"))
    ATLAS[0] = bb.Atlas(layout)
    image_bytes = open(os.path.join(HERE, "atlas", "hk_props_atlas.webp"), "rb").read()
    image_name = "shared:hk_props_atlas:" + hashlib.sha1(image_bytes).hexdigest()[:10]
    out_dir = os.path.join(HERE, "out", f"{chunk}-city")
    fp = json.load(open(os.path.join(out_dir, "footprints.json"), encoding="utf-8"))
    built = unary_union([Polygon(p).buffer(0) for p in fp["polygons"]])
    import bake_city as bc
    roads = bc.to_uv(frame, bb.load_roads(map_path, bb.Frame(dict(originE=0, originN=0, angleDeg=0)))).buffer(0.01)
    u0, u1, v0, v1 = cfg["roi"]
    roi = box(u0 - 12, v0 - 25, u1 + 12, v1 + 12)
    blocks = [b for b in bc.load_blocks(map_path, frame) if b.intersects(roi)]
    pts, lanes = game_points()
    W = World(roads, blocks, built, pts, lanes)
    opend = json.load(open(os.path.join(os.path.dirname(a.data), f"{chunk}_open.json"), encoding="utf-8"))
    parks(W, opend)
    for mk in opend.get("markets", []):
        market(W, mk)
    news_and_bus(W)
    for bi, b in enumerate(blocks):
        dress_block(W, bi, b.intersection(roi) if b.area > 60000 else b)
    path = map_path if a.bake_map else os.path.join(out_dir, "props.glb")
    tris = write(path, W, frame, image_bytes, image_name, map_path if a.bake_map else None)
    print("、".join(f"{k} {v}" for k, v in sorted(W.count.items(), key=lambda t: -t[1])))
    print(f"合共 {sum(W.count.values())} 件；三角面 {tris} → {os.path.relpath(path, bb.REPO)}（{os.path.getsize(path) / 1048576:.1f} MB）")


if __name__ == "__main__":
    main()
