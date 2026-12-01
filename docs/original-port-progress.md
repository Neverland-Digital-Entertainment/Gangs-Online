# 移植原裝系統：進度

> 分支 `systems/original-port`。方向：遊戲系統以原裝為準（見 `docs/system-audit-vs-original.md`）。
> 要你決定嘅嘢喺 `docs/original-port-questions.md`。

| 次序 | 系統 | 狀態 | 備註 |
|---|---|---|---|
| 0 | 死亡規則、原點座標 bug | ✅ 已 commit（fc46cca） | 通緝 → 監獄；冇通緝 → 跌嘢 + 醫院 HP 1 |
| 1 | 原裝資料匯入 | ✅ | `tools/original/gen_original_data.py` → `packages/shared/src/original/data.ts`：300 級經驗表、16 個角色模板、628 件物品 |
| 2 | 戰鬥核心：五項屬性、原裝公式、經驗、升級 | 🚧 進行中 | `packages/shared/src/original/formulas.ts`（已對過試算表第 1 級數值） |
| 3 | 物品同裝備：6 個裝備位、負重、使用回復 | ⬜ | |
| 4 | 職業、善惡值、警察、監獄、禁區 | ⬜ | |
| 5 | 社團：10 級職級、開團、社戰、會所 | ⬜ | |
| 6 | 經濟：銀行、大押、醫院、交易 | ⬜ | |
| 7 | 任務內容 | ⬜ | |
| 8 | 世界：交通、房屋、汽車、小遊戲 | ⬜ | |
