"""
寫實路面寫入遊戲底圖：行人路（walk）換 CC0 方磚、馬路（road）換 CC0 瀝青

    python tools/buildings/bake_ground.py [data/11-NW-19D_city.json]

做法同 lookdev 嘅 `ground=real`（lookdev.ts applyRealGround）一樣，不過係直接改底圖 GLB，遊戲即刻用到：
  - 底圖原本嘅 UV 係 Blender 投影，比例唔一致（紅磚 ≈ 2.1m × 1.7m 一格），所以按世界座標重新計 UV
  - 先轉 gridDeg 度，等方磚對正街道網格（原版地圖嘅地磚都係跟住街）
  - 計 UV 之前先減設定檔 frame 嘅原點（出生點）：底圖座標約 835000，直接用會超出 float32 UV 嘅精度，地磚會變形
  - 材質名保留 walk / road（bake_city.py 靠 road 搵馬路；lookdev ground=real 都靠名換），黃色標線等其他材質唔郁
  - 舊紅磚貼圖、舊 UV 冇人用之後會清走；重覆執行冇問題（每次都由材質名重新計）

設定（data/11-NW-19D_city.json 嘅 "ground"）：每種材質嘅貼圖、一格幾多米（w × h）、色調（tint，乘落貼圖；
一個數或者 [r, g, b]）、粗糙度。遊戲冇陰影、冇色調映射，灰色方磚會同灰色天台撈埋，所以行人路用暖啡、馬路壓暗
"""

import argparse
import io
import json
import math
import os

import numpy as np
from PIL import Image

import build_buildings as bb
from build_buildings import accessor, quat_mat, read_glb
from glbio import Glb, compact

HERE = os.path.dirname(os.path.abspath(__file__))


def node_matrix(n):
    """glTF node 嘅本地矩陣（T × R × S）"""
    if "matrix" in n:
        return np.array(n["matrix"], float).reshape(4, 4).T
    m = np.eye(4)
    m[:3, :3] = quat_mat(n.get("rotation", [0, 0, 0, 1])) * np.array(n.get("scale", [1, 1, 1]), float)
    m[:3, 3] = n.get("translation", [0, 0, 0])
    return m


def webp_bytes(path, size, quality):
    im = Image.open(path).convert("RGB")
    if im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=quality, method=6)
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="?", default=os.path.join(HERE, "data", "11-NW-19D_city.json"))
    a = ap.parse_args()
    cfg = json.load(open(a.data, encoding="utf-8"))
    gcfg = cfg["ground"]
    map_path = os.path.join(bb.REPO, cfg["terrain"])
    E0, N0 = cfg["frame"]["originE"], cfg["frame"]["originN"]
    g_rad = math.radians(gcfg.get("gridDeg", 10.0))
    cs, sn = math.cos(g_rad), math.sin(g_rad)
    specs = gcfg["materials"]

    j, bin_ = read_glb(map_path)
    g = Glb(*compact(j, bin_, keep_node=lambda n: True))
    gj = g.g

    # 每種材質一張 WebP 貼圖（REPEAT）
    mat_idx = {m.get("name"): i for i, m in enumerate(gj["materials"])}
    for name, sp in specs.items():
        if name not in mat_idx:
            raise SystemExit(f"底圖冇 {name} 材質")
        src = os.path.join(HERE, "cc0", sp["tex"] + "_1K-JPG_Color.jpg")
        img = webp_bytes(src, gcfg.get("texSize", 1024), gcfg.get("webpQuality", 85))
        tex = g.texture(img, f"ground:{sp['tex']}", wrap=10497)
        t = sp["tint"] if isinstance(sp["tint"], list) else [sp["tint"]] * 3
        gj["materials"][mat_idx[name]] = {
            "name": name, "doubleSided": True,
            "pbrMetallicRoughness": {"baseColorTexture": {"index": tex}, "baseColorFactor": [*map(float, t), 1.0],
                                     "metallicFactor": 0.0, "roughnessFactor": sp["rough"]}}
        print(f"{name}: {sp['tex']} {sp['w']}m × {sp['h']}m tint {t}（{len(img) // 1024} KB）")

    # 地形 node（名 T 開頭）入面用呢啲材質嘅 primitive：按世界座標重新計 UV
    by_mat = {mat_idx[n]: sp for n, sp in specs.items()}
    count = {}
    for n in gj["nodes"]:
        if not n.get("name", "").upper().startswith("T") or "mesh" not in n:
            continue
        M = node_matrix(n)
        for pr in gj["meshes"][n["mesh"]]["primitives"]:
            sp = by_mat.get(pr.get("material"))
            if sp is None:
                continue
            p = accessor(gj, g.blob, pr["attributes"]["POSITION"]).astype(np.float64)
            w = p @ M[:3, :3].T + M[:3, 3]                 # glTF 世界座標 (E, y, -N)
            # 同 lookdev 一樣用 Babylon 世界軸（x = -E、z = -N），先減原點
            x = -(w[:, 0] - E0)
            z = w[:, 2] + N0
            uv = np.stack([(x * cs - z * sn) / sp["w"], (x * sn + z * cs) / sp["h"]], 1).astype(np.float32)
            pr["attributes"]["TEXCOORD_0"] = g.acc(uv, 5126, "VEC2", 34962)
            pr["attributes"].pop("TEXCOORD_1", None)        # 舊紅磚用嘅第二套 UV
            name = gj["materials"][pr["material"]]["name"]
            count[name] = count.get(name, 0) + len(uv)

    # KHR_texture_transform（舊紅磚用）冇人用就唔再宣告
    used = json.dumps(gj["materials"])
    for key in ("extensionsUsed", "extensionsRequired"):
        if key in gj:
            gj[key] = [e for e in gj[key] if e in used or e not in ("KHR_texture_transform", "KHR_materials_clearcoat")]
            if not gj[key]:
                del gj[key]

    out = Glb(*compact(gj, g.blob, keep_node=lambda n: True))
    out.save(map_path)
    print("重新計 UV：" + "、".join(f"{k} {v} 頂點" for k, v in count.items()))
    print(f"→ {os.path.relpath(map_path, bb.REPO)}（{os.path.getsize(map_path) / 1024 / 1024:.1f} MB）")


if __name__ == "__main__":
    main()
