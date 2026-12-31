import * as BABYLON from "@babylonjs/core";
import { cameraConfig, sunConfig } from "../config";

/**
 * 太陽真影
 *
 * - 太陽方向固定（睇 config.ts 嘅 sunConfig），鏡頭角度亦固定，
 *   所以陰影範圍可以啱啱好包住畫面，唔使好大張貼圖。
 * - 投影嘅有：大廈、街道道具（IP_）、角色。每次只畫會影到畫面嘅物件。
 * - 手機用細啲嘅貼圖，每 3 幀先更新一次。網址加 ?shadow=0 / low / high 可以自己揀。
 */

/** 畫面會見到嘅最高位置（米）：陰影範圍要包埋大廈牆身同天台 */
const MAX_RECEIVER_Y = 26;
/** 陰影範圍喺畫面外多留幾多（米）：鏡頭跟人有延遲、低畫質隔幾幀先更新 */
const MARGIN = 3;
const LIGHT_DIST = 150;

export type ShadowQuality = "off" | "low" | "high";

type StaticCaster = { mesh: BABYLON.AbstractMesh; x: number; y: number; r: number };

function pickQuality(): ShadowQuality {
    const q = new URLSearchParams(window.location.search).get("shadow");
    if (q === "0" || q === "off") return "off";
    if (q === "low" || q === "high") return q;
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ? "low" : "high";
}

export class SunShadowSystem {
    readonly quality: ShadowQuality;
    readonly sun: BABYLON.DirectionalLight;
    private generator: BABYLON.ShadowGenerator | null = null;
    private statics: StaticCaster[] = [];
    /** 角色 root → 佢啲有頂點嘅 mesh */
    private characters = new Map<BABYLON.AbstractMesh, BABYLON.AbstractMesh[]>();
    private list: BABYLON.AbstractMesh[] = [];
    // 光源座標系嘅橫、直軸（同 Babylon LookAtLH 一樣）
    private right = BABYLON.Vector3.Zero();
    private up = BABYLON.Vector3.Zero();
    private toSun = BABYLON.Vector3.Zero();
    private half = { w: 0, h: 0 };
    private offset = { x: 0, y: 0 };
    private center = { x: 0, y: 0 };
    private aspect = 0;
    private zoom = 0;
    private frame = 0;

    constructor(private scene: BABYLON.Scene) {
        this.sun = new BABYLON.DirectionalLight("sun", BABYLON.Vector3.Down(), scene);
        this.setDirection(sunConfig.azimuthFromCamera, sunConfig.elevation);
        this.sun.intensity = sunConfig.sunIntensity;
        this.sun.diffuse = BABYLON.Color3.FromArray(sunConfig.sunColor);
        this.sun.specular = this.sun.diffuse.scale(0.4);

        this.quality = pickQuality();
        if (this.quality === "off") return;

        this.sun.autoUpdateExtends = false;
        this.sun.autoCalcShadowZBounds = false;
        this.sun.shadowOrthoScale = 0;
        this.sun.shadowMinZ = 1;
        this.sun.shadowMaxZ = LIGHT_DIST * 2;
        const high = this.quality === "high";
        const g = new BABYLON.ShadowGenerator(high ? 4096 : 2048, this.sun);
        g.usePercentageCloserFiltering = true;
        g.filteringQuality = high ? BABYLON.ShadowGenerator.QUALITY_HIGH : BABYLON.ShadowGenerator.QUALITY_LOW;
        g.bias = 0.00025;
        g.normalBias = 0.02;
        g.transparencyShadow = true;   // 大廈淡出咗，影照留低（唔會閃）
        g.setDarkness(0);
        const map = g.getShadowMap()!;
        // 真正嘅名單每次由 getCustomRenderList 俾；renderList 唔可以係空，否則材質會當冇影
        map.renderList = [new BABYLON.Mesh("sunShadowList", scene)];
        map.getCustomRenderList = () => this.list as any;
        map.refreshRate = 0;           // 由 update() 決定幾時畫
        this.generator = g;
    }

    /** 改太陽方向（方位由鏡頭方位起計；度） */
    setDirection(azimuthFromCamera: number, elevation: number): void {
        const az = BABYLON.Tools.ToRadians(cameraConfig.yaw + azimuthFromCamera);
        const el = BABYLON.Tools.ToRadians(elevation);
        this.toSun.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
        const dir = this.toSun.scale(-1);
        this.right = BABYLON.Vector3.Cross(BABYLON.Vector3.Up(), dir).normalize();
        this.up = BABYLON.Vector3.Cross(dir, this.right).normalize();
        this.sun.direction = dir;
        this.statics.forEach((s) => this.locate(s));
        this.aspect = 0; // 下次 update 重新計範圍
    }

    private locate(s: StaticCaster): void {
        const b = s.mesh.getBoundingInfo().boundingSphere;
        s.x = BABYLON.Vector3.Dot(b.centerWorld, this.right);
        s.y = BABYLON.Vector3.Dot(b.centerWorld, this.up);
        s.r = b.radiusWorld;
    }

    /** 大廈、街道道具：唔會郁，位置只計一次 */
    addStatic(mesh: BABYLON.AbstractMesh): void {
        if (!this.generator) return;
        this.receive(mesh);
        mesh.computeWorldMatrix(true);
        const s: StaticCaster = { mesh, x: 0, y: 0, r: 0 };
        this.locate(s);
        this.statics.push(s);
    }

    /** 拆咗嘅嘢（屋內場景）唔再記住 */
    prune(): void { this.statics = this.statics.filter((s) => !s.mesh.isDisposed()); }

    /** 只接收影（地面） */
    receive(mesh: BABYLON.AbstractMesh): void {
        if (!this.generator) return;
        const target = mesh instanceof BABYLON.InstancedMesh ? mesh.sourceMesh : mesh;
        target.receiveShadows = true;
    }

    /** 角色：成個模型一齊加（root 之下全部 mesh） */
    addCharacter(root: BABYLON.AbstractMesh): void {
        if (!this.generator) return;
        const parts = [root, ...root.getChildMeshes(false)].filter((m) => m.getTotalVertices() > 0);
        parts.forEach((m) => { m.receiveShadows = true; });
        this.characters.set(root, parts);
    }

    /**
     * 每幀叫一次。focus = 畫面中心望住嘅地面位置。
     */
    update(focus: BABYLON.Vector3): void {
        const map = this.generator?.getShadowMap();
        if (!map) return;
        if (this.quality === "low" && this.frame++ % 3 !== 0) return;
        this.fit();
        // 陰影範圍跟鏡頭郁，但要逐格貼圖像素咁郁，否則影邊會閃
        const size = map.getSize().width;
        const tx = (this.half.w * 2) / size, ty = (this.half.h * 2) / size;
        const cx = Math.round((BABYLON.Vector3.Dot(focus, this.right) + this.offset.x) / tx) * tx;
        const cy = Math.round((BABYLON.Vector3.Dot(focus, this.up) + this.offset.y) / ty) * ty;
        this.center.x = cx; this.center.y = cy;
        const depth = BABYLON.Vector3.Dot(focus, this.toSun) + LIGHT_DIST;
        this.sun.position = this.right.scale(cx).add(this.up.scale(cy)).add(this.toSun.scale(depth));

        this.list.length = 0;
        for (const s of this.statics) {
            if (Math.abs(s.x - cx) > this.half.w + s.r || Math.abs(s.y - cy) > this.half.h + s.r) continue;
            if (!s.mesh.isDisposed()) this.list.push(s.mesh);
        }
        for (const [root, parts] of this.characters) {
            if (root.isDisposed()) { this.characters.delete(root); continue; }
            if (!root.isEnabled()) continue; // 太遠，EnemyManager 收埋咗
            const p = root.position;
            if (Math.abs(BABYLON.Vector3.Dot(p, this.right) - cx) > this.half.w + 4) continue;
            if (Math.abs(BABYLON.Vector3.Dot(p, this.up) - cy) > this.half.h + 4) continue;
            this.list.push(...parts);
        }
        map.resetRefreshCounter();
    }

    /** 計陰影範圍：畫面四角投落地面（y=0）同最高天台（y=26），再轉去光源座標 */
    private fit(): void {
        const cam = this.scene.activeCamera;
        if (!cam) return;
        const aspect = this.scene.getEngine().getAspectRatio(cam);
        const zoom = cam.orthoTop ?? cameraConfig.zoom;
        if (aspect === this.aspect && zoom === this.zoom) return;
        this.aspect = aspect; this.zoom = zoom;
        const yaw = BABYLON.Tools.ToRadians(cameraConfig.yaw), el = BABYLON.Tools.ToRadians(cameraConfig.elevation);
        const back = new BABYLON.Vector3(Math.sin(yaw), 0, Math.cos(yaw));      // 地面上由目標指向鏡頭
        const side = new BABYLON.Vector3(back.z, 0, -back.x);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const h of [0, MAX_RECEIVER_Y]) {
            // 畫面直向 v = h·cos(el) − d·sin(el) → d = (h·cos(el) − v) / sin(el)
            const d = (h * Math.cos(el) - sy * zoom) / Math.sin(el);
            const p = side.scale(sx * zoom * aspect).add(back.scale(d));
            p.y = h;
            const lx = BABYLON.Vector3.Dot(p, this.right), ly = BABYLON.Vector3.Dot(p, this.up);
            x0 = Math.min(x0, lx); x1 = Math.max(x1, lx);
            y0 = Math.min(y0, ly); y1 = Math.max(y1, ly);
        }
        this.half = { w: (x1 - x0) / 2 + MARGIN, h: (y1 - y0) / 2 + MARGIN };
        this.offset = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
        this.sun.orthoLeft = -this.half.w; this.sun.orthoRight = this.half.w;
        this.sun.orthoBottom = -this.half.h; this.sun.orthoTop = this.half.h;
    }

    /** 除錯用：今次陰影畫咗幾多件 */
    get casterCount(): number { return this.list.length; }
}
