/**
 * Look-dev 試驗頁（唔使登入、唔連伺服器）
 *
 * 用途：比較「舊鏡頭」同「原版 TeddyBoy 風格」嘅鏡頭、光影同樓高。
 * 註：now = 2026-12-25 之前嘅遊戲鏡頭同光影。遊戲而家用 30° 2:1、zoom 12、真影
 *     （見 config.ts 嘅 cameraConfig / sunConfig），接近 orig 但冇 SSAO 同 ACES。
 * 開法：npm run dev:client 之後開 http://localhost:5173/lookdev.html
 *
 * 網址參數（全部可選）：
 *   look=now|orig      一次過揀鏡頭 + 光影預設
 *   cam=now|orig       只改鏡頭（now = 35.26° 等角、zoom 14；orig = 30° 2:1、zoom 11、對正街道網格）
 *   light=now|orig     只改光影（now = 半球光 + 方向光；orig = 陰影 + SSAO + ACES 色調）
 *   pack=pilot|h55|real|realh55
 *                      大廈包：pilot = 實際樓高；h55 = 樓高壓縮到 55%（GTA 式微縮）；
 *                      real / realh55 = 同上，但用寫實 CC0 atlas（tools/buildings/make_atlas_real.py）
 *                      除 pilot 外嘅包唔入 git，用之前先重新產生，例如：
 *                        python tools/buildings/build_buildings.py tools/buildings/data/11-NW-19D_lookdev_real_h55.json
 *                      （h55 = lookdev_h55.json、real = lookdev_real.json；寫實 atlas 改咗畫法先要重跑 make_atlas_real.py）
 *   ground=real        地面換 CC0 貼圖（行人路 Tiles038、馬路 Asphalt015），UV 按世界座標對正街道網格
 *   gsign=1|-1         地面貼圖對正網格嘅旋轉方向（對唔正就試 -1）
 *   zoom / elev / yaw  覆蓋鏡頭數值（zoom = 正交半高，米；elev、yaw 用度）
 *   cs=1.0             角色縮放倍數
 *   ao=0|1 shadow=0|1  開關 SSAO / 陰影
 *   dx / dz            鏡頭目標相對出生點嘅偏移（米，世界座標）
 *   tu / tv            鏡頭目標用本地街道座標（data JSON 嘅 u/v，米）；有就蓋過 dx/dz
 *   fade=0|1           遮擋淡出（同遊戲 BuildingOcclusionSystem 咁：擋住鏡頭目標嘅大廈變半透明）；open=1 時預設開
 *   open=1             載入空地包 out/11-NW-19D-open（休憩處、街市檔、未砌街段圍欄；build_open.py 產生）
 *   city=1|h55|game    載入地政總署真實大廈（out/11-NW-19D-city/city.glb，bake_city.py 產生；h55 = 樓高壓縮版
 *                      city_h55.glb，要先跑 bake_city.py --hscale 0.55；
 *                      game = 遊戲用嘅仿原裝樓高 city_game.glb，要先跑 bake_city.py --game）。有 city 時預設唔載 pack（pack=none）
 *                      底圖本身有大廈（bake_city.py --bake-map）：載咗 pack 或 city 就收埋底圖大廈；pack=none 冇 city
 *                      就直接用底圖大廈，即係遊戲而家嘅樣（預設 T）
 *   props=1            載入街道雜物 out/11-NW-19D-city/props.glb（bake_props.py 產生）；底圖入面有嘅就收埋底圖嗰批
 *   persp=1            透視鏡頭（睇街景／地標正面用，唔係遊戲鏡頭）：fov=度、dist=距離（米）、ty=望向幾高（米）
 *   ui=0               隱藏左上角資訊欄（截圖用）
 */
import * as BABYLON from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

// ---------- 參數 ----------
const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? parseFloat(q.get(k)!) : d);
const look = q.get("look") ?? "now";
const camMode = q.get("cam") ?? look;
const lightMode = q.get("light") ?? look;
const cityMode = q.get("city") ?? "";
const packId = q.get("pack") ?? (cityMode ? "none" : "pilot");

/** 街道網格相對世界軸嘅角度（11-NW-19D 試點包 frame.angleDeg = 10） */
const GRID_DEG = 10;

const cam = camMode === "orig"
    ? { zoom: num("zoom", 11), elev: num("elev", 30), yaw: num("yaw", 45 - GRID_DEG) }
    : { zoom: num("zoom", 14), elev: num("elev", 35.264), yaw: num("yaw", 45) };
const useOrigLight = lightMode === "orig";
const useShadow = useOrigLight && num("shadow", 1) > 0;
const useAO = useOrigLight && num("ao", 1) > 0;
const charScale = num("cs", 1);

// ---------- 大廈包（直接讀 tools/buildings/out，唔使經 Firestore） ----------
type Vec3 = { x: number; y: number; z: number };
type PackManifest = {
    packId: string;
    buildings: { id: string; file: string; kind?: string; transform: { position: Vec3; rotation: Vec3; scale: Vec3 } }[];
};
const glbUrls: Record<string, Record<string, string>> = {
    pilot: import.meta.glob("../../../../tools/buildings/out/11-NW-19D-pilot/*.glb",
        { query: "?url", import: "default", eager: true }) as Record<string, string>,
    h55: import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-h55/*.glb",
        { query: "?url", import: "default", eager: true }) as Record<string, string>,
    real: import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-real/*.glb",
        { query: "?url", import: "default", eager: true }) as Record<string, string>,
    realh55: import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-real-h55/*.glb",
        { query: "?url", import: "default", eager: true }) as Record<string, string>,
};
const manifests: Record<string, PackManifest | undefined> = {
    pilot: Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-pilot/manifest.json",
        { import: "default", eager: true }))[0] as PackManifest | undefined,
    h55: Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-h55/manifest.json",
        { import: "default", eager: true }))[0] as PackManifest | undefined,
    real: Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-real/manifest.json",
        { import: "default", eager: true }))[0] as PackManifest | undefined,
    realh55: Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-lookdev-real-h55/manifest.json",
        { import: "default", eager: true }))[0] as PackManifest | undefined,
};

// 空地包：休憩處、街市檔、未砌街段圍欄（tools/buildings/build_open.py）
const openGlbUrls = import.meta.glob("../../../../tools/buildings/out/11-NW-19D-open/*.glb",
    { query: "?url", import: "default", eager: true }) as Record<string, string>;
const openManifest = Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-open/manifest.json",
    { import: "default", eager: true }))[0] as PackManifest | undefined;
const showOpen = num("open", 0) > 0;

// 地政總署真實大廈（tools/buildings/bake_city.py）：一個 GLB，每棟一個 B<編號> node，座標同底圖一樣
const cityUrls = import.meta.glob("../../../../tools/buildings/out/11-NW-19D-city/city*.glb",
    { query: "?url", import: "default", eager: true }) as Record<string, string>;
/** 街道雜物獨立 GLB（bake_props.py；唔加 --bake-map） */
const propUrl = Object.values(import.meta.glob("../../../../tools/buildings/out/11-NW-19D-city/props.glb",
    { query: "?url", import: "default", eager: true }))[0] as string | undefined;
/** kind = building 嘅 mesh（遮擋淡出用；prop / decal 唔淡出，同遊戲一樣） */
const fadeable: BABYLON.AbstractMesh[] = [];

// ---------- 地面 CC0 貼圖（ambientCG，公有領域） ----------
const cc0Urls = import.meta.glob("../../../../tools/buildings/cc0/*.jpg",
    { query: "?url", import: "default", eager: true }) as Record<string, string>;
const cc0 = (name: string) => Object.entries(cc0Urls).find(([p]) => p.includes(name))?.[1];
const groundMode = q.get("ground") ?? "now";

/** 出生點（試點包 frame 原點，HK1980：E835575.4, N819658.9；底圖 __root__ 之下 z = -N） */
const SPAWN_LOCAL = new BABYLON.Vector3(835575.4, 0.2, -819658.9);

// ---------- 引擎 / 場景 ----------
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
const engine = new BABYLON.Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new BABYLON.Scene(engine);
const status: Record<string, unknown> = { ready: false, look, camMode, lightMode, packId, cam };
(window as any).__lookdev = status;

async function main() {
    // 1) 底圖 chunk（地面、馬路）
    const chunk = await BABYLON.SceneLoader.ImportMeshAsync("", "/maps/", "11-NW-19D.glb", scene);
    const chunkRoot = chunk.meshes.find((m) => m.name === "__root__") as BABYLON.Mesh;
    // 底圖本身已經有 bake_city.py --bake-map 寫入嘅大廈（B 開頭）：分開處理，唔當地面
    const baseBuildings = chunk.meshes.filter((m) => m !== chunkRoot && m.name.toUpperCase().startsWith("B"));
    const baseProps = chunk.meshes.filter((m) => /^I[PCS]_/.test(m.name));      // bake_props.py --bake-map 寫入嘅街道雜物
    const terrain = chunk.meshes.filter((m) => m !== chunkRoot && !baseBuildings.includes(m) && !baseProps.includes(m));

    // Look-dev 用嘅「浮動原點」：將出生點搬去世界 (0,0,0)。
    // 底圖用 HK1980 座標（約 835000），float32 只有約 6cm 精度，陰影 / SSAO 會起鋸齒。
    const spawnWorld = BABYLON.Vector3.TransformCoordinates(SPAWN_LOCAL, chunkRoot.computeWorldMatrix(true));
    chunkRoot.position.subtractInPlace(new BABYLON.Vector3(spawnWorld.x, 0, spawnWorld.z));
    chunkRoot.computeWorldMatrix(true);
    const groundY = spawnWorld.y;
    if (groundMode === "real") applyRealGround(terrain);

    // 2) 大廈 + 空地包
    const buildingMeshes: BABYLON.AbstractMesh[] = [];
    const groundMeshes: BABYLON.AbstractMesh[] = [...terrain];
    if (packId !== "none") {
        const manifest = manifests[packId];
        if (!manifest) status.error = `搵唔到大廈包 ${packId}（tools/buildings/out 未產生？）`;
        else await loadPack(manifest, glbUrls[packId], chunkRoot, buildingMeshes, groundMeshes);
    }
    if (cityMode) {
        const file = cityMode === "1" ? "city.glb" : `city_${cityMode}.glb`;
        const url = Object.entries(cityUrls).find(([p]) => p.endsWith("/" + file))?.[1];
        if (!url) status.error = `搵唔到 ${file}（先跑 bake_city.py）`;
        else status.cityBuildings = await loadCity(url, chunkRoot, buildingMeshes);
    }
    // 載咗大廈包或者 city=… 就收埋底圖大廈（免得重疊）；pack=none 冇 city 就照遊戲咁用底圖大廈
    if (packId !== "none" || cityMode) {
        baseBuildings.forEach((m) => m.setEnabled(false));
    } else {
        buildingMeshes.push(...baseBuildings);
        fadeable.push(...baseBuildings);
    }
    status.baseBuildings = baseBuildings.length;
    // 街道雜物：IP 道具、IS 影（貼地）、IC 隱形碰撞
    let props = baseProps;
    if (num("props", 0) > 0) {
        baseProps.forEach((m) => m.setEnabled(false));
        if (!propUrl) status.error = "搵唔到 props.glb（先跑 bake_props.py）";
        else {
            const res = await BABYLON.SceneLoader.ImportMeshAsync("", "", propUrl, scene, undefined, ".glb");
            const root = res.meshes.find((m) => m.name === "__root__")!;
            for (const child of [...root.getChildren()]) (child as BABYLON.Node).parent = chunkRoot;
            root.dispose(false, false);
            props = res.meshes.filter((m) => /^I[PCS]_/.test(m.name));
        }
    }
    for (const m of props) {
        if (m.name.startsWith("IC_")) m.setEnabled(false);
        else if (m.name.startsWith("IS_")) { if (m.material) m.material.zOffset = -2; m.setEnabled(!useShadow); }
        else buildingMeshes.push(m);
    }
    status.props = props.length;
    if (showOpen) {
        if (!openManifest) status.error = "搵唔到空地包（先跑 build_open.py）";
        else await loadPack(openManifest, openGlbUrls, chunkRoot, buildingMeshes, groundMeshes);
    }

    // 鏡頭目標：tu/tv（街道座標）優先，否則 dx/dz（世界座標）
    const tgt = q.has("tu") || q.has("tv")
        ? streetToWorld(chunkRoot, num("tu", 0), num("tv", 0))
        : new BABYLON.Vector3(num("dx", 0), 0, num("dz", 0));

    // 3) 角色（同遊戲一樣用 HVGirl，縮放 0.15）
    let character: BABYLON.AbstractMesh | null = null;
    try {
        const res = await BABYLON.SceneLoader.ImportMeshAsync("", "https://models.babylonjs.com/", "HVGirl.glb", scene);
        character = res.meshes[0];
        const s = 0.15 * charScale;
        character.scaling.setAll(s);
        // 角色企喺鏡頭目標（cx/cz 可以再微調）
        character.position.set(tgt.x + num("cx", 0), groundY, tgt.z + num("cz", 0));
        character.rotationQuaternion = null;
        character.rotation.y = BABYLON.Tools.ToRadians(cam.yaw + 180 - 25);
        res.animationGroups.forEach((g) => g.stop());
        (res.animationGroups.find((g) => /idle/i.test(g.name)) ?? res.animationGroups[0])?.start(true);
        // skinned mesh 嘅外框唔準，用骨骼最高點（頭）估身高
        character.computeWorldMatrix(true);
        const skel = res.skeletons[0];
        if (skel) {
            skel.computeAbsoluteMatrices(true);
            const skinned = res.meshes.find((m) => m.skeleton === skel) ?? character;
            skinned.computeWorldMatrix(true);
            const ys = skel.bones.map((b) => b.getAbsolutePosition(skinned).y);
            status.characterHeight = +(Math.max(...ys) - groundY).toFixed(2);
        }
    } catch (e) {
        status.characterError = String(e);
    }

    // 4) 鏡頭
    const persp = num("persp", 0) > 0;
    const target = new BABYLON.Vector3(tgt.x, groundY + (persp ? num("ty", 12) : 0), tgt.z);
    const camera = new BABYLON.FreeCamera("lookdevCam", BABYLON.Vector3.Zero(), scene);
    camera.mode = persp ? BABYLON.Camera.PERSPECTIVE_CAMERA : BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    if (persp) camera.fov = BABYLON.Tools.ToRadians(num("fov", 50));
    const e = BABYLON.Tools.ToRadians(cam.elev), y = BABYLON.Tools.ToRadians(cam.yaw), d = persp ? num("dist", 60) : 400;
    camera.position = target.add(new BABYLON.Vector3(Math.cos(e) * Math.sin(y), Math.sin(e), Math.cos(e) * Math.cos(y)).scale(d));
    camera.setTarget(target);
    camera.minZ = 1;
    camera.maxZ = 1500;
    const setOrtho = () => {
        if (persp) return;
        const a = engine.getAspectRatio(camera);
        camera.orthoTop = cam.zoom; camera.orthoBottom = -cam.zoom;
        camera.orthoLeft = -cam.zoom * a; camera.orthoRight = cam.zoom * a;
    };
    setOrtho();
    window.addEventListener("resize", () => { engine.resize(); setOrtho(); });

    // 遮擋淡出：由目標附近幾點射向鏡頭，打中嘅大廈變半透明（遊戲入面由 BuildingOcclusionSystem 做）
    if (num("fade", showOpen || cityMode ? 1 : 0) > 0) {
        const dir = camera.position.subtract(target).normalize();
        const offs: BABYLON.Vector3[] = [];
        for (const ox of [-3, 0, 3]) for (const oz of [-3, 0, 3]) for (const oy of [0.5, 2]) offs.push(new BABYLON.Vector3(ox, oy, oz));
        let faded = 0;
        for (const m of fadeable) {
            m.computeWorldMatrix(true);
            if (offs.some((o) => new BABYLON.Ray(target.add(o), dir, 800).intersectsMesh(m as BABYLON.Mesh, false).hit)) {
                // 用材質 alpha（唔用 mesh.visibility）；PBR 預設反光唔跟 alpha，透明時會變白，要關。
                // 真實大廈全部共用一個材質，所以先複製一份先改（貼圖照共用）
                const mat = (m.material as BABYLON.PBRMaterial | null)?.clone(`${m.name}_fade`) ?? null;
                if (mat) {
                    m.material = mat;
                    mat.useRadianceOverAlpha = false;
                    mat.useSpecularOverAlpha = false;
                    mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
                    mat.alpha = 0.25;
                }
                faded++;
            }
        }
        status.faded = faded;
    }

    // 5) 光影
    if (!useOrigLight) {
        // 同 BabylonUtils.setupScene 完全一樣
        const light = new BABYLON.HemisphericLight("light1", new BABYLON.Vector3(1, 1, 0), scene);
        light.intensity = 0.7;
        const dirLight = new BABYLON.DirectionalLight("dir01", new BABYLON.Vector3(-1, -2, -1), scene);
        dirLight.position = new BABYLON.Vector3(20, 40, 20);
        dirLight.intensity = 0.5;
    } else {
        setupOrigLighting(camera, target, groundMeshes, buildingMeshes, character);
    }

    buildPanel();
    await scene.whenReadyAsync();
    engine.runRenderLoop(() => scene.render());
    setTimeout(() => { status.ready = true; }, 1500);
}

/** 本地街道座標 (u, v) → 世界座標（經底圖 __root__，所以浮動原點、左右手轉換都計埋） */
function streetToWorld(chunkRoot: BABYLON.Node, u: number, v: number) {
    const a = BABYLON.Tools.ToRadians(GRID_DEG);
    const E = SPAWN_LOCAL.x + u * Math.cos(a) - v * Math.sin(a);
    const N = -SPAWN_LOCAL.z + u * Math.sin(a) + v * Math.cos(a);
    return BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(E, SPAWN_LOCAL.y, -N), chunkRoot.computeWorldMatrix(true));
}

/**
 * 載入一個大廈包（manifest + GLB），同 MapOverrideSystem 一樣掛去底圖 __root__ 之下。
 * kind = decal（貼地平面）：同遊戲一樣用 zOffset 壓過路面，只接收陰影；其他（building / prop）會投影。
 */
async function loadPack(manifest: PackManifest, urls: Record<string, string>, chunkRoot: BABYLON.Node,
    casters: BABYLON.AbstractMesh[], receivers: BABYLON.AbstractMesh[]) {
    const byFile = new Map(Object.entries(urls).map(([p, u]) => [p.split("/").pop()!, u]));
    await Promise.all(manifest.buildings.map(async (b) => {
        const url = byFile.get(b.file);
        if (!url) return;
        const res = await BABYLON.SceneLoader.ImportMeshAsync("", "", url, scene, undefined, ".glb");
        const assetRoot = res.meshes.find((m) => m.name === "__root__")!;
        const container = new BABYLON.TransformNode(`bld_${b.id}`, scene);
        container.parent = chunkRoot;
        // 同 MapOverrideSystem 一樣：攞走資產自己嘅 __root__（左右手轉換），掛去底圖 __root__ 之下
        for (const child of [...assetRoot.getChildren()]) (child as BABYLON.Node).parent = container;
        assetRoot.dispose(false, false);
        const t = b.transform;
        container.position.set(t.position.x, t.position.y, t.position.z);
        container.rotationQuaternion = BABYLON.Quaternion.FromEulerAngles(t.rotation.x, t.rotation.y, t.rotation.z);
        container.scaling.set(t.scale.x, t.scale.y, t.scale.z);
        const isDecal = b.kind === "decal";
        for (const m of container.getChildMeshes(false)) {
            if (m.name.startsWith("COL_")) { m.setEnabled(false); continue; }
            if (isDecal) {
                if (m.material) m.material.zOffset = -2;
                receivers.push(m);
            } else {
                casters.push(m);
                if ((b.kind ?? "building") === "building") fadeable.push(m);
            }
        }
    }));
}

/** 真實大廈 GLB：B node 本身已經係底圖座標，直接掛去底圖 __root__ 之下（同 bake_city.py --bake-map 嘅效果一樣） */
async function loadCity(url: string, chunkRoot: BABYLON.Node, casters: BABYLON.AbstractMesh[]) {
    const res = await BABYLON.SceneLoader.ImportMeshAsync("", "", url, scene, undefined, ".glb");
    const assetRoot = res.meshes.find((m) => m.name === "__root__")!;
    for (const child of [...assetRoot.getChildren()]) (child as BABYLON.Node).parent = chunkRoot;
    assetRoot.dispose(false, false);
    let n = 0;
    for (const m of res.meshes) {
        if (m === assetRoot || m.isDisposed()) continue;
        casters.push(m);
        fadeable.push(m);
        n++;
    }
    return n;
}

/**
 * 地面換寫實 CC0 貼圖：
 * - 底圖原本嘅 UV 係 Blender 投影，比例唔一致（紅磚 ≈ 2.1m × 1.7m 一格），所以改用世界座標重新計 UV
 * - 先轉 GRID_DEG 度，等行人路方磚對正街道網格（原版地圖 tile 嘅地磚都係跟住街）
 * - 注意：只適合 look-dev 嘅浮動原點（世界座標接近 0）；遊戲入面座標約 835000，要先減參考原點
 */
function applyRealGround(terrain: BABYLON.AbstractMesh[]) {
    const g = BABYLON.Tools.ToRadians(GRID_DEG * num("gsign", 1));
    const cs = Math.cos(g), sn = Math.sin(g);
    const specs: Record<string, { tex: string; w: number; h: number; tint: number; rough: number }> = {
        walk: { tex: "Tiles038", w: 1.1 * 2.2, h: 0.55 * 2.2, tint: num("gt", 0.64), rough: 0.9 },
        road: { tex: "Asphalt015", w: 3.0, h: 3.0, tint: 0.75, rough: 0.95 },
    };
    const mats: Record<string, BABYLON.PBRMaterial> = {};
    const tmp = new BABYLON.Vector3();
    for (const m of terrain) {
        if (!(m instanceof BABYLON.Mesh) || !m.material) continue;
        const spec = specs[m.material.name];
        const url = spec && cc0(spec.tex);
        if (!spec || !url) continue;
        const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        if (!pos) continue;
        const wm = m.computeWorldMatrix(true);
        const uvs = new Float32Array((pos.length / 3) * 2);
        for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
            BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], wm, tmp);
            uvs[j] = (tmp.x * cs - tmp.z * sn) / spec.w;
            uvs[j + 1] = (tmp.x * sn + tmp.z * cs) / spec.h;
        }
        m.setVerticesData(BABYLON.VertexBuffer.UVKind, uvs, false);
        let mat = mats[m.material.name];
        if (!mat) {
            mat = new BABYLON.PBRMaterial(`real_${m.material.name}`, scene);
            const tex = new BABYLON.Texture(url, scene);
            tex.anisotropicFilteringLevel = 8;
            mat.albedoTexture = tex;
            mat.albedoColor = new BABYLON.Color3(spec.tint, spec.tint, spec.tint);
            mat.metallic = 0;
            mat.roughness = spec.rough;
            mat.backFaceCulling = false;
            mats[m.material.name] = mat;
        }
        m.material = mat;
    }
    status.ground = Object.keys(mats);
}

/**
 * 「原版風格」光影：
 * - 太陽方向固定（正交鏡頭角度固定，陰影方向可以專門調靚）
 * - PCF 軟陰影：大廈投影落地面同隔籬大廈 —— 原版地圖 tile 入面烘焙咗嘅大廈影
 * - SSAO：牆腳、招牌底、窗框嘅暗角 —— 原版 3ds Max 預渲染嘅柔和感
 * - ACES 色調映射 + 略降飽和 + 暗角，似返 2002 年預渲染嘅相片質感
 */
function setupOrigLighting(
    camera: BABYLON.FreeCamera,
    target: BABYLON.Vector3,
    terrain: BABYLON.AbstractMesh[],
    buildings: BABYLON.AbstractMesh[],
    character: BABYLON.AbstractMesh | null,
) {
    scene.clearColor = new BABYLON.Color4(0.16, 0.16, 0.17, 1);

    const sky = new BABYLON.HemisphericLight("sky", new BABYLON.Vector3(0, 1, 0), scene);
    sky.intensity = num("sky", 0.95);
    sky.diffuse = new BABYLON.Color3(0.86, 0.91, 1.0);
    sky.groundColor = new BABYLON.Color3(0.36, 0.34, 0.31);

    // 太陽：方位角 sunaz（同鏡頭 yaw 一樣量法，度）、仰角 sunel。
    // 原版地圖 tile 嘅燈柱影向畫面左下拉 → 太陽喺畫面右後方，牆身主要靠天空光，所以預設 = 鏡頭方位 + 255°
    const az = BABYLON.Tools.ToRadians(num("sunaz", cam.yaw + 255)), el = BABYLON.Tools.ToRadians(num("sunel", 40));
    const toSun = new BABYLON.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const sun = new BABYLON.DirectionalLight("sun", toSun.scale(-1), scene);
    sun.intensity = num("sun", 2.4);
    sun.diffuse = new BABYLON.Color3(1.0, 0.95, 0.86);
    sun.position = target.add(toSun.scale(300));

    if (useShadow) {
        // 正交鏡頭視野細，陰影範圍只包住畫面附近，4096 貼圖 ≈ 每像素 4cm
        sun.autoUpdateExtends = false;
        const r = 90;
        sun.orthoLeft = -r; sun.orthoRight = r; sun.orthoTop = r; sun.orthoBottom = -r;
        sun.shadowMinZ = 1; sun.shadowMaxZ = 700;
        const sg = new BABYLON.ShadowGenerator(4096, sun);
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality = BABYLON.ShadowGenerator.QUALITY_HIGH;
        sg.bias = 0.0008;
        sg.normalBias = 0.02;
        sg.darkness = num("sd", 0.45);
        for (const m of buildings) { sg.addShadowCaster(m, false); m.receiveShadows = true; }
        for (const m of terrain) m.receiveShadows = true;
        if (character) {
            sg.addShadowCaster(character, true);
            character.getChildMeshes().forEach((m) => (m.receiveShadows = true));
        }
    }

    const pipe = new BABYLON.DefaultRenderingPipeline("orig", true, scene, [camera]);
    pipe.samples = 4;
    pipe.fxaaEnabled = true;
    pipe.imageProcessingEnabled = true;
    const ip = pipe.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = num("exposure", 1.25);
    ip.contrast = num("contrast", 1.12);
    ip.colorCurvesEnabled = true;
    const curves = new BABYLON.ColorCurves();
    curves.globalSaturation = num("sat", -18);
    curves.highlightsHue = 40; curves.highlightsDensity = 12; curves.highlightsSaturation = 20;
    curves.shadowsHue = 210; curves.shadowsDensity = 10; curves.shadowsSaturation = 25;
    ip.colorCurves = curves;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.6;
    ip.vignetteStretch = 0.4;
    ip.vignetteColor = new BABYLON.Color4(0, 0, 0, 0);

    if (useAO) {
        const ssao = new BABYLON.SSAO2RenderingPipeline("ssao", scene, { ssaoRatio: 0.75, blurRatio: 1 }, [camera]);
        ssao.radius = num("aor", 1.6);
        ssao.totalStrength = num("aos", 1.3);
        ssao.base = 0.08;
        ssao.samples = 16;
        ssao.maxZ = 1500;
        ssao.minZAspect = 0.5;
        ssao.expensiveBlur = true;
        status.ssaoSupported = BABYLON.SSAO2RenderingPipeline.IsSupported;
    }
}

function buildPanel() {
    const panel = document.getElementById("panel")!;
    if (q.get("ui") === "0") { panel.classList.add("hidden"); return; }
    const link = (label: string, params: string) => `<a href="?${params}">${label}</a>`;
    panel.innerHTML = `
      <b>Look-dev</b> 鏡頭 <span class="k">${camMode}</span>（zoom ${cam.zoom}、仰角 ${cam.elev}°、方位 ${cam.yaw}°）
      ／ 光影 <span class="k">${lightMode}</span> ／ 大廈包 <span class="k">${packId}</span>
      ／ 角色高 <span class="k">${status.characterHeight ?? "?"}m</span><br/>
      ${link("A 舊鏡頭", "look=now")}
      ${link("B 原版鏡頭", "cam=orig&light=now")}
      ${link("C 原版鏡頭+光影", "look=orig")}
      ${link("D C+樓高55%", "look=orig&pack=h55")}
      ${link("E D+鏡頭再近", "look=orig&pack=h55&zoom=9")}
      ${link("F C+寫實貼圖", "look=orig&pack=real&ground=real")}
      ${link("G F+樓高55%", "look=orig&pack=realh55&ground=real")}
      ${link("H G+鏡頭再近", "look=orig&pack=realh55&ground=real&zoom=9")}<br/>
      空地：${link("I 休憩處", "look=orig&city=h55&ground=real&open=1&tu=-64&tv=11&zoom=12")}
      ${link("J 街市檔", "look=orig&city=h55&ground=real&open=1&tu=104&tv=96&zoom=9")}
      ${link("K 舊圍欄（試點包）", "look=orig&pack=realh55&ground=real&open=1&tu=-100&tv=40&zoom=14")}
      ${link("L 鳥瞰", "look=orig&city=h55&ground=real&open=1&fade=0&tu=0&tv=0&zoom=45")}<br/>
      真實大廈：${link("M 信和中心", "look=orig&city=1&ground=real&open=1&tu=6&tv=8&zoom=20")}
      ${link("N M+樓高55%", "look=orig&city=h55&ground=real&open=1&tu=6&tv=8&zoom=14")}
      ${link("O 總統／荷李活", "look=orig&city=1&ground=real&open=1&tu=4&tv=85&zoom=20")}
      ${link("P 登打士街口", "look=orig&city=1&ground=real&open=1&tu=4&tv=-50&zoom=20")}
      ${link("Q 家樂坊", "look=orig&city=1&ground=real&open=1&tu=70&tv=-80&zoom=20")}
      ${link("R 東華三院文物館", "look=orig&city=1&ground=real&open=1&tu=140&tv=-120&zoom=12")}
      ${link("S 鳥瞰", "look=orig&city=1&ground=real&open=1&fade=0&tu=0&tv=0&zoom=75")}<br/>
      遊戲底圖：${link("T 而家嘅底圖（55%＋寫實路面）", "look=orig&pack=none&open=1&tu=0&tv=0&zoom=14")}
      ${status.error ? `<br/><span style="color:#f88">${status.error}</span>` : ""}`;
}

main().catch((e) => {
    status.error = String(e);
    console.error(e);
    buildPanel();
});
