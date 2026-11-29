# 後台地圖編輯器 — 製作計劃與進度

> 目的：在後台（dashboard）製作一個 Map Editor，讀取現有地圖、編輯地圖上的大廈與
> props（移走 / 移動 / 旋轉 / 縮放 / 替換 / 新增），並讓遊戲客戶端套用這些編輯。
>
> 最後更新：2026-06-19

---

## 進度總覽 (TODO)

| 階段 | 內容 | 狀態 |
|---|---|---|
| **P0** | 驗證：mesh 命名唯一性、GLB 格式、Storage 就緒 | ✅ 已完成 |
| **P1** | 後台 3D 檢視器：載底圖 → 渲染 → 射線點選大廈/props → 高亮 + Inspector 顯示 | ✅ 已完成 |
| **P2** | 操作既有：移走 / 移動 / 旋轉 / 縮放 + GizmoManager + 寫 `map_overrides` | ✅ 已完成 |
| **P3** | 資產庫：後台選檔上載 GLB 到 Storage + 縮圖 + `building_assets` CRUD | ✅ 已完成 |
| **P4** | 替換 / 新增：從資產庫挑模型放到地圖 | ✅ 已完成 |
| **P5** | 客戶端 `MapOverrideSystem`：讀取並套用全部 override（含碰撞/遮擋修補） | ✅ 已完成 |
| **P6** | 收尾：可編輯數值、啟用/停用 override、管理員權限 | ✅ 已完成 |
| **P7** | 量產基礎：資產快取、遮擋群組 `groupId`、資產用途 `kind` | ✅ 已完成 |
| **P8** | 編輯器可用性：列表多選編組、載入誤報、縮圖、刪除保護 | ✅ 已完成 |
| **P9** | 按實際地圖產生大廈（tools/buildings）+ 大廈包匯入；碰撞方塊跟旋轉、`COL_`、共用貼圖；政府真實大廈併入底圖 | 🔄 11-NW-19D 出生點 200m（275 棟） |

> 狀態圖例：⬜ 未開始 ／ 🔄 進行中 ／ ✅ 已完成
>
> **每完成一個階段，更新上表狀態，並在文末「進度紀錄」補一筆。**

---

## 鎖定的設計決定

- **呈現方式**：dashboard 內用 Babylon.js 真實 3D 檢視器（套件已具備，無需新增依賴）。
- **儲存機制**：Firebase 覆蓋層 — 原始 GLB **永不修改**，所有編輯以「指令」記錄在 Firestore，客戶端載入地圖後再套用。可隨時還原、可版本化。
- **能力**：移走 / 移動 / 旋轉 / 縮放既有大廈與 props ＋ 替換成上載的模型 ＋ 新增建築。
- **範圍 v1**：只做主地圖 chunks（`manifest.chunks`）。Prison 等室內場景命名不符規範、無法靠名稱定址，暫不支援。
- **底圖 GLB 來源**：維持靜態檔，由現有 Cloudflare Pages 免費供應，後台用網址 `fetch` 載入，**不佔 Firebase Storage 額度**。
- **上載資產來源**：後台選檔 → 上傳 **Firebase Storage**（`building-assets/` 路徑）+ 縮圖；metadata 存 Firestore `building_assets`。
- **大廈識別碼**：`chunkId:meshName`（P0 已驗證主地圖 mesh 名稱唯一，無需雜湊備援）。

---

## P0 驗證結論

| 項目 | 結果 |
|---|---|
| 大廈識別碼穩定性 | ✅ 主地圖 chunks 的 `B`/`T`/`I` mesh 名稱唯一（如 `B356181964601063A0`），`chunkId:meshName` 可直接當 key |
| GLB 格式 | ✅ 無 Draco，標準 glTF loader + `EXT_texture_webp` 即可載入；node 帶 `translation`，transform 覆蓋可乾淨套用 |
| 座標系 | ✅ 巨大原始世界座標（百萬級，非置中）→ 必須用真實 3D 檢視器，原 2D `MapPositionPicker` 不適用 |
| Firebase Storage | ✅ 後台 `firebase/config.ts` 已初始化並匯出 `storage`，可直接做選檔上載 |
| Prison 場景 | ⚠️ Sketchfab 匯出、254 node、名稱大量重複（`BED` x12 等）且 `B` 前綴會誤判（床被當建築）→ v1 排除 |

**檢測檔案**：`packages/client/public/maps/{11-NW-19D,11-NW-19B,Prison}.glb`
- `11-NW-19D`：5 大廈 + 3 props + 1 地形，名稱全唯一（主要內容）
- `11-NW-19B`：僅 1 塊地形，無大廈
- `Prison`：室內場景，命名不可靠（排除）

---

## 系統架構與資料流

```
底圖 GLB（靜態, Cloudflare Pages, 免費, 不佔額度）
        │ fetch
        ▼
後台 MapEditor3D ──選檔上載──► Firebase Storage (building-assets/*.glb, 小檔)
        │                              │
        │ 寫編輯指令                     │ metadata
        ▼                              ▼
Firestore: map_overrides          Firestore: building_assets
        │
        │ 客戶端載完底圖後讀取並套用
        ▼
遊戲 client: MapOverrideSystem
  （隱藏/變換既有 mesh、載入資產、補回碰撞與遮擋）
```

**核心原則**：原始 GLB 永不修改。編輯 = 一筆筆 override 指令疊加在底圖上。

---

## 資料模型（Firestore）

### `building_assets` — 上載的建築資產
| 欄位 | 說明 |
|---|---|
| `id` | 文件 ID |
| `name` | 顯示名稱 |
| `glbPath` | Firebase Storage 路徑（`building-assets/xxx.glb`） |
| `thumbnailUrl` | 縮圖網址 |
| `category` | 分類（住宅/商業/幫派…） |
| `defaultScale` | 預設縮放 |
| `tags` | 標籤 |
| `createdAt` | 建立時間 |

### `map_overrides` — 每筆 = 一個編輯動作
| 欄位 | 說明 |
|---|---|
| `id` | 文件 ID |
| `mapName` | 所屬地圖（如 `HongKong`） |
| `chunkId` | 所屬 chunk（如 `11-NW-19D`） |
| `targetBuildingKey` | 被操作的原始物件識別碼 = `chunkId:meshName` |
| `action` | `delete` ／ `transform` ／ `replace` ／ `add` |
| `assetId` | 指向 `building_assets`（`replace` / `add` 用） |
| `transform` | `{ position:{x,y,z}, rotation:{x,y,z}, scale:{x,y,z} }` |
| `isActive` | 是否生效（可停用以還原） |
| `createdAt` / `updatedAt` / `updatedBy` | 稽核欄位 |

**action 對應客戶端行為**
| action | 客戶端動作 |
|---|---|
| `delete` | `mesh.setEnabled(false)` 隱藏既有 mesh |
| `transform` | 改既有 mesh 的 position / rotation / scale |
| `replace` | 隱藏原 mesh，於原位載入 `assetId` 的 GLB + 套 transform |
| `add` | 於指定位置載入 `assetId` 的 GLB |

---

## 要新增的檔案（規劃）

### dashboard（`packages/dashboard/main`）
| 層 | 檔案 | 職責 |
|---|---|---|
| 型別 | `src/types/map.ts` | `BuildingAsset`、`MapOverride` 介面 |
| 服務 | `src/lib/map/asset-service.ts` | 資產 CRUD + Storage 上載 + 縮圖 |
| 服務 | `src/lib/map/override-service.ts` | 覆蓋層 CRUD（仿 `lib/npc/instance-service.ts`） |
| 頁面 | `src/app/map/page.tsx` | 選地圖進編輯器 |
| 頁面 | `src/app/map/assets/` | 資產庫 CRUD + 上載 GLB |
| 元件 | `src/components/map/MapEditor3D.tsx` | 核心 3D 場景：載 GLB、射線選取、GizmoManager |
| 元件 | `src/components/map/BuildingInspector.tsx` | 右側面板：替換 / transform / 刪除 |
| 元件 | `src/components/map/AssetPicker.tsx` | 從資產庫挑模型 |

### client（`packages/client`）
| 檔案 | 職責 |
|---|---|
| `src/systems/MapOverrideSystem.ts` | 在 `SceneManager.initialize()` 載完 chunks 後讀取並套用 override |

---

## 各階段細節

### P1 — 後台 3D 檢視器（唯讀）
- 以 `@babylonjs/core` + `@babylonjs/loaders/glTF` 在 React 元件中建立 Babylon 場景。
- `fetch` 底圖 GLB（沿用客戶端分類邏輯：`B`=大廈、`I`=props、`T`=地形）。
- 滑鼠射線點選 → 高亮選中 mesh → Inspector 顯示名稱、座標、包圍盒。
- 產出：可瀏覽地圖、可選取物件。

### P2 — 操作既有物件
- 整合 Babylon **GizmoManager**（移動/旋轉/縮放手柄）。
- 「移走」= 寫 `delete` override；「移動/旋轉/縮放」= 寫 `transform` override。
- 編輯器即時套用 override 呈現結果。
- 產出：後台可編輯既有大廈/props 並存檔。

### P3 — 資產庫
- 後台 `<input type="file">` 選檔 → `uploadBytes()` 上傳到 Storage `building-assets/`。
- 自動產生縮圖（可用 Babylon 離屏渲染擷圖）。
- `building_assets` 的 CRUD 頁面。
- 產出：可累積可替換/新增用的建築素材。

### P4 — 替換 / 新增
- Inspector 加「替換」：選資產 → 寫 `replace` override。
- 「新增」：從資產庫拖入 → 寫 `add` override。
- 產出：完整編輯能力。

### P5 — 客戶端套用
- `MapOverrideSystem` 讀 `map_overrides`（依 `mapName`/`chunkId`）。
- 依 action 套用；replace/add 載入的 mesh 要**補回** `checkCollisions`、`isPickable`、`metadata.type="building"`，並註冊進 `BuildingOcclusionSystem`。
- 產出：遊戲內看到編輯結果，碰撞與遮擋正常。

### P6 — 收尾
- override 還原 / 停用（`isActive`）。
- 管理者權限驗證（地圖編輯影響全服）。
- 編輯器內「最終效果預覽」（套用所有 active override）。

---

## 已知風險與注意事項

1. **Prison 等室內場景**：命名不可靠，v1 不支援。日後若要支援，需以「名稱 + 包圍盒中心雜湊」當識別碼。
2. **資產規格一致性**：上載的建築 GLB 座標系/原點/縮放需與現有地圖一致，否則放上去會歪或大小不對。
3. **Storage 容量**：免費約 5GB。底圖維持靜態檔不佔額度；只有上載的小建築佔用。日後若不足可改用 Cloudflare R2（免費 10GB、無下載流量費）。
4. **底圖跨來源讀取**：後台從 Cloudflare Pages 網址 fetch 底圖 GLB 需處理 CORS。
5. **碰撞/遮擋修補**：replace/add 進來的 mesh 必須補齊原本的設定，否則玩家會穿牆或透明遮擋失效。

---

## 進度紀錄

- **2026-06-19** — P0 完成。驗證主地圖 mesh 命名唯一、GLB 無 Draco、Firebase Storage 就緒；確立完整設計決定並建立本計劃文件。
- **2026-06-21** — P1 完成。後台新增 `/map` 地圖編輯器頁面（側欄已掛入口）：
  - `src/types/map.ts`：型別 + `classifyMeshName` / `buildObjectKey`
  - `src/lib/map/map-loader.ts`：從 `NEXT_PUBLIC_MAP_BASE_URL` 載入 manifest 與 GLB
  - `src/components/map/MapEditor3D.tsx`：Babylon 3D 場景，載入 chunk、依名稱分類、射線點選 + 黃色高亮
  - `src/components/map/BuildingInspector.tsx`：右側面板顯示選中物件（名稱/類型/區塊/key/位置/旋轉/縮放/尺寸）
  - 中英文語系與 `.env.example` 已更新。
  - 已通過 `tsc --noEmit`。**瀏覽器實機驗證待辦**：需先把 `NEXT_PUBLIC_MAP_BASE_URL` 指向有在執行的地圖來源（本地預設 `http://localhost:5173/maps`，即 client `npm run dev:client`）。

- **2026-06-21** — P2 完成。既有物件編輯（移動/旋轉/縮放/移走）+ Firestore：
  - `src/lib/map/override-service.ts`：`map_overrides` 的 Firestore CRUD（仿 instance-service）
  - `MapEditor3D.tsx`：整合 `GizmoManager`（移動/旋轉/縮放）、拖曳即時回報 transform、
    依 `overrides` 調和場景（transform 套用、delete 隱藏、無 override 還原原始）
  - `BuildingInspector.tsx`：操作模式切換、即時 transform、儲存/移走/還原、狀態徽章
  - `app/map/page.tsx`：載入該 chunk 的 overrides、儲存/移走/還原寫入 Firestore
  - 中英文語系新增 `map.editor.*` / `map.status.*`
  - 已通過 `tsc --noEmit` 與 `next build`（含 /map 路由）。
  - **資料寫入待你以真實 Firebase 環境實測**（需 Firestore 規則允許後台寫入 `map_overrides`）。

- **2026-06-21** — P3 完成。建築資產庫（上載 + 縮圖 + CRUD）：
  - `src/lib/map/asset-service.ts`：`building_assets` Firestore + Storage CRUD
    （GLB 存 `building-assets/`、縮圖存 `building-thumbnails/`）
  - `src/lib/map/thumbnail.ts`：離屏 Babylon 渲染自動產生 GLB 縮圖（動態 import，SSR 安全）
  - `src/app/map/assets/page.tsx`：選檔上載（檔名/分類/縮放/標籤）、縮圖網格、編輯、刪除
  - 側欄改為「地圖管理」群組（地圖編輯器 + 建築資產）
  - `BuildingAsset` 型別調整為 `glbUrl` + `storagePath`，新增 `BuildingAssetInput`
  - 中英文語系新增 `nav.mapEditor/mapAssets`、`map.assets.*`
  - 已通過 `tsc --noEmit` 與 `next build`。
  - **待真實 Firebase 實測**：上載需 Storage 規則允許寫入 `building-assets/`、`building-thumbnails/`。

- **2026-06-21** — P3 修正。上載卡在 "Uploading..." 幾分鐘的問題：
  - 改為「先上傳 GLB 成功才寫完整 doc」（避免 Storage 失敗留下半成品 doc）
  - Storage 操作加逾時 + 縮短 `maxUploadRetryTime`（~20s 內就失敗並顯示真正錯誤）
  - 縮圖改為非阻斷（GLB 上傳完資產即建立，縮圖另外嘗試）
  - 上載錯誤訊息會附帶實際原因，方便診斷（多半是 Storage bucket 設定或安全規則）

- **2026-06-21** — P3 改儲存後端（免費方案無 Firebase Storage）。改為 **Firestore-only**：
  - GLB 以 base64 分塊存子集合 `building_assets/{id}/chunks/{index}`（每塊 <1MB）
  - 縮圖改 JPEG，以 data URL 存在 `building_assets` 文件
  - `asset-service` 移除所有 Storage 呼叫，改用 `writeBatch` 寫入；新增
    `loadGlbObjectUrl(id)` 供 P4/P5 重組成 object URL 載入
  - 上載大小上限 10MB（`MAX_ASSET_BYTES`），超過前端擋下
  - `BuildingAsset` 型別：移除 `glbUrl/storagePath/thumbnailPath`，新增 `mimeType/chunkCount`
  - 已通過 `tsc --noEmit` 與 `next build`。**完全免付費、用現有 Firestore 即可。**

- **2026-06-21** — P4 完成。替換 / 新增：
  - `MapEditor3D`：用 `loadGlbObjectUrl` 從 Firestore 載入資產 GLB，掛在容器
    TransformNode 下並 parent 到底圖 `__root__`（與既有大廈共用 local 座標）；
    依 overrides 調和 replace（隱藏原 mesh + 顯示資產）與 add（新增資產實例），
    可點選、gizmo 移動/旋轉/縮放、即時回報 transform
  - `AssetPicker.tsx`：從資產庫挑模型（縮圖網格）
  - `BuildingInspector`：新增「替換成資產／更換資產」、replaced/added 狀態、
    新增物件的「刪除此建築」
  - `app/map/page.tsx`：載入 assets、「新增建築」按鈕、replace/add 寫入 `map_overrides`，
    儲存時保留 replace/add 的 action
  - 中英文語系新增 `map.status.replaced/added`、`map.editor.replace/changeAsset/addBuilding/deleteBuilding`
  - 已通過 `tsc --noEmit` 與 `next build`。
  - **待瀏覽器實測**：替換/新增的初始擺放位置與朝向可能需用 gizmo 微調（座標/朝向
    在編輯器與客戶端會一致）；縮圖空白仍為已知小問題。

- **2026-06-22** — P4 座標修正 + 診斷：
  - 改以「物件節點」(底圖 `__root__` 直接子節點，帶真實座標) 為操作單位，
    取代先前誤用的 primitive mesh（本身 0,0,0）→ 修正既有大廈顯示真實座標、
    replace 預設放回原位
  - 新增建築預設放到目前鏡頭焦點（視角中央）
  - 雙擊物件 → 鏡頭拉近至該模型實際大小（hierarchy bounding）
  - 物件列表 + 點選聚焦 + 載入失敗診斷

- **2026-06-22** — P5 完成。遊戲客戶端套用 override：
  - `client/src/systems/MapOverrideSystem.ts`：載完 chunks 後從 Firestore 讀
    `map_overrides`（依 chunkId），套用 delete（隱藏節點）/ transform（套 local
    transform）/ replace（隱藏原節點 + 載資產）/ add（載資產）；資產 GLB 從
    `building_assets/{id}/chunks` 重組 object URL 載入；新增/替換的 mesh 補上
    `checkCollisions`、`isPickable`、`metadata.type=building`、材質複製，並註冊進
    `BuildingOcclusionSystem`
  - `FirebaseService.getApp()`、`SceneManager.getOcclusionSystem()` 對外暴露
  - `main.ts`：`sceneManager.initialize()` 完成後呼叫 `mapOverrideSystem.apply()`
  - 客戶端不平移地圖；override.transform 為節點 local 座標，掛在該 chunk __root__
    下套用即對齊原始世界座標（與後台一致）
  - 已通過 client `tsc --noEmit`（需先 build shared）與 `vite build`。
  - **端到端待實測**：在後台編輯並儲存後，進遊戲應看到移走/移動/替換/新增生效。

- **2026-06-22** — P6 完成：
  - Inspector 的位置/旋轉(度)/縮放改為可手動輸入，即時套用到 3D 並可儲存
  - override 可啟用/停用（isActive），停用不刪除、遊戲端不套用；列表/Inspector 顯示「已停用」
  - 管理員權限：Firebase Auth（Google 登入）+ `NEXT_PUBLIC_ADMIN_EMAILS` email 白名單，
    `AuthProvider` + `AuthGate` 包住整個後台；側欄顯示登入帳號與登出
  - 已通過 `tsc --noEmit` 與 `next build`
  - 後續安全強化：應在 Firestore/Storage 規則層強制管理員（前端閘門僅第一層）

- **2026-07-30** — P7 完成：量產資產的三項基礎（資產快取 / 遮擋群組 / 資產用途）。
  為「同一款大廈在地圖上重複擺放數十至數百次」做準備，三者互相獨立：

  **1. 資產快取（Firestore 讀取額度）**
  - `MapOverrideSystem` 新增 `assetCache: Map<assetId, Promise<CachedAsset>>`，
    同一份資產只下載一次；快取 Promise 本身令並行請求共用同一次下載，
    失敗時移除快取項以便重試
  - 原本每筆 override 都要 `getDoc`(metadata) + `getDocs`(全部 base64 分塊)。
    以 2MB GLB（約 4 個分塊）計，每次擺放 5 個 document read，
    擺 100 棟 = 每位玩家每次入地圖 500 個 read；免費額度 50,000/日
    約 100 位玩家就用盡。改動後同款資產只算一次
  - 新增 `clearAssetCache()` 供切換地圖時釋放

  **2. 遮擋群組 `groupId`**
  - `BuildingOcclusionSystem.addBuildingMesh(mesh, groupId?)` 加可選參數；
    省略時維持原本以 mesh 名稱推導（`extractBuildingBaseName`）
  - **修正既有 bug**：群組原本純以 mesh 名稱推導，而同一份資產的多個實例
    mesh 名稱完全相同 → 全地圖同款大廈被併成一組，走到其中一棟後面會令
    其餘同款大廈一齊變透明。`MapOverrideSystem` 現時一律傳入
    `ov.groupId || ov.targetBuildingKey`（後者每筆唯一），預設各自獨立
  - `MapOverride` 新增可選欄位 `groupId`；填相同值的實例會被當成同一棟大廈
    一齊淡出，供「地舖層與上層樓層分開擺放」使用
  - 後台 Inspector 新增「遮擋群組」輸入框（只對 replace / add 的資產實例顯示，
    底圖大廈仍靠 mesh 名稱分組）。儲存時寫入空字串而非 `undefined`，
    否則 `removeUndefinedFields` 會令使用者無法清除已設定的群組

  **3. 資產用途 `kind`**
  - `BuildingAsset` 新增可選欄位 `kind`：`building`（預設）/ `prop` / `decal`
  - 客戶端依 kind 分流：

    | kind | 可選取 | 方塊碰撞體 | 參與遮擋 | 深度偏移 |
    |---|---|---|---|---|
    | `building`（預設） | ✅ | ✅ | ✅ | — |
    | `prop` | ✅ | ✅ | ❌ | — |
    | `decal` | ❌ | ❌ | ❌ | ✅ `zOffset = -2` |

  - `decal` 用於貼地平面（路面箭嘴、斑馬線、渠蓋等）：不可點選以免擋住
    點擊地面移動、不加碰撞、不參與遮擋（否則玩家走過去時斑馬線會變透明）、
    並套用 polygon offset 避免與路面 z-fighting
  - 後台資產庫的上載與編輯表單新增「用途」選單
  - **舊資料相容**：`kind` 留空一律當成 `building`，行為與改動前完全相同

  - 已通過 client `tsc --noEmit` + `vite build`、dashboard `tsc --noEmit` + `next build`
  - **待實測**：資產快取的效果需在真實 Firebase 環境以多個同款實例驗證；
    `decal` 的深度偏移數值可能需按實際路面高度微調

- **2026-07-30** — P8：編輯器可用性四項修正。

  **1. 列表多選 + 遮擋群組管理**
  - 物件列表每行加勾選框（只有資產實例可勾，底圖大廈靠 mesh 名稱分組）
  - 選取後可「建立群組」（自動產生不重複名稱）、「移出群組」
  - 群組面板列出所有群組與成員數，可重新命名（改名 = 更新全部成員的
    `groupId`）或解散；行內顯示所屬群組徽章

  **2. 「已儲存但未在場景顯示」誤報**
  - 成因：`reconcileInstances()` 只在整個迴圈跑完才呼叫一次 `emitObjects()`，
    但資產要逐塊從 Firestore 取回，載入期間所有實例都不在 `objects` 裡
    → 被判定為載入失敗。實際上只是仍在載入
  - 修正：成功載入即逐個 `emitObjects()`，列表隨進度填入；新增
    `onInstanceStatusChange` 回報 loading / failed，警告只列出編輯器明確
    回報失敗的項目，並顯示真正的錯誤訊息；載入中改以進度文字呈現

  **3. 資產庫縮圖一片灰色**
  - 成因：`generateGlbThumbnail` 連續呼叫四次 `scene.render()`，但 shader
    編譯與貼圖上傳都是非同步的，同一個 tick 內材質未 ready，Babylon 會
    略過該 mesh，結果只擷取到 `clearColor`
  - 修正：先 `await scene.whenReadyAsync()`（10 秒上限），再跨
    `requestAnimationFrame` 渲染數幀才擷圖

  **4. 阻止刪除仍在使用的資產**
  - `MapOverrideService.getByAsset(assetId)` 查出所有引用該資產的 override
  - 資產庫刪除前先檢查，仍在使用則擋下並顯示使用處數量與所屬 chunk
  - 原本可直接刪除，客戶端之後會找不到資產，該位置變成空白且只在
    console 留下警告，很難追查

  **另**：後台 `loadGlbObjectUrl` 補上與客戶端相同的 GLB 快取
  （同一資產只下載一次），這也是編輯器載入慢、進而觸發第 2 項誤報的主因。

  - 已通過 dashboard `tsc --noEmit` 與 `next build`
  - **待實測**：縮圖修正需以真實 GLB 確認；群組操作需在真實 Firebase 環境驗證

- **2026-10-20** — P9：按實際地圖產生大廈 + 大廈包匯入（11-NW-19D 試點 51 棟）。
  詳見 `tools/buildings/README.md`。

  **1. 產生器 `tools/buildings`**：航拍圖描輪廓（本地街道座標）→ 每棟一個 ≤1000 三角面嘅
  港漫風格 GLB + `manifest.json`（擺放 transform = chunk `__root__` 本地座標，即 glTF 嘅
  `(E, y, -N)`，旋轉 y = 街道網格角度 10°）。

  **2. 後台「匯入大廈包」**（建築資產頁）：一撳載入內建大廈包（`copy-maps.mjs` 將
  `tools/buildings/out` 複製去 `public/building-packs`），或者自己揀 manifest + GLB →
  建立資產 + `add` 覆蓋，key 固定為 `add:<packId>:<id>`，重新匯入只處理有改動嘅大廈；
  可選完成後發佈快照。

  **3. 客戶端 `MapOverrideSystem`**
  - 碰撞方塊改為跟擺放旋轉（之前用世界 AABB，斜街上嘅資產會擋住行人路）；
    方塊仍放頂層而唔掛 container：chunk `__root__` 有鏡像縮放，冇材質嘅 mesh 只同正面
    三角形碰撞，掛落去會令玩家由外面穿入去
  - 資產入面 `COL_` 開頭嘅 mesh 改為碰撞方塊（唔渲染），招牌/簷篷唔再擋行人路
  - `shared:` 開頭嘅貼圖跨資產共用一份 GPU 貼圖

  **4. 客戶端 `BuildingOcclusionSystem`**：正交相機時遮擋射線由視線後方 250m 開始。
  正交相機會畫埋相機後面嘅嘢，以前 40m 以上嘅大廈遮住玩家都唔會淡出。

  **5. 後台編輯器 / 縮圖**：唔顯示 `COL_` mesh；編輯器同樣共用 `shared:` 貼圖。

  - 已通過 client `tsc --noEmit` + `vite build`、dashboard `tsc --noEmit` + `next build`
  - 無頭 Chromium 實測（真實 `ChunkLoaderSystem` / `MapOverrideSystem` /
    `BuildingOcclusionSystem`，Firestore 以記憶體假資料代替）：51 棟全部載入、54 個碰撞方塊、
    共用貼圖 = 1 份 GPU 貼圖；行人路可通行、撞牆停喺牆邊（誤差 < 0.1m）、招牌不擋路；
    玩家身後大廈正確淡出
  - 匯入邏輯以假服務測試：首次 51 新增、重覆匯入 0 上載、改一個 GLB 只更新該棟並刪舊資產
  - **待實測**：真實 Firebase 環境下匯入（Firestore 規則、上載速度）

- **2026-10-21** — P9：改用地政總署 3D 空間數據嘅真實大廈，取代試點包。
  詳見 `tools/buildings/README.md`。

  - `extract_gov.py`：FBX0（每棟一個 FBX，HK1980、Z 向上）→ 逐級體量 JSON
    （外輪廓 + 平台／塔樓高度；刪天台物件、補裂縫、填細天井）；FBX 由 `fbxbin.py` 直接讀，唔使 Blender
  - `bake_gov.py`：體量 → 港漫外牆（沿用試點嘅貼圖同外牆函數）→ 直接寫入底圖
    `11-NW-19D.glb` 做 `B<政府編號>` node，全部共用一個材質；重複執行會先清走舊 B node
  - 出生點 200m 內 343 棟，每棟 ≤1000 三角面（最多 995、平均 304），底圖 2.2MB → 9.7MB
  - 試點包 `11-NW-19D-pilot` 刪走；後台「匯入大廈包」加「已匯入嘅大廈包 → 移除」，
    刪走包嘅擺放同冇其他地方用嘅資產
  - 無頭 Chromium 實測（真實 `ChunkLoaderSystem` / `BuildingOcclusionSystem` / `MapOverrideSystem`）：
    343 棟全部當大廈載入、有碰撞；共用貼圖 = 1 份 GPU 貼圖；出生點四個方向都行得出、行得返；
    擋住玩家嘅大廈淡出
  - 移除大廈包以假服務測試：51 個擺放刪走、被手動擺放借用嘅資產保留、其他編輯唔受影響
  - **待實測**：真實 Firebase 環境移除試點包；地圖編輯器載入新底圖
  - 跟進：政府數據將塔樓同平台拆做兩筆（塔樓 ground = 平台頂），之前逐筆由地面起計，塔樓矮咗、
    同一棟兩款外牆、淡出只淡一半。改為重疊／疊住／同編號頭嘅記錄併做一棟（絕對高度重新分級）：
    343 筆 → 275 棟（62 棟合併），最多 999、平均 359 三角面，底圖 9.2MB

- **2026-11-29** — P9：大廈外牆改用政府外牆相片抽出嘅**真實顏色**（相片唔再貼上牆）。
  詳見 `tools/buildings/README.md`「真實顏色外牆」。
  - 之前試行將相片轉輕港漫貼上出生點 20 棟：航拍相解像度低、有陰影同遮擋，效果差，已刪走
    （`photo_facades.py`、`photos/`，慳返約 67MB 顯示記憶體）
  - `sample_facades.py`：每棟（裙樓／塔樓分開）抽牆色、玻璃幕牆、天台色 → `data/11-NW-19D_facades.json`
  - `make_atlas.py`：貼圖 1024×1024 → 1024×2048，下半 32 格按真實顏色 k-means 出嚟嘅色板；上半唔變
  - `bake_gov.py`：每棟揀家族入面最接近嘅色款；每幅牆按長度計整數格窗（參考 Pocket City），牆角唔會切開半隻窗
  - 275 棟有 268 棟用真實顏色（7 棟單層舖冇相片數據）；三個步驟重跑結果一模一樣
  - 遮擋改為「切矮」：玩家前面嘅大廈切到地舖（客戶端 `BuildingOcclusionSystem`）；`bake_gov.py` 喺 4.5m 加天花、
    貼住隔籬嘅牆 4.5m 以上照畫，切咗唔會空心、唔會穿窿。最多 985、平均 366 三角面，底圖 9.0MB

### 地圖來源（同源 /maps）
後台預設以同源 `/maps` 供應底圖，免第二個 server、無 CORS：
- `scripts/copy-maps.mjs` 會在 `npm run dev` / `npm run build` 前（`predev`/`prebuild`）
  自動把 `packages/client/public/maps` 複製到 `packages/dashboard/main/public/maps`
  （該資料夾已 gitignore，不進版控、不佔 Firebase 額度）。
- 若要改從外部來源載入，設定 `NEXT_PUBLIC_MAP_BASE_URL`（該來源需允許本後台 origin 的 CORS）。

### 本地測試方式
1. `cd packages/dashboard/main && npm run dev`（port 3001；predev 會自動複製地圖）。
   設定好 `.env.local`（Firebase 變數即可，`NEXT_PUBLIC_MAP_BASE_URL` 可不設）。
2. 開 `http://localhost:3001/map`，選擇 chunk（預設 `11-NW-19D`），點擊大廈/props 檢視資訊。
