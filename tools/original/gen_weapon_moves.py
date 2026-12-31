"""由原裝武器表（Old_GDD/Item3.html「支援特技」欄）產生 packages/shared/src/original/weaponMovesData.ts

每把武器支援邊啲動作：AC301–AC314 等係普通攻擊，AC316 以上有名嘅係特技（見 moves.ts）。
同一組動作嘅武器夾埋一行。原裝表留空嘅武器唔會出現，由 moves.ts 按武器系別補。
用法：python tools/original/gen_weapon_moves.py
"""
import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "Old_GDD" / "Item3.html"
OUT = ROOT / "packages" / "shared" / "src" / "original" / "weaponMovesData.ts"

raw = SRC.read_bytes()
try:
    text = raw.decode("utf-8")
except UnicodeDecodeError:
    text = raw.decode("big5hkscs", "ignore")

groups: dict[tuple[int, ...], list[int]] = {}
for row in re.split(r"(?i)</tr>", text):
    plain = html.unescape(re.sub(r"<[^>]+>", " ", row))
    no = re.search(r"\b([4-8]0\d{3})\b", plain)
    codes = [int(c) for c in re.findall(r"AC(\d+)", plain)]
    if not no or not codes:
        continue
    key = tuple(sorted(set(codes)))
    groups.setdefault(key, [])
    if int(no.group(1)) not in groups[key]:
        groups[key].append(int(no.group(1)))

lines = [
    "/** 由 tools/original/gen_weapon_moves.py 產生（Old_GDD/Item3.html「支援特技」）；唔好人手改 */",
    "export const WEAPON_MOVE_GROUPS: readonly { codes: readonly number[]; items: readonly number[] }[] = [",
]
for codes, items in groups.items():
    lines.append(f"    {{ codes: [{', '.join(map(str, codes))}], items: [{', '.join(map(str, sorted(items)))}] }},")
lines += ["];", ""]
OUT.write_text("\n".join(lines), encoding="utf-8", newline="\n")
print(f"{len(groups)} 組、{sum(map(len, groups.values()))} 把武器 → {OUT.relative_to(ROOT)}")
