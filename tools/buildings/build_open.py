"""
按真實世界處理「冇大廈」嘅地方：休憩處、街市檔、未砌街段嘅圍欄

    python tools/buildings/build_open.py tools/buildings/data/11-NW-19D_open.json

讀：
  data/<pack>.json             休憩處、街市、圍欄設定（本地街道座標 u/v，同大廈 data 一樣）
  data/<builtFrom>.json        已砌嘅大廈：有大廈嘅街段唔會圍（大廈包 data JSON，或者 bake_city.py 嘅 footprints.json）
  atlas/hk_props_atlas.webp    道具貼圖（make_props_atlas.py 產生）
  底圖 GLB                     材質 road = 馬路、walk = 街段（連行人路）

寫：out/<packId>/ 每件一個 GLB + manifest.json（格式同大廈包，後台一樣可以匯入）
  PK_x_ground  decal：休憩處地磚、草地
  PK_x         prop ：樹、長椅、圓形花槽、街燈、欄杆（留入口）、休憩處牌
  MK_n         prop ：街市檔（每段街一個；兩行背對背，檔口向住行人通道）
  VL_n_ground  decal：未砌街段嘅碎石雜草地
  VL_n         prop ：未砌街段嘅欄杆（成圈圍住，唔畀入）

碰撞：每件 prop 用 `COL_` 方塊（樹幹、長椅、花槽、檔口、欄杆分段），樹冠、帆布唔擋路。
欄杆分段以「斜咗都唔會肥過 0.25m」為準切細，因為客戶端用每個方塊嘅本地外框做碰撞。
"""

import hashlib
import json
import math
import os
import sys

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_buildings as bb  # noqa: E402

HERE, REPO = bb.HERE, bb.REPO
RAIL_H = 1.1
DECAL_Y = 0.02
MATERIAL_EXTRA = {"doubleSided": True}   # 欄杆枝、帆布兩面都要見到


# ------------------------------------------------------------------ 幾何工具

def polys_of(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon" and not p.is_empty]


def lines_of(g):
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    out = []
    for p in getattr(g, "geoms", []):
        out += lines_of(p)
    return out


def area2(pts):
    return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
               for i in range(len(pts))) / 2.0


def icosphere(sub):
    t = (1 + 5 ** 0.5) / 2
    V = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
         (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    V = [np.array(v, float) / np.linalg.norm(v) for v in V]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
         (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10),
         (8, 6, 7), (9, 8, 1)]
    for _ in range(sub):
        cache, F2 = {}, []

        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                m = V[a] + V[b]
                V.append(m / np.linalg.norm(m))
                cache[k] = len(V) - 1
            return cache[k]
        for a, b, c in F:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            F2 += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        F = F2
    # 確保逆時針 = 向外
    F = [f if np.dot(np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]), V[f[0]]) > 0 else (f[0], f[2], f[1]) for f in F]
    return np.array(V), F


ICO1 = icosphere(1)
ICO0 = icosphere(0)


def h01(*k):
    return (bb.h32(*k) % 10000) / 10000.0


# ------------------------------------------------------------------ 一個 GLB 嘅幾何

class Geo:
    """本地座標 = (u - 原點u, v - 原點v)；資產座標 x = u、y 向上、z = -v（同大廈一樣）"""

    def __init__(self, atlas, origin):
        self.m = bb.MeshData()
        self.cols = []
        self.atlas = atlas
        self.o = np.array(origin, float)

    def L(self, u, v):
        return (u - self.o[0], v - self.o[1])

    def P(self, u, v, y):
        lu, lv = self.L(u, v)
        return bb.to3(lu, lv, y)

    def uvp(self, region, fu, fv):
        g = self.atlas.r[region]
        S = float(self.atlas.size)
        fu, fv = min(max(fu, 0.0), 1.0), min(max(fv, 0.0), 1.0)
        return ((g["x"] + 0.5 + (g["w"] - 1.0) * fu) / S, (g["y"] + g["h"] - 0.5 - (g["h"] - 1.0) * fv) / S)

    def tri(self, pts3, nrms, uvs):
        b = len(self.m.pos)
        self.m.pos += [tuple(p) for p in pts3]
        self.m.nrm += [tuple(n) for n in nrms]
        self.m.uv += uvs
        self.m.idx += [b, b + 1, b + 2]

    def box(self, c_uv, axis_u, axis_n, half, y0, y1, faces):
        bb.add_box(self.m, self.atlas, self.L(*c_uv), axis_u, axis_n, half, y0, y1, faces)

    def vquad(self, A, B, y0, y1, region, fu=(0.0, 1.0), fv=(0.0, 1.0)):
        """直立 quad A→B（u/v），法線 = A→B 向右轉 90°"""
        d = np.array(B, float) - np.array(A, float)
        d /= max(np.linalg.norm(d), 1e-9)
        n = (d[1], 0.0, d[0])  # (n_u, 0, -n_v) 其中 n_uv = (d_v, -d_u)
        self.m.quad([self.P(*A, y0), self.P(*B, y0), self.P(*B, y1), self.P(*A, y1)], n,
                    self.atlas.uv_rect(region, fu[0], fu[1], fv[0], fv[1]))

    def col(self, u0, u1, v0, v1, y0, y1):
        a, b = self.L(u0, v0), self.L(u1, v1)
        self.cols.append(bb.collider_mesh([min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1])],
                                          y0, y1))

    @property
    def tris(self):
        return self.m.tris + sum(c.tris for c in self.cols)


# ------------------------------------------------------------------ 地面（decal）

def ground(g, poly, region, y=DECAL_Y):
    """
    多邊形按 metersW 切格（對齊世界 u/v 網格，相鄰件無縫），每格三角化。
    為咗睇唔出重複：每「行」格隨機上下反轉、每「列」格隨機左右反轉。
    無縫貼圖鏡像之後同鄰格仍然接得上（反轉只可以跟列 / 行，唔可以逐格，否則邊會錯位）。
    """
    mw = g.atlas.meters_w(region)
    minx, miny, maxx, maxy = poly.bounds
    for i in range(math.floor(minx / mw), math.ceil(maxx / mw)):
        flip_u = bb.h32(region, "col", i) % 2 == 1
        for k in range(math.floor(miny / mw), math.ceil(maxy / mw)):
            flip_v = bb.h32(region, "row", k) % 2 == 1
            cu, cv = i * mw, k * mw
            piece = poly.intersection(box(cu, cv, cu + mw, cv + mw))
            for pg in polys_of(piece):
                if pg.area < 1e-4:
                    continue
                for t in shapely.constrained_delaunay_triangles(pg).geoms:
                    pts = list(t.exterior.coords)[:3]
                    a = area2(pts)
                    if abs(a) < 1e-6:
                        continue
                    if a < 0:
                        pts = pts[::-1]
                    g.tri([g.P(u, v, y) for u, v in pts], [(0.0, 1.0, 0.0)] * 3,
                          [g.uvp(region, (cu + mw - u) / mw if flip_u else (u - cu) / mw,
                                 (cv + mw - v) / mw if flip_v else (v - cv) / mw) for u, v in pts])


# ------------------------------------------------------------------ 欄杆

def railing(g, coords, region, h=RAIL_H, blockers=None, closed=True):
    line = LineString(list(coords) + ([coords[0]] if closed else []))
    keep = line.difference(blockers) if blockers is not None and not blockers.is_empty else line
    posted = set()

    def post(p):
        k = (round(p[0], 1), round(p[1], 1))
        if k in posted:
            return
        posted.add(k)
        g.box(p, (1, 0), (0, -1), (0.035, 0.035), 0.0, h + 0.05,
              {f: (region, False) for f in ("+n", "-n", "+u", "-u", "top")})

    for part in lines_of(keep):
        pts = list(part.coords)
        for A, B in zip(pts[:-1], pts[1:]):
            A, B = np.array(A, float), np.array(B, float)
            Lg = float(np.linalg.norm(B - A))
            if Lg < 0.05:
                continue
            d = (B - A) / Lg
            n = np.array([d[1], -d[0]])
            mid = (A + B) / 2
            for y0, y1 in ((h - 0.06, h), (0.10, 0.15)):            # 頂、底橫杆
                g.box(mid, d, n, (Lg / 2, 0.025), y0, y1, {f: (region, False) for f in ("+n", "-n", "top")})
            t = 0.11
            while t < Lg - 0.05:                                     # 直枝（單面 quad + doubleSided 材質）
                p0, p1 = A + d * (t - 0.012), A + d * (t + 0.012)
                g.vquad(p0, p1, 0.15, h - 0.06, region)
                t += 0.22
            steps = max(1, math.ceil(Lg / 2.4))                       # 柱
            for s in range(steps + 1):
                post(A + d * (Lg * s / steps))
            # 碰撞：斜嘅分段切細，等本地外框唔會肥過 0.25m
            off = min(abs(d[0]), abs(d[1]))
            seg = min(30.0, 0.25 / off) if off > 1e-4 else 30.0
            m = max(1, math.ceil(Lg / seg))
            for s in range(m):
                a, b = A + d * (Lg * s / m), A + d * (Lg * (s + 1) / m)
                g.col(min(a[0], b[0]) - 0.1, max(a[0], b[0]) + 0.1, min(a[1], b[1]) - 0.1, max(a[1], b[1]) + 0.1,
                      -0.2, h + 0.2)


# ------------------------------------------------------------------ 公園物件

def blob(g, c_uv, y, rx, ry, region, sub=1):
    V, F = ICO1 if sub else ICO0
    lu, lv = g.L(*c_uv)
    base = len(g.m.pos)
    for v in V:
        x, yy, z = lu + v[0] * rx, y + v[1] * ry, -lv + v[2] * rx
        nn = np.array([v[0] / rx, v[1] / ry, v[2] / rx])
        g.m.pos.append((x, yy, z))
        g.m.nrm.append(tuple(nn / np.linalg.norm(nn)))
        g.m.uv.append(g.uvp(region, 0.5 + v[0] * 0.5, 0.5 + v[1] * 0.5))
    for a, b, c in F:
        g.m.idx += [base + a, base + b, base + c]


def tree(g, u, v, r, key, region=None):
    region = region or ("FOLIAGE_A" if h01(key, "c") < 0.6 else "FOLIAGE_B")
    th = max(1.9, r * 0.7)                                          # 樹幹高度（樹冠底）
    top = th + 0.8
    n = 6
    for k in range(n):                                              # 六角樹幹，上幼下粗
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        r0, r1 = 0.17 + r * 0.02, 0.11 + r * 0.015
        A0 = (u + math.cos(a0) * r0, v + math.sin(a0) * r0)
        B0 = (u + math.cos(a1) * r0, v + math.sin(a1) * r0)
        A1 = (u + math.cos(a0) * r1, v + math.sin(a0) * r1)
        B1 = (u + math.cos(a1) * r1, v + math.sin(a1) * r1)
        am = (a0 + a1) / 2
        nrm = (math.cos(am), 0.0, -math.sin(am))
        g.m.quad([g.P(*A0, 0.0), g.P(*B0, 0.0), g.P(*B1, top), g.P(*A1, top)], nrm,
                 g.atlas.uv_rect("BARK", k / n, (k + 1) / n, 0.0, 1.0))
    # 樹冠：主體 + 2–3 團細啲嘅，令輪廓唔會太圓
    blob(g, (u, v), th + r * 0.62, r, r * 0.68, region)
    for k in range(3):
        a = 2 * math.pi * h01(key, "a", k)
        dd = r * (0.45 + 0.25 * h01(key, "d", k))
        rr = r * (0.48 + 0.2 * h01(key, "r", k))
        blob(g, (u + math.cos(a) * dd, v + math.sin(a) * dd), th + r * (0.5 + 0.35 * h01(key, "y", k)),
             rr, rr * 0.75, region)
    g.col(u - 0.25, u + 0.25, v - 0.25, v + 0.25, -0.2, top)


def bench(g, u, v, deg):
    f = np.array([math.cos(math.radians(deg)), math.sin(math.radians(deg))])   # 坐低望住嘅方向
    d = np.array([-f[1], f[0]])
    c = np.array([u, v])
    g.box(c, d, f, (0.8, 0.22), 0.42, 0.47, {k: ("WOOD", False) for k in ("top", "+n", "-n", "+u", "-u")})
    g.box(c - f * 0.22, d, f, (0.8, 0.025), 0.5, 0.86, {k: ("WOOD", False) for k in ("+n", "-n", "top")})
    for s in (-1, 1):
        g.box(c + d * s * 0.65, d, f, (0.03, 0.2), 0.0, 0.42,
              {k: ("METAL_GREEN", False) for k in ("+n", "-n", "+u", "-u")})
    ext = np.abs(d) * 0.85 + np.abs(f) * 0.3
    g.col(u - ext[0], u + ext[0], v - ext[1], v + ext[1], -0.2, 0.9)


def round_planter(g, u, v, r, key):
    n = 20
    hgt = 0.55
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        A = (u + math.cos(a0) * r, v + math.sin(a0) * r)
        B = (u + math.cos(a1) * r, v + math.sin(a1) * r)
        circ = 2 * math.pi * r / n / g.atlas.meters_w("CONCRETE")
        g.vquad(A, B, 0.0, hgt, "CONCRETE", (0.0, min(1.0, circ)), (0.0, 0.3))
    rim = [(u + math.cos(2 * math.pi * k / n) * r, v + math.sin(2 * math.pi * k / n) * r) for k in range(n)]
    ground(g, Polygon(rim), "SOIL", hgt)
    for k in range(7):                                              # 一圈灌木
        a = 2 * math.pi * (k + 0.3 * h01(key, "s", k)) / 7
        rr = 0.55 + 0.25 * h01(key, "sr", k)
        blob(g, (u + math.cos(a) * (r - 0.75), v + math.sin(a) * (r - 0.75)), hgt + rr * 0.45, rr, rr * 0.7,
             "SHRUB", sub=0)
    tree(g, u, v, r * 0.55, key + "t", "FOLIAGE_B")
    g.cols.pop()                                                    # 中間樹幹嘅碰撞由花槽包埋
    q = r * 0.9
    g.col(u - q, u + q, v - q, v + q, -0.2, hgt + 0.3)


def lamp(g, u, v):
    g.box((u, v), (1, 0), (0, -1), (0.06, 0.06), 0.0, 4.2,
          {k: ("METAL_GREEN", False) for k in ("+n", "-n", "+u", "-u")})
    g.box((u, v), (1, 0), (0, -1), (0.22, 0.12), 4.1, 4.3,
          {"top": ("METAL_GREEN", False), "bottom": ("LAMP", False), "+n": ("METAL_GREEN", False),
           "-n": ("METAL_GREEN", False), "+u": ("METAL_GREEN", False), "-u": ("METAL_GREEN", False)})
    g.col(u - 0.15, u + 0.15, v - 0.15, v + 0.15, -0.2, 2.5)


def sign(g, u, v, deg):
    f = np.array([math.cos(math.radians(deg)), math.sin(math.radians(deg))])
    d = np.array([-f[1], f[0]])
    c = np.array([u, v])
    g.box(c, d, f, (0.75, 0.04), 1.0, 1.5, {"+n": ("SIGN_PARK", False), "-n": ("SIGN_PARK", True),
                                           "top": ("METAL_GREEN", False)})
    for s in (-1, 1):
        g.box(c + d * s * 0.68, d, f, (0.03, 0.03), 0.0, 1.0,
              {k: ("METAL_GREEN", False) for k in ("+n", "-n", "+u", "-u")})
    g.col(u - 0.8, u + 0.8, v - 0.8, v + 0.8, -0.2, 1.5)


def bed_kerb(g, r):
    u0, u1, v0, v1 = r
    for A, B in (((u0, v0), (u1, v0)), ((u1, v0), (u1, v1)), ((u1, v1), (u0, v1)), ((u0, v1), (u0, v0))):
        A, B = np.array(A, float), np.array(B, float)
        Lg = float(np.linalg.norm(B - A))
        d = (B - A) / Lg
        g.box((A + B) / 2, d, np.array([d[1], -d[0]]), (Lg / 2 + 0.08, 0.08), 0.0, 0.3,
              {k: ("CONCRETE", False) for k in ("top", "+n", "-n")})


# ------------------------------------------------------------------ 街市檔

def market_slots(mk, roads):
    """沿街逐格搵兩邊路邊；遇到交界（橫街令路面闊過 maxWidth）就斷開"""
    s0, s1 = mk["search"]
    W = mk["stall"]

    def kerbs(v):
        seg = LineString([(s0, v), (s1, v)]).intersection(roads)
        best = None
        for ln in lines_of(seg):
            a, b = sorted((ln.coords[0][0], ln.coords[-1][0]))
            if best is None or b - a > best[1] - best[0]:
                best = (a, b)
        return best

    runs, cur = [], []
    v = mk["v"][0]
    while v + W <= mk["v"][1]:
        ok = True
        ks = []
        for vv in (v - 2.0, v + W / 2, v + W + 2.0):
            k = kerbs(vv)
            if k is None or k[1] - k[0] > mk["maxWidth"] or k[0] <= s0 + 0.01 or k[1] >= s1 - 0.01:
                ok = False
                break
            ks.append(k)
        if ok:
            a, b = ks[1]
            cur.append((v, v + W, (a + b) / 2, b - a))
        elif cur:
            runs.append(cur)
            cur = []
        v += W
    if cur:
        runs.append(cur)
    return [r for r in runs if len(r) >= 2]


CANVAS = [("CANVAS_WHITE", 0.45), ("CANVAS_BLUE", 0.3), ("CANVAS_STRIPE", 0.15), ("CANVAS_GREEN", 0.1)]
GOODS = [("GOODS_CLOTH", 0.4, True), ("GOODS_TOYS", 0.2, True), ("GOODS_BAGS", 0.2, True),
         ("GOODS_FRUIT", 0.2, False)]


def weighted(items, x):
    acc = 0.0
    for it in items:
        acc += it[1]
        if x <= acc:
            return it
    return items[-1]


def market_run(g, run, key):
    for i, (vs, ve, c, width) in enumerate(run):
        cw = min(width / 2 - 0.8, 2.2)                               # 帆布只遮檔口 + 約 1m 通道，貨品同檔口要睇到
        for s in (-1, 1):
            k = f"{key}:{i}:{s}"
            goods, _, hang = weighted(GOODS, h01(k, "g"))
            canvas = weighted(CANVAS, h01(k, "c"))[0]
            vm = (vs + ve) / 2
            # 綠色鐵檔：前面、兩側用 STALL_BODY，枱面擺貨
            # add_box 要求 axis_n = axis_u 向右轉 90°（否則三角形反轉），所以 axis_u = (0, s)
            g.box((c + s * 0.62, vm), (0, s), (s, 0), ((ve - vs) / 2 - 0.06, 0.5), 0.0, 1.0,
                  {"+n": ("STALL_BODY", False), "+u": ("STALL_BODY", False), "-u": ("STALL_BODY", False),
                   "top": (goods, False)})
            if hang:                                                 # 掛喺檔口上面嘅貨
                A, B = (c + s * 1.16, vs + 0.12), (c + s * 1.16, ve - 0.12)
                g.vquad(A if s > 0 else B, B if s > 0 else A, 1.15, 2.25, goods, (0.0, 1.0), (0.0, 0.9))
            # 帆布頂：中間高、出面低
            pts = [(c + s * 0.05, vs, 2.8), (c + s * cw, vs, 2.4), (c + s * cw, ve, 2.4), (c + s * 0.05, ve, 2.8)]
            if s < 0:
                pts = [pts[1], pts[0], pts[3], pts[2]]
            nrm = (s * 0.1, 1.0, 0.0)
            g.m.quad([g.P(p[0], p[1], p[2]) for p in pts], nrm, g.atlas.uv_rect(canvas))
            # 帆布邊（垂落嗰條）
            A, B = (c + s * cw, vs), (c + s * cw, ve)
            g.vquad(A if s > 0 else B, B if s > 0 else A, 2.12, 2.4, canvas, (0.0, 1.0), (0.0, 0.25))
            # 鐵枝（每檔出面一支）
            g.box((c + s * (cw - 0.08), vs + 0.08), (1, 0), (0, -1), (0.025, 0.025), 0.0, 2.4,
                  {f: ("METAL_GREY", False) for f in ("+n", "-n", "+u", "-u")})
    # 碰撞：兩行檔身（中間行人唔過得），每 ~10m 一個方塊
    for j in range(0, len(run), 5):
        part = run[j:j + 5]
        cs = [p[2] for p in part]
        g.col(min(cs) - 1.15, max(cs) + 1.15, part[0][0] + 0.05, part[-1][1] - 0.05, -0.2, 1.2)


# ------------------------------------------------------------------ main

def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    data_path = sys.argv[1]
    data = json.load(open(data_path, encoding="utf-8"))
    frame = bb.Frame(data["frame"])
    layout = json.load(open(os.path.join(HERE, "atlas", "props_layout.json"), encoding="utf-8"))
    atlas = bb.Atlas(layout)
    image_bytes = open(os.path.join(HERE, "atlas", "hk_props_atlas.webp"), "rb").read()
    image_name = "shared:hk_props_atlas:" + hashlib.sha1(image_bytes).hexdigest()[:10]

    # 底圖：road / walk
    j, bin_ = bb.read_glb(os.path.join(REPO, data["terrain"]))
    tri_polys = {}
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        R = bb.quat_mat(node.get("rotation", [0, 0, 0, 1]))
        S = np.array(node.get("scale", [1, 1, 1]))
        T = np.array(node.get("translation", [0, 0, 0]))
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            mat = j["materials"][prim["material"]]["name"] if "material" in prim else ""
            if mat not in ("road", "walk", "Material.001", "Material.002"):   # 001/002 = 黃色路面標記，當馬路
                continue
            Pp = bb.accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
            Wp = (R @ (Pp * S).T).T + T
            u, v = frame.EN_to_uv(Wp[:, 0], -Wp[:, 2])
            for t in bb.accessor(j, bin_, prim["indices"]).reshape(-1, 3):
                p = Polygon(np.c_[u[t], v[t]])
                if p.area > 1e-6:
                    tri_polys.setdefault(mat, []).append(p)
    roads = unary_union(tri_polys["road"] + tri_polys.get("Material.001", []) + tri_polys.get("Material.002", [])).buffer(0.01)
    walk = unary_union(tri_polys["walk"]).buffer(0.01).difference(roads)
    blocks = [b for b in polys_of(walk) if b.area > 50]

    # 已砌大廈
    built = []
    for name in data.get("builtFrom", []):
        bd = json.load(open(os.path.join(os.path.dirname(data_path), name), encoding="utf-8"))
        if bd.get("format") == "gangs-online/footprints@1":   # bake_city.py 砌咗嘅真實大廈輪廓
            built += [Polygon(p).buffer(0) for p in bd["polygons"]]
            continue
        for b in bd["buildings"]:
            for p in b["parts"]:
                if p.get("base", 0) <= 0:
                    r = p["rect"]
                    built.append(box(r[0], r[2], r[1], r[3]))
    built = unary_union(built)

    out_dir = os.path.join(HERE, "out", data["packId"])
    os.makedirs(out_dir, exist_ok=True)
    for old in os.listdir(out_dir):
        if old.endswith(".glb"):
            os.remove(os.path.join(out_dir, old))
    manifest = {
        "format": "gangs-online/building-pack@1",
        "packId": data["packId"], "packVersion": data.get("packVersion", 1),
        "mapName": data["mapName"], "chunkId": data["chunkId"],
        "atlas": image_name, "notes": data.get("notes", []), "buildings": [],
    }

    def emit(item_id, name, kind, g, y, tags):
        if not g.m.pos:
            print(f"{item_id}: 冇幾何，跳過")
            return
        fname = f"{item_id}.glb"
        body = f"19D-{item_id}" if data["chunkId"] == "11-NW-19D" else f"{data['chunkId']}-{item_id}"
        bb.write_glb(os.path.join(out_dir, fname), body, g.m, g.cols, image_bytes, image_name, MATERIAL_EXTRA)
        E, N = frame.uv_to_EN(*g.o)
        manifest["buildings"].append({
            "id": item_id, "file": fname, "name": f"{data['chunkId']} {item_id} {name}",
            "kind": kind, "category": data["chunkId"],
            "tags": [data["chunkId"], data["packId"]] + tags,
            "key": f"add:{data['packId']}:{item_id}",
            "transform": {
                "position": {"x": round(E, 3), "y": y, "z": round(-N, 3)},
                "rotation": {"x": 0.0, "y": round(frame.angle, 6), "z": 0.0},
                "scale": {"x": 1.0, "y": 1.0, "z": 1.0},
            },
            "tris": g.tris, "colliders": len(g.cols),
            "bytes": os.path.getsize(os.path.join(out_dir, fname)),
        })
        print(f"{item_id:12s} {kind:5s} tris={g.tris:6d} col={len(g.cols):3d}  {name}")

    gy, ry = data.get("groundY", 0.2), data.get("roadY", 0.0)
    park_inset = unary_union([b.buffer(-2.5, join_style="mitre") for b in blocks])
    park_polys = []

    # ---- 休憩處
    for pk in data.get("parks", []):
        r = pk["rect"]
        poly = box(r[0], r[2], r[1], r[3]).intersection(park_inset).difference(built.buffer(1.0))
        poly = max(polys_of(poly), key=lambda p: p.area)
        park_polys.append(poly)
        c = poly.centroid
        origin = (round(c.x, 2), round(c.y, 2))
        beds = [box(b[0], b[2], b[1], b[3]).intersection(poly) for b in pk.get("beds", [])]
        beds_u = unary_union(beds) if beds else Polygon()
        # 地面
        gd = Geo(atlas, origin)
        ground(gd, poly.difference(beds_u) if not beds_u.is_empty else poly, "PAVE_PARK")
        for bpoly in beds:
            for p in polys_of(bpoly):
                ground(gd, p, "GRASS", DECAL_Y + 0.005)
        emit(pk["id"] + "_ground", pk["name"] + " 地面", "decal", gd, gy, ["park", "ground"])
        # 物件
        g = Geo(atlas, origin)
        for b in pk.get("beds", []):
            bed_kerb(g, [max(b[0], poly.bounds[0]), min(b[1], poly.bounds[2]),
                         max(b[2], poly.bounds[1]), min(b[3], poly.bounds[3])])
        for i, (u, v, rr) in enumerate(pk.get("trees", [])):
            tree(g, u, v, rr, f"{pk['id']}:{i}")
        if "round" in pk:
            u, v, rr = pk["round"]
            round_planter(g, u, v, rr, pk["id"] + ":round")
        for u, v, deg in pk.get("benches", []):
            bench(g, u, v, deg)
        for u, v in pk.get("lamps", []):
            lamp(g, u, v)
        if "sign" in pk:
            sign(g, *pk["sign"])
        ring = list(poly.exterior.coords)[:-1]
        gaps = []
        for u, v, w in pk.get("entrances", []):
            bd = poly.exterior
            p = bd.interpolate(bd.project(Point(u, v)))
            gaps.append(p.buffer(w / 2))
        railing(g, ring, "METAL_GREEN", 0.9, unary_union(gaps + [built.buffer(0.6)]))
        emit(pk["id"], pk["name"], "prop", g, gy, ["park"])

    # ---- 街市檔
    for mk in data.get("markets", []):
        runs = market_slots(mk, roads)
        for n, run in enumerate(runs):
            cu = sum(p[2] for p in run) / len(run)
            origin = (round(cu, 2), round((run[0][0] + run[-1][1]) / 2, 2))
            g = Geo(atlas, origin)
            market_run(g, run, f"{mk['id']}:{n}")
            emit(f"{mk['id']}_{n}", f"{mk['name']} 第{n + 1}段（{len(run)}×2 檔）", "prop", g, ry, ["market"])

    # ---- 未砌街段：碎石雜草 + 欄杆
    va = data.get("vacant")
    if va:
        u0, u1, v0, v1 = va["roi"]
        k = 0
        for b in sorted(blocks, key=lambda p: (-round(p.centroid.y / 40), p.centroid.x)):
            cc = b.centroid
            if not (u0 <= cc.x <= u1 and v0 <= cc.y <= v1) or b.area < va.get("minArea", 150):
                continue
            if b.intersection(built).area > 1.0:
                continue                                              # 有大廈嘅街段（後巷、空隙照行得）
            lot = b.buffer(-va["inset"], join_style="mitre").simplify(0.2)
            for p in park_polys:
                lot = lot.difference(p.buffer(1.0))
            for piece in polys_of(lot):
                if piece.area < 40:
                    continue
                k += 1
                vid = f"VL_{k:02d}"
                c = piece.centroid
                origin = (round(c.x, 2), round(c.y, 2))
                gd = Geo(atlas, origin)
                ground(gd, piece, "VACANT")
                emit(vid + "_ground", f"未砌街段 {k} 地面（{piece.area:.0f}m²）", "decal", gd, gy, ["vacant", "ground"])
                g = Geo(atlas, origin)
                railing(g, list(piece.exterior.coords)[:-1], va.get("railing", "METAL_GREY"))
                for hole in piece.interiors:
                    railing(g, list(hole.coords)[:-1], va.get("railing", "METAL_GREY"))
                emit(vid, f"未砌街段 {k} 圍欄", "prop", g, gy, ["vacant", "fence"])

        # 有大廈嘅街段入面嘅空地：逐塊對過航拍圖先寫入 data 嘅 "lots"（唔會自動圍：
        # 底圖將部分行人街都當 walk，自動搵空位會連街都圍埋）
        inset_all = unary_union([b.buffer(-va["inset"], join_style="mitre") for b in blocks])
        for lt in va.get("lots", []):
            r = lt["rect"]
            lot = inset_all.intersection(box(r[0], r[2], r[1], r[3])).difference(built.buffer(1.0))
            for p in park_polys:
                lot = lot.difference(p.buffer(1.0))
            lot = lot.buffer(-1.0, join_style="mitre").buffer(1.0, join_style="mitre").simplify(0.5)
            pieces = sorted([q for q in polys_of(lot) if q.area >= va.get("minArea", 150)], key=lambda q: -q.area)
            for j, piece in enumerate(pieces):
                vid = lt["id"] + (f"_{j + 1}" if j else "")
                c = piece.centroid
                origin = (round(c.x, 2), round(c.y, 2))
                gd = Geo(atlas, origin)
                ground(gd, piece, "VACANT")
                emit(vid + "_ground", f"{lt['name']} 地面（{piece.area:.0f}m²）", "decal", gd, gy, ["vacant", "ground"])
                g = Geo(atlas, origin)
                railing(g, list(piece.exterior.coords)[:-1], va.get("railing", "METAL_GREY"))   # 入面嘅大廈唔使圍
                emit(vid, f"{lt['name']} 圍欄", "prop", g, gy, ["vacant", "fence"])

    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    total = sum(x["bytes"] for x in manifest["buildings"])
    tris = sum(x["tris"] for x in manifest["buildings"])
    print(f"\n{len(manifest['buildings'])} 件，合共 {tris} 三角面、{total / 1024:.0f} KB -> {out_dir}")


if __name__ == "__main__":
    main()
