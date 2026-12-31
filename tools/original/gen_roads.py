"""
由底圖馬路產生「可以揸車嘅路面」格仔圖 → packages/shared/src/original/roadGrid.ts

    python tools/original/gen_roads.py [--preview out.png]

格仔用街道座標（u 向東、v 向北，轉咗 10°），所以沿街行就係一直線。每格 CELL 米；
成格中心離路邊最少 CLEAR 米先算揸得（車身唔會上行人路）。每格一個 bit，base64 寫入 ts。
移動咗馬路或者底圖之後要重新執行，再 rebuild shared。
"""
import argparse
import base64
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen_ambient_lanes as gal  # noqa: E402  （會轉工作目錄去 tools/buildings）
import build_buildings as bb  # noqa: E402
from build_buildings import Frame, read_glb  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
from scipy import ndimage  # noqa: E402

CELL = 2.0
CLEAR = 1.3
U0, U1, V0, V1 = -176, 176, -216, 176   # 有真實大廈嘅範圍（NPC 行人路線再闊少少）
OUT = os.path.join(gal.ROOT, "packages", "shared", "src", "original", "roadGrid.ts")
SS = 4   # 每格再分幾多細格量


def road_raster(cfg, frame):
    """馬路三角形畫落細格圖（同 gen_ambient_lanes.road_mask 用同一批材質），再減走擋路嘅大件雜物（IC_ 碰撞方塊，例如女人街排檔）"""
    k = SS / CELL
    w, h = int((U1 - U0) * k), int((V1 - V0) * k)
    im = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(im)
    j, bin_ = read_glb(os.path.join(bb.REPO, cfg["terrain"]))
    # 先畫馬路，最後先減雜物
    for node in sorted(j["nodes"], key=lambda n: n.get("name", "").startswith("IC_")):
        if "mesh" not in node:
            continue
        solid = node.get("name", "").startswith("IC_")
        Rm = bb.quat_mat(node.get("rotation", [0, 0, 0, 1]))
        S, T = np.array(node.get("scale", [1, 1, 1])), np.array(node.get("translation", [0, 0, 0]))
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            mat = j["materials"][prim["material"]]["name"] if "material" in prim else ""
            if not solid and mat not in ("road", "Material.001", "Material.002"):
                continue
            P = bb.accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
            W = (Rm @ (P * S).T).T + T
            u, v = frame.EN_to_uv(W[:, 0], -W[:, 2])
            px = np.c_[(u - U0) * k, (v - V0) * k]
            for t in bb.accessor(j, bin_, prim["indices"]).reshape(-1, 3):
                q = px[t]
                if q[:, 0].max() < 0 or q[:, 0].min() > w or q[:, 1].max() < 0 or q[:, 1].min() > h:
                    continue
                dr.polygon([tuple(p) for p in q], fill=0 if solid else 255)
    return np.array(im) > 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview")
    a = ap.parse_args()
    cfg = json.load(open("data/11-NW-19D_city.json", encoding="utf-8"))
    R = road_raster(cfg, Frame(cfg["frame"]))
    fine = CELL / SS
    dist = ndimage.distance_transform_edt(R) * fine
    c = SS // 2
    ok = dist[c::SS, c::SS] >= CLEAR
    lab, n = ndimage.label(ok, structure=np.ones((3, 3)))
    sizes = ndimage.sum(ok, lab, range(1, n + 1))
    main_lab = int(np.argmax(sizes)) + 1
    print("grid", ok.shape, "road cells", int(ok.sum()), "largest component", int(sizes.max()), "others", sorted(map(int, sizes))[-6:-1])
    grid = lab == main_lab       # 只留最大嗰片連通路面，尋路一定去得到
    bits = np.packbits(grid.ravel()).tobytes()
    ts = f'''/**
 * 自動產生：tools/original/gen_roads.py（唔好手改）
 * 可以揸車嘅路面：街道座標 u/v，每格 {CELL:g} 米，由 (u0, v0) 開始一行一行（u 先行），每格一個 bit
 */
export const ROAD_GRID = {{
    cell: {CELL:g}, u0: {U0}, v0: {V0}, cols: {grid.shape[1]}, rows: {grid.shape[0]},
    bits: "{base64.b64encode(bits).decode()}",
}} as const;
'''
    open(OUT, "w", encoding="utf-8", newline="\n").write(ts)
    print(len(ts), "bytes →", os.path.relpath(OUT, gal.ROOT))
    if a.preview:
        k = 4
        fp = json.load(open("out/11-NW-19D-city/footprints.json", encoding="utf-8"))
        im = Image.new("RGB", ((U1 - U0) * k, (V1 - V0) * k), (205, 196, 180))
        rd = Image.fromarray((R * 255).astype(np.uint8)).resize(im.size)
        im.paste((120, 120, 125), mask=rd)
        gd = Image.fromarray((grid * 255).astype(np.uint8)).resize(im.size, Image.NEAREST)
        im.paste((90, 90, 110), mask=gd)
        d = ImageDraw.Draw(im)
        for p in fp["polygons"]:
            d.polygon([((x - U0) * k, (y - V0) * k) for x, y in p], fill=(150, 110, 90), outline=(90, 60, 50))
        im.save(a.preview)


if __name__ == "__main__":
    main()
