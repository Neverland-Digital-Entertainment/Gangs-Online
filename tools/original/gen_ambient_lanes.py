"""
街頭 NPC（原裝 32 市民 + 32 古惑仔）行嘅「行人路線」→ packages/shared/src/original/ambientLanes.ts

做法：沿住旺角幾條主要街道兩邊行人路，每 2 米揀一點（唔喺大廈 1 米內、唔喺馬路），
連續行得通嘅點連成一條線（最少 24 米），每 4 米留一點。伺服器冇碰撞資料，所以 NPC 只會喺呢啲線上面行。

用法（喺 repo 根目錄，要 numpy / shapely）：
    python tools/original/gen_ambient_lanes.py
"""
import json
import os
import sys

import numpy as np
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOOLS = os.path.join(ROOT, "tools", "buildings")
sys.path.insert(0, TOOLS)
os.chdir(TOOLS)
import build_buildings as bb  # noqa: E402
from build_buildings import Frame, read_glb  # noqa: E402

OUT = os.path.join(ROOT, "packages", "shared", "src", "original", "ambientLanes.ts")

# 街（中線、範圍）：直街 u、橫街 v（同 docs/original-port-questions.md Q83 一樣）
STREETS_NS = [("上海街", -141, (-165, 155)), ("砵蘭街", -81, (-160, 150)), ("彌敦道", -12, (-200, 160)),
              ("西洋菜南街", 51, (-56, 145)), ("通菜街", 108, (-56, 125))]
STREETS_EW = [("南邊橫街", -154, (-160, 32)), ("登打士街", -62, (-160, 160)), ("西邊橫街", 17, (-150, -4)), ("豉油街", 73, (48, 160))]
NATHAN_OFFSETS = (11, 12, 13, 14)   # 彌敦道闊，行人路喺中線 ±11–14
OFFSETS = (5, 6, 7, 8, 9)
STEP = 2
MIN_LEN = 24


def road_mask(cfg, frame):
    j, bin_ = read_glb(os.path.join(bb.REPO, cfg["terrain"]))
    road = []
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        Rm = bb.quat_mat(node.get("rotation", [0, 0, 0, 1]))
        S = np.array(node.get("scale", [1, 1, 1]))
        T = np.array(node.get("translation", [0, 0, 0]))
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            mat = j["materials"][prim["material"]]["name"] if "material" in prim else ""
            if mat not in ("road", "Material.001", "Material.002"):
                continue
            P = bb.accessor(j, bin_, prim["attributes"]["POSITION"]).astype(np.float64)
            W = (Rm @ (P * S).T).T + T
            u, v = frame.EN_to_uv(W[:, 0], -W[:, 2])
            for t in bb.accessor(j, bin_, prim["indices"]).reshape(-1, 3):
                p = Polygon(np.c_[u[t], v[t]])
                if p.area > 1e-6:
                    road.append(p)
    return prep(unary_union(road).buffer(0.01))


def main():
    cfg = json.load(open("data/11-NW-19D_city.json", encoding="utf-8"))
    frame = Frame(cfg["frame"])
    R = road_mask(cfg, frame)
    fp = json.load(open("out/11-NW-19D-city/footprints.json", encoding="utf-8"))
    B = prep(unary_union([g for g in (Polygon(p) for p in fp["polygons"]) if g.is_valid and g.area > 1]).buffer(1.0))

    def ok(u, v):
        pt = Point(u, v)
        return not B.contains(pt) and not R.contains(pt)

    lanes = []

    def walk(samples):
        """samples: [(s, point or None)] → 連續段"""
        run = []
        for _, p in samples + [(None, None)]:
            if p is not None and (not run or abs(run[-1][0] - p[0]) + abs(run[-1][1] - p[1]) <= STEP + 1.6):
                run.append(p)
                continue
            if len(run) * STEP >= MIN_LEN:
                lanes.append(run[::2])
            run = [p] if p is not None else []

    for name, c, (lo, hi) in STREETS_NS:
        offs = NATHAN_OFFSETS if name == "彌敦道" else OFFSETS
        for side in (-1, 1):
            samples = []
            for v in range(lo, hi + 1, STEP):
                p = next(((c + side * o, float(v)) for o in offs if ok(c + side * o, v)), None)
                samples.append((v, p))
            walk(samples)
    for name, c, (lo, hi) in STREETS_EW:
        for side in (-1, 1):
            samples = []
            for u in range(lo, hi + 1, STEP):
                p = next(((float(u), c + side * o) for o in OFFSETS if ok(u, c + side * o)), None)
                samples.append((u, p))
            walk(samples)

    body = ",\n".join("    [" + ", ".join(f"[{u:g}, {v:g}]" for u, v in lane) + "]" for lane in lanes)
    ts = f'''/**
 * 自動產生：tools/original/gen_ambient_lanes.py（唔好手改）
 * 街頭 NPC 行嘅行人路線（街道座標 u/v；每 4 米一點，全部唔喺大廈 1 米內、唔喺馬路）
 */
export const AMBIENT_LANES: [number, number][][] = [
{body},
];
'''
    open(OUT, "w", encoding="utf-8", newline="\n").write(ts)
    total = sum(len(l) for l in lanes)
    print(f"{len(lanes)} lanes, {total} points → {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
