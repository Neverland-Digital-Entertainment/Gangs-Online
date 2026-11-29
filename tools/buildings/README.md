# 地圖大廈（11-NW-19D）

遊戲入面嘅大廈用**地政總署 3D 空間數據**嘅真實位置、輪廓同高度，再套**港漫風格**外牆
（顏色、玻璃幕牆、天台色由政府外牆相片抽出嚟），直接併入底圖 `packages/client/public/maps/11-NW-19D.glb`（`B` 字頭 node）。
每棟 ≤1000 三角面，天台平頂、唔放任何物件（遊戲視角睇唔到）。

![出生點](preview/street_spawn.jpg)

| 左：政府原始模型　右：遊戲版本 |
|---|
| ![](preview/compare_gov.jpg) |

| 街角（擋住玩家嘅大廈自動淡出） | 鳥瞰 |
|---|---|
| ![](preview/street_corner.jpg) | ![](preview/overview.jpg) |

## 而家嘅範圍：出生點 200m 內，275 棟（343 筆政府記錄）

![平面](out/11-NW-19D-gov/plan.png)

越深色越高；灰色 = 遊戲底圖嘅馬路；粉紅圈 = 出生點。每棟風格、高度、面數見 `out/11-NW-19D-gov/report.json`。

## 流程

```
地政總署 FBX0 zip ──extract_gov.py──▶ data/11-NW-19D_gov.json ─────────────────┐
   （70MB，唔入 repo）                （體量，196KB，入 repo）                    │
地政總署 FBX zip ──sample_facades.py──▶ data/11-NW-19D_facades.json ──make_atlas.py──▶ atlas（下半色板）
   （有貼圖，2.1GB，唔入 repo）        （每棟顏色，入 repo）                        │
                                                                               bake_gov.py ──▶ 底圖 11-NW-19D.glb
```

```bash
pip install -r tools/buildings/requirements.txt

# 1. 由政府原始數據抽體量（只係擴大範圍或者數據更新先要做）
#    下載 3D 空間數據 FBX0（冇貼圖版）11-NW-19D.zip，解壓去 tools/buildings/source/（已 gitignore）
python tools/buildings/extract_gov.py tools/buildings/source/11-NW-19D --radius 200

# 2. 由政府外牆相片抽顏色（只係擴大範圍或者數據更新先要做；見下面「真實顏色外牆」）
python tools/buildings/sample_facades.py <有貼圖 FBX zip>
python tools/buildings/make_atlas.py

# 3. 產生港漫大廈、寫入底圖（可以重複執行：會先清走舊嘅 B node）
python tools/buildings/bake_gov.py
```

改完記得 commit `data/11-NW-19D_gov.json`、`data/11-NW-19D_facades.json`、`atlas/`、
`packages/client/public/maps/11-NW-19D.glb` 同 `out/11-NW-19D-gov/`。三個步驟每次跑出嚟都一模一樣。
後台 build 時 `scripts/copy-maps.mjs` 會自動將底圖複製畀地圖編輯器。
地板（行人路、馬路）由 `tools/ground` 處理，同呢度互不影響（見 `tools/ground/README.md`）；
兩邊共用 `glbio.py` 讀寫 GLB。

### extract_gov.py：真實模型 → 體量

政府模型每棟幾百至一萬幾個三角面，仲有天台水箱、樓梯屋、招牌、簷篷。抽出嚟嘅係「逐級體量」：

- **外輪廓**：所有三角面由上望落嘅聯集；補返模型裂縫（< 0.6m），刪走闊度 < 1m 嘅幼條（招牌、冷氣機、簷篷邊）
- **逐級高度**：向上嘅面按高度分組（相差 1.5m 內當同一級），每組以上嘅範圍 = 一級（平台 → 塔樓 → …），最多 4 級
- **天台物件**：比下一級高唔夠 7m、面積又細過佢 35% → 刪走；細過 15m² 嘅一級都刪走
- **合併**：兩級相差 < 2.5m，或者上一級只係細咗一圈 < 2m → 當同一級；最低一級矮過 2.5m（後院、地台）唔當大廈
- **天井**：細過 30m² 填滿

### bake_gov.py：體量 → 港漫大廈

- **拆件合併**：政府數據會將一棟大廈拆做幾筆 —— 塔樓（`…01…`）企喺平台（`…02…`）上面，塔樓嘅 ground 係平台頂。
  編號頭 11 位相同、輪廓重疊超過一半、或者疊喺另一筆上面（地面差 > 3m）嘅記錄會併做一棟：
  用絕對高度（mPD）重新分級，一個 mesh、一款外牆、淡出時成棟一齊淡。343 筆 → 275 棟，其中 62 棟係合併
- **位置**：直接用 HK1980 座標（glTF `(E, y, -N)`），同底圖馬路對齊；伸入底圖馬路嘅部分切走（再留 0.3m），出生點 2m 內留空
- **風格**（按高度同面積揀，同一棟每次一樣）：

  | 條件 | 風格 |
  |---|---|
  | < 10m | `low` |
  | 底 > 1500m² 而 < 30m | `commercial` |
  | 有平台、塔樓 < 60% 平台面積、> 40m | `podium_tower` |
  | ≥ 45m | `tower` |
  | ≤ 25m 而底 < 250m² | `tong_lau` |
  | 其他 | `composite` |

- **每面牆**：貼住隔籬（`party`）只畫露出嚟嗰截，露出 > 6m 就有窗；臨街（`street`）地舖 + 簷篷 + 直招牌；後巷（`lane`）用後巷外牆
- **切矮用**：遊戲會將玩家前面嘅大廈切到地面以上 4.55m（`BuildingOcclusionSystem`），所以每棟喺 4.5m 加一塊「天花」
  （用返天台貼圖，切咗就似實心單層舖；平時喺大廈入面睇唔到），貼住隔籬嘅牆 4.5m 以上亦照畫（隔籬被切矮時唔會見到窿）
- **面數控制**：超過 1000 就逐級減細節 —— 唔畫牆角墨線 → 簡化輪廓 1m → 每 2 層併一條 → 簡化 2m → 每 3／4 層併一條。
  而家 275 棟：最多 985、平均 366 面；11 棟高樓要併層
- **輸出**：每棟一個 `B<政府編號>` node（合併嘅用最高嗰筆嘅編號，例如 `B355201961101063C0`），全部共用一個材質、一張貼圖；
  `report.json` 嘅 `members` 列出每棟由邊幾筆記錄合併

### 底圖大廈喺遊戲同後台點運作

- 客戶端 `ChunkLoaderSystem` 見到 `B` 字頭就當大廈：有碰撞（招牌 4.6m、簷篷 3.9m 以上，唔會擋路）、擋住玩家會淡出
- 地圖編輯器用 `chunkId:B<編號>` 做 key，可以逐棟**隱藏、移動、替換**；重新 bake 唔會影響呢啲編輯（編號唔變）
- 想改某棟高度／輪廓：直接改 `data/11-NW-19D_gov.json` 再 `bake_gov.py`

## 真實顏色外牆（相片只抽資料，唔貼上牆）

![之前：相片轉輕港漫　之後：真實顏色港漫外牆](preview/compare_hybrid.jpg)

之前試過將政府外牆相片轉輕港漫直接貼上牆（出生點 20 棟），但政府相片係飛機斜角航拍：解像度低、有遮擋同陰影，
冷氣機同招牌變一笪笪，點轉風格都唔好睇。而家參考 [Pocket City](https://april-zhu.com/pocketcity) 嘅做法：
**相片只用嚟睇「呢棟係咩色、係咪玻璃幕牆」**，外牆照用港漫款式畫，275 棟全部適用。

```bash
# 下載：https://data11.map.gov.hk/api/3d-zip/FBX/11-NW-19D.zip?key=<你嘅 key>（FBX0 = 冇貼圖版）
python tools/buildings/sample_facades.py 11-NW-19D.zip   # 直接讀 zip，只解壓用到嘅大廈去暫存資料夾
python tools/buildings/make_atlas.py
python tools/buildings/bake_gov.py
```

**sample_facades.py**：每棟（裙樓＋塔樓就分開兩組）

- 將政府相片投影落我哋嘅牆（每米 4 像素已經夠），唔計貼住隔籬嘅牆同 5m 以下（招牌、簷篷；矮過 10m 嘅樓由 1m 計）
- **牆色**：唔計太暗（窗、陰影）同太鮮（招牌、廣告）嘅像素；每面牆取光嗰 60%，再揀成棟最光嗰幾面牆
  （陰影面會偏暗），計 Lab 中位數
- **玻璃幕牆**：有光像素入面偏藍綠嘅比例 ≥ 45%（唐樓、低矮樓宇要 65%）；陰影本身偏藍，所以暗位唔計，
  成面牆八成以上喺陰影入面就唔判斷。而家 14 組
- **天台色**：由上望落計中位數
- **港漫化**：航拍有霧、偏灰綠。先減走成區嘅整體色偏，光暗按排名放入港漫色域（最暗 → L 60、最光 → L 86），
  色彩差異放大；按色相限最鮮幾多（米白、黃、粉紅可以鮮啲；藍、紫要收，免得陰影面變粉藍）
- 輸出 `data/11-NW-19D_facades.json`：每棟嘅港漫色、相片原色、玻璃比例

**make_atlas.py**：貼圖加高到 1024×2048，下半係 **32 格真實色板**：每個款式家族（唐樓 6、商住 6、大廈 6、
商場石牆 4、玻璃 3、天台 7）用 k-means 將所有大廈嘅顏色歸納做幾隻代表色，每隻畫一款。上半原有嘅款式完全唔變。

**bake_gov.py**：

- 每棟喺自己家族揀色板最接近嘅一款（裙樓、塔樓、天台各自揀）；冇相片數據嘅 7 棟（單層舖）照舊隨機
- **窗唔會畀牆角切開**：每幅牆按實際長度計放幾多格窗（四捨五入），貼圖輕微伸縮（Pocket City 嘅做法）
- 冇咗相片貼圖頁：所有大廈返去共用一個材質、一張貼圖，顯示記憶體慳返約 67MB、底圖細咗約 0.6MB

## 擴大範圍之前要知

- `--radius` 越大，底圖越大：200m（275 棟）= 底圖 9.0MB；成個 11-NW-19D（938 棟）估計 ~20MB，
  **Cloudflare Pages 單一檔案上限 25MB**，再大就要拆 chunk 或者壓縮（meshopt / Draco）
- 底圖右下角（東南面）喺遊戲入面係成片馬路，嗰度嘅政府大廈會被切走，要先改底圖

## 舊試點包（已取代）

之前嘅 `11-NW-19D-pilot`（51 棟，航拍圖估嘅長方形 + 估計樓層）已經刪走。如果匯入過：
後台 →「地圖管理」→「建築資產」→ **匯入大廈包** →「已匯入嘅大廈包」→ `11-NW-19D-pilot` **移除**
（保持剔「完成後發佈快照」）。只會刪走呢個包嘅擺放同冇其他地方用嘅資產，其他編輯唔受影響。

## 自訂大廈包（政府數據冇嘅建築）

`build_buildings.py` 仍然可以由手描長方形產生獨立 GLB + `manifest.json`，經後台「匯入大廈包」擺上地圖（Firestore 資產 + `add` 覆蓋）。
`bake_gov.py` 亦用佢嘅外牆、招牌、貼圖函數。資料格式（本地街道座標，原點 = 出生點，向東偏北 10°）：

```jsonc
{ "packId": "my-pack", "mapName": "HongKong", "chunkId": "11-NW-19D",
  "terrain": "packages/client/public/maps/11-NW-19D.glb",
  "frame": { "originE": 835575.4, "originN": 819658.9, "angleDeg": 10 },
  "buildings": [
    { "id": "W09", "name": "單幢窄身住宅", "style": "tower", "source": "orthophoto",
      "parts": [ { "rect": [-53.8, -47.5, -15.0, 5.5], "floors": 16 } ] }   // [u0, u1, v0, v1]
  ] }
```

## 貼圖（`atlas/hk_comic_atlas.webp`，1024×2048）

![atlas](atlas/hk_comic_atlas.png)

上半：上層外牆 14 款（唐樓、商住樓、住宅、玻璃幕牆、1/F 招牌、側牆、後巷）、地舖 6 款（老舖、茶餐廳、押/金行、大廈入口、商場、夜場）、
直招牌 16 個、天台、女兒牆。下半：32 格真實色板（見上面）。粗黑描邊 + 網點 + 斜線陰影。
改咗畫法或者顏色要重跑 `make_atlas.py`，再重新 `bake_gov.py`。

## 資料來源

大廈位置、輪廓、高度、外牆顏色：香港特別行政區政府地政總署「3D 空間數據」（11-NW-19D，FBX0 同 FBX 有貼圖版）。
原始 zip 同相片唔放入 repo；`data/11-NW-19D_gov.json` 係由佢抽出嘅簡化體量，`data/11-NW-19D_facades.json` 係抽出嘅顏色。
做法參考 Pocket City（April Zhu）：只參考方法，冇用佢嘅程式碼（佢係非商業授權）。
用喺商業遊戲之前，請喺地政總署網站確認數據使用條款。
