/**
 * 屋內場景（原裝房屋）：入屋、睇樓、裝修擺位。
 *
 * - 單位喺地圖外好遠（shared homeToWorld）；兩幅後牆對正鏡頭，前面兩邊開通，間隔牆切低，好似剖面圖咁睇到晒
 * - 屋入面行路用細格尋路（傢俬、間隔牆會繞過）；㩒大門出去，㩒衣櫃／鞋櫃開櫃
 * - 睇樓（原裝：成間屋連傢俬，拖住嚟睇，撳任何掣離開）只係自己畫面，人仲喺地產公司
 * - 裝修：拖或者㩒嚟移位，R 轉向，綠 = 擺得，紅 = 擺唔到；最後由伺服器再驗一次
 */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import {
    HOUSE_TYPES, HOUSING_RULES as R, HouseType, HomeGood, HomeRect, PlacedGood, flatRef, homeGood, homeToWorld, worldToHome, goodRect, goodHeight, snapGood, placeError, hostOf,
} from "@gangs-online/shared";
import { Kit, HomeMaterials, modelOf, lampLight } from "../entities/homeModels";
import { ARTS, paintArt } from "../entities/homeTextures";
import { PlayerManager } from "../entities/PlayerManager";
import { SunShadowSystem } from "./SunShadowSystem";
import { cameraConfig, characterCollisionConfig, sunConfig } from "../config";
import { updateCameraOrtho } from "../utils/BabylonUtils";
import { photograph } from "../utils/modelPhoto";

export interface HomeLook { flat?: string; type: HouseType["id"]; label: string; owner?: string; mine?: boolean; wall: string; floor: string; items: PlacedGood[] }
export interface HomeEdit { good: HomeGood; receipt?: string; index: number; item: PlacedGood; error: string | null }

const deg = Math.PI / 180;
const EL = cameraConfig.elevation * deg;
const Q = Math.SQRT1_2;
/** 屋入面啲人行得窄啲，唔會卡喺門口 */
const BODY = 0.35;
const CELL = 0.25;

export class HomeSceneSystem {
    /** 而家見到嘅單位（屋企或者睇樓） */
    look: HomeLook | null = null;
    viewing = false;
    edit: HomeEdit | null = null;
    /** 面板用：場景有嘢變（入屋、換擺設、揀咗件嘢） */
    onChange: (() => void) | null = null;
    /** 行到衣櫃、鞋櫃前面 */
    onCabinet: ((kind: "clothes" | "shoes") => void) | null = null;
    /** 裝修模式：㩒傢俬 = 揀嚟郁 */
    decorating = false;
    /** 面板遮住畫面幾多（像素）：鏡頭會讓返位 */
    inset = { right: 0, bottom: 0 };

    readonly mats: HomeMaterials;
    private slot = 0;
    private type!: HouseType;
    private root: BABYLON.TransformNode | null = null;   // 牆、地板
    private rootKey = "";
    private nodes: { key: string; node: BABYLON.TransformNode; col: BABYLON.Mesh | null }[] = [];
    private ghost: { key: string; node: BABYLON.TransformNode; plate: BABYLON.Mesh } | null = null;
    private path: { x: number; z: number }[] = [];
    private then: (() => void) | null = null;
    private pan = { s: 0, t: 0 };
    private zoom = 0;
    private drag: { x: number; y: number } | null = null;
    private old: { sun: number; sunC: BABYLON.Color3; sky: number; skyC: BABYLON.Color3; ground: BABYLON.Color3; clear: BABYLON.Color4 } | null = null;
    private shapes = new Map<string, BABYLON.StandardMaterial>();
    private lastBody = 0;

    constructor(private room: Room, private scene: BABYLON.Scene, private players: PlayerManager, private sun: SunShadowSystem, private camera: BABYLON.FreeCamera) {
        this.mats = new HomeMaterials(scene);
        room.onMessage("homeEnter", (m: HomeLook) => { this.viewing = false; this.open(m, flatRef(m.flat)!.slot); });
        room.onMessage("homeUpdate", (m: HomeLook) => { if (this.look?.flat === m.flat && !this.viewing) this.open(m, this.slot); });
        room.onMessage("homeLeft", () => { if (!this.viewing) this.close(); });
        room.onMessage("homeView", (m: HomeLook) => { this.viewing = true; this.pan = { s: 0, t: 0 }; this.open(m, 0); this.snapCamera(); });

        const canvas = scene.getEngine().getRenderingCanvas()!;
        canvas.addEventListener("pointermove", (e) => this.pointerMove(e));
        window.addEventListener("pointerup", () => { this.drag = null; });
        window.addEventListener("pointercancel", () => { this.drag = null; });
        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            if (this.viewing) { e.stopImmediatePropagation(); this.endView(); return; } // 原裝：撳任何掣離開
            if (!this.edit) return;
            if (e.key.toLowerCase() === "r") this.rotate();
            else if (e.key === "Enter") this.confirm();
            else if (e.key === "Escape") this.cancel();
        }, true);
    }

    get active(): boolean { return !!this.look; }
    get inside(): boolean { return !!this.look && !this.viewing; }
    private me() { return this.players.getEntity(this.room.sessionId)?.mesh ?? null; }

    // ==================== 入屋、離開 ====================

    private open(look: HomeLook, slot: number): void {
        const fresh = !this.look || this.slot !== slot || this.look.flat !== look.flat;
        if (fresh) { this.zoom = 0; this.clear(); this.path = []; this.then = null; this.edit = null; this.decorating = false; }
        this.look = look; this.slot = slot; this.type = HOUSE_TYPES[look.type];
        this.lights(true);
        this.buildRoom();
        this.syncItems();
        if (this.edit && this.edit.index >= 0) this.edit = null; // 擺好咗 / 俾人改咗，要重新揀
        this.syncGhost();
        this.onChange?.();
    }

    private close(): void {
        if (!this.look) return;
        this.clear();
        this.look = null; this.viewing = false; this.edit = null; this.decorating = false; this.path = []; this.then = null;
        this.lights(false);
        this.onChange?.();
    }

    /** 睇完樓：鏡頭返去自己度 */
    endView(): void {
        if (!this.viewing) return;
        this.close();
        const me = this.me();
        if (me) { this.camera.position.x = me.position.x + cameraConfig.offset.x; this.camera.position.z = me.position.z + cameraConfig.offset.z; }
    }

    private clear(): void {
        this.root?.dispose(); this.root = null;
        for (const k of this.rootKey.split("|").slice(2)) this.mats.drop(k); // 牆紙、地板貼圖好大，走咗就放返記憶體
        this.rootKey = "";
        this.nodes.forEach((n) => { n.node.dispose(); n.col?.dispose(); });
        this.nodes = [];
        this.ghost?.node.dispose(); this.ghost?.plate.dispose(); this.ghost = null;
        this.sun.prune();
    }

    /** 室內光：太陽收細、暖啲，天光補返；背景轉深色 */
    private lights(on: boolean): void {
        const sky = this.scene.getLightByName("sky") as BABYLON.HemisphericLight;
        if (on && !this.old) {
            this.old = { sun: this.sun.sun.intensity, sunC: this.sun.sun.diffuse, sky: sky.intensity, skyC: sky.diffuse, ground: sky.groundColor, clear: this.scene.clearColor };
            this.sun.sun.intensity = sunConfig.sunIntensity * 0.62;
            this.sun.sun.diffuse = new BABYLON.Color3(1, 0.9, 0.76);
            sky.intensity = 1.05; sky.diffuse = new BABYLON.Color3(1, 0.95, 0.88); sky.groundColor = new BABYLON.Color3(0.5, 0.45, 0.4);
            this.scene.clearColor = new BABYLON.Color4(0.035, 0.036, 0.045, 1);
        } else if (!on && this.old) {
            const o = this.old; this.old = null;
            this.sun.sun.intensity = o.sun; this.sun.sun.diffuse = o.sunC; sky.intensity = o.sky; sky.diffuse = o.skyC; sky.groundColor = o.ground; this.scene.clearColor = o.clear;
        }
    }

    // ==================== 砌房間 ====================

    /** 柔邊貼片（接觸影、燈光、綠紅地腳） */
    private soft(kind: "edge" | "blob" | "pool" | "flat", color: string, alpha: number): BABYLON.StandardMaterial {
        const key = `${kind}|${color}|${alpha}`;
        let m = this.shapes.get(key);
        if (m) return m;
        m = new BABYLON.StandardMaterial(`home_soft_${key}`, this.scene);
        m.disableLighting = true; m.emissiveColor = BABYLON.Color3.FromHexString(color).toLinearSpace(); m.alpha = alpha; m.zOffset = -1; m.backFaceCulling = false;
        if (kind !== "flat") {
            const t = new BABYLON.DynamicTexture(`home_soft_${kind}`, 128, this.scene, true), g = t.getContext() as CanvasRenderingContext2D, d = g.getImageData(0, 0, 128, 128);
            for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
                const u = Math.abs(x - 63.5) / 64, v = Math.abs(y - 63.5) / 64, f = (k: number) => Math.min(1, Math.max(0, (1 - k) / 0.3)), s = (k: number) => k * k * (3 - 2 * k);
                const a = kind === "edge" ? Math.pow(y / 127, 2.2) : kind === "blob" ? s(f(u)) * s(f(v)) : Math.pow(Math.max(0, 1 - Math.hypot(u, v)), 1.7);
                d.data.set([255, 255, 255, a * 255], (y * 128 + x) * 4);
            }
            g.putImageData(d, 0, 0); t.update(false); t.hasAlpha = true;
            m.opacityTexture = t;
        }
        if (kind === "pool") m.alphaMode = BABYLON.Constants.ALPHA_ADD;
        this.shapes.set(key, m);
        return m;
    }
    private patch(name: string, m: BABYLON.Material, w: number, d: number, x: number, y: number, z: number, rot: [number, number, number], parent: BABYLON.Node): BABYLON.Mesh {
        const p = BABYLON.MeshBuilder.CreatePlane(name, { width: w, height: d }, this.scene);
        p.material = m; p.parent = parent; p.position.set(x, y, z); p.rotation.set(...rot); p.isPickable = false;
        return p;
    }

    /** 燈光：只照到屋入面，唔好漏出牆外。where 0 = 地下（a, b）、1 = 左後牆（a, 高）、2 = 右後牆（b, 高） */
    private pool(m: BABYLON.Material, where: 0 | 1 | 2, s: number, t: number, rs: number, rt: number, parent: BABYLON.Node): void {
        const S = where === 2 ? this.type.d : this.type.w, T = where === 0 ? this.type.d : R.WALL_H, s0 = Math.max(0, s - rs), s1 = Math.min(S, s + rs), t0 = Math.max(0, t - rt), t1 = Math.min(T, t + rt);
        const mesh = new BABYLON.Mesh("homePool", this.scene), d = new BABYLON.VertexData(), p: number[] = [], u: number[] = [];
        for (const [x, y] of [[s0, t0], [s1, t0], [s1, t1], [s0, t1]]) { p.push(...(where === 0 ? [x, 0.04, y] : where === 1 ? [x, y, 0.012] : [0.012, y, x])); u.push((x - s + rs) / (2 * rs), (y - t + rt) / (2 * rt)); }
        d.positions = p; d.uvs = u; d.indices = [0, 1, 2, 0, 2, 3]; d.normals = [0, 1, 2, 3].flatMap(() => (where === 0 ? [0, 1, 0] : where === 1 ? [0, 0, 1] : [1, 0, 0]));
        d.applyToMesh(mesh); mesh.material = m; mesh.parent = parent; mesh.isPickable = false;
    }

    private frame(name: string): BABYLON.TransformNode {
        const o = homeToWorld(this.slot, 0, 0), n = new BABYLON.TransformNode(name, this.scene);
        n.position.set(o.x, 0, o.z); n.rotation.y = -10 * deg; // 街道網格轉咗 10°；x = a、z = b
        return n;
    }

    private buildRoom(): void {
        const look = this.look!, t = this.type, key = [this.slot, look.type, look.wall, look.floor].join("|");
        if (key === this.rootKey) return;
        const [, , oldWall, oldFloor] = this.rootKey.split("|");
        this.root?.dispose(); this.sun.prune(); this.rootKey = key;
        for (const [a, b] of [[oldWall, look.wall], [oldFloor, look.floor]]) if (a && a !== b) this.mats.drop(a);
        const root = this.root = this.frame("homeRoom"), H = R.WALL_H, T = 0.2, k = new Kit();
        const PLASTER = "#d9d3c6/0.9", CAP = "#26272b/0.9", FRAME = "#e9e6de/0.45", ALU = "#80868c/0.4/0.1";
        const china = look.wall.startsWith("wall_") && homeGood(look.wall)?.feel === "中國", trim = china ? "rosewood" : homeGood(look.wall)?.feel === "Cyber" ? "#2b2e34/0.45" : FRAME;

        /** 牆面：s 沿牆、y 高度；side 0 = 左後牆、1 = 右後牆 */
        const face = (side: 0 | 1, s0: number, s1: number, y0: number, y1: number, off = 0.002) => {
            if (s1 - s0 < 0.001 || y1 - y0 < 0.001) return;
            const P = (s: number, y: number): [number, number, number] => (side === 0 ? [s, y, off] : [off, y, s]);
            k.quad(look.wall, [P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1)], side === 0 ? [0, 0, 1] : [1, 0, 0], [[s0, y0], [s1, y0], [s1, y1], [s0, y1]]);
            const c = (s0 + s1) / 2, w = s1 - s0;
            side === 0 ? k.box(PLASTER, w, y1 - y0, T, c, y0, -T / 2, { r: 0 }) : k.box(PLASTER, T, y1 - y0, w, -T / 2, y0, c, { r: 0 });
        };
        /** 沿牆放件：w 沿牆、d 出牆 */
        const put = (side: 0 | 1, m: string, w: number, h: number, d: number, s: number, y: number, out: number, r = 0.01) => (side === 0 ? k.box(m, w, h, d, s, y, out, { r }) : k.box(m, d, h, w, out, y, s, { r }));
        for (const side of [0, 1] as const) {
            const L = side === 0 ? t.w : t.d;
            const holes = t.windows.filter((w) => w.wall === side).map((w) => ({ a: w.at - w.w / 2, b: w.at + w.w / 2, y0: w.y0, y1: w.y1, door: false }));
            if (side === 1) holes.push({ a: t.door - 0.75, b: t.door + 0.75, y0: 0, y1: 3.4, door: true });
            holes.sort((x, y) => x.a - y.a);
            let s = 0;
            for (const h of holes) {
                face(side, s, h.a, 0, H); face(side, h.a, h.b, 0, h.y0); face(side, h.a, h.b, h.y1, H);
                put(side, trim, h.a - s, 0.2, 0.05, (s + h.a) / 2, 0, 0.025); if (!h.door) put(side, trim, h.b - h.a, 0.2, 0.05, (h.a + h.b) / 2, 0, 0.025);
                s = h.b;
                const c = (h.a + h.b) / 2, w = h.b - h.a;
                if (h.door) {
                    for (const e of [h.a, h.b]) put(side, trim, 0.12, h.y1 + 0.06, 0.12, e, 0, 0.02);
                    put(side, trim, w + 0.24, 0.12, 0.12, c, h.y1, 0.02);
                    put(side, "walnut", w - 0.1, h.y1, 0.08, c, 0, -0.07);
                    for (const [y, q] of [[0.3, 1.1], [1.7, 1.4]]) put(side, "walnut", w - 0.45, q, 0.03, c, y, -0.02, 0.012);
                    k.ball("#b48a3c/0.3/0.1", 0.055, 0.055, 0.055, 0.04, 1.62, h.a + 0.2, 14);
                    k.cyl("#b48a3c/0.3/0.1", 0.035, 0.035, 0.02, -0.02, 2.45, c, { rot: [0, 0, -Math.PI / 2], seg: 14 }); // 防盜眼
                    k.box("#5f4a34/1", 0.9, 0.03, 1.35, 0.62, 0, c, { r: 0.01 }).card("pic:mat", 1.25, 0.8, 0.62, 0.034, c, [-Math.PI / 2, Math.PI / 2, 0]);
                    // 門鐘、燈掣
                    put(side, FRAME, 0.16, 0.22, 0.03, h.a - 0.35, 2.05, 0.015); put(side, "#ffffff/0.4", 0.07, 0.1, 0.02, h.a - 0.35, 2.11, 0.035);
                } else {
                    const y = (h.y0 + h.y1) / 2, hh = h.y1 - h.y0;
                    side === 0 ? k.card("pic:view", w, hh, c, y, -0.17) : k.card("pic:view", w, hh, -0.17, y, c, [0, Math.PI / 2, 0]);
                    side === 0 ? k.box("glass#cfe2ea/0.14", w, hh, 0.01, c, h.y0, -0.1, { r: 0 }) : k.box("glass#cfe2ea/0.14", 0.01, hh, w, -0.1, h.y0, c, { r: 0 });
                    const n = Math.max(2, Math.round(w / 1.1));
                    for (let i = 0; i <= n; i++) put(side, ALU, 0.06, hh, 0.08, h.a + 0.03 + (i * (w - 0.06)) / n, h.y0, -0.08);
                    for (const e of [h.y0, h.y1 - 0.06, h.y0 + hh * 0.72]) put(side, ALU, w, 0.06, 0.08, c, e, -0.08);
                    put(side, FRAME, w + 0.16, 0.06, 0.32, c, h.y0 - 0.06, 0.02, 0.015);
                    for (const e of [h.a, h.b]) put(side, PLASTER, 0.02, hh, T, e, h.y0, -T / 2, 0); put(side, PLASTER, w, 0.02, T, c, h.y1 - 0.01, -T / 2, 0);
                    // 窗簾：打摺布
                    const rod = h.y1 + 0.2, cloth = china ? "velvet" : "linen";
                    side === 0 ? k.rod(ALU, [h.a - 0.2, rod, 0.13], [h.b + 0.2, rod, 0.13], 0.025) : k.rod(ALU, [0.13, rod, h.a - 0.2], [0.13, rod, h.b + 0.2], 0.025);
                    const low = Math.max(0.05, h.y0 - 0.25);
                    for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { const p = (e < 0 ? h.a - 0.1 : h.b + 0.1) - e * i * 0.085; const q: [number, number][] = [[0, 0], [0.06, 0], [0.052, (rod - low) * 0.6], [0.04, rod - low], [0, rod - low]]; side === 0 ? k.lathe(cloth, q, p, low, 0.11 + (i % 2) * 0.03, { seg: 8 }) : k.lathe(cloth, q, 0.11 + (i % 2) * 0.03, low, p, { seg: 8 }); }
                }
            }
            face(side, s, L, 0, H); put(side, trim, L - s, 0.2, 0.05, (s + L) / 2, 0, 0.025);
            side === 0 ? k.box(CAP, L + T, 0.05, T, (L - T) / 2, H, -T / 2, { r: 0 }) : k.box(CAP, T, 0.05, L, -T / 2, H, L / 2, { r: 0 });
            put(side, trim, L, 0.09, 0.07, L / 2, H - 0.09, 0.035, 0.02);
        }
        // 間隔牆：切低，等睇到入面
        const wt = R.WALL_T, ch = R.CUT_H;
        for (const w of t.walls) {
            const along = w.b0 === w.b1, s0 = along ? w.a0 : w.b0, s1 = along ? w.a1 : w.b1, at = along ? w.b0 : w.a0, c = (s0 + s1) / 2, l = s1 - s0;
            along ? k.box(PLASTER, l, ch, wt, c, 0, at, { r: 0 }).box(CAP, l + 0.02, 0.04, wt + 0.02, c, ch, at, { r: 0 }) : k.box(PLASTER, wt, ch, l, at, 0, c, { r: 0 }).box(CAP, wt + 0.02, 0.04, l + 0.02, at, ch, c, { r: 0 });
            for (const e of [-1, 1]) {
                const off = at + e * (wt / 2 + 0.003), P = (s: number, y: number): [number, number, number] => (along ? [s, y, off] : [off, y, s]);
                k.quad(look.wall, [P(s0, 0), P(s1, 0), P(s1, ch), P(s0, ch)], along ? [0, 0, e] : [e, 0, 0], [[s0, 0], [s1, 0], [s1, ch], [s0, ch]]);
                along ? k.box(trim, l, 0.16, 0.03, c, 0, at + e * (wt / 2 + 0.015)) : k.box(trim, 0.03, 0.16, l, at + e * (wt / 2 + 0.015), 0, c);
            }
        }
        // 樓板邊
        k.box("#3a3b40/0.9", t.w + T, 0.35, t.d + T, (t.w - T) / 2, -0.37, (t.d - T) / 2, { r: 0 });
        const walls = k.build("homeWalls", this.mats, this.scene);
        walls.parent = root;
        // 地板：名要 T 開頭，腳下偵測先認得
        const f = new Kit().quad(look.floor, [[0, 0, 0], [t.w, 0, 0], [t.w, 0, t.d], [0, 0, t.d]], [0, 1, 0], [[0, 0], [t.w, 0], [t.w, t.d], [0, t.d]]).build("T_homeFloor", this.mats, this.scene);
        f.parent = root;
        for (const m of root.getChildMeshes()) { if (/view|glow|glass/.test(m.name)) continue; m.parent === f ? this.sun.receive(m) : this.sun.addStatic(m); }
        // 牆腳柔和暗位
        const dark = this.soft("edge", "#000000", 0.42), flat = Math.PI / 2;
        this.patch("homeAO", dark, t.w, 1, t.w / 2, 0.006, 0.5, [flat, 0, 0], root).scaling.y = -1;
        this.patch("homeAO", dark, t.d, 1, 0.5, 0.007, t.d / 2, [flat, flat, 0], root).scaling.y = -1;
        // 固定設備
        t.fixed.forEach((p, i) => { const g = homeGood(p.g)!, n = this.model(g, `homeFix${i}`); this.place(n, g, p, 0); n.parent = root; for (const m of n.getChildMeshes()) this.sun.addStatic(m); this.collider(goodRect(g, p), g.h, root); });
        for (const w of t.walls) { const h = wt / 2; this.collider(w.a0 === w.a1 ? { a0: w.a0 - h, a1: w.a0 + h, b0: w.b0, b1: w.b1 } : { a0: w.a0, a1: w.a1, b0: w.b0 - h, b1: w.b0 + h }, 2.5, root); }
    }

    private collider(r: HomeRect, h: number, parent: BABYLON.Node): BABYLON.Mesh {
        const m = BABYLON.MeshBuilder.CreateBox("homeCol", { width: r.a1 - r.a0, height: Math.max(h, 1), depth: r.b1 - r.b0 }, this.scene);
        m.position.set((r.a0 + r.a1) / 2, Math.max(h, 1) / 2, (r.b0 + r.b1) / 2);
        m.parent = parent; m.isVisible = false; m.isPickable = false; m.checkCollisions = true;
        return m;
    }

    // ==================== 傢俬 ====================

    private model(g: HomeGood, name: string): BABYLON.TransformNode {
        return modelOf(g).build(name, this.mats, this.scene);
    }
    private place(n: BABYLON.TransformNode, g: HomeGood, p: PlacedGood, y: number): void {
        n.position.set(p.a, g.layer === "wall" ? g.mount! : y, p.b);
        n.rotation.y = (p.r * Math.PI) / 2;
    }

    private syncItems(): void {
        const items = this.look!.items, spare = this.nodes;
        this.nodes = items.map((p, i) => {
            const g = homeGood(p.g)!, y = goodHeight(items, i), key = `${p.g}|${p.a}|${p.b}|${p.r}|${y}`, at = spare.findIndex((n) => n.key === key);
            if (at >= 0) { const [n] = spare.splice(at, 1); n.node.metadata = { homeItem: i }; n.node.setEnabled(true); n.col?.setEnabled(true); return n; }
            const node = this.frame(`homeItem_${p.g}`), m = this.model(g, `homeGood_${p.g}`), root = this.root!;
            node.metadata = { homeItem: i };
            m.parent = node; this.place(m, g, p, y);
            for (const c of m.getChildMeshes()) { if (/glow#|pic:|glass#/.test(c.name)) continue; this.sun.addStatic(c); }
            if (g.layer === "solid") this.patch("homeBlob", this.soft("blob", "#000000", 0.5), g.w * 1.22 + 0.25, g.d * 1.22 + 0.25, 0, 0.034, 0, [Math.PI / 2, 0, 0], m);
            const l = lampLight(g);
            if (l) {
                const x = p.a + (p.r === 0 ? l.x : p.r === 2 ? -l.x : 0), z = p.b + (p.r === 1 ? -l.x : p.r === 3 ? l.x : 0);
                this.pool(this.soft("pool", l.color, 0.5), 0, x, z, l.r, l.r, node);
                if (z < 1.4) this.pool(this.soft("pool", l.color, 0.32), 1, x, 2.4, 1.7, 1.9, node);
                if (x < 1.4) this.pool(this.soft("pool", l.color, 0.32), 2, z, 2.4, 1.7, 1.9, node);
            }
            return { key, node, col: g.layer === "solid" ? this.collider(goodRect(g, p), g.h, root) : null };
        });
        spare.forEach((n) => { n.node.dispose(); n.col?.dispose(); });
        this.sun.prune();
    }

    // ==================== 裝修：擺位 ====================

    /** 由收據擺一件新嘢 */
    startPlace(good: HomeGood, receipt: string): void {
        const t = this.type, items = this.look!.items;
        let item = snapGood(t, { g: good.id, a: t.w / 2, b: t.d / 2, r: good.layer === "wall" ? 1 : 0 });
        // 開場搵個擺得落嘅位
        search: if (placeError(t, items, item)) for (const r of [0, 1]) for (let b = 0.5; b < t.d; b += 0.5) for (let a = 0.5; a < t.w; a += 0.5) {
            const q = snapGood(t, { g: good.id, a, b, r });
            if (!placeError(t, items, q)) { item = q; break search; }
        }
        this.edit = { good, receipt, index: -1, item, error: null };
        this.syncGhost(); this.onChange?.();
    }
    startMove(index: number): void {
        const item = this.look?.items[index], good = homeGood(item?.g);
        if (!item || !good) return;
        this.edit = { good, index, item: { ...item }, error: null };
        this.syncGhost(); this.onChange?.();
    }
    rotate(): void {
        if (!this.edit) return;
        const e = this.edit, wall = e.good.layer === "wall";
        e.item = snapGood(this.type, wall ? { ...e.item, a: e.item.b, b: e.item.a, r: 1 - e.item.r } : { ...e.item, r: (e.item.r + 1) % 4 });
        this.syncGhost(); this.onChange?.();
    }
    confirm(): void {
        const e = this.edit;
        if (!e || e.error) return;
        this.edit = null;
        this.room.send("homeDecor", e.index < 0 ? { op: "place", receipt: e.receipt, a: e.item.a, b: e.item.b, r: e.item.r } : { op: "move", index: e.index, g: e.item.g, a: e.item.a, b: e.item.b, r: e.item.r });
        this.syncGhost(); this.onChange?.();
    }
    cancel(): void { this.edit = null; this.syncGhost(); this.onChange?.(); }
    /** 收返做收據 */
    pickUp(): void {
        const e = this.edit;
        if (!e || e.index < 0) return;
        this.room.send("homeDecor", { op: "remove", index: e.index, g: e.item.g });
        this.cancel();
    }

    private syncGhost(): void {
        const e = this.edit;
        this.nodes.forEach((n, i) => n.node.setEnabled(!(e && e.index === i)));
        if (!e || this.ghost?.key !== e.good.id) { this.ghost?.node.dispose(); this.ghost?.plate.dispose(); this.ghost = null; }
        if (!e) return;
        if (!this.ghost) {
            const node = this.frame("homeGhost"), m = this.model(e.good, "homeGhostModel");
            m.parent = node; m.getChildMeshes().forEach((c) => { c.isPickable = false; c.receiveShadows = false; });
            this.ghost = { key: e.good.id, node, plate: this.patch("homePlate", this.soft("flat", "#33d060", 0.45), 1, 1, 0, 0, 0, [0, 0, 0], node) };
        }
        const items = this.look!.items, g = e.good, onto = e.index >= 0 && items.some((_, n) => n !== e.index && hostOf(items, n) === e.index);
        e.error = onto ? "上面仲有嘢，攞開先" : placeError(this.type, items, e.item, e.index);
        const { node, plate } = this.ghost, y = goodHeight(items, e.index, e.item), r = goodRect(g, e.item);
        const model = node.getChildTransformNodes(true).find((c) => c.name === "homeGhostModel")!, tint = BABYLON.Color3.FromHexString(e.error ? "#ff2a1e" : "#2fe066");
        this.place(model, g, e.item, y);
        for (const c of model.getChildMeshes()) { c.renderOverlay = true; c.overlayColor = tint; c.overlayAlpha = e.error ? 0.42 : 0.2; }
        plate.material = this.soft("flat", e.error ? "#e03a30" : "#33d060", 0.45);
        if (g.layer === "wall") { plate.scaling.set(g.w + 0.16, g.h + 0.16, 1); plate.position.set(e.item.r ? 0.015 : e.item.a, g.mount!, e.item.r ? e.item.b : 0.015); plate.rotation.set(0, e.item.r ? -Math.PI / 2 : Math.PI, 0); }
        else { plate.scaling.set(r.a1 - r.a0 + 0.1, r.b1 - r.b0 + 0.1, 1); plate.position.set((r.a0 + r.a1) / 2, y + 0.05, (r.b0 + r.b1) / 2); plate.rotation.set(Math.PI / 2, 0, 0); }
    }

    // ==================== 滑鼠、手指 ====================

    private ray(): BABYLON.Ray { return this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, BABYLON.Matrix.Identity(), this.camera); }
    /** 射線同地面交點 → 屋內座標 */
    private floorAt(y = 0): { a: number; b: number } {
        const r = this.ray(), k = (y - r.origin.y) / r.direction.y;
        return worldToHome(this.slot, r.origin.x + r.direction.x * k, r.origin.z + r.direction.z * k);
    }
    private pickItem(): { index: number; a: number; b: number } | null {
        const hit = this.scene.pickWithRay(this.ray(), (m) => { let n: BABYLON.Node | null = m; while (n && n.metadata?.homeItem === undefined) n = n.parent; return !!n && n.isEnabled() && m.name.startsWith("homeGood"); });
        if (!hit?.hit || !hit.pickedMesh) return null;
        let n: BABYLON.Node | null = hit.pickedMesh; while (n && n.metadata?.homeItem === undefined) n = n.parent;
        return { index: n!.metadata.homeItem, ...worldToHome(this.slot, hit.pickedPoint!.x, hit.pickedPoint!.z) };
    }

    private moveGhost(): void {
        const e = this.edit!;
        let q: PlacedGood = { ...e.item };
        if (e.good.layer === "wall") {
            // 射線先撞到邊幅牆
            const r = this.ray(), o = worldToHome(this.slot, r.origin.x, r.origin.z), p = worldToHome(this.slot, r.origin.x + r.direction.x, r.origin.z + r.direction.z), da = p.a - o.a, db = p.b - o.b;
            const ka = -o.a / da, kb = -o.b / db;
            q = ka < kb ? { ...q, r: 1, b: o.b + db * ka } : { ...q, r: 0, a: o.a + da * kb };
        } else {
            let at = this.floorAt();
            if (e.good.layer === "top") { const hit = this.pickItem(), on = hit && homeGood(this.look!.items[hit.index]?.g); if (hit && on?.surface) at = hit; }
            q.a = at.a; q.b = at.b;
        }
        q = snapGood(this.type, q);
        if (q.a === e.item.a && q.b === e.item.b && q.r === e.item.r) return;
        e.item = q; this.syncGhost(); this.onChange?.();
    }

    private pointerMove(e: PointerEvent): void {
        if (!this.drag || !this.look) return;
        if (this.edit) { this.moveGhost(); return; }
        if (!this.viewing) return;
        const k = (2 * (this.camera.orthoTop ?? cameraConfig.zoom)) / window.innerHeight;
        this.pan.s -= (e.clientX - this.drag.x) * k; this.pan.t -= ((e.clientY - this.drag.y) * k) / Math.sin(EL);
        this.drag = { x: e.clientX, y: e.clientY };
    }

    /** 㩒畫面：喺屋企／睇樓就自己處理（true = 唔好再行街道嗰套） */
    pointerDown(evt: PointerEvent): boolean {
        if (!this.look) return false;
        this.drag = { x: evt.clientX, y: evt.clientY };
        if (this.viewing) return true;
        if (this.edit) { this.moveGhost(); return true; }
        const hit = this.pickItem();
        if (this.decorating) { if (hit) this.startMove(hit.index); return true; }
        const at = this.floorAt(), t = this.type, g = hit && homeGood(this.look.items[hit.index].g);
        if (hit && g?.store && this.look.mine) { const kind = g.store, p = this.look.items[hit.index]; this.walk(p.a, p.b, () => this.onCabinet?.(kind)); return true; }
        // 㩒中大門（牆上面嗰塊）或者門口地氈
        const r = this.ray(), o = worldToHome(this.slot, r.origin.x, r.origin.z), p = worldToHome(this.slot, r.origin.x + r.direction.x, r.origin.z + r.direction.z), k = -o.a / (p.a - o.a);
        const wallB = o.b + (p.b - o.b) * k, wallY = r.origin.y + r.direction.y * k;
        if ((Math.abs(wallB - t.door) < 0.8 && wallY > 0 && wallY < 3.5) || (at.a > 0 && at.a < 1 && Math.abs(at.b - t.door) < 0.7)) { this.walk(0.9, t.door, () => this.leave()); return true; }
        this.walk(hit ? hit.a : at.a, hit ? hit.b : at.b, null);
        return true;
    }

    leave(): void { this.room.send("homeLeave"); }

    /** 我喺屋入面邊度；唔喺就 null */
    where(): { a: number; b: number } | null {
        const me = this.me();
        return me && this.inside ? worldToHome(this.slot, me.position.x, me.position.z) : null;
    }
    nearDoor(): boolean { const h = this.where(); return !!h && Math.hypot(h.a, h.b - this.type.door) < R.DOOR_RANGE; }
    /** 身邊嘅衣櫃／鞋櫃 */
    nearCabinet(): "clothes" | "shoes" | null {
        const h = this.where();
        if (!h || !this.look?.mine) return null;
        let best: "clothes" | "shoes" | null = null, bd = 1.7;
        for (const p of this.look.items) {
            const g = homeGood(p.g)!; if (!g.store) continue;
            const r = goodRect(g, p), d = Math.hypot(Math.max(r.a0 - h.a, 0, h.a - r.a1), Math.max(r.b0 - h.b, 0, h.b - r.b1));
            if (d < bd) { bd = d; best = g.store; }
        }
        return best;
    }

    // ==================== 行路 ====================

    private blocked: Uint8Array = new Uint8Array(0);
    private cols = 0;
    private rows = 0;
    private scan(): void {
        const t = this.type, h = R.WALL_T / 2, rects: HomeRect[] = [
            ...t.walls.map((w) => (w.a0 === w.a1 ? { a0: w.a0 - h, a1: w.a0 + h, b0: w.b0, b1: w.b1 } : { a0: w.a0, a1: w.a1, b0: w.b0 - h, b1: w.b0 + h })),
            ...t.fixed.map((p) => goodRect(homeGood(p.g)!, p)),
            ...this.look!.items.filter((p) => homeGood(p.g)!.layer === "solid").map((p) => goodRect(homeGood(p.g)!, p)),
        ];
        this.cols = Math.floor(t.w / CELL) + 1; this.rows = Math.floor(t.d / CELL) + 1;
        this.blocked = new Uint8Array(this.cols * this.rows);
        const need = BODY + 0.04;
        for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) {
            const a = i * CELL, b = j * CELL;
            const bad = a < 0.45 || b < 0.45 || a > t.w - 0.45 || b > t.d - 0.45 || rects.some((r) => Math.hypot(Math.max(r.a0 - a, 0, a - r.a1), Math.max(r.b0 - b, 0, b - r.b1)) < need);
            if (bad) this.blocked[j * this.cols + i] = 1;
        }
    }
    /** 由 (a,b) 起計最近嘅空格 */
    private free(a: number, b: number, from?: Float32Array): number {
        let best = -1, bd = Infinity;
        for (let k = 0; k < this.blocked.length; k++) {
            if (this.blocked[k] || (from && !Number.isFinite(from[k]))) continue;
            const d = Math.hypot((k % this.cols) * CELL - a, Math.floor(k / this.cols) * CELL - b);
            if (d < bd) { bd = d; best = k; }
        }
        return best;
    }
    /** 行去 (a,b)；去唔到就去最近行得到嘅位 */
    private walk(a: number, b: number, then: (() => void) | null): void {
        const h = this.where();
        if (!h) return;
        this.scan();
        const n = this.blocked.length, start = this.free(h.a, h.b), dist = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
        if (start < 0) return;
        // 細房間，全部格計晒距離就得
        dist[start] = 0;
        const open: number[][] = [[start]], put = (d: number, k: number) => { const q = Math.round(d * 4); (open[q] ??= []).push(k); };
        for (let q = 0; q < open.length; q++) for (const k of open[q] ?? []) {
            if (Math.round(dist[k] * 4) < q) continue;
            const i = k % this.cols, j = Math.floor(k / this.cols);
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                const x = i + di, y = j + dj, m = y * this.cols + x;
                if ((!di && !dj) || x < 0 || y < 0 || x >= this.cols || y >= this.rows || this.blocked[m]) continue;
                if (di && dj && (this.blocked[j * this.cols + x] || this.blocked[y * this.cols + i])) continue;
                const d = dist[k] + (di && dj ? 1.414 : 1);
                if (d < dist[m] - 0.01) { dist[m] = d; prev[m] = k; put(d, m); }
            }
        }
        const end = this.free(a, b, dist), pts: [number, number][] = [];
        for (let k = end; k >= 0; k = prev[k]) pts.unshift([(k % this.cols) * CELL, Math.floor(k / this.cols) * CELL]);
        // 拉直：直線行得通就唔使逐格轉彎
        const clear = (p: [number, number], q: [number, number]) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), s = Math.ceil(l / 0.1); for (let i = 1; i < s; i++) { const x = p[0] + ((q[0] - p[0]) * i) / s, y = p[1] + ((q[1] - p[1]) * i) / s; if (this.blocked[Math.round(y / CELL) * this.cols + Math.round(x / CELL)]) return false; } return true; };
        const out: [number, number][] = [];
        for (let i = 0; i < pts.length - 1;) { let j = pts.length - 1; while (j > i + 1 && !clear(pts[i], pts[j])) j--; out.push(pts[j]); i = j; }
        this.path = out.map(([x, y]) => homeToWorld(this.slot, x, y));
        this.then = then;
        if (this.path.length) this.room.send("move", this.path[0]); else { const f = this.then; this.then = null; f?.(); }
    }

    // ==================== 每幀 ====================

    update(): void {
        const now = performance.now();
        if (now - this.lastBody > 500) {
            this.lastBody = now;
            (this.room.state as any).players?.forEach((p: any, sid: string) => { const m = this.players.getEntity(sid)?.mesh, r = p.home ? BODY : characterCollisionConfig.radius; if (m && m.ellipsoid.x !== r) m.ellipsoid.set(r, characterCollisionConfig.halfHeight, r); });
        }
        const me = this.me();
        if (!me || !this.path.length) return;
        const at = this.path[0], d = Math.hypot(at.x - me.position.x, at.z - me.position.z);
        if (d > (this.path.length > 1 ? 0.3 : 0.16)) return;
        this.path.shift();
        if (this.path.length) this.room.send("move", this.path[0]);
        else { const f = this.then; this.then = null; f?.(); }
    }

    // ==================== 鏡頭 ====================

    /** 細屋拉近啲，大屋照原本大細 */
    cameraZoom(): number | null {
        if (!this.look) return null;
        const t = this.type, aspect = this.scene.getEngine().getAspectRatio(this.camera), base = aspect < 1 ? cameraConfig.portraitZoom : cameraConfig.zoom;
        // 扣返面板遮住嗰忽，先計成間屋要幾大
        const fw = Math.max(0.4, 1 - this.inset.right / window.innerWidth), fh = Math.max(0.4, 1 - this.inset.bottom / window.innerHeight);
        const h = ((t.w + t.d) * Q * Math.sin(EL) + R.WALL_H * Math.cos(EL)) / 2, w = ((t.w + t.d) * Q) / 2 / aspect;
        // 睇樓、裝修要睇到成間屋，可以拉遠啲；平時唔好令個人細得濟
        const whole = this.viewing || this.decorating || !!this.edit, cap = aspect < 1 ? (this.viewing ? 1.35 : whole ? 1.75 : 1.25) : whole ? 1.2 : 1;
        const want = Math.min(cap, Math.max(0.5, Math.max((h * 1.16) / fh, (w * 1.08) / fw) / base));
        this.zoom = this.zoom ? this.zoom + (want - this.zoom) * 0.15 : want;
        return this.zoom;
    }
    /** 鏡頭望邊：成間屋放得落就置中；放唔落就跟人（睇樓就跟拖動） */
    focus(): BABYLON.Vector3 | null {
        if (!this.look) return null;
        const t = this.type, halfH = this.camera.orthoTop ?? cameraConfig.zoom, halfW = this.camera.orthoRight ?? halfH, h = this.where();
        // s = 畫面橫向；t = 地面上行近鏡頭嘅方向
        const s0 = -t.w * Q, s1 = t.d * Q, mid = (s0 + s1) / 2, top = R.WALL_H * Math.cos(EL), y0 = -(t.w + t.d) * Q * Math.sin(EL), yMid = (top + y0) / 2;
        const px = (2 * halfH) / window.innerHeight, inR = this.inset.right * px, inB = this.inset.bottom * px;
        const slack = Math.max(0, (s1 - s0) / 2 + 0.8 - halfW + inR / 2), slackY = Math.max(0, (top - y0) / 2 + 0.8 - halfH + inB / 2);
        const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
        this.pan.s = clamp(this.pan.s, slack + (this.viewing ? 1.5 : 0)); this.pan.t = clamp(this.pan.t, (slackY + (this.viewing ? 1 : 0)) / Math.sin(EL));
        const s = inR / 2 + mid + (h ? clamp((h.b - h.a) * Q - mid, slack) : this.pan.s);
        const y = -inB / 2 + yMid + (h ? clamp(-(h.a + h.b) * Q * Math.sin(EL) + 1 - yMid, slackY) : -this.pan.t * Math.sin(EL)), near = -y / Math.sin(EL);
        const p = homeToWorld(this.slot, (near / Q - s / Q) / 2, (near / Q + s / Q) / 2);
        return new BABYLON.Vector3(p.x, 0, p.z);
    }
    private snapCamera(): void {
        updateCameraOrtho(this.camera, this.scene.getEngine() as BABYLON.Engine, this.cameraZoom() ?? 1);
        const p = this.focus();
        if (p) this.camera.position.set(p.x + cameraConfig.offset.x, cameraConfig.offset.y, p.z + cameraConfig.offset.z);
    }

    // ==================== 相（舖頭、裝修頁） ====================

    private thumbs = new Map<string, Promise<string>>();
    private queue: Promise<unknown> = Promise.resolve();
    /** 貨品相：逐張影，唔好一次過砌幾十件拖慢隻遊戲 */
    thumb(g: HomeGood): Promise<string> {
        const hit = this.thumbs.get(g.id);
        if (hit) return hit;
        const job = this.queue.then(async () => {
            if (g.layer === "finish") {
                await new Promise((r) => window.setTimeout(r, 0));
                const c = document.createElement("canvas"); c.width = 160; c.height = 120;
                const src = paintArt(g.id).color, q = src.width * 0.62;
                c.getContext("2d")!.drawImage(src, 0, 0, q, q * 0.75, 0, 0, 160, 120);
                return c.toDataURL("image/jpeg", 0.85);
            }
            const me = this.me()?.position ?? BABYLON.Vector3.Zero(), y = me.y - 400, n = this.model(g, "homeThumb"), wall = g.layer === "wall";
            n.position.set(me.x, y, me.z);
            const mid = wall ? 0 : g.h / 2, size = Math.max(Math.hypot(g.w, g.d) * 0.95, g.h * 1.12, 0.6), dir = new BABYLON.Vector3(0.62, g.layer === "rug" ? 0.9 : 0.42, 1).normalize();
            const cam = new BABYLON.FreeCamera("homeThumb", new BABYLON.Vector3(me.x, y + mid, me.z).add(dir.scale(size * 5)), this.scene);
            cam.setTarget(new BABYLON.Vector3(me.x, y + mid, me.z)); cam.fov = 0.23; cam.minZ = 0.1; cam.maxZ = 100;
            try {
                return await photograph(this.scene, n, cam, 320, 240);
            } finally { cam.dispose(); n.dispose(); }
        });
        this.queue = job.catch(() => undefined);
        this.thumbs.set(g.id, job);
        job.catch(() => this.thumbs.delete(g.id));
        return job;
    }
    static hasArt(id: string): boolean { return !!ARTS[id]; }
}
