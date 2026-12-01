# 移植原裝系統：進度

> 分支 `systems/original-port`。方向：遊戲系統以原裝為準（見 `docs/system-audit-vs-original.md`）。
> 要你決定嘅嘢喺 `docs/original-port-questions.md`。

| 次序 | 系統 | 狀態 | 備註 |
|---|---|---|---|
| 0 | 死亡規則、原點座標 bug | ✅ 已 commit（fc46cca） | 通緝 → 監獄；冇通緝 → 跌嘢 + 醫院 HP 1 |
| 1 | 原裝資料匯入 | ✅ | `tools/original/gen_original_data.py` → `packages/shared/src/original/data.ts`：300 級經驗表、16 個角色模板、628 件物品 |
| 2 | 戰鬥核心：五項屬性、原裝公式、經驗、升級 | ✅ | 公式 `shared/src/original/formulas.ts`；伺服器 `server/src/systems/OriginalCombat.ts`（PvE、PvP、敵人還手、守衛／組隊經驗都走原裝經驗表）；新角色用模板 900，舊存檔登入自動補屬性；client Q 鍵／「角色」掣開原裝狀態欄（可分配能力點），目標頭頂彈扣血／Miss／會心。實測：L1 打 L1 敵人每下 18、約 15 下打死、+40 經驗 |
| 3 | 物品同裝備：6 個裝備位、負重、使用回復 | ✅ | `shared/src/original/items.ts` + `server/src/systems/OriginalItems.ts`：武器／手／眼／身／腳／飾物六個位，要夠等級；裝備加成分武器（WEA_）同其他（EQ_）接入戰鬥公式；負重上限（執嘢超重唔執得）；原裝回復品補 HP／氣；丟棄落地；怪物掉落改用原裝平價回復品；K 測試套件加原裝裝備。client：W 鍵物品欄、狀態欄顯示裝備位（可卸下）同負重。未做：商店賣原裝物品（商店喺 Firestore，要你決定點匯入）、子彈／鎗械、神打、組合道具 |
| 4 | 職業、善惡值、警察、監獄、禁區 | ⬜ | |
| 5 | 社團：10 級職級、開團、社戰、會所 | ⬜ | |
| 6 | 經濟：銀行、大押、醫院、交易 | ⬜ | |
| 7 | 任務內容 | ⬜ | |
| 8 | 世界：交通、房屋、汽車、小遊戲 | ⬜ | |
