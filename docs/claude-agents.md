# Claude 專家 agent（`.claude/agents/`）

喺呢個 repo 用 Claude Code 時，可以叫 Claude 交俾以下專家做（例如「叫 economy-designer 睇吓武器強化嘅金錢流」），
或者 Claude 自己判斷用邊個。佢哋會讀程式、寫文件，有需要先問你決定。

改編自 [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios)（MIT，授權全文見
`.claude/agents/LICENSE-Claude-Code-Game-Studios.txt`）。只揀咗合用嘅 12 個，並按 Gangs Online 改過：

- 加咗 Gangs Online 背景（Babylon.js、Colyseus、Firestore、後台、地圖工具、部署、廣東話）
- 刪咗原框架專用嘅協作流程（每寫一個檔案都要問）、`design/`、`production/` 等目錄、匯報關係同 Godot／Unity／Unreal 內容
- 冇加原框架嘅 hook、權限規則、`CLAUDE.md` 同 skill（佢哋大部分要靠原框架嘅設定檔同目錄結構先行到）

| agent | 負責 | 用得着嘅例子 |
|---|---|---|
| `game-designer` | 核心玩法循環、進度、戰鬥、玩家規則 | 設計社團、地盤玩法；檢討遊戲節奏 |
| `systems-designer` | 系統之間嘅公式同互動 | 戰鬥傷害、罪惡值、監禁時間嘅公式 |
| `economy-designer` | 金錢、物品、掉寶、商店價格 | 武器強化成本、商店定價、通脹 |
| `level-designer` | 區域佈局、路線、遭遇 | 旺角街區嘅 NPC、敵人、任務點擺位 |
| `gameplay-programmer` | 玩法程式 | 新功能落 client／server／shared |
| `network-programmer` | 多人連線、同步、延遲 | Colyseus 狀態同步、伺服器權威、頻寬 |
| `security-engineer` | 防作弊、存檔、數據安全 | 位置由客戶端決定嘅風險、Firestore 規則 |
| `performance-analyst` | 效能分析 | FPS、draw call、貼圖記憶體、載入時間 |
| `qa-tester` | 測試案例、bug 報告、回歸測試 | 無頭瀏覽器實測、上線前冒煙測試清單 |
| `ux-designer` | 介面流程、易用性 | HUD、小地圖、商店、手機操作 |
| `technical-artist` | 美術技術：材質、shader、貼圖預算 | 港漫外牆、地板、貼圖壓縮 |
| `writer` | 對白、任務文字、物品描述 | 廣東話 NPC 對白、任務劇情 |
