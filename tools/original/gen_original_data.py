"""
由原裝《古惑仔Online》資料產生 packages/shared/src/original/data.ts

    python tools/original/gen_original_data.py

讀：
  Old_GDD/formula.files/sheet001.html   2001 年企劃試算表（formula.xls 匯出）：300 級逐級數值
  tools/original/data/items.json        原裝 client Interface/Item.dat（TeddyBoyServer tools/assets/items.py 拆出）
  tools/original/data/models.json       原裝 client Interface/Model.2GC：16 個起始角色模板

寫：packages/shared/src/original/data.ts（唔好手改，改咗資料就重跑）
"""

import html
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, "packages", "shared", "src", "original", "data.ts")


def level_table():
    """試算表每級一行；合併儲存格令欄位左右錯位，所以由行尾倒數攞：
    ... 累計經驗上限 MAX_EXP, 上級氣, CON, STA, 新氣, 跑步扣氣/秒, 可跑秒數"""
    raw = open(os.path.join(REPO, "Old_GDD", "formula.files", "sheet001.html"), "rb").read()
    text = raw.decode("big5hkscs", "replace")
    rows = []
    for r in re.findall(r"(?is)<tr[^>]*>(.*?)</tr>", text):
        cells = [html.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"(?is)<td[^>]*>(.*?)</td>", r)]
        cells = [c for c in cells if c]
        if cells and cells[0].isdigit():
            rows.append(cells)
    assert len(rows) == 300, len(rows)
    max_exp, run_secs = [], []
    for i, c in enumerate(rows):
        assert int(c[0]) == i + 1
        max_exp.append(round(float(c[-7])))
        run_secs.append(int(float(c[-1])))
    # 檢查：累計經驗一定遞增
    assert all(b > a for a, b in zip(max_exp, max_exp[1:]))
    return max_exp, run_secs


# Item.dat 有八個名用咗香港增補字（HKSCS），拆出嚟係亂碼；照企劃 Item.htm／Item1a.htm／Item3.html 補返
# （蠔、戟、鎅刀轉做常用字，字型先一定顯示到）
NAME_FIX = {
    51: "冧莎", 114: "繃帶紗布", 128: "意大利生蠔", 160: "粟米燕窩羹", 178: "杜仲巴戟靈芝湯",
    10016: "磁力手鈪", 80005: "鎅刀", 80043: "鈎",
}
DESC_FIX = {10016: "傳聞能令身體更健康的磁力手鈪", 80043: "大鈎一個"}


def items():
    src = json.load(open(os.path.join(HERE, "data", "items.json"), encoding="utf-8"))
    out = []
    for it in src:
        if it.get("No") is None:
            continue
        def num(k):
            v = it.get(k)
            if v in (None, ""):
                return None
            try:
                return int(v)
            except (TypeError, ValueError):
                return float(v)
        rec = {
            "id": f"tb_{it['No']}",
            "no": it["No"],
            "style": it["Style"],
            "cat": it["StyleName"],
            "name": NAME_FIX.get(it["No"], it["Name"]),
            "desc": DESC_FIX.get(it["No"], it.get("Describe") or ""),
        }
        for key, field in (("lv", "LV"), ("hp", "HP"), ("vp", "VP"), ("atk", "ATK"), ("def", "DEF"), ("sc", "SC"),
                           ("parry", "PARRY"), ("force", "FORCE"), ("price", "Price"), ("heavy", "Heavy"),
                           ("time", "Time"), ("drop", "Drop"), ("god", "God"), ("bullet", "Bullet"),
                           ("atk2", "ATK2"), ("gun", "Gun"), ("hp2", "HP2")):
            v = num(field)
            if v is not None:
                rec[key] = v
        out.append(rec)
    return out


def main():
    max_exp, run_secs = level_table()
    models = json.load(open(os.path.join(HERE, "data", "models.json"), encoding="utf-8"))
    cat = items()
    ts = [
        "// 由 tools/original/gen_original_data.py 產生，唔好手改",
        "// 來源：原裝《古惑仔Online》企劃試算表（Old_GDD/formula.xls）、client Item.dat、Model.2GC",
        "",
        "/** 每級累計經驗上限：MAX_EXP[L-1] = 由第 L 級升上 L+1 級要累積到幾多經驗（300 級） */",
        f"export const MAX_EXP: number[] = {json.dumps(max_exp)};",
        "",
        "/** 每級可以連續跑幾多秒（試算表「可持續跑時間」，用嚟計跑步扣氣） */",
        f"export const RUN_SECONDS: number[] = {json.dumps(run_secs)};",
        "",
        "/** 16 個起始角色模板（Model.2GC）：攻擊力 atk、防守力 def、爆炸力 force、命中 sc、敏捷 parry、能力點數 point、髮型 hair */",
        f"export const ORIGINAL_MODELS: Record<string, {{ atk: number; def: number; force: number; sc: number; parry: number; point: number; hair: number }}> = {json.dumps(models, ensure_ascii=False)};",
        "",
        "/** 原裝物品（Item.dat）；id = tb_<編號> */",
        "export interface OriginalItem {",
        "    id: string; no: number; style: number; cat: string; name: string; desc: string;",
        "    lv?: number; hp?: number; vp?: number; atk?: number; def?: number; sc?: number; parry?: number; force?: number;",
        "    price?: number; heavy?: number; time?: number; drop?: number; god?: number; bullet?: number;",
        "    atk2?: number; gun?: number; hp2?: number;",
        "}",
        "",
        "export const ORIGINAL_ITEMS: OriginalItem[] = [",
    ]
    ts += [f"    {json.dumps(it, ensure_ascii=False)}," for it in cat]
    ts += ["];", ""]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w", encoding="utf-8").write("\n".join(ts))
    print(f"{len(max_exp)} 級經驗表、{len(models)} 個角色模板、{len(cat)} 件物品 → {os.path.relpath(OUT, REPO)}")
    print("經驗上限 L1–5:", max_exp[:5], " L100:", max_exp[99], " L300:", max_exp[-1])


if __name__ == "__main__":
    main()
