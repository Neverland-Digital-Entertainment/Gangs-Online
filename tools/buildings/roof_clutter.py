"""
天台：女兒牆凹入去嘅地台 + 雜物（bake_city.py 用）

原裝 TeddyBoy 嘅天台唔係平板：四邊有女兒牆，上面有冷氣主機、風喉、水箱、梯屋、天線。大廈改矮之後成個畫面
有好多天台，冇雜物就係一大片灰。擺位用大廈編號做隨機種子，每次產生都一樣。

雜物係大廈 mesh 嘅一部分（同一張貼圖）：大廈擋住玩家淡出嗰陣會一齊淡出。
遊戲鏡頭永遠由西南望向東北，所以雜物只畫天面同向西、向南嘅側面（慳一半三角面）。
座標：E/N（減咗大廈 origin），y 向上。
"""

import math

import numpy as np
from shapely import affinity, constrained_delaunay_triangles
from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient

from build_buildings import add_box, chance, h32, pick, to3
from bake_gov import polys_of

ROOF_DROP = 0.85        # 地台低過女兒牆頂幾多
RIM_W = 0.28            # 女兒牆厚
TILE = 6.0              # 地台貼圖一格
MIN_RECESS = 14.0       # 細過呢個面積（㎡）就唔凹
VIEW = [np.array([-math.sin(math.radians(a)), -math.cos(math.radians(a))]) for a in (30, 50)]   # 鏡頭喺邊（E, N）


def r01(*k):
    return (h32(*k) % 10000) / 10000.0


def seen(n):
    return max(float(np.dot(n, v)) for v in VIEW) > 0.03


def flat(mesh, poly, y, uv_of):
    """平面多邊形（E/N 本地座標）→ 三角形；uv_of(x, y) 回傳 glTF UV"""
    for t in polys_of(constrained_delaunay_triangles(poly)):
        pts = list(orient(t, 1.0).exterior.coords)[:3]
        b = len(mesh.pos)
        for x, yy in pts:
            mesh.pos.append((x, y, -yy))
            mesh.nrm.append((0.0, 1.0, 0.0))
            mesh.uv.append(uv_of(x, yy))
        mesh.idx += [b, b + 1, b + 2]


def main_axis(poly):
    """大廈長邊方向（弧度）"""
    c = list(poly.minimum_rotated_rectangle.exterior.coords)
    e = max(((c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]) for i in range(2)), key=lambda d: math.hypot(*d))
    return math.atan2(e[1], e[0])


def slab(mesh, atlas, poly, y, region, ang, key):
    """地台按 6m 切格貼，格線跟大廈長邊；每行每列隨機反轉，睇唔出重複（無縫貼圖反轉後仍然接得返）"""
    g = atlas.r[region]
    W, H = float(atlas.size), float(atlas.height)
    ca, sa = math.cos(ang), math.sin(ang)
    rp = affinity.rotate(poly, -ang, origin=(0, 0), use_radians=True)
    x0, y0, x1, y1 = rp.bounds
    nx, ny = max(1, round((x1 - x0) / TILE)), max(1, round((y1 - y0) / TILE))
    tx, ty = (x1 - x0) / nx, (y1 - y0) / ny                                # 啱啱好整數格，唔會有窄條
    for i in range(nx):
        fu = h32(key, "c", i) % 2
        for j in range(ny):
            fv = h32(key, "r", j) % 2
            cx, cy = x0 + i * tx, y0 + j * ty

            def uv(x, yy):
                u, v = ((x * ca + yy * sa) - cx) / tx, ((-x * sa + yy * ca) - cy) / ty
                u, v = min(max(u, 0), 1), min(max(v, 0), 1)
                u, v = (1 - u if fu else u), (1 - v if fv else v)
                return ((g["x"] + 0.5 + (g["w"] - 1) * u) / W, (g["y"] + g["h"] - 0.5 - (g["h"] - 1) * v) / H)
            piece = rp.intersection(box(cx, cy, cx + tx, cy + ty))
            for p in polys_of(piece):
                if p.area > 0.02:
                    flat(mesh, affinity.rotate(p, ang, origin=(0, 0), use_radians=True), y, uv)


class Roof:
    """一塊天台：放雜物用嘅小工具"""

    def __init__(self, mesh, atlas, y, ang):
        self.m, self.a, self.y = mesh, atlas, y
        self.au = np.array([math.cos(ang), math.sin(ang)])

    def box(self, c, au, w, d, y0, y1, side, top=None, front=None):
        """w 沿 au、d 垂直；front = 另外指定 +n/−n 兩面（正面、背面）嘅貼圖"""
        an = np.array([au[1], -au[0]])
        faces = {"top": (top or side, False)}
        for nm, n in (("+n", an), ("-n", -an), ("+u", au), ("-u", -au)):
            if seen(n):
                faces[nm] = (front if front and nm[1] == "n" else side, False)
        add_box(self.m, self.a, c, au, an, (w / 2, d / 2), self.y + y0, self.y + y1, faces)

    # ---- 雜物（c = 中心, au = 朝向）；尺寸跟角色 3.4m 高放大咗，同原裝比例差唔多
    def chillers(self, c, au, w, d, k):
        nx, ny = max(1, int(w // 2.5)), max(1, int(d // 2.5))
        an = np.array([au[1], -au[0]])
        for i in range(nx):
            for j in range(ny):
                p = c + au * ((i - (nx - 1) / 2) * 2.5) + an * ((j - (ny - 1) / 2) * 2.5)
                self.box(p, au, 2.1, 2.1, 0.15, 1.9, "RF_GRILLE", "RF_FAN")

    def acrow(self, c, au, w, d, k):
        n = max(1, int(w // 1.7))
        for i in range(n):
            if r01(k, "gap", i) < 0.15:
                continue
            p = c + au * ((i - (n - 1) / 2) * 1.7)
            self.box(p, au, 1.35, 0.7, 0.1, 1.2, "RF_DUCT", "RF_WALL", "RF_ACBOX")

    def tank(self, c, au, w, d, k):
        if r01(k, "steel") < 0.5:
            self.box(c, au, w * 0.9, d * 0.9, 0.0, 0.5, "RF_WALL")
            self.box(c, au, w * 0.8, d * 0.8, 0.5, 2.6, "RF_TANK")
        else:
            self.box(c, au, w * 0.9, d * 0.9, 0.0, 2.2, "RF_WALL")
            self.box(c + au * w * 0.2, au, 0.9, 0.9, 2.2, 2.4, "RF_DUCT")

    def stair(self, c, au, w, d, k):
        self.box(c, au, w, d, 0.0, 2.9, "RF_WALL", "RF_SLAB_A", "RF_DOOR")
        self.box(c, au, w + 0.4, d + 0.4, 2.9, 3.05, "RF_WALL", "RF_SLAB_A")

    def shed(self, c, au, w, d, k):
        """天台鐵皮屋"""
        wall, roof = ("RF_ZINC", "RF_ZINC_RUST") if r01(k, "z") < 0.6 else ("RF_ZINC_RUST", "RF_ZINC")
        h = 2.5 + 0.4 * r01(k, "h")
        self.box(c, au, w, d, 0.0, h, wall, None, "RF_DOOR" if r01(k, "door") < 0.4 else None)
        self.box(c, au, w + 0.6, d + 0.6, h, h + 0.12, "RF_PIPE", roof)

    def duct(self, c, au, w, d, k):
        self.box(c, au, w, 0.9, 0.35, 1.25, "RF_DUCT")
        an = np.array([au[1], -au[0]])
        s = 1 if r01(k, "s") < 0.5 else -1
        self.box(c + au * s * (w / 2 - 0.5), au, 1.1, 1.1, 0.0, 2.1, "RF_DUCT")
        if d > 2.2:
            self.box(c - au * s * (w / 2 - 0.45) + an * (d / 4), np.array([-au[1], au[0]]), d / 2, 0.9, 0.35, 1.25, "RF_DUCT")

    def vents(self, c, au, w, d, k):
        n = max(2, int(w // 1.6))
        for i in range(n):
            p = c + au * ((i - (n - 1) / 2) * 1.6)
            self.box(p, au, 0.55, 0.55, 0.0, 1.1, "RF_DUCT")
            self.box(p, au, 0.95, 0.95, 1.1, 1.35, "RF_DUCT")

    def antenna(self, c, au, w, d, k):
        self.box(c, au, 0.10, 0.10, 0.0, 3.4, "RF_PIPE")
        for i in range(4):
            self.box(c, au, 1.7 - i * 0.28, 0.07, 2.2 + i * 0.32, 2.28 + i * 0.32, "RF_PIPE")

    def laundry(self, c, au, w, d, k):
        for s in (-1, 1):
            self.box(c + au * s * w / 2, au, 0.1, 0.1, 0.0, 2.3, "RF_PIPE")
        n = np.array([au[1], -au[0]])
        if not seen(n):
            au, n = -au, -n
        A, B = c - au * (w / 2), c + au * (w / 2)
        y0, y1 = self.y + 0.9, self.y + 2.25
        self.m.quad([to3(*A, y0), to3(*B, y0), to3(*B, y1), to3(*A, y1)], (n[0], 0.0, -n[1]), self.a.uv_rect("RF_LAUNDRY"))

    def plants(self, c, au, w, d, k):
        self.box(c, au, w, d * 0.8, 0.0, 1.0, "RF_PLANT", "RF_PLANT")

    def pipe(self, c, au, w, d, k):
        self.box(c, au, w, 0.18, 0.08, 0.26, "RF_PIPE")
        self.box(c + au * (r01(k, "j") - 0.5) * w * 0.7, au, 0.7, 0.7, 0.0, 0.45, "RF_WALL")


# 每類大廈天台擺乜：(名, 闊, 深, 機會比重, 貼邊)
COMMON = [("pipe", 9.0, 0.7, 2.0, False), ("vents", 4.8, 1.2, 1.0, True)]
KITS = {
    "office": COMMON + [("chillers", 5.2, 5.2, 2.4, False), ("chillers", 7.7, 2.7, 1.6, True), ("duct", 9.0, 3.2, 1.8, False),
                        ("tank", 3.6, 3.0, 0.8, False), ("acrow", 7.0, 1.0, 1.0, True)],
    "home": COMMON + [("tank", 3.2, 2.8, 1.6, False), ("antenna", 1.8, 1.8, 2.2, False), ("acrow", 5.2, 1.0, 1.6, True),
                      ("shed", 5.4, 3.8, 1.3, True), ("laundry", 3.6, 0.8, 1.0, False), ("plants", 2.4, 0.9, 0.6, True)],
}
STYLE_KIT = {"commercial": "office", "podium_tower": "office", "tower": "home", "composite": "home", "tong_lau": "home", "low": "home"}
PER_ITEM = 42.0         # 每幾多㎡一件
MAX_ITEMS = 16


def scatter(roof, floor, style, key, stairs):
    """喺 floor（可以擺嘢嘅地台範圍）隨機擺，唔互相重疊；貼邊嘅沿住最近嗰邊"""
    kit = KITS[STYLE_KIT.get(style, "home")]
    n = min(MAX_ITEMS, int(floor.area / PER_ITEM + r01(key, "n")))
    if n <= 0:
        return 0
    todo = ([("stair", 3.4, 4.2, 0, False)] if stairs and floor.area > 60 else [])
    tot = sum(k[3] for k in kit)
    for i in range(n):
        x = r01(key, "pick", i) * tot
        for it in kit:
            x -= it[3]
            if x <= 0:
                break
        todo.append(it)
    x0, y0, x1, y1 = floor.bounds
    room = floor.buffer(-0.35)
    done = 0
    for i, (name, w, d, _, edge) in enumerate(todo):
        if not polys_of(room):
            break
        for t in range(26):
            k = f"{key}:{i}:{t}"
            shrink = 1.0 if t < 14 else 0.7                              # 擺唔落就試細啲
            ww = w * shrink if name in ("pipe", "duct", "acrow", "chillers", "shed", "vents") else w
            au = roof.au if h32(k, "o") % 2 else np.array([-roof.au[1], roof.au[0]])
            if edge:
                b = max(polys_of(room), key=lambda q: q.area).exterior
                s = r01(k, "s") * b.length
                p, q = b.interpolate(s), b.interpolate((s + 0.5) % b.length)
                e = np.array([q.x - p.x, q.y - p.y])
                if np.linalg.norm(e) < 0.4:
                    continue
                e /= np.linalg.norm(e)
                au = e
                inward = np.array([-e[1], e[0]]) if b.is_ccw else np.array([e[1], -e[0]])
                c = np.array([p.x, p.y]) + inward * (d / 2 + 0.15)
            else:
                c = np.array([x0 + r01(k, "x") * (x1 - x0), y0 + r01(k, "y") * (y1 - y0)])
            an = np.array([au[1], -au[0]])
            rect = Polygon([c + au * sx * ww / 2 + an * sy * d / 2 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if not room.contains(rect):
                continue
            getattr(roof, name)(c, au, ww, d, k)
            room = room.difference(rect.buffer(0.55, join_style="mitre"))
            done += 1
            break
    return done


def build_roofs(mesh, atlas, tiers, origin, bid, style, roof_region, keep_clear=()):
    """
    每級天台：地台（凹入女兒牆）+ 雜物。keep_clear = 廣告牌、塔樓腳等唔好擺嘢嘅位（本地座標多邊形）。
    回傳擺咗幾多件
    """
    total = 0
    slab_reg = "RF_SLAB_C" if roof_region == "ROOF_green" else pick(["RF_SLAB_A", "RF_SLAB_A", "RF_SLAB_B"], bid, "slab")
    g = atlas.r["RF_WALL"]
    rim_uv = ((g["x"] + g["w"] * 0.5) / atlas.size, (g["y"] + g["h"] * 0.85) / atlas.height)
    has_box = len(tiers) > 1 and tiers[-1][0].area < 0.4 * tiers[-2][0].area      # 政府數據本身已經有梯屋
    for k, (geom, H) in enumerate(tiers):
        roof = geom.difference(tiers[k + 1][0]) if k + 1 < len(tiers) else geom
        loc = affinity.translate(geom, -origin[0], -origin[1])
        inner = loc.buffer(-RIM_W, join_style="mitre")
        for ri, p in enumerate(polys_of(affinity.translate(roof, -origin[0], -origin[1]))):
            if p.area <= 0.5:
                continue
            key = f"{bid}:{k}:{ri}"
            ang = main_axis(geom)
            floors = [q for q in polys_of(p.intersection(inner)) if q.area > 1.0]
            if p.area < MIN_RECESS or not floors or H < 5.0:
                slab(mesh, atlas, p, H, slab_reg, ang, key)
                continue
            y = H - ROOF_DROP
            for fi, fl in enumerate(floors):
                slab(mesh, atlas, fl, y, slab_reg, ang, f"{key}:{fi}")
                # 女兒牆內側、塔樓腳：地台邊界升返上 H（只畫鏡頭見到嘅）
                for hole, ring in enumerate([fl.exterior] + list(fl.interiors)):
                    cs = list(orient(Polygon(ring), 1.0).exterior.coords)
                    for a, b in zip(cs[:-1], cs[1:]):
                        A, B = np.array(a[:2]), np.array(b[:2])
                        L = float(np.linalg.norm(B - A))
                        if L < 0.05:
                            continue
                        if hole:
                            A, B = B, A
                        e = (B - A) / L
                        n = np.array([-e[1], e[0]])                          # 向住地台入面
                        if not seen(n):
                            continue
                        mesh.quad([to3(*B, y), to3(*A, y), to3(*A, H), to3(*B, H)], (n[0], 0.0, -n[1]),
                                  atlas.uv_rect("RF_WALL", 0.0, min(1.0, L / 3.0), 0.0, 0.28))
            for q in polys_of(p.difference(inner)):                          # 女兒牆頂
                if q.area > 0.01:
                    flat(mesh, q, H, lambda *_: rim_uv)
            rf = Roof(mesh, atlas, y, ang)
            for fi, fl in enumerate(floors):
                area = fl
                for z in keep_clear:
                    area = area.difference(z)
                for ai, q in enumerate(polys_of(area.buffer(-0.2))):
                    if q.area > 9.0:
                        total += scatter(rf, q, style, f"{key}:{fi}:{ai}", k == len(tiers) - 1 and not has_box)
    return total
