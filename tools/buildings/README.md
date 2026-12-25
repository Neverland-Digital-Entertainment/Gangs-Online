# 按實際地圖產生大廈（11-NW-19D 試點）

將真實地圖上嘅大廈變成**低面數、港漫風格**嘅 GLB，經後台「資產庫 + 覆蓋層」擺返落地圖。
每棟 ≤1000 三角面，天台唔放任何物件（遊戲視角睇唔到）。

![街角](preview/street_corner.jpg)

| 鳥瞰（彌敦道西） | 後巷（擋住玩家嘅大廈自動淡出） |
|---|---|
| ![](preview/overview_west.jpg) | ![](preview/street_lane_fade.jpg) |

## 試點範圍：出生點附近三個街段，51 棟

![平面](out/11-NW-19D-pilot/plan.png)

黃色 = 航拍圖描出、藍色 = 地政總署 3D 數據、粉紅 = 純估計；圈住嘅係伺服器出生點。

| 資料 | 來源 | 準確度 |
|---|---|---|
| 大廈輪廓（W01–W21、E01–E25） | git 歷史 `c8f001e` 舊地形貼圖入面嘅正射航拍圖（約 10cm/像素），同而家 11-NW-19D 嘅道路完全對齊 | 約 ±1m |
| P01–P03、E04 輪廓 + 高度 | 舊 GLB 入面嘅地政總署 3D 大廈模型（B355…/B356…） | 準，但數據比航拍圖舊 |
| 其他大廈樓層數 | 按天台外觀同大廈類型**估計**（航拍圖睇唔到樓高） | 要人手核對 |
| P04a / P04b | 航拍圖該位置被遮蓋（粉紅色），亦冇政府數據 | 純估計 |

> 呢個環境連唔到 Google 街景 / OpenStreetMap / 地政總署網站，所以外牆係按大廈類型套用風格，唔係逐棟對照街景。
> 想某棟更似真：改 `data/11-NW-19D_pilot.json` 嘅 `floors`、`style`，或者用 `upper` / `ground` 指定外牆款式，再重新產生。

## 安裝

```bash
pip install -r tools/buildings/requirements.txt
```

## 用法

```bash
python tools/buildings/make_atlas.py                                           # 共用貼圖（改咗畫法先要重跑）
python tools/buildings/build_buildings.py tools/buildings/data/11-NW-19D_pilot.json
```

輸出 `out/<packId>/`：

- `<id>.glb`：每棟一個。Y-up、1 單位 = 1 米、原點喺底部中心；只有一個材質（一個 draw call）
- `manifest.json`：後台匯入用（資產名稱、標籤、擺放 transform）
- `plan.png`：平面預覽

程式會印每棟三角面數，超過 1000 會直接報錯停低；亦會列出邊棟為咗留行人路（離馬路最少 2m）同出生點（3m）而縮細咗。
`DEBUG_EDGES=1` 會再印每面牆被判斷成臨街（street）、後巷（lane）定係貼住鄰居（party）。

## 放上地圖

1. 後台 →「地圖管理」→「建築資產」→ **匯入大廈包**
2. 「內建大廈包」入面揀 `11-NW-19D-pilot` → **載入**
   （後台 build 時 `scripts/copy-maps.mjs` 會將 `tools/buildings/out/` 複製去後台，唔使自己下載檔案；
   亦可以自己揀 `out/<包名>/` 入面嘅 `manifest.json` 同全部 `.glb`）
3. 保持剔「完成後發佈快照」→ 開始匯入

> ⚠️ 資產同擺放寫入正式 Firestore，所有遊戲客戶端都會即刻見到。
> **遊戲客戶端要先部署呢次嘅改動先好匯入**：舊客戶端唔識 `COL_` 碰撞方塊（會畫成灰色方塊），
> 碰撞方塊亦唔跟旋轉，P01 嘅碰撞範圍會蓋住出生點。

每棟會變成一個資產 + 一筆 `add` 覆蓋（key = `add:<packId>:<id>`）。**重新匯入同一個包唔會重複擺放**：
GLB 冇變只會更新位置；GLB 有變會上載新資產、刪走冇人用嘅舊資產。擺好之後一樣可以喺地圖編輯器逐棟移動、刪除、替換。

## 資料格式（`data/*.json`）

座標用**本地街道座標** `(u, v)`：原點 = 出生點 (E835575.4, N819658.9，HK1980 Grid)，
u 沿街道網格向東（真北偏 10°）、v 向北，單位米。咁樣大廈輪廓同街道平行，用長方形就描到。

```jsonc
{ "id": "W09", "name": "單幢窄身住宅", "style": "tower", "source": "orthophoto",
  "parts": [
    { "rect": [-53.8, -47.5, -15.0, 5.5], "floors": 16 },     // [u0, u1, v0, v1]
    { "rect": [-53.8, -47.5, -21.4, -15.0], "floors": 2 }
  ] }
```

- `floors`：層數（地舖 4.5m + 每層 3–3.6m + 1m 女兒牆）；或者用 `height`（米，連女兒牆）
- `base`：喺平台上面嘅塔樓用，例如 `{ "rect": [...], "base": 15.5, "height": 81 }`
- `style`：`tong_lau`（唐樓）、`composite`（商住樓）、`tower`（住宅大廈）、`commercial`（商業）、`podium_tower`（平台 + 塔樓）、`low`（低層）
- 可選 `upper` / `ground`：指定外牆 / 地舖款式（見 `atlas/atlas_layout.json` 嘅區域名，例如 `TL_green`、`SHOP_night`）

## 貼圖（`atlas/hk_comic_atlas.webp`，1024×1024）

![atlas](atlas/hk_comic_atlas.png)

上層外牆 14 款（唐樓、商住樓、住宅、玻璃幕牆、1/F 招牌、側牆、後巷）、地舖 6 款（老舖、茶餐廳、押/金行、大廈入口、商場、夜場）、
直招牌 16 個、天台、女兒牆。粗黑描邊 + 網點 + 斜線陰影。

## 遊戲系統嘅配合（`COL_` 碰撞方塊、共用貼圖）

- **`COL_` 開頭嘅 mesh = 隱形碰撞方塊**：客戶端用佢做碰撞，唔渲染、唔參與遮擋；編輯器同縮圖都唔顯示。
  招牌同簷篷凸出行人路，用成個模型外框做碰撞會擋住行人路，所以每個落地部分另外出一個方塊
- **碰撞方塊跟埋旋轉**：以前擺放資產用世界座標嘅軸對齊外框，呢度街道斜 10°，方塊會大一圈擋住行人路
- **貼圖名 `shared:hk_comic_atlas:<hash>`**：每個 GLB 都嵌住同一張 atlas（GLB 自成一體，Blender 開得返），
  客戶端同編輯器見到同名貼圖只保留一份 GPU 貼圖（51 棟實測 = 1 份）
- **遮擋淡出**：正交相機會畫埋相機後面嘅嘢，以前遮擋射線由相機位置開始，40m 以上嘅大廈遮住玩家都唔會淡出；
  而家射線由視線後方 250m 開始

## 冇大廈嘅地方：休憩處、街市檔、圍欄（`build_open.py`）

原則係**跟足真實世界**：先對航拍圖（repo 根目錄 `11-NW-19D.zip` 入面 `TERRAIN(TB)` 嘅正射影像，約 10cm/像素）
同地政總署 3D 大廈（同一個 zip 嘅 `BUILDING/`），現實係公園就做公園、係街市就擺檔；
現實有樓但未砌嘅街段，就用欄杆圍住、鋪碎石雜草，唔畀玩家入去（之後補返大廈就刪走對應嘅 `VL_` 件）。

```bash
python tools/buildings/make_props_atlas.py                                   # 道具貼圖（改咗畫法先要重跑）
python tools/buildings/build_open.py tools/buildings/data/11-NW-19D_open.json
```

- `data/11-NW-19D_open.json`：休憩處（範圍、樹、花槽、長椅、街燈、入口、牌）、街市（搵邊條街、v 範圍）、圍欄（範圍、內縮）
- 輸出 `out/11-NW-19D-open/`，格式同大廈包一樣（可以經後台匯入）；`kind`：地面 = `decal`，其他 = `prop`（有 `COL_` 碰撞、唔淡出）
- 街市檔會自己搵兩邊路邊、喺交界斷開；有大廈嘅街段（`builtFrom`）唔會圍，後巷照行得
- `builtFrom` 而家指向 `bake_city.py` 嘅 `out/11-NW-19D-city/footprints.json`：±150m 入面每個街段都有真實大廈，
  成個街段冇樓先會自動圍（而家冇）
- 有樓嘅街段入面嘅空地**唔會自動圍**（底圖將部分行人街，例如豉油街一帶，都當 `walk`，自動搵會連街都圍埋）；
  逐塊對過航拍圖先寫入 `vacant.lots`：廣華醫院範圍、球場、矮屋群、空置地盤、有樹空地。
  真大廈砌好之後先發現嘅長條花園（登打士街南，家樂坊隔籬）做咗休憩處 C
- 貼圖 `atlas/hk_props_atlas.webp`（草、碎石、公園地磚、樹葉、帆布、貨品、綠色鐵檔……），材質 `doubleSided`（幼欄杆、帆布兩面都見）
- lookdev：`open=1`，`tu`/`tv` 用街道座標定鏡頭目標，預設 I 休憩處 / J 街市檔 / K 舊圍欄（試點包）/ L 鳥瞰

已知限制：大廈包嘅斜邊圍欄要切好多粒碰撞方塊（而家 VL_H 醫院範圍有 881 粒、PK_C 有 189 粒），因為客戶端只用每粒方塊嘅本地外框。

## 真實大廈 + 彌敦道地標（`bake_city.py`，寫實版）

![對比](preview/compare_city.jpg)

之前 `claude/inspiring-turing-8qpmvm` 分支已經用地政總署 3D 數據砌過出生點 200m 內嘅大廈（`extract_gov.py` → `bake_gov.py`，
港漫外牆、直接寫入底圖），但**地標同普通住宅一模一樣**（信和中心、荷李活商業中心都係一式窗格）。
今次保留佢嘅體量抽取（形狀、高度冇問題），改做寫實貼圖，再逐棟特製彌敦道地標：

```bash
# 地政總署 3D 數據：repo 根目錄 11-NW-19D.zip 嘅 BUILDING/ 解壓去 tools/buildings/source/11-NW-19D（已 gitignore）
python tools/buildings/extract_gov.py tools/buildings/source/11-NW-19D --radius 215   # → data/11-NW-19D_gov.json
python tools/buildings/make_atlas_real.py      # 寫實 atlas 上半（改咗畫法先要重跑）
python tools/buildings/make_atlas_city.py      # → atlas/hk_real_city_atlas.webp（2048×4096）+ real_city_layout.json
python tools/buildings/bake_city.py            # → out/11-NW-19D-city/city.glb、footprints.json、report.json、plan.png
python tools/buildings/bake_city.py --hscale 0.55   # 照比例壓縮版 city_h55.glb（唔入 git，lookdev 比較用）
python tools/buildings/bake_city.py --game         # 仿原裝樓高版 city_game.glb（唔入 git，lookdev city=game）
python tools/buildings/bake_city.py --bake-map     # 寫入遊戲底圖（樓高用設定檔 gameHeight）
python tools/buildings/bake_ground.py              # 遊戲底圖路面換寫實貼圖（同上一句次序唔拘，重覆跑冇問題）
python tools/buildings/bake_props.py               # 街道雜物預覽 props.glb（唔入 git，lookdev props=1）
python tools/buildings/bake_props.py --bake-map    # 街道雜物寫入遊戲底圖（要先有 footprints.json 同 packages/shared build）
python tools/buildings/build_open.py tools/buildings/data/11-NW-19D_open.json   # 大廈變咗要重跑（判斷邊度要圍）
```

- **範圍**（`data/11-NW-19D_city.json` 嘅 `roi`）：出生點 ±150m，街段中心喺範圍入面就成個街段一齊砌 → 170 棟（223 筆政府記錄）
- **一般大廈**：舊版嘅合併、切馬路、臨街／後巷／隔籬判斷照用；外牆喺款式家族入面揀最接近真實牆色（`data/11-NW-19D_facades.json`，
  由政府外牆相片抽）嘅寫實款；裙樓 = 30m 以下、面積夠大嘅最高一級
- **彌敦道臨街面**（`nathan`：中線 u ≈ -11.9）：大型霓虹直招牌（2m × 8m）、裙樓頂（或者矮樓天台）鐵架廣告牌（正面廣告、背面鐵皮、三支腳）、
  一半裙樓用燈箱廣告外牆（每層錯開一格）
- **地標**（`landmarks`，按政府編號對）：信和中心、潮流特區、彌敦中心、總統商業大廈、荷李活商業中心、家樂坊、銀城廣場、
  駿盈中心、高氏大樓、恒隆大廈、東華三院文物館。位置由 OpenStreetMap 大廈名／門牌對；外觀參考 Wikimedia Commons 相片：
  - 信和中心：粉桃色瓷磚 + 每 6m 壁柱 + 深色橫窗；深灰麻石裙樓，每層漫畫／電玩／模型燈箱；裙樓頂廣告牌；「信和中心」直招牌
  - 潮流特區：白色六角板裙樓 + 直坑紋段、「潮流特區 TRENDY ZONE」橫招牌；彌敦中心：金啡色玻璃幕牆
  - 總統商業大廈：米白紙皮石方窗；荷李活商業中心：灰色橫條窗；家樂坊：白鋁板橫窗 + 綠化牆裙樓 + 橫招牌
  - 東華三院文物館（廣華醫院舊大堂）：米黃牆紅柱、綠琉璃瓦四坡頂、牌匾（特別砌法，唔用一般體量）
  - 招牌、廣告全部用虛構店名（金豪珠寶、名錶專門店……），唔用真實商標；只有大廈名係真
- **輸出**：一個 GLB，每棟一個 `B<政府編號>` node，全部共用一個材質、一張 2048×4096 貼圖；座標同底圖一樣，
  `--bake-map` 就直接寫入 `packages/client/public/maps/11-NW-19D.glb`（見下面「遊戲底圖」）
- **面數**：外牆一般 ≤ 1000、地標 ≤ 1600（多咗招牌、廣告牌），超過就逐級減細節；天台另計（每棟最多 16 件）。遊戲版連天台最多 2507、平均 455、合共約 7.7 萬
- **lookdev**：`city=1`（實際樓高）/ `city=h55` / `city=game`（遊戲用嘅仿原裝樓高）；有 city 時預設唔載試點包；`persp=1` 透視街景（`fov`、`dist`、`ty`）；
  預設 M 信和中心 / N 樓高 55% / O 總統／荷李活 / P 登打士街口 / Q 家樂坊 / R 東華三院文物館 / S 鳥瞰

### 街道同天台雜物（`bake_props.py`、`roof_clutter.py`）

![改之前 vs 而家](preview/game_clutter.jpg)

- **天台**（`roof_clutter.build_roofs`，`bake_city.py` 自動叫）：地台凹落 0.85m、四邊女兒牆；按大廈類型（寫字樓／住宅）揀冷氣機、冷卻塔、風喉、水箱、
  梯屋、鐵皮屋、天線、晾衫、花盆。鏡頭淨係望到頂、西、南三面，所以其他面唔畫。廣告牌位置會留空。擺法由政府編號決定，重跑一樣
- **街道**（`bake_props.py`）：沿真實路邊擺街燈（約 19m 一支）、欄杆、街名牌（真街名）、交通燈、垃圾桶、電箱等；女人街排檔照通菜街真實位置，四檔一組，組同組之間行得過；
  休憩處嘅樹、長椅、草地讀 `data/11-NW-19D_open.json`。道具約真實 1.5 倍大，因為角色有 3.4m 高
- 避開：任務 NPC、設施、速遞、地盤中心同行人路線（由 `packages/shared/dist` 讀）。**改咗任務位、設施或者 `ambientLanes.ts` 之後要重跑 `bake_props.py --bake-map`**
- 底圖 node：`IP_` 道具（冇碰撞、點擊穿過）、`IC_` 隱形碰撞方塊（只限大件）、`IS_` 貼地影，40m 一格；`ChunkLoaderSystem.setupStreetProp` 按名處理
- 貼圖：天台喺 `atlas_roof.py`（併入大廈貼圖）、道具喺 `make_props_atlas.py`；新區塊一定要加喺最尾，次序變咗之前嘅隨機花紋會跟住變

### 遊戲底圖（`--bake-map`，已喺真遊戲試過）

![之前 55% vs 仿原裝樓高](preview/game_height_orig.jpg)

- 底圖 `11-NW-19D.glb` 而家有 1 個地形 node + 170 個 `B<政府編號>` node，再加街道雜物 `IP_` / `IC_` / `IS_`（合共 11.7MB，大廈約 7.7 萬、道具連影約 4.7 萬三角面）。`ChunkLoaderSystem` 照名首字母當大廈：有碰撞、擋住玩家會淡出
- 樓高用 `gameHeight`（仿原裝，上圖下排）：地舖以上 = rise × (1 − e^(−(H − 4.5) / scale))，高低次序唔變，最高約 7 個角色高（角色 3.4m）。
  由原裝 client 地圖砌返旺角街景量到：原裝大廈中位數 5.7 個角色高、最高 7.8 個，畫面 34% 係街。之前照比例 × 0.55，170 棟有 63 棟高過原裝最高嗰棟，
  畫面得 3% 睇到街（唔計淡出）；而家 0 棟、11%
  - 一層 3.9m（`floorH`；原裝一層 = 1.16 個角色高），窗同外牆貼圖一齊放大（`texScale`）
  - 大廈類型、裙樓、招牌用**真實樓高**判斷（`reshape` 嘅 `real`），唔係成區塔樓都會變咗做唐樓；直招牌掛唔落就縮細；天台梯屋最少高過天台 1.2m
- 正式 Firestore 發佈快照 `map_snapshots/HongKong` 入面仲有 51 個 `11-NW-19D-pilot` 擺放（試點包），會同真樓重疊；`MapOverrideSystem` 見到 chunk 底圖有 B node 就跳過同 chunk 嘅 `-pilot` add（console：「跳過 51 個舊試點擺放」）。快照其餘 35 個 delete 指向舊底圖 `…A0` 名，唔會刪到新大廈
- **寫實路面**（`bake_ground.py`，設定喺 `data/11-NW-19D_city.json` 嘅 `ground`）：行人路 Tiles038、馬路 Asphalt015，UV 按世界座標（先減出生點原點，保住 float32 精度）重新計、轉 10° 對正街道；舊紅磚貼圖同舊 UV 清走（底圖 8.1 → 7.2MB）。遊戲平光下 lookdev 嘅灰色方磚同灰色天台撈埋，所以行人路用暖啡 [0.92, 0.76, 0.62]、馬路壓暗到 0.45（真遊戲比較過）。`11-NW-19B` 係地政總署航拍相地形，冇 walk / road 材質，冇改

  ![真遊戲路面：之前紅磚 vs 寫實](preview/game_ground.jpg)

- 試過：出生點沿彌敦道東邊行人路南北各行 200m 冇卡；向東 3.6m 撞彌敦中心、向西過馬路 22m 撞對面；170 棟冇一棟被隱藏
- 本機試玩唔使登入：`npx tsx src/index.ts`（packages/server，冇 service account 就唔寫 Firestore），`VITE_SERVER_URL=ws://localhost:2567 npx vite`（packages/client），開 `http://localhost:5173/?devlogin=測試員`（只限 vite 開發模式 + localhost，唔經 Firebase Auth、唔會開帳戶；每個分頁有自己 ID，開幾個分頁唔會互相踢）
- lookdev：底圖而家本身有大廈，載咗 `pack` 或 `city` 就自動收埋底圖大廈；預設 T（`pack=none`）= 遊戲而家嘅樣

已知限制：

- 遊戲鏡頭由西南面望，彌敦道東邊嘅地標正面睇得到，但實際樓高之下前面一排塔樓會成棟淡出，街道好難睇清楚；
  遊戲底圖已經用 55%。舊分支有「擋住玩家嘅大廈切到地舖高度」（`BuildingOcclusionSystem`），未搬過嚟；而家淡出仍然係成棟 20% 透明，幾棟疊埋會朦
- 地圖編輯器（dashboard）冇加跳過試點嘅規則，喺後台睇會見到重疊；長遠應該喺後台停用嗰 51 個擺放再重新發佈
- 遊戲底圖有休憩處嘅樹、長椅、草地同女人街排檔，但未有空置地盤嘅圍欄碎石（仍然只係 `out/11-NW-19D-open/` 獨立 GLB，lookdev 先見到；圍欄會攔住兩個任務位）
- 潮流特區（580A）同彌敦中心（580G-K）係按門牌次序同相片推斷邊棟係邊棟；創興廣場等西邊大廈對唔到政府編號，未做特製
- 信和中心頂嘅圓形塔冠、潮流特區嘅弧形外牆冇砌（體量照政府數據，只換貼圖同加件）
- 貼圖 2048×4096：顯示記憶體約 43MB（連 mipmap），手機可能要減半

## 擴展到成個 11-NW-19D 之前要諗嘅嘢

試點 51 棟 GLB 合共約 6MB（大部分係每個 GLB 各自嵌住嘅 atlas，約 110KB），全部存入 Firestore。
成張地圖估計有幾百棟，每位玩家入地圖要下載幾十 MB、讀幾百個 Firestore 文件。到時建議二揀一：

1. **貼圖改用外部檔案**（GLB 只剩幾十 KB）：客戶端同編輯器載入資產時要畀 `rootUrl`
2. **直接併入底圖 GLB**（`B` 字頭節點）：靜態檔由 Cloudflare 免費供應，唔使 Firestore，地圖編輯器照樣可以改
