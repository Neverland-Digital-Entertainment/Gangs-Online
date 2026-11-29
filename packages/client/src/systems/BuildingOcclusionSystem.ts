import * as BABYLON from "@babylonjs/core";

/**
 * 正交相機時，遮擋射線由玩家沿視線向後退幾遠開始（米）。
 * 視線仰角約 35°，250m 足夠覆蓋 140m 高嘅大廈。
 */
const ORTHO_RAY_BACKTRACK = 250;

/** 切矮後保留幾高（米，由地面計）：地舖 4.5m（連簷篷）；直招牌（4.6m 起）同以上樓層切走 */
const CUT_HEIGHT = 4.55;
/** 大廈 mesh 向地下延伸嘅裙邊（tools/buildings 嘅 SKIRT）：bounding box 最低點 + 呢個 = 地面 */
const GROUND_SKIRT = 0.5;
/** 玩家左右幾闊範圍內（米）、水平線以下嘅大廈會切矮 */
const CUT_HALF_WIDTH = 12;
/** 水平線以下幾遠之內先處理（米）；再遠已經喺畫面外 */
const CUT_MAX_DEPTH = 150;
/** 緩衝（米）：已經切咗嘅大廈要離開範圍多呢個距離先還原，免得喺邊界不停跳 */
const CUT_HYSTERESIS = 1.5;
/** 切矮／還原動畫：每秒趨近比例（約 0.25 秒完成） */
const CUT_RATE = 12;
/**
 * 射線射到玩家位置之後再多幾遠（米）。
 * 開始淡出：玩家身體半徑（碰撞橢球 0.5m）；再長就會撞到玩家身後嘅大廈，企喺舖頭門口身後成棟無故淡出。
 * 已經淡出：放寬到 5m 先還原 —— 沿街喺簷篷、直招牌下面行，時遮時唔遮，唔放寬就會不停閃
 */
const RAY_PAST_PLAYER = 0.5;
const RAY_PAST_PLAYER_KEEP = 5;
/** 遮住玩家時嘅透明度 */
const GHOST_ALPHA = 0.2;
/** 唔切嘅時候切割面放喺呢個高度以上（即係唔切） */
const NO_CUT_MARGIN = 1;

interface GroupState {
    meshes: BABYLON.AbstractMesh[];
    /** 目標：切矮 */
    cut: boolean;
    /** 而家切位（世界 y）；null = 完全冇切 */
    cutY: number | null;
    /** 遮住玩家，淡出中 */
    ghost: boolean;
    /** 所有 mesh 共用嘅切割面（改 d 就得，唔使重新設材質） */
    plane: BABYLON.Plane;
    ground: number;
    top: number;
}

interface GroupBounds {
    min: BABYLON.Vector3;
    max: BABYLON.Vector3;
}

/**
 * 建築物遮擋系統
 *
 * 等距鏡頭下，玩家前面（離鏡頭近過玩家、畫面上低過玩家）嘅大廈會擋住佢行緊嘅路：
 * - **切矮**：中心喺玩家水平線以下、同玩家左右相距 CUT_HALF_WIDTH 米內嘅大廈，切到地舖高度
 *   （材質切割面，唔透明、唔使排序）；保留地舖同簷篷，仍然睇到邊度有牆
 * - **淡出**：仍然遮住玩家嘅部分（切剩嘅地舖、或者側面伸出嚟嘅大廈）成棟變 20% 透明
 * - 同一棟建築的多個部件會被當作整體處理；碰撞唔受影響
 *
 * 支援點擊建築物後移動到建築後方的地形座標
 */
export class BuildingOcclusionSystem {
    private scene: BABYLON.Scene;
    private buildingMeshes: BABYLON.AbstractMesh[] = [];
    private buildingSet: Set<BABYLON.AbstractMesh> = new Set();
    private terrainMeshes: BABYLON.AbstractMesh[] = [];

    // 建築物分組：base name -> mesh[]
    private buildingGroups: Map<string, BABYLON.AbstractMesh[]> = new Map();
    // mesh -> group base name 的反向查找
    private meshToGroup: Map<BABYLON.AbstractMesh, string> = new Map();
    // group base name -> 切矮／淡出狀態
    private groupStates: Map<string, GroupState> = new Map();
    private clipVariantWarmed = false;

    constructor(scene: BABYLON.Scene) {
        this.scene = scene;
    }

    /**
     * 從 mesh 名稱提取建築物基礎名稱
     * 例如: "B_Building01_Upper" -> "B_Building01"
     *       "B_Shop_Sign" -> "B_Shop"
     *       "B001_Part1" -> "B001"
     *       "B35618196460163A0_primitive0" -> "B35618196460163A0"
     */
    private extractBuildingBaseName(meshName: string): string {
        // 移除常見的部件後綴（按順序處理，先處理 _primitive）
        const suffixPatterns = [
            /_primitive\d*$/i,  // GLB 導出的 primitive 分割（最重要！）
            /_(?:Upper|Lower|Top|Bottom|Left|Right|Front|Back|Part\d*|Sign|Window|Door|Roof|Wall|Floor|Base)$/i,
            /_\d+$/,  // 移除結尾的數字（如 _01, _1）
        ];

        let baseName = meshName;

        // 持續嘗試移除後綴，直到沒有更多匹配
        let changed = true;
        while (changed) {
            changed = false;
            for (const pattern of suffixPatterns) {
                const newName = baseName.replace(pattern, "");
                if (newName !== baseName) {
                    baseName = newName;
                    changed = true;
                    break;  // 從頭開始再檢查一次
                }
            }
        }

        // 如果處理後名稱為空或只有 B_，返回原名
        if (!baseName || baseName === "B_" || baseName === "B") {
            return meshName;
        }

        return baseName;
    }

    /**
     * 設定建築物 mesh 列表並建立分組
     */
    setBuildingMeshes(meshes: BABYLON.AbstractMesh[]): void {
        this.restoreAll();
        this.buildingMeshes = [];
        this.buildingSet.clear();
        this.buildingGroups.clear();
        this.meshToGroup.clear();
        this.groupStates.clear();
        for (const mesh of meshes) {
            this.addBuildingMesh(mesh);
        }
    }

    /**
     * 設定地形 mesh 列表
     */
    setTerrainMeshes(meshes: BABYLON.AbstractMesh[]): void {
        this.terrainMeshes = meshes;
    }

    /**
     * 新增建築物 mesh（同時登記分組，遮擋偵測才會生效）
     *
     * @param groupId 明確指定遮擋群組。省略時退回以 mesh 名稱推導
     *   （`extractBuildingBaseName`）。
     *
     *   底圖大廈的 mesh 名稱天然唯一（政府資料的 ID），靠名稱推導沒有問題；
     *   但後台擺放的資產是同一份 GLB 重複實例化，多個實例的 mesh 名稱完全相同，
     *   靠名稱推導會把全地圖同款大廈併成一組 —— 走到其中一棟後面，其餘同款
     *   大廈會一齊變透明。故 `MapOverrideSystem` 一律傳入唯一的 groupId。
     *
     *   反過來，把同一個 groupId 傳給多個實例，即可讓它們一齊淡出
     *   （例如地舖層與上層樓層分開擺放，但要視為同一棟大廈）。
     */
    addBuildingMesh(mesh: BABYLON.AbstractMesh, groupId?: string): void {
        if (!this.buildingSet.has(mesh)) {
            this.buildingMeshes.push(mesh);
            this.buildingSet.add(mesh);
        }
        const baseName = groupId ?? this.extractBuildingBaseName(mesh.name);
        if (!this.buildingGroups.has(baseName)) {
            this.buildingGroups.set(baseName, []);
        }
        const group = this.buildingGroups.get(baseName)!;
        if (!group.includes(mesh)) {
            group.push(mesh);
        }
        this.meshToGroup.set(mesh, baseName);
        const state = this.groupStates.get(baseName);
        if (state) {
            if (!state.meshes.includes(mesh)) state.meshes.push(mesh);
        } else {
            this.groupStates.set(baseName, {
                meshes: group, cut: false, cutY: null, ghost: false,
                plane: new BABYLON.Plane(0, 1, 0, 0), ground: 0, top: 0,
            });
        }
    }

    /**
     * 新增地形 mesh
     */
    addTerrainMesh(mesh: BABYLON.AbstractMesh): void {
        if (!this.terrainMeshes.includes(mesh)) {
            this.terrainMeshes.push(mesh);
        }
    }

    /**
     * 更新建築物遮擋效果，每幀調用
     *
     * @param playerPosition 玩家位置（腳底）
     * @param camera 相機
     * @param dtSeconds 距離上一幀幾多秒；省略就用引擎嘅 delta time（測試可以傳固定值）
     */
    update(playerPosition: BABYLON.Vector3, camera: BABYLON.Camera, dtSeconds?: number): void {
        const engineDt = this.scene.getEngine().getDeltaTime() / 1000;
        const dt = Math.min(0.1, dtSeconds ?? (engineDt > 0 ? engineDt : 1 / 60));
        this.warmClipVariant();

        // 鏡頭水平方向：f = 望入去（越大越遠離鏡頭），r = 畫面左右
        const fwd = camera.getForwardRay(1).direction;
        const f = new BABYLON.Vector3(fwd.x, 0, fwd.z);
        if (f.lengthSquared() < 1e-8) f.set(0, 0, 1);
        f.normalize();
        const r = new BABYLON.Vector3(f.z, 0, -f.x);
        const playerDepth = BABYLON.Vector3.Dot(playerPosition, f);
        const playerLateral = BABYLON.Vector3.Dot(playerPosition, r);

        // 1. 切矮：水平線以下、左右範圍內
        const coverCandidates: GroupState[] = [];
        for (const state of this.groupStates.values()) {
            const b = this.groupBounds(state.meshes);
            if (!b) {
                state.cut = false;
                if (state.cutY !== null) this.setCut(state, null);
                if (state.ghost) this.setGhost(state, false);
                continue;
            }
            state.ground = b.min.y + GROUND_SKIRT;
            state.top = b.max.y;
            const { depthMin, depthMax, latMin, latMax } = this.project(b, f, r);
            const depthCenter = (depthMin + depthMax) / 2;
            const margin = state.cut ? CUT_HYSTERESIS : 0;
            const inFront = depthCenter < playerDepth + margin && depthCenter > playerDepth - CUT_MAX_DEPTH;
            const inBand = latMax > playerLateral - (CUT_HALF_WIDTH + margin)
                && latMin < playerLateral + (CUT_HALF_WIDTH + margin);
            state.cut = inFront && inBand && state.top - state.ground > CUT_HEIGHT + 0.2;
            this.animateCut(state, dt);

            // 有機會遮住玩家：左右覆蓋玩家、有部分喺玩家前面
            if (latMax > playerLateral - 1.5 && latMin < playerLateral + 1.5 && depthMin < playerDepth + 0.5) {
                coverCandidates.push(state);
            } else if (state.ghost) {
                this.setGhost(state, false);
            }
        }

        // 2. 淡出：切剩嘅部分仍然遮住玩家
        const covering = this.findCovering(playerPosition, camera, coverCandidates, r);
        for (const state of coverCandidates) {
            const ghost = covering.has(state);
            if (ghost !== state.ghost) this.setGhost(state, ghost);
        }
    }

    /** 由玩家身體向鏡頭射線（腳到頭頂以上、左中右），只計畫面上睇得到嘅面：切位以下、面向鏡頭 */
    private findCovering(
        playerPosition: BABYLON.Vector3,
        camera: BABYLON.Camera,
        candidates: GroupState[],
        rightDir: BABYLON.Vector3
    ): Set<GroupState> {
        const covering = new Set<GroupState>();
        if (candidates.length === 0) return covering;

        // 腳到頭頂上面嘅名同血條（約 2.6m）；再高會撞到頭頂嘅直招牌，身後大廈無故淡出
        const verticalOffsets = [0, 0.5, 1.0, 1.5, 2.0, 2.6];
        const horizontalOffsets = [0, -0.5, 0.5];  // 中間、左、右
        const isOrtho = camera.mode === BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
        // 正交相機會畫埋相機「後面」嘅嘢（minZ 係負數），所以射線要由視線後方好遠開始，
        // 沿相機方向平行射向玩家，否則 40m 以上嘅大廈永遠唔會淡出
        const forward = isOrtho ? camera.getForwardRay(1).direction : null;
        // [開始淡出用, 已經淡出用]
        const rays: [BABYLON.Ray[], BABYLON.Ray[]] = [[], []];
        for (const vOffset of verticalOffsets) {
            for (const hOffset of horizontalOffsets) {
                const target = playerPosition.add(new BABYLON.Vector3(0, vOffset, 0)).add(rightDir.scale(hOffset));
                [RAY_PAST_PLAYER, RAY_PAST_PLAYER_KEEP].forEach((past, i) => {
                    if (forward) {
                        rays[i].push(new BABYLON.Ray(target.subtract(forward.scale(ORTHO_RAY_BACKTRACK)), forward,
                            ORTHO_RAY_BACKTRACK + past));
                    } else {
                        const cameraPos = camera.globalPosition;
                        rays[i].push(new BABYLON.Ray(cameraPos, target.subtract(cameraPos).normalize(),
                            BABYLON.Vector3.Distance(cameraPos, target) + past));
                    }
                });
            }
        }

        for (const state of candidates) {
            for (const mesh of state.meshes) {
                if (covering.has(state)) break;
                if (!mesh.isEnabled() || !mesh.isVisible) continue;
                const world = mesh.getWorldMatrix();
                const inv = world.clone().invert();
                const c = mesh.getBoundingInfo().boundingBox.centerWorld;
                const localCut = state.cutY === null ? Infinity
                    : BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(c.x, state.cutY, c.z), inv).y;
                const normals = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
                // 只計畫面上睇到嘅面：面向鏡頭，而且撞點喺切位以下。
                // 要逐點計：一幅牆可以一截喺切位以下、一截切走咗；如果撞中切走咗嗰截，要繼續搵後面嘅面（例如切矮天花）
                const visibleFace: BABYLON.TrianglePickingPredicate = (p0, p1, p2, ray, i0) => {
                    if (Math.min(p0.y, p1.y, p2.y) >= localCut) return false;  // 成塊已經切走
                    if (normals) {
                        const k = i0 * 3;
                        const d = ray.direction;
                        if (normals[k] * d.x + normals[k + 1] * d.y + normals[k + 2] * d.z >= 0) return false;  // 背面
                    }
                    if (localCut === Infinity) return true;
                    const info = ray.intersectsTriangle(p0, p1, p2);
                    return !!info && ray.origin.y + ray.direction.y * info.distance <= localCut + 0.01;
                };
                for (const ray of rays[state.ghost ? 1 : 0]) {
                    const hit = mesh.intersects(BABYLON.Ray.Transform(ray, inv), false, visibleFace, false, world);
                    if (hit.hit && hit.pickedPoint && (state.cutY === null || hit.pickedPoint.y <= state.cutY + 0.05)) {
                        covering.add(state);
                        break;
                    }
                }
            }
        }
        return covering;
    }

    /** 一組 mesh 嘅世界 bounding box（只計啟用咗嘅）；全部隱藏就 null */
    private groupBounds(meshes: BABYLON.AbstractMesh[]): GroupBounds | null {
        let min: BABYLON.Vector3 | null = null;
        let max: BABYLON.Vector3 | null = null;
        for (const mesh of meshes) {
            if (!mesh.isEnabled()) continue;
            const bb = mesh.getBoundingInfo().boundingBox;
            if (min && max) {
                min.minimizeInPlace(bb.minimumWorld);
                max.maximizeInPlace(bb.maximumWorld);
            } else {
                min = bb.minimumWorld.clone();
                max = bb.maximumWorld.clone();
            }
        }
        return min && max ? { min, max } : null;
    }

    /** bounding box 四個底角投影到鏡頭水平方向（深度）同左右 */
    private project(b: GroupBounds, f: BABYLON.Vector3, r: BABYLON.Vector3) {
        let depthMin = Infinity, depthMax = -Infinity, latMin = Infinity, latMax = -Infinity;
        for (const x of [b.min.x, b.max.x]) {
            for (const z of [b.min.z, b.max.z]) {
                const d = x * f.x + z * f.z;
                const l = x * r.x + z * r.z;
                depthMin = Math.min(depthMin, d);
                depthMax = Math.max(depthMax, d);
                latMin = Math.min(latMin, l);
                latMax = Math.max(latMax, l);
            }
        }
        return { depthMin, depthMax, latMin, latMax };
    }

    /** 切位向目標移動（切矮：頂 → 地舖；還原：地舖 → 頂，到頂就移除切割面） */
    private animateCut(state: GroupState, dt: number): void {
        const full = state.top + NO_CUT_MARGIN;
        if (state.cutY === null && !state.cut) return;
        const from = state.cutY ?? full;  // 啱啱開始切：由頂開始落
        const target = state.cut ? state.ground + CUT_HEIGHT : full;
        let y = from + (target - from) * (1 - Math.exp(-CUT_RATE * dt));
        if (Math.abs(target - y) < 0.05) y = target;
        this.setCut(state, !state.cut && y >= full - 0.05 ? null : y);
    }

    private setCut(state: GroupState, y: number | null): void {
        const had = state.cutY !== null;
        state.cutY = y;
        if (y !== null) state.plane.d = -y;  // Babylon 會 discard 正面嗰邊：y - cutY > 0 即係切位以上
        if (had === (y !== null)) return;    // 只係郁切位，材質已經指住同一個 plane
        this.forEachMaterial(state, (mat) => {
            mat.clipPlane = y === null ? null : state.plane;
        });
    }

    private setGhost(state: GroupState, ghost: boolean): void {
        state.ghost = ghost;
        const alpha = ghost ? GHOST_ALPHA : 1.0;
        this.forEachMaterial(state, (mat) => {
            if (mat instanceof BABYLON.PBRMaterial || mat instanceof BABYLON.StandardMaterial) {
                mat.alpha = alpha;
                mat.transparencyMode = alpha < 1.0
                    ? BABYLON.Material.MATERIAL_ALPHABLEND
                    : BABYLON.Material.MATERIAL_OPAQUE;
            }
        });
        // 註：透明度與碰撞無關，不在此變更 checkCollisions
    }

    /**
     * 對一組（連子 mesh）嘅材質做嘢。
     * 擺放的資產是 InstancedMesh，本身冇材質，材質在 source mesh 上；
     * MapOverrideSystem 為「每個遮擋群組」建立獨立樣板（因此獨立材質），
     * 所以改 source 的材質只會影響同一群組的實例。底圖大廈每棟都有自己複製嘅材質。
     */
    private forEachMaterial(state: GroupState, fn: (mat: BABYLON.Material) => void): void {
        const seen = new Set<BABYLON.Material>();
        const visit = (mesh: BABYLON.AbstractMesh) => {
            const target = mesh instanceof BABYLON.InstancedMesh ? mesh.sourceMesh : mesh;
            const mat = target.material;
            if (mat && !seen.has(mat)) {
                seen.add(mat);
                fn(mat);
            }
        };
        for (const mesh of state.meshes) {
            visit(mesh);
            mesh.getChildMeshes().forEach(visit);
        }
    }

    /** 預先編譯「有切割面」嘅 shader（所有大廈材質一樣，編譯一次就全部共用），免得第一次切矮嗰下閃一閃 */
    private warmClipVariant(): void {
        if (this.clipVariantWarmed) return;
        const mesh = this.buildingMeshes.find((m) => !(m instanceof BABYLON.InstancedMesh) && m.material);
        if (!mesh || !mesh.material) return;
        this.clipVariantWarmed = true;
        mesh.material.forceCompilationAsync(mesh, { clipPlane: true }).catch(() => undefined);
    }

    private restoreAll(): void {
        for (const state of this.groupStates.values()) {
            state.cut = false;
            if (state.cutY !== null) this.setCut(state, null);
            if (state.ghost) this.setGhost(state, false);
        }
    }

    /**
     * 獲取點擊建築物後應該移動到的地形位置
     * 找到建築物後方的可移動地形座標
     *
     * @param buildingMesh 被點擊的建築物
     * @param cameraPos 相機位置
     * @returns 目標位置，如果找不到則返回 null
     */
    getTerrainBehindBuilding(
        buildingMesh: BABYLON.AbstractMesh,
        cameraPos: BABYLON.Vector3
    ): BABYLON.Vector3 | null {
        // 從相機穿過建築物中心的射線
        const buildingCenter = buildingMesh.getBoundingInfo().boundingBox.centerWorld;
        const direction = buildingCenter.subtract(cameraPos).normalize();

        // 計算建築物的大小，用於決定射線長度
        const boundingBox = buildingMesh.getBoundingInfo().boundingBox;
        const buildingSize = BABYLON.Vector3.Distance(
            boundingBox.minimumWorld,
            boundingBox.maximumWorld
        );

        // 創建穿透建築物的射線
        const ray = new BABYLON.Ray(
            cameraPos,
            direction,
            BABYLON.Vector3.Distance(cameraPos, buildingCenter) + buildingSize + 5
        );

        // 尋找射線擊中的地形
        for (const terrain of this.terrainMeshes) {
            const hit = ray.intersectsMesh(terrain, false);
            if (hit.hit && hit.pickedPoint) {
                // 確保這個點在建築物後面
                const distToBuilding = BABYLON.Vector3.Distance(cameraPos, buildingCenter);
                const distToTerrain = BABYLON.Vector3.Distance(cameraPos, hit.pickedPoint);

                if (distToTerrain > distToBuilding) {
                    return hit.pickedPoint;
                }
            }
        }

        // 如果射線沒有擊中地形，嘗試在建築物後方投射另一條向下的射線
        const behindBuilding = buildingCenter.add(direction.scale(buildingSize / 2 + 2));
        const downRay = new BABYLON.Ray(
            new BABYLON.Vector3(behindBuilding.x, 100, behindBuilding.z),
            BABYLON.Vector3.Down(),
            200
        );

        for (const terrain of this.terrainMeshes) {
            const hit = downRay.intersectsMesh(terrain, false);
            if (hit.hit && hit.pickedPoint) {
                return hit.pickedPoint;
            }
        }

        return null;
    }

    /**
     * 檢查一個 mesh 是否是建築物
     */
    isBuilding(mesh: BABYLON.AbstractMesh): boolean {
        return this.buildingSet.has(mesh);
    }

    /**
     * 檢查一個 mesh 是否是地形
     */
    isTerrain(mesh: BABYLON.AbstractMesh): boolean {
        return this.terrainMeshes.includes(mesh);
    }

    /** 而家切矮咗／淡出緊嘅建築群組（除錯、測試用） */
    getDebugState(): { cut: string[]; ghost: string[] } {
        const cut: string[] = [];
        const ghost: string[] = [];
        for (const [name, state] of this.groupStates) {
            if (state.cutY !== null) cut.push(name);
            if (state.ghost) ghost.push(name);
        }
        return { cut, ghost };
    }

    /**
     * 清理資源
     */
    dispose(): void {
        // 恢復所有建築物
        this.restoreAll();
        this.groupStates.clear();
        this.buildingGroups.clear();
        this.meshToGroup.clear();
        this.buildingMeshes = [];
        this.buildingSet.clear();
        this.terrainMeshes = [];
    }
}
