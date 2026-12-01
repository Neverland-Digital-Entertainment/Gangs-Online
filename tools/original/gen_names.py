"""
docs/original-names.csv → packages/shared/src/original/names.ts

原裝任務入面有《古惑仔》漫畫授權嘅角色／社團／物品名，Gangs Online 唔可以照用。
CSV 每行一個代號：「新名字」有填就用新名字，冇填就用「暫用名」。
任務文字用 {代號} 寫（例如 {hn_boss@call}），遊戲出字嗰陣先換做名。

用法（喺 repo 根目錄）：
    python tools/original/gen_names.py
之後 packages/shared 要重新 build（npx tsc）。
"""
import csv
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "docs", "original-names.csv")
OUT = os.path.join(ROOT, "packages", "shared", "src", "original", "names.ts")


def main():
    names = {}
    with open(SRC, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            key = (row.get("代號") or "").strip()
            if not key:
                continue
            new = (row.get("新名字") or "").strip()
            names[key] = new or (row.get("暫用名") or "").strip()
    body = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in names.items())
    ts = f'''/**
 * 自動產生：tools/original/gen_names.py ← docs/original-names.csv（唔好手改，改 CSV 再跑）
 *
 * 原裝任務嘅授權角色／社團／物品名 → Gangs Online 用嘅名（CSV「新名字」，冇填就「暫用名」）。
 * 任務文字用 {{代號}} 寫，fillNames() 換做名。
 */
export const ORIGINAL_NAMES: Record<string, string> = {{
{body},
}};

/** 代號 → 名（搵唔到就原樣返代號） */
export function nameOf(key: string): string {{
    return ORIGINAL_NAMES[key] ?? key;
}}

/** 將文字入面嘅 {{代號}} 換做名 */
export function fillNames(text: string): string {{
    return text.replace(/\\{{([a-z0-9_@]+)\\}}/g, (m, k: string) => ORIGINAL_NAMES[k] ?? m);
}}
'''
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(ts)
    print(f"{len(names)} names → {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
