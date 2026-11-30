"""將試點大廈包嘅樓高壓縮（GTA 式微縮），輸出新 data JSON。
用法：compress_heights.py <in.json> <out.json> <factor> <packId>
floors：2 + (floors-2)*factor；height/base：4.5 + (h-4.5)*factor（地舖高度保留）"""
import json, sys
src, dst, k, pack = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
d = json.load(open(src, encoding="utf-8"))
d["packId"] = pack
d["notes"] = list(d.get("notes", [])) + [f"lookdev：樓高按 {k} 壓縮（GTA 式微縮試驗）"]
sq = lambda h: round(4.5 + (h - 4.5) * k, 1) if h > 4.5 else h
for b in d["buildings"]:
    for p in b["parts"]:
        if "floors" in p:
            p["floors"] = max(1, round(2 + (p["floors"] - 2) * k)) if p["floors"] > 2 else p["floors"]
        if "height" in p:
            p["height"] = sq(p["height"])
        if "base" in p:
            p["base"] = sq(p["base"])
json.dump(d, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("ok", dst)
