# 移植原裝系統：進度

> 分支 `systems/original-port`。方向：遊戲系統以原裝為準（見 `docs/system-audit-vs-original.md`）。
> 要你決定嘅嘢喺 `docs/original-port-questions.md`。

| 次序 | 系統 | 狀態 | 備註 |
|---|---|---|---|
| 0 | 死亡規則、原點座標 bug | ✅ 已 commit（fc46cca） | 通緝 → 監獄；冇通緝 → 跌嘢 + 醫院 HP 1 |
| 1 | 原裝資料匯入 | ✅ | `tools/original/gen_original_data.py` → `packages/shared/src/original/data.ts`：300 級經驗表、16 個角色模板、628 件物品 |
| 2 | 戰鬥核心：五項屬性、原裝公式、經驗、升級 | ✅ | 公式 `shared/src/original/formulas.ts`；伺服器 `server/src/systems/OriginalCombat.ts`（PvE、PvP、敵人還手、守衛／組隊經驗都走原裝經驗表）；新角色用模板 900，舊存檔登入自動補屬性；client Q 鍵／「角色」掣開原裝狀態欄（可分配能力點），目標頭頂彈扣血／Miss／會心。實測：L1 打 L1 敵人每下 18、約 15 下打死、+40 經驗 |
| 3 | 物品同裝備：6 個裝備位、負重、使用回復 | ✅ | `shared/src/original/items.ts` + `server/src/systems/OriginalItems.ts`：武器／手／眼／身／腳／飾物六個位，要夠等級；裝備加成分武器（WEA_）同其他（EQ_）接入戰鬥公式；負重上限（執嘢超重唔執得）；原裝回復品補 HP／氣；丟棄落地；怪物掉落改用原裝平價回復品；K 測試套件加原裝裝備。client：W 鍵物品欄、狀態欄顯示裝備位（可卸下）同負重。未做：商店賣原裝物品（商店喺 Firestore，要你決定點匯入）、子彈／鎗械、神打、組合道具 |
| 4a | 善惡值、通緝、警察、監獄、賞金 | ✅ | `shared/src/original/morality.ts` + `server/src/systems/OriginalLaw.ts`：善惡值 −9999～+9999（殺市民 −5、殺警察 −50，打街頭混混同守衛唔扣）；殺人先通緝（自衛除外，用「邊個先出手」判斷）；通緝或善惡值 ≤ −1000 → 附近派兩個同級警察追捕，警察用原裝公式、先追善惡值最低；刑期 5–15 分鐘按善惡值；出獄清通緝；市民打低通緝犯有賞金（未實測，俾警察搶先）；殺警察 1% 跌警棍／警鎗；狀態欄顯示稱號同善惡值。修正：坐監嘅人唔再俾人繼續打、市民唔還手、死咗嘅敵人只係街頭混混先重生（位置改去彌敦道） |
| 4b | 禁區 | ✅ | `shared/src/original/dangerZones.ts` + `server/src/systems/OriginalDangerZones.ts`：6 個真實街口候選（中心點用射線驗過係街面），每個鐘抽 2 個做禁區、各有 2 個 Lv10 警察把守，全服公佈；唔係警察嘅玩家入去 10 秒唔走被捕坐監；client 地上畫紅圈（`DangerZoneRenderer`） |
| 4c | 職業（古惑仔／警察）、玩家警察功能 | ⬜ | 原裝要做任務先轉職業，同任務一齊做 |
| 5 | 社團：10 級職級、開團、社戰、會所 | ⬜ | |
| 6 | 經濟：銀行、大押、醫院、交易 | ✅ | `shared/src/original/economy.ts` + `server/src/systems/OriginalEconomy.ts`：銀行／提款機存款提款（存款欄 bank，死亡唔跌）；大押按原價一半收原裝物品；醫院小／中／大手術 $500／$1000／$1500；玩家交易（邀請 → 揀物品同錢 → 雙方鎖定 → 雙方確認，改出價要重新鎖定，檢查距離同負重）。設施擺喺彌敦道東邊行人路同廣華醫院，地上有色圈。client：行近提示、E 開設施面板、Y 附近玩家邀請交易、交易視窗。未做：保險箱、社團戶口（同社團一齊做）、六合彩、股票、打工 |
| 7 | 任務內容 | ⬜ | |
| 8 | 世界：交通、房屋、汽車、小遊戲 | ⬜ | |
