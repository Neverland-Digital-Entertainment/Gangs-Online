/**
 * 小地圖（右上角）
 *
 * 入遊戲時由已載入嘅地形同大廈（包括後台地圖編輯加嘅大廈）畫一張俯視底圖，之後每幀只係：
 * 以玩家為中心、跟鏡頭方向轉（遊戲畫面「上」= 小地圖「上」）、畫自己（箭嘴）、其他玩家、
 * 出生點（🏠，走出範圍就貼住邊顯示方向）同指北「N」。
 * 撳一下或者按 M：放大睇大範圍。坐監時收埋。
 *
 * 用 DOM canvas（同 CoreSystemsUI 一樣），唔使額外渲染一次 3D 場景。
 */
import * as BABYLON from "@babylonjs/core";
import { GAME_CONSTANTS } from "@gangs-online/shared";
import { isTypingInGui } from "./guiFocus";

/** 底圖每米幾多像素（底圖太大會自動減） */
const BASE_PX_PER_M = 2;
const MAX_BASE_PX = 4096;
/** 細／大兩個模式：畫面直徑（CSS 像素）同顯示範圍（米） */
const MODES = {
    small: { size: 180, metres: 160 },
    large: { size: 420, metres: 600 },
};
const REDRAW_MS = 100;

const COLORS = {
    void: "#1c1e24",
    ground: "#6f6a60",
    pavement: "#cdc6b8",
    kerb: "#e2ddd2",
    road: "#3d4049",
    marking: "#e6b430",
    building: "#6b7386",
    buildingEdge: "#23262e",
    me: "#FFD700",
    other: "#ffffff",
};

/** 地形材質 → 顏色同畫嘅次序（數字細嘅先畫） */
function groundStyle(materialName: string): [string, number] {
    const n = materialName.toLowerCase();
    if (n === "ground_marking") return [COLORS.marking, 4];
    if (n.startsWith("ground_kerb")) return [COLORS.kerb, 3];
    if (n === "ground_asphalt" || n === "road") return [COLORS.road, 2];
    if (n === "ground_pavement" || n === "walk") return [COLORS.pavement, 1];
    return [COLORS.ground, 0];
}

export class MinimapUI {
    private scene: BABYLON.Scene;
    private camera: BABYLON.Camera;
    private base: HTMLCanvasElement | null = null;
    private minX = 0;
    private maxZ = 0;
    private pxPerM = BASE_PX_PER_M;

    private wrap: HTMLDivElement;
    private canvas: HTMLCanvasElement;
    private mode: keyof typeof MODES = "small";
    private lastDraw = 0;
    private heading = 0; // 世界座標 XZ 平面上嘅移動方向（radian，atan2(dx, dz)）
    private lastPos: BABYLON.Vector3 | null = null;
    private visible = true;

    constructor(scene: BABYLON.Scene, camera: BABYLON.Camera) {
        this.scene = scene;
        this.camera = camera;

        this.wrap = document.createElement("div");
        this.wrap.title = "小地圖：撳一下放大／縮細（M）";
        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "display:block;width:100%;height:100%;";
        this.wrap.appendChild(this.canvas);
        this.wrap.onclick = () => this.toggle();
        document.body.appendChild(this.wrap);
        this.applyMode();

        window.addEventListener("keydown", (e) => {
            if (e.key.toLowerCase() !== "m" || isTypingInGui()) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
            this.toggle();
        });
        window.addEventListener("resize", () => this.applyMode());
    }

    /** 由場景入面嘅地形同大廈畫底圖（地圖同後台編輯載入完先叫） */
    build(): void {
        const terrain: BABYLON.AbstractMesh[] = [];
        const buildings: BABYLON.AbstractMesh[] = [];
        for (const m of this.scene.meshes) {
            const md = m.metadata;
            if (!md || !m.isEnabled() || md.isOverrideCollider) continue;
            if (md.type === "terrain" && md.chunkId) terrain.push(m);
            else if ((md.type === "building" && (md.chunkId || md.overrideKey)) && m.isVisible) buildings.push(m);
        }
        if (terrain.length === 0) {
            console.warn("[Minimap] 搵唔到地形，小地圖唔畫");
            return;
        }

        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const m of terrain) {
            m.computeWorldMatrix(true);
            const bb = m.getBoundingInfo().boundingBox;
            minX = Math.min(minX, bb.minimumWorld.x);
            maxX = Math.max(maxX, bb.maximumWorld.x);
            minZ = Math.min(minZ, bb.minimumWorld.z);
            maxZ = Math.max(maxZ, bb.maximumWorld.z);
        }
        this.pxPerM = Math.min(BASE_PX_PER_M, MAX_BASE_PX / Math.max(maxX - minX, maxZ - minZ, 1));
        this.minX = minX;
        this.maxZ = maxZ;
        const base = document.createElement("canvas");
        base.width = Math.ceil((maxX - minX) * this.pxPerM);
        base.height = Math.ceil((maxZ - minZ) * this.pxPerM);
        const ctx = base.getContext("2d")!;
        ctx.fillStyle = COLORS.void;
        ctx.fillRect(0, 0, base.width, base.height);
        ctx.lineJoin = "round";

        // 地形：按材質分顏色同次序
        const layers = new Map<string, { order: number; meshes: BABYLON.AbstractMesh[] }>();
        for (const m of terrain) {
            const [color, order] = groundStyle(m.material?.name ?? "");
            if (!layers.has(color)) layers.set(color, { order, meshes: [] });
            layers.get(color)!.meshes.push(m);
        }
        for (const [color, { meshes }] of [...layers.entries()].sort((a, b) => a[1].order - b[1].order)) {
            const path = new Path2D();
            for (const m of meshes) this.addTriangles(path, m);
            ctx.fillStyle = color;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1; // 補三角形之間嘅細罅
            ctx.fill(path);
            ctx.stroke(path);
        }

        // 大廈：先用深色粗線描一次（成為外框），再填色蓋住內部嘅線
        const bpath = new Path2D();
        for (const m of buildings) this.addTriangles(bpath, m);
        ctx.strokeStyle = COLORS.buildingEdge;
        ctx.lineWidth = 2.5;
        ctx.stroke(bpath);
        ctx.fillStyle = COLORS.building;
        ctx.strokeStyle = COLORS.building;
        ctx.lineWidth = 0.8;
        ctx.fill(bpath);
        ctx.stroke(bpath);

        this.base = base;
        console.log(`🗺️ [Minimap] ${base.width}x${base.height}px, ${terrain.length} terrain + ${buildings.length} building meshes`);
    }

    /** 每幀叫；實際每 100ms 先畫一次 */
    update(player: BABYLON.Vector3, others: BABYLON.Vector3[], hidden = false): void {
        this.setVisible(!hidden && !!this.base);
        if (this.lastPos) {
            const dx = player.x - this.lastPos.x;
            const dz = player.z - this.lastPos.z;
            if (dx * dx + dz * dz > 0.0025) this.heading = Math.atan2(dx, dz);
        }
        this.lastPos = player.clone();
        const now = performance.now();
        if (!this.visible || now - this.lastDraw < REDRAW_MS) return;
        this.lastDraw = now;
        this.draw(player, others);
    }

    // ------------------------------------------------------------------

    /** 世界座標 → 底圖座標（X 向右、Z 向上；同由上望落嘅遊戲世界一致，唔會鏡像） */
    private toBase(x: number, z: number): [number, number] {
        return [(x - this.minX) * this.pxPerM, (this.maxZ - z) * this.pxPerM];
    }

    private addTriangles(path: Path2D, m: BABYLON.AbstractMesh): void {
        const positions = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        const indices = m.getIndices();
        if (!positions || !indices) return;
        m.computeWorldMatrix(true);
        const W = m.getWorldMatrix();
        const n = positions.length / 3;
        const bx = new Float32Array(n);
        const by = new Float32Array(n);
        const v = new BABYLON.Vector3();
        for (let i = 0; i < n; i++) {
            BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], W, v);
            [bx[i], by[i]] = this.toBase(v.x, v.z);
        }
        for (let t = 0; t + 2 < indices.length; t += 3) {
            const a = indices[t], b = indices[t + 1], c = indices[t + 2];
            // 由上望落面積差唔多係零（牆身）就唔畫：大廈大部分三角形都係牆
            const area2 = (bx[b] - bx[a]) * (by[c] - by[a]) - (bx[c] - bx[a]) * (by[b] - by[a]);
            if (Math.abs(area2) < 0.02) continue;
            path.moveTo(bx[a], by[a]);
            path.lineTo(bx[b], by[b]);
            path.lineTo(bx[c], by[c]);
            path.closePath();
        }
    }

    /** 底圖要轉幾多度，先令鏡頭望向嘅方向喺小地圖向上 */
    private rotation(): number {
        const f = this.camera.getDirection(BABYLON.Axis.Z);
        // 底圖座標：x 同世界一樣、y 同世界 z 相反
        return -Math.PI / 2 - Math.atan2(-f.z, f.x);
    }

    private draw(player: BABYLON.Vector3, others: BABYLON.Vector3[]): void {
        const base = this.base!;
        const { size, metres } = MODES[this.mode];
        const dpr = window.devicePixelRatio || 1;
        const px = Math.round(this.displaySize(size) * dpr);
        if (this.canvas.width !== px) {
            this.canvas.width = px;
            this.canvas.height = px;
        }
        const ctx = this.canvas.getContext("2d")!;
        const half = px / 2;
        const k = px / (metres * this.pxPerM); // 畫面像素 / 底圖像素
        const alpha = this.rotation();
        const [pbx, pby] = this.toBase(player.x, player.z);
        const cos = Math.cos(alpha), sin = Math.sin(alpha);
        const toScreen = (x: number, z: number): [number, number] => {
            const [bx, by] = this.toBase(x, z);
            const rx = (bx - pbx) * k, ry = (by - pby) * k;
            return [half + rx * cos - ry * sin, half + rx * sin + ry * cos];
        };

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = COLORS.void;
        ctx.fillRect(0, 0, px, px);
        ctx.save();
        ctx.translate(half, half);
        ctx.rotate(alpha);
        ctx.scale(k, k);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(base, -pbx, -pby);
        ctx.restore();

        // 其他玩家
        ctx.fillStyle = COLORS.other;
        ctx.strokeStyle = COLORS.buildingEdge;
        ctx.lineWidth = 1.5 * dpr;
        for (const o of others) {
            const [sx, sy] = toScreen(o.x, o.z);
            if (sx < 0 || sy < 0 || sx > px || sy > px) continue;
            ctx.beginPath();
            ctx.arc(sx, sy, 3.2 * dpr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }

        // 出生點：走出範圍就貼住邊，指住返去嘅方向
        const [hx, hy] = toScreen(GAME_CONSTANTS.SPAWN_X, GAME_CONSTANTS.SPAWN_Z);
        const r = half - 12 * dpr;
        let dx = hx - half, dy = hy - half;
        const dist = Math.hypot(dx, dy);
        if (dist > r) {
            dx *= r / dist;
            dy *= r / dist;
        }
        ctx.font = `${13 * dpr}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("🏠", half + dx, half + dy);

        // 指北：世界北 = -Z → 底圖 (0, +1)，跟底圖一齊轉 alpha
        const ndx = -Math.sin(alpha), ndy = Math.cos(alpha);
        const nr = half - 10 * dpr;
        ctx.font = `bold ${11 * dpr}px sans-serif`;
        ctx.lineWidth = 3 * dpr;
        ctx.strokeStyle = COLORS.void;
        ctx.strokeText("N", half + ndx * nr, half + ndy * nr);
        ctx.fillStyle = "#ff5a4f";
        ctx.fillText("N", half + ndx * nr, half + ndy * nr);

        // 自己：中間嘅箭嘴，指住行緊嘅方向
        const [fx, fy] = (() => {
            const [ax, ay] = toScreen(player.x + Math.sin(this.heading), player.z + Math.cos(this.heading));
            const ux = ax - half, uy = ay - half;
            const l = Math.hypot(ux, uy) || 1;
            return [ux / l, uy / l];
        })();
        const s = 8 * dpr;
        ctx.beginPath();
        ctx.moveTo(half + fx * s, half + fy * s);
        ctx.lineTo(half - fx * s * 0.6 - fy * s * 0.65, half - fy * s * 0.6 + fx * s * 0.65);
        ctx.lineTo(half - fx * s * 0.25, half - fy * s * 0.25);
        ctx.lineTo(half - fx * s * 0.6 + fy * s * 0.65, half - fy * s * 0.6 - fx * s * 0.65);
        ctx.closePath();
        ctx.fillStyle = COLORS.me;
        ctx.strokeStyle = COLORS.buildingEdge;
        ctx.lineWidth = 1.5 * dpr;
        ctx.fill();
        ctx.stroke();
    }

    private displaySize(size: number): number {
        // 細畫面（手機）縮細少少，唔好遮住太多
        return window.innerWidth < 640 ? Math.round(size * 0.72) : size;
    }

    private applyMode(): void {
        const size = this.displaySize(MODES[this.mode].size);
        const round = this.mode === "small";
        this.wrap.style.cssText = `
            position: fixed; top: 10px; right: 10px; z-index: 850;
            width: ${size}px; height: ${size}px; overflow: hidden; cursor: pointer;
            border: 3px solid #FFD700; border-radius: ${round ? "50%" : "12px"};
            background: ${COLORS.void}; box-shadow: 0 2px 10px rgba(0,0,0,0.6);
            display: ${this.visible && this.base ? "block" : "none"};
        `;
        this.lastDraw = 0;
    }

    private toggle(): void {
        this.mode = this.mode === "small" ? "large" : "small";
        this.applyMode();
    }

    private setVisible(v: boolean): void {
        if (v === this.visible && this.wrap.style.display === (v ? "block" : "none")) return;
        this.visible = v;
        this.wrap.style.display = v ? "block" : "none";
    }
}
