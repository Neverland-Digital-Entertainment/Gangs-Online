/**
 * 傢俬、電器模型：全部用程式砌（圓角方塊、車削、管），PBR 物料 + homeTextures 嘅貼圖。
 * 尺寸同 shared/original/homeGoods.ts 一樣（遊戲單位）；原點喺中間嘅地面，正面向 +z。
 * 同一種物料合埋一個 mesh，一件傢俬大約 2–6 個 draw call。
 */
import * as BABYLON from "@babylonjs/core";
import { HomeGood } from "@gangs-online/shared";
import { ARTS, PICTURES, normalMap, paintArt, paintPicture, rng } from "./homeTextures";

type V3 = [number, number, number];
interface Bin { p: number[]; n: number[]; u: number[]; i: number[] }
interface BoxOpt { r?: number; seg?: number; puff?: number; rot?: V3 }

// ==================== 物料 ====================

/** 物料名：ARTS 嘅名（木、布、皮…）｜`#rrggbb/粗糙度[/金屬]`｜`glass#rrggbb/透明度`｜`glow#rrggbb/光度`｜`pic:圖名`（一張過） */
export class HomeMaterials {
    private mats = new Map<string, BABYLON.Material>();
    constructor(private scene: BABYLON.Scene) {}

    private tex(c: HTMLCanvasElement, name: string, tile = 1): BABYLON.DynamicTexture {
        const t = new BABYLON.DynamicTexture(name, c, this.scene, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
        t.update(true);
        t.uScale = t.vScale = 1 / tile;
        t.anisotropicFilteringLevel = 8;
        t.wrapU = t.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE; // DynamicTexture 預設唔會重複
        return t;
    }

    get(key: string): BABYLON.Material {
        const hit = this.mats.get(key);
        if (hit) return hit;
        const m = new BABYLON.PBRMaterial(`home_${key}`, this.scene);
        m.metallic = 0; m.roughness = 0.6;
        const art = ARTS[key];
        if (art) {
            const { color, glow } = paintArt(key);
            m.albedoTexture = this.tex(color, key, art.tile);
            m.roughness = art.rough; m.metallic = art.metal ?? 0;
            if (art.bump) m.bumpTexture = this.tex(normalMap(color, art.bump * 2.2), `${key}_n`, art.tile);
            if (glow) { m.emissiveTexture = this.tex(glow, `${key}_g`, art.tile); m.emissiveColor = new BABYLON.Color3(0.9, 0.9, 0.9); }
        } else if (key.startsWith("pic:")) {
            const pic = PICTURES[key.slice(4)], t = this.tex(paintPicture(key.slice(4)), key);
            t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
            m.albedoTexture = t; m.roughness = pic.glow ? 0.25 : 0.7;
            if (key === "pic:clock") { t.hasAlpha = true; m.useAlphaFromAlbedoTexture = true; m.transparencyMode = BABYLON.PBRMaterial.PBRMATERIAL_ALPHATEST; } // 圓形
            if (pic.glow) { m.albedoColor = new BABYLON.Color3(0.2, 0.2, 0.2); m.emissiveTexture = t; m.emissiveColor = new BABYLON.Color3(pic.glow, pic.glow, pic.glow); }
        } else if (key.startsWith("glass#")) {
            const [c, a] = key.slice(5).split("/");
            m.albedoColor = BABYLON.Color3.FromHexString(c).toLinearSpace(); m.roughness = 0.08; m.alpha = Number(a); m.backFaceCulling = false;
        } else if (key.startsWith("glow#")) {
            const [c, a] = key.slice(4).split("/"), e = BABYLON.Color3.FromHexString(c).toLinearSpace();
            m.albedoColor = e.scale(0.4); m.emissiveColor = e.scale(Number(a)); m.roughness = 0.8;
        } else {
            const [c, rough, metal] = key.split("/");
            m.albedoColor = BABYLON.Color3.FromHexString(c).toLinearSpace(); m.roughness = Number(rough ?? 0.6); m.metallic = Number(metal ?? 0);
        }
        this.mats.set(key, m);
        return m;
    }

    /** 換牆紙地板：舊嗰張大貼圖唔再用就放返記憶體 */
    drop(key: string): void {
        this.mats.get(key)?.dispose(true, true);
        this.mats.delete(key);
    }
}

// ==================== 砌件 ====================

export class Kit {
    private bins = new Map<string, Bin>();
    private at = BABYLON.Matrix.Identity();

    /** 之後加嘅件全部再移位、轉向（y 軸） */
    move(x = 0, y = 0, z = 0, turn = 0): this {
        this.at = BABYLON.Matrix.RotationY(turn).multiply(BABYLON.Matrix.Translation(x, y, z));
        return this;
    }

    private bin(mat: string): Bin {
        let b = this.bins.get(mat);
        if (!b) this.bins.set(mat, (b = { p: [], n: [], u: [], i: [] }));
        return b;
    }

    private push(mat: string, p: number[], n: number[], u: number[], idx: number[], c: V3, rot?: V3): this {
        const b = this.bin(mat), base = b.p.length / 3;
        const m = (rot ? BABYLON.Matrix.RotationYawPitchRoll(rot[1], rot[0], rot[2]) : BABYLON.Matrix.Identity()).multiply(BABYLON.Matrix.Translation(...c)).multiply(this.at);
        const v = new BABYLON.Vector3(), o = new BABYLON.Vector3();
        for (let k = 0; k < p.length; k += 3) {
            BABYLON.Vector3.TransformCoordinatesToRef(v.set(p[k], p[k + 1], p[k + 2]), m, o); b.p.push(o.x, o.y, o.z);
            BABYLON.Vector3.TransformNormalToRef(v.set(n[k], n[k + 1], n[k + 2]), m, o).normalize(); b.n.push(o.x, o.y, o.z);
        }
        for (const x of u) b.u.push(x);
        for (const x of idx) b.i.push(base + x);
        return this;
    }

    /** 圓角方塊：x、z = 中心，y = 底。r = 圓角；puff = 坐墊咁樣鼓起 */
    box(mat: string, w: number, h: number, d: number, x: number, y: number, z: number, o: BoxOpt = {}): this {
        const half = [w / 2, h / 2, d / 2], r = Math.min(o.r ?? 0.015, ...half.map((v) => v * 0.98)), k = r <= 0 ? 0 : r < 0.05 ? 1 : 3, seg = o.seg ?? (o.puff ? 5 : 1);
        const line = (e: number): number[] => {
            if (!k) return [-e, e];
            const a: number[] = [];
            for (let i = 0; i <= k; i++) a.push(-e + r * (1 - Math.tan((Math.PI / 4) * (1 - i / k))));
            const inner = e - r;
            for (let i = 1; i < seg; i++) a.push(-inner + (2 * inner * i) / seg);
            return [...a, ...a.slice(0, k + 1).map((v) => -v).reverse()];
        };
        const lines = half.map(line), p: number[] = [], n: number[] = [], u: number[] = [], idx: number[] = [];
        const long = half.indexOf(Math.max(...half)); // 木紋沿最長嗰邊
        const ou = (x * 0.37 + z * 0.61 + y * 0.29) % 1, ov = (x * 0.71 + z * 0.23 + y * 0.53) % 1;
        for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
            const a = (axis + 1) % 3, b = (axis + 2) % 3, A = lines[a], B = lines[b], base = p.length / 3;
            for (const va of A) for (const vb of B) {
                const q: V3 = [0, 0, 0]; q[axis] = s * half[axis]; q[a] = va; q[b] = vb;
                const nn: V3 = [0, 0, 0], pp: V3 = [0, 0, 0];
                if (k) {
                    let l = 0;
                    for (let c = 0; c < 3; c++) { const inn = Math.max(-half[c] + r, Math.min(half[c] - r, q[c])); nn[c] = q[c] - inn; pp[c] = inn; l += nn[c] ** 2; }
                    l = Math.sqrt(l) || 1;
                    for (let c = 0; c < 3; c++) { nn[c] /= l; pp[c] += nn[c] * r; }
                    if (o.puff) { const g = o.puff * Math.max(0, 1 - (va / half[a]) ** 2) * Math.max(0, 1 - (vb / half[b]) ** 2); pp[axis] += s * g; nn[a] += (o.puff * 2 * va) / half[a] ** 2 * 0.8; nn[b] += (o.puff * 2 * vb) / half[b] ** 2 * 0.8; }
                } else { nn[axis] = s; pp[0] = q[0]; pp[1] = q[1]; pp[2] = q[2]; }
                p.push(...pp); n.push(...nn);
                const grain = long === axis ? (half[a] >= half[b] ? a : b) : long, across = grain === a ? b : a;
                u.push(pp[grain] + ou, pp[across] + ov);
            }
            for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
                const t = base + i * B.length + j, q = t + 1, v = t + B.length, w2 = v + 1;
                s > 0 ? idx.push(t, q, v, q, w2, v) : idx.push(t, v, q, q, v, w2);
            }
        }
        return this.push(mat, p, n, u, idx, [x, y + h / 2, z], o.rot);
    }

    /** 車削：[半徑, 高度]…由底到頂；y = 底 */
    lathe(mat: string, prof: [number, number][], x: number, y: number, z: number, o: { seg?: number; rot?: V3; sx?: number; sz?: number } = {}): this {
        const seg = o.seg ?? 24, p: number[] = [], n: number[] = [], u: number[] = [], idx: number[] = [];
        // 每段自己嘅法線：轉角利落；接近直線嘅位先平滑
        const dir = prof.slice(1).map((q, i) => { const dr = q[0] - prof[i][0], dy = q[1] - prof[i][1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; });
        dir.forEach((d, i) => {
            const smooth = (j: number) => { const e = dir[j]; return e && e[0] * d[0] + e[1] * d[1] > 0.6 ? [d[0] + e[0], d[1] + e[1]] : d; };
            for (const [q, m] of [[prof[i], smooth(i - 1)], [prof[i + 1], smooth(i + 1)]] as [[number, number], number[]][]) {
                const l = Math.hypot(m[0], m[1]) || 1;
                for (let s = 0; s <= seg; s++) {
                    const t = (s / seg) * Math.PI * 2, c = Math.cos(t), si = Math.sin(t);
                    p.push(c * q[0] * (o.sx ?? 1), q[1], si * q[0] * (o.sz ?? 1)); n.push((c * m[0]) / l, m[1] / l, (si * m[0]) / l); u.push(q[1] + (q[0] < 0.01 ? 0 : 0.0), (s / seg) * 2 * Math.PI * Math.max(q[0], 0.05));
                }
            }
            const b = i * 2 * (seg + 1);
            for (let s = 0; s < seg; s++) idx.push(b + s, b + s + 1, b + s + seg + 1, b + s + 1, b + s + seg + 2, b + s + seg + 1);
        });
        return this.push(mat, p, n, u, idx, [x, y, z], o.rot);
    }

    /** 圓柱（有少少倒角） */
    cyl(mat: string, r0: number, r1: number, h: number, x: number, y: number, z: number, o: { seg?: number; rot?: V3 } = {}): this {
        const e = Math.min(0.02, h * 0.2, r0 * 0.4, r1 * 0.4);
        return this.lathe(mat, [[0, 0], [r0 - e, 0], [r0, e], [r1, h - e], [r1 - e, h], [0, h]], x, y, z, o);
    }
    ball(mat: string, rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 18): this {
        const prof: [number, number][] = []; for (let i = 0; i <= 12; i++) { const t = (i / 12) * Math.PI; prof.push([Math.sin(t), -Math.cos(t) * ry]); }
        return this.lathe(mat, prof, x, y, z, { seg, sx: rx, sz: rz });
    }
    /** 直桿 */
    rod(mat: string, a: V3, b: V3, r: number, r2 = r, seg = 10): this {
        const d = new BABYLON.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length();
        const pitch = Math.acos(Math.max(-1, Math.min(1, d.y / l))), yaw = Math.atan2(d.x, d.z);
        return this.lathe(mat, [[0, 0], [r, 0], [r2, l], [0, l]], a[0], a[1], a[2], { seg, rot: [pitch, yaw, 0] });
    }
    /** 彎管 */
    tube(mat: string, pts: V3[], r: number): this {
        const path = BABYLON.Curve3.CreateCatmullRomSpline(pts.map((q) => new BABYLON.Vector3(...q)), 6).getPoints();
        for (let i = 0; i + 1 < path.length; i++) this.rod(mat, path[i].asArray() as V3, path[i + 1].asArray() as V3, r, r, 8);
        return this;
    }
    /** 一張圖：面向 +z，x、y = 中心 */
    card(mat: string, w: number, h: number, x: number, y: number, z: number, rot?: V3): this {
        const a = w / 2, b = h / 2;
        return this.push(mat, [-a, -b, 0, a, -b, 0, a, b, 0, -a, b, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], [1, 0, 0, 0, 0, 1, 1, 1], [0, 2, 1, 0, 3, 2], [x, y, z], rot);
    }

    /** 四點平面，自己俾貼圖座標（單位同貼圖 tile 一樣）；四點由正面睇逆時針或者順時針都得 */
    quad(mat: string, pts: V3[], n: V3, uv: [number, number][]): this {
        const [a, b, c] = pts, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const face = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
        return this.push(mat, pts.flat(), [...n, ...n, ...n, ...n], uv.flat(), face < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], [0, 0, 0]);
    }

    build(name: string, mats: HomeMaterials, scene: BABYLON.Scene): BABYLON.TransformNode {
        const root = new BABYLON.TransformNode(name, scene);
        this.bins.forEach((b, key) => {
            const m = new BABYLON.Mesh(`${name}_${key.replace(/^b/i, "x")}`, scene), d = new BABYLON.VertexData();
            d.positions = b.p; d.normals = b.n; d.uvs = b.u; d.indices = b.i;
            d.applyToMesh(m);
            m.material = mats.get(key);
            m.parent = root;
        });
        return root;
    }
}

// ==================== 款式 ====================

const STEEL = "#8d9298/0.35/0.15", DARK = "#1c1d20/0.5", CHROME = "#c9ccd0/0.22/0.1", BRASS = "#b48a3c/0.35/0.1", GOLD = "#d2a544/0.3/0.1", LEAF = "#4c7040/0.6", EARTH = "#4a3526/0.95", CHINA = "#e8ebec/0.15";
const WOOD: Record<string, string> = { teak: "teak", white: "#e6e3db/0.45", walnut: "walnut", rosewood: "rosewood", glass: STEEL, black: "#1e1d1f/0.35", red: "#9c2a22/0.4" };
const HANDLE: Record<string, string> = { teak: BRASS, white: STEEL, walnut: BRASS, rosewood: BRASS };
const S = Math.sin, C = Math.cos;

/** 四隻腳 */
const legs = (k: Kit, m: string, w: number, d: number, h: number, t: number, inset = 0.06, taper = 0.75) => {
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl(m, t * taper, t, h, x * (w / 2 - inset - t), 0, z * (d / 2 - inset - t), { seg: 10 });
};

function sofa(k: Kit, m: string, W: number, seats: number, o: { corner?: number } = {}): void {
    const D = 1.45, arm = 0.25, inner = W - arm * 2, w = inner / seats, accent = m === "linen" ? "velvet" : m === "velvet" ? "#c9a24e/0.9" : "linen";
    const deep = o.corner ? D + 0.02 : D, z0 = o.corner ? -o.corner / 2 + D / 2 : 0;
    k.move(0, 0, z0);
    k.box(m, W - 0.04, 0.34, deep - 0.12, 0, 0.14, 0, { r: 0.05 });
    k.box(m, W - 0.1, 1.12, 0.26, 0, 0.18, -D / 2 + 0.15, { r: 0.1, rot: [-0.08, 0, 0] });
    for (const s of [-1, 1]) if (!(o.corner && s === 1)) k.box(m, arm, 0.82, D - 0.06, s * (W / 2 - arm / 2), 0.14, 0, { r: 0.1 });
    for (let i = 0; i < seats; i++) {
        const x = -inner / 2 + w * (i + 0.5);
        k.box(m, w - 0.02, 0.27, D - 0.44, x, 0.44, 0.17, { r: 0.08, puff: 0.045 });
        k.box(m, w - 0.03, 0.62, 0.3, x, 0.68, -D / 2 + 0.42, { r: 0.12, puff: 0.07, rot: [-0.2, 0, 0] });
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl(DARK, 0.04, 0.055, 0.15, x * (W / 2 - 0.16), 0, z * (D / 2 - 0.16), { seg: 10 });
    if (seats > 1) k.box(accent, 0.5, 0.46, 0.16, -inner / 2 + 0.32, 0.7, -0.05, { r: 0.07, puff: 0.07, rot: [-0.35, 0.35, 0.1] });
    if (o.corner) { // L 形：右邊伸出嚟嗰截
        const L = o.corner - D, x = W / 2 - 0.62, z = D / 2 + L / 2;
        k.box(m, 1.2, 0.34, L + 0.1, x, 0.14, z - 0.06, { r: 0.05 });
        k.box(m, 1.16, 0.27, L + 0.12, x, 0.44, z - 0.08, { r: 0.08, puff: 0.05 });
        k.box(m, 0.24, 0.98, D - 0.06, W / 2 - 0.13, 0.18, 0, { r: 0.1 });
        for (const s of [-1, 1]) k.cyl(DARK, 0.04, 0.055, 0.15, x + s * 0.5, 0, z + L / 2 - 0.2, { seg: 10 });
    }
    k.move();
}

function table(k: Kit, skin: string, W: number, D: number, h: number, round = false): void {
    const m = WOOD[skin], glass = skin === "glass", top = glass ? "glass#b9d6d2/0.42" : m;
    if (round) { k.lathe(top, [[0, 0], [W / 2 - 0.03, 0], [W / 2, 0.03], [W / 2, 0.06], [W / 2 - 0.02, 0.08], [0, 0.08]], 0, h - 0.08, 0, { seg: 40 }); k.lathe(m, [[0, 0], [0.5, 0], [0.5, 0.04], [0.14, 0.12], [0.09, 0.3], [0.09, h - 0.25], [0.3, h - 0.09], [0, h - 0.09]], 0, 0, 0); return; }
    k.box(top, W, glass ? 0.05 : 0.08, D, 0, h - (glass ? 0.05 : 0.08), 0, { r: 0.02 });
    if (glass) { for (const x of [-1, 1]) { k.rod(STEEL, [x * (W / 2 - 0.12), 0.02, -D / 2 + 0.12], [x * (W / 2 - 0.12), h - 0.05, -D / 2 + 0.12], 0.035); k.rod(STEEL, [x * (W / 2 - 0.12), 0.02, D / 2 - 0.12], [x * (W / 2 - 0.12), h - 0.05, D / 2 - 0.12], 0.035); k.rod(STEEL, [x * (W / 2 - 0.12), 0.05, -D / 2 + 0.12], [x * (W / 2 - 0.12), 0.05, D / 2 - 0.12], 0.03); } k.rod(STEEL, [-W / 2 + 0.12, 0.05, 0], [W / 2 - 0.12, 0.05, 0], 0.03); return; }
    const a = skin === "rosewood" ? 0.2 : 0.13;
    k.box(m, W - 0.24, a, 0.04, 0, h - 0.08 - a, D / 2 - 0.13).box(m, W - 0.24, a, 0.04, 0, h - 0.08 - a, -D / 2 + 0.13);
    for (const x of [-1, 1]) k.box(m, 0.04, a, D - 0.24, x * (W / 2 - 0.13), h - 0.08 - a, 0);
    if (skin === "rosewood") for (const x of [-1, 1]) for (const z of [-1, 1]) { k.box(m, 0.12, h - 0.08, 0.12, x * (W / 2 - 0.12), 0, z * (D / 2 - 0.12), { r: 0.03 }); k.box(m, 0.16, 0.07, 0.16, x * (W / 2 - 0.12), 0, z * (D / 2 - 0.12), { r: 0.03 }); }
    else legs(k, m, W, D, h - 0.07, 0.065, 0.05);
}

function mahjongTiles(k: Kit, y: number): void {
    const r = rng("mj");
    for (let s = 0; s < 4; s++) for (let i = 0; i < 13; i++) {
        const t = (i - 6) * 0.064, q = 0.47, [x, z] = [[t, q], [q, t], [t, -q], [-q, t]][s], turn = s % 2 ? Math.PI / 2 : 0;
        k.box("#efece0/0.25", 0.058, 0.05, 0.085, x, y + 0.02, z, { r: 0, rot: [0, turn, 0] }).box("#2f7a4c/0.3", 0.058, 0.02, 0.085, x, y, z, { r: 0, rot: [0, turn, 0] });
        if (r() < 0.4) k.box("#efece0/0.25", 0.058, 0.03, 0.085, (r() - 0.5) * 0.6, y, (r() - 0.5) * 0.6, { r: 0, rot: [0, r() * 3, 0] });
    }
}

/** 櫃身：四邊框 + 背板 */
const carcass = (k: Kit, m: string, w: number, h: number, d: number, y = 0.1) => { k.box(m, w, h - y, d - 0.05, 0, y, -0.025, { r: 0.02 }); for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(DARK, 0.1, y, 0.1, x * (w / 2 - 0.1), 0, z * (d / 2 - 0.12)); };

function cabinet(k: Kit, shape: string, skin: string, g: HomeGood): void {
    const m = WOOD[skin], hd = HANDLE[skin], { w, d, h } = g, red = skin === "rosewood", f = d / 2;
    if (shape === "wardrobe") {
        carcass(k, m, w, h, d); k.box(m, w + 0.06, 0.09, d + 0.02, 0, h - 0.09, 0, { r: 0.03 });
        for (let i = 0; i < 3; i++) {
            const x = (i - 1) * (w / 3 - 0.012), dw = w / 3 - 0.045;
            k.box(m, dw, h - 0.34, 0.05, x, 0.17, f - 0.03, { r: 0.015 });
            i === 1 ? k.box("#aab7bd/0.08", dw - 0.14, h - 0.62, 0.02, x, 0.31, f) : k.box(m, dw - 0.16, h * 0.4, 0.025, x, h * 0.5, f, { r: 0.012 }).box(m, dw - 0.16, h * 0.3, 0.025, x, 0.3, f, { r: 0.012 });
            red ? k.cyl(hd, 0.075, 0.075, 0.02, x + (i ? -1 : 1) * (dw / 2 - 0.09), h * 0.47, f, { rot: [Math.PI / 2, 0, 0], seg: 20 }) : k.rod(hd, [x + (i ? -1 : 1) * (dw / 2 - 0.08), h * 0.4, f + 0.03], [x + (i ? -1 : 1) * (dw / 2 - 0.08), h * 0.52, f + 0.03], 0.016);
        }
    } else if (shape === "shoe") {
        carcass(k, m, w, h, d, 0.08); k.box(m, w + 0.04, 0.06, d, 0, h - 0.06, 0, { r: 0.02 });
        for (const s of [-1, 1]) { const dw = w / 2 - 0.05; k.box(m, dw, h - 0.24, 0.04, s * (w / 4), 0.14, f - 0.02); for (let i = 0; i < 9; i++) k.box(m, dw - 0.16, 0.09, 0.025, s * (w / 4), 0.25 + i * ((h - 0.46) / 9), f + 0.004, { r: 0.008, rot: [0.5, 0, 0] }); k.ball(hd, 0.03, 0.03, 0.03, s * 0.07, h * 0.52, f + 0.03, 10); }
    } else if (shape === "book") {
        const r = rng(`book${skin}`), t = 0.06, cols = ["#7d2f2b", "#2f4a6b", "#3c5a45", "#a88243", "#d8d0bd", "#46334f", "#1f2328", "#a4523a"];
        for (const s of [-1, 1]) k.box(m, t, h, d, s * (w / 2 - t / 2), 0, 0);
        k.box(m, w - t, h - 0.05, 0.03, 0, 0, -f + 0.015);
        for (let i = 0; i <= 6; i++) k.box(m, w - t, 0.05, d - 0.02, 0, 0.05 + (i * (h - 0.1)) / 6, 0);
        for (let i = 0; i < 6; i++) {
            const y = 0.1 + (i * (h - 0.1)) / 6; let x = -w / 2 + 0.1;
            const until = w / 2 - 0.12 - (r() < 0.5 ? 0.35 : 0);
            while (x < until) { const bw = 0.035 + r() * 0.05, bh = 0.3 + r() * 0.13; k.box(`${cols[Math.floor(r() * cols.length)]}/0.75`, bw, bh, 0.3, x + bw / 2, y, -0.02 + r() * 0.03, { r: 0.006 }); x += bw + 0.004; }
            if (until < w / 2 - 0.2) k.lathe(CHINA, [[0, 0], [0.08, 0], [0.12, 0.09], [0.05, 0.2], [0.07, 0.24], [0, 0.24]], w / 2 - 0.26, y, 0.02, { seg: 16 });
        }
    } else if (shape === "tvcab") {
        carcass(k, m, w, h, d); k.box(m, w + 0.03, 0.06, d, 0, h - 0.06, 0, { r: 0.02 });
        for (const s of [-1, 1]) { k.box(m, w * 0.3, h - 0.28, 0.04, s * w * 0.33, 0.17, f - 0.02); k.rod(hd, [s * w * 0.33 - 0.12, h * 0.55, f + 0.03], [s * w * 0.33 + 0.12, h * 0.55, f + 0.03], 0.014); }
        k.box("#14161a/0.25", w * 0.3, h - 0.28, 0.03, 0, 0.17, f - 0.02); k.box("#2a2d31/0.4", w * 0.24, 0.13, 0.03, 0, 0.24, f - 0.005); k.box("glow#4fe08a/0.8", 0.07, 0.02, 0.01, -0.2, 0.3, f + 0.012);
    } else {
        carcass(k, m, w, h, d); k.box(m, w + 0.05, 0.07, d, 0, h - 0.07, 0, { r: 0.025 });
        for (let i = 0; i < 4; i++) { const dh = (h - 0.24) / 4, y = 0.14 + i * dh; k.box(m, w - 0.1, dh - 0.03, 0.05, 0, y, f - 0.025, { r: 0.015 }); for (const s of [-1, 1]) red ? k.cyl(hd, 0.05, 0.05, 0.02, s * w * 0.24, y + dh / 2, f, { rot: [Math.PI / 2, 0, 0], seg: 16 }) : k.ball(hd, 0.032, 0.032, 0.032, s * w * 0.24, y + dh / 2, f + 0.03, 10); }
    }
}

function chair(k: Kit, shape: string, skin: string, g: HomeGood): void {
    const { w, d, h } = g, m = shape === "master" ? ({ teak: "teak", white: WOOD.white, black: WOOD.black, red: WOOD.red } as Record<string, string>)[skin] : WOOD[skin], seat = 0.75;
    const pad = { teak: "#7d5a3a/0.9", white: "#dad6cb/0.9", black: "black", red: "#a32c26/0.8" }[skin]!;
    if (shape === "chair") {
        legs(k, m, w, d, seat - 0.05, 0.04, 0.02);
        k.box(m, w - 0.04, 0.07, d - 0.06, 0, seat - 0.09, 0.02, { r: 0.02 }).box(pad, w - 0.12, 0.09, d - 0.16, 0, seat - 0.03, 0.03, { r: 0.04, puff: 0.02 });
        for (const s of [-1, 1]) k.rod(m, [s * (w / 2 - 0.07), seat - 0.05, -d / 2 + 0.08], [s * (w / 2 - 0.09), h, -d / 2 - 0.02], 0.036, 0.028);
        for (let i = 0; i < 3; i++) k.box(m, w - 0.18, 0.11, 0.035, 0, seat + 0.3 + i * 0.2, -d / 2 + 0.045 - i * 0.022, { r: 0.015, rot: [-0.1, 0, 0] });
    } else if (shape === "stool") {
        k.lathe(m, [[0, 0], [w / 2 - 0.05, 0], [w / 2 - 0.01, 0.03], [w / 2 - 0.02, 0.07], [0, 0.07]], 0, h - 0.07, 0, { seg: 28 });
        for (let i = 0; i < 4; i++) { const t = i * Math.PI / 2 + Math.PI / 4; k.rod(m, [C(t) * w * 0.44, 0, S(t) * w * 0.44], [C(t) * w * 0.3, h - 0.06, S(t) * w * 0.3], 0.028, 0.036); }
        for (let i = 0; i < 4; i++) { const t = i * Math.PI / 2 + Math.PI / 4, q = t + Math.PI / 2; k.rod(m, [C(t) * w * 0.39, 0.28, S(t) * w * 0.39], [C(q) * w * 0.39, 0.28, S(q) * w * 0.39], 0.016); }
    } else if (shape === "fold") {
        for (const s of [-1, 1]) { const x = s * (w / 2 - 0.05); k.rod(STEEL, [x, 0, d / 2 - 0.04], [x, h, -d / 2 + 0.08], 0.022).rod(STEEL, [x * 0.9, 0, -d / 2 + 0.06], [x * 0.9, seat, d / 2 - 0.16], 0.022); }
        k.rod(STEEL, [-w / 2 + 0.05, 0.12, d / 2 - 0.1], [w / 2 - 0.05, 0.12, d / 2 - 0.1], 0.016);
        k.box(m === "teak" ? "teak" : `${{ white: "#dcd9d0", black: "#26272a", red: "#a62a24" }[skin]}/0.5`, w - 0.12, 0.06, d - 0.22, 0, seat - 0.02, 0.02, { r: 0.025 }).box(m === "teak" ? "teak" : `${{ white: "#dcd9d0", black: "#26272a", red: "#a62a24" }[skin]}/0.5`, w - 0.12, 0.34, 0.04, 0, h - 0.38, -d / 2 + 0.13, { r: 0.015, rot: [-0.45, 0, 0] });
    } else if (shape === "office") {
        for (let i = 0; i < 5; i++) { const t = (i / 5) * Math.PI * 2; k.rod(DARK, [0, 0.16, 0], [C(t) * 0.46, 0.11, S(t) * 0.46], 0.045, 0.025).ball(DARK, 0.05, 0.05, 0.05, C(t) * 0.46, 0.05, S(t) * 0.46, 10); }
        k.cyl(STEEL, 0.045, 0.035, 0.5, 0, 0.16, 0, { seg: 14 });
        const c = { teak: "brown", white: "#d9d6cd/0.7", black: "black", red: "#9d2822/0.7" }[skin]!;
        k.box(c, 0.92, 0.17, 0.88, 0, 0.66, 0.04, { r: 0.07, puff: 0.025 }).box(c, 0.86, 1.02, 0.16, 0, 0.86, -0.4, { r: 0.07, puff: 0.04, rot: [-0.12, 0, 0] });
        for (const s of [-1, 1]) k.rod(DARK, [s * 0.46, 0.74, -0.02], [s * 0.48, 1.06, -0.05], 0.022).box(DARK, 0.09, 0.05, 0.46, s * 0.48, 1.05, 0.02, { r: 0.022 });
    } else { // 太師椅
        for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(m, 0.09, z < 0 ? h - 0.1 : 1.22, 0.09, x * (w / 2 - 0.06), 0, z * (d / 2 - 0.06), { r: 0.02 });
        k.box(m, w, 0.09, d, 0, seat - 0.06, 0, { r: 0.02 }).box(m, w - 0.2, 0.12, 0.03, 0, seat - 0.2, d / 2 - 0.05).box(m, w - 0.12, 0.05, 0.05, 0, 0.1, d / 2 - 0.06);
        for (const s of [-1, 1]) { k.box(m, 0.07, 0.06, d - 0.02, s * (w / 2 - 0.06), 1.18, 0, { r: 0.025 }); for (const z of [-0.18, 0.08]) k.box(m, 0.03, 0.42, 0.06, s * (w / 2 - 0.06), seat, z); }
        k.box(m, w - 0.08, 0.09, 0.06, 0, h - 0.14, -d / 2 + 0.06, { r: 0.03 }).box(m, w * 0.42, 0.84, 0.045, 0, seat, -d / 2 + 0.06, { r: 0.015 }).cyl("#d9d4c5/0.25", 0.16, 0.16, 0.015, 0, seat + 0.48, -d / 2 + 0.082, { rot: [Math.PI / 2, 0, 0], seg: 28 });
        for (const s of [-1, 1]) k.box(m, 0.05, 0.84, 0.035, s * w * 0.33, seat, -d / 2 + 0.06);
        k.box({ teak: "velvet", white: "velvet", black: "velvet", red: GOLD.replace("0.3", "0.9") }[skin]!, w - 0.24, 0.07, d - 0.22, 0, seat + 0.03, 0.03, { r: 0.03, puff: 0.015 });
    }
}

function bed(k: Kit, w: number, d: number, wide: boolean, y = 0): void {
    const m = "walnut";
    k.move(0, y, 0);
    k.box(m, w, 0.34, d - 0.06, 0, 0.18, 0.02, { r: 0.03 }).box("#efece4/0.9", w - 0.1, 0.34, d - 0.2, 0, 0.44, 0.03, { r: 0.1 });
    k.box(wide ? "redquilt" : "bedding", w - 0.02, 0.26, d * 0.66, 0, 0.6, d * 0.15, { r: 0.11, puff: 0.035 }).box("#f1efe8/0.9", w - 0.04, 0.08, 0.36, 0, 0.77, -d * 0.16, { r: 0.035 });
    for (const x of wide ? [-0.62, 0.62] : [0]) k.box("#f4f2ec/0.9", wide ? 1.06 : 1.15, 0.24, 0.56, x, 0.77, -d / 2 + 0.52, { r: 0.1, puff: 0.06, rot: [0.18, 0, 0] });
    k.move();
}

/** 盆栽嘅葉：一塊彎少少嘅葉 */
const frond = (k: Kit, x: number, y: number, z: number, l: number, w: number, yaw: number, droop: number, c = LEAF) =>
    k.box(c, w, 0.012, l, x + S(yaw) * l * 0.45 * C(droop), y - S(droop) * l * 0.45, z + C(yaw) * l * 0.45 * C(droop), { r: 0.005, rot: [droop, yaw, 0] });

function crt(k: Kit, body: string, w: number, h: number, d: number): void {
    k.box(body, w, h - 0.03, d * 0.42, 0, 0.03, d / 2 - d * 0.21, { r: 0.04 }).box(body, w * 0.8, h * 0.78, d * 0.6, 0, 0.05, -d * 0.2, { r: 0.07 });
    k.box("#0c0d0f/0.3", w * 0.86, h * 0.7, 0.02, 0, h * 0.24, d / 2 - 0.004, { r: 0.008 }).card("pic:tv", w * 0.8, h * 0.64, 0, h * 0.59, d / 2 + 0.012);
    for (let i = 0; i < 4; i++) k.ball(CHROME, 0.014, 0.014, 0.014, w * 0.1 + i * 0.06, h * 0.13, d / 2, 8);
}
/** 喇叭箱 */
const speaker = (k: Kit, body: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    k.box(body, w, h, d, x, y, z, { r: 0.02 });
    const f = z + d / 2; let at = y + h - w * 0.35;
    for (const q of h > w * 2.2 ? [0.18, 0.36, 0.36] : [0.18, 0.36]) { at -= w * q; k.cyl("#0d0e10/0.8", w * q, w * q, 0.02, x, at, f - 0.005, { rot: [Math.PI / 2, 0, 0], seg: 22 }).cyl("#3a3d42/0.4", w * q * 0.4, w * q * 0.25, 0.03, x, at, f, { rot: [Math.PI / 2, 0, 0], seg: 16 }); at -= w * (q + 0.08); }
};
const deck = (k: Kit, body: string, w: number, h: number, d: number, x: number, y: number, z: number, led = "#4fd0ff") => {
    k.box(body, w, h, d, x, y, z, { r: 0.015 }).box("#0b0f14/0.2", w * 0.46, h * 0.36, 0.01, x - w * 0.1, y + h * 0.4, z + d / 2).box(`glow#${led.slice(1)}/0.9`, w * 0.2, h * 0.1, 0.012, x - w * 0.16, y + h * 0.54, z + d / 2 + 0.002);
    k.cyl(CHROME, h * 0.24, h * 0.22, 0.03, x + w * 0.34, y + h * 0.5, z + d / 2, { rot: [Math.PI / 2, 0, 0], seg: 18 });
};

export function modelOf(g: HomeGood): Kit {
    const k = new Kit(), { shape, skin, w, d, h } = g, r = rng(g.id);
    const body = skin === "silver" ? "#b9bdc1/0.35/0.1" : skin === "beige" ? "#d3cbb6/0.6" : skin === "white" ? "#eceae4/0.4" : "#1d1e21/0.4";
    switch (shape) {
        case "sofa1": sofa(k, skin, w, 1); break;
        case "sofa2": sofa(k, skin, w, 2); break;
        case "sofa3": sofa(k, skin, w, 3); break;
        case "sofaL": sofa(k, skin, w, 3, { corner: d }); break;
        case "chaise":
            k.box(skin, w - 0.04, 0.3, d - 0.1, 0, 0.18, 0, { r: 0.08 }).box(skin, w - 0.1, 0.26, d - 0.3, 0, 0.46, 0.08, { r: 0.09, puff: 0.05 }).box(skin, w - 0.08, 0.95, 0.3, 0, 0.42, -d / 2 + 0.24, { r: 0.13, puff: 0.04, rot: [-0.32, 0, 0] });
            k.lathe(skin, [[0, 0], [0.13, 0.02], [0.17, 0.08], [0.17, w - 0.3], [0.13, w - 0.24], [0, w - 0.22]], w / 2 - 0.11, 0.86, -d / 2 + 0.52, { rot: [0, 0, Math.PI / 2] }); legs(k, DARK, w, d, 0.2, 0.05, 0.08); break;
        case "dining": case "desk": case "coffee": table(k, skin, w, d, h); if (shape === "desk") { for (let i = 0; i < 3; i++) k.box(WOOD[skin], 0.56, 0.26, 0.03, w / 2 - 0.4, 0.28 + i * 0.29, d / 2 - 0.09).ball(CHROME, 0.022, 0.022, 0.022, w / 2 - 0.4, 0.41 + i * 0.29, d / 2 - 0.06, 8); k.box(WOOD[skin], 0.62, 0.9, d - 0.22, w / 2 - 0.4, 0.24, 0); } if (shape === "coffee") k.box(skin === "glass" ? "glass#b9d6d2/0.35" : WOOD[skin], w - 0.3, 0.035, d - 0.26, 0, 0.2, 0); break;
        case "round": table(k, skin, w, d, h, true); break;
        case "mahjong": table(k, skin, w, d, h); k.box("#1f6b45/0.95", w - 0.16, 0.02, d - 0.16, 0, h - 0.005, 0, { r: 0.008 }); for (const s of [-1, 1]) k.box(WOOD[skin], w, 0.06, 0.08, 0, h - 0.02, s * (d / 2 - 0.04)).box(WOOD[skin], 0.08, 0.06, d, s * (w / 2 - 0.04), h - 0.02, 0); mahjongTiles(k, h + 0.015); break;
        case "chair": case "stool": case "fold": case "office": case "master": chair(k, shape, skin, g); break;
        case "wardrobe": case "shoe": case "book": case "tvcab": case "drawer": cabinet(k, shape, skin, g); break;
        case "bed1": case "bed2": {
            const wide = shape === "bed2"; bed(k, w, d, wide); k.box("walnut", w, 1.3, 0.1, 0, 0.18, -d / 2 + 0.06, { r: 0.03 }); for (const s of wide ? [-0.65, 0.65] : [0]) k.box(wide ? "brown" : "walnut", wide ? 1.2 : w - 0.24, 0.6, 0.06, s, 0.8, -d / 2 + 0.12, { r: 0.03, puff: wide ? 0.03 : 0 }); break;
        }
        case "bunk": bed(k, w - 0.12, d - 0.1, false); bed(k, w - 0.12, d - 0.1, false, 1.55); for (const x of [-1, 1]) for (const z of [-1, 1]) k.rod(STEEL, [x * (w / 2 - 0.05), 0, z * (d / 2 - 0.05)], [x * (w / 2 - 0.05), h, z * (d / 2 - 0.05)], 0.04); for (const x of [-1, 1]) k.rod(STEEL, [x * (w / 2 - 0.05), 2.75, -d / 2 + 0.05], [x * (w / 2 - 0.05), 2.75, d / 2 - (x > 0 ? 1 : 0.05)], 0.025); for (const z of [-1, 1]) k.rod(STEEL, [-w / 2 + 0.05, h - 0.06, z * (d / 2 - 0.05)], [w / 2 - 0.05, h - 0.06, z * (d / 2 - 0.05)], 0.025); for (let i = 0; i < 6; i++) k.rod(STEEL, [w / 2 - 0.03, 0.4 + i * 0.36, d / 2 - 0.1], [w / 2 - 0.03, 0.4 + i * 0.36, d / 2 - 0.55], 0.02); k.rod(STEEL, [w / 2 - 0.03, 0, d / 2 - 0.55], [w / 2 - 0.03, 2.7, d / 2 - 0.55], 0.025); break;
        case "moneytree": k.lathe("#8a3b2a/0.45", [[0, 0], [0.24, 0], [0.34, 0.5], [0.37, 0.52], [0.37, 0.6], [0.32, 0.6], [0.31, 0.54], [0, 0.54]], 0, 0, 0).lathe(EARTH, [[0.31, 0.55], [0, 0.55]], 0, 0, 0);
            for (let i = 0; i < 3; i++) { const t = i * 2.09; k.tube("#7b6241/0.8", [[C(t) * 0.05, 0.5, S(t) * 0.05], [C(t + 1.6) * 0.06, 0.85, S(t + 1.6) * 0.06], [C(t + 3.2) * 0.06, 1.2, S(t + 3.2) * 0.06], [C(t + 4.4) * 0.05, 1.5, S(t + 4.4) * 0.05]], 0.045); }
            for (let i = 0; i < 11; i++) { const t = i * 2.4, y = 1.45 + (i / 11) * 0.85, q = 0.3 - (i / 11) * 0.12; const cx = C(t) * q, cz = S(t) * q; k.rod("#5d7a45/0.7", [0, y - 0.25, 0], [cx, y, cz], 0.012); for (let j = 0; j < 5; j++) frond(k, cx, y, cz, 0.42, 0.13, t + j * 1.26, 0.25 + r() * 0.3); } k.box("#b8322a/0.6", 0.2, 0.09, 0.02, 0, 1.1, 0.09); break;
        case "bamboo": k.lathe("glass#cfe4e2/0.4", [[0, 0], [0.13, 0], [0.16, 0.1], [0.13, 0.42], [0.15, 0.46]], 0, 0, 0); k.lathe("#8fb7b0/0.2", [[0.12, 0.02], [0.13, 0.24], [0, 0.24]], 0, 0, 0); for (let i = 0; i < 6; i++) { const t = i * 1.05, x = C(t) * 0.07, z = S(t) * 0.07, top = 0.75 + r() * 0.35; k.rod("#6f9a4c/0.5", [x, 0.05, z], [x * 1.6, top, z * 1.6], 0.018); for (let j = 0; j < 4; j++) frond(k, x * 1.6, top - j * 0.05, z * 1.6, 0.3, 0.05, t + j * 1.7, -0.3 + r() * 0.8, "#4f8240/0.6"); } k.cyl("#b8322a/0.6", 0.125, 0.125, 0.04, 0, 0.5, 0); break;
        case "fishtank": cabinet(k, "drawer", "walnut", { ...g, h: 1.15 }); k.box("#1c1d20/0.4", w, 0.05, d, 0, 1.15, 0).box("glass#7fc4d4/0.38", w - 0.04, 0.86, d - 0.04, 0, 1.2, 0, { r: 0.01 }).box("#1c1d20/0.4", w, 0.16, d, 0, 2.06, 0, { r: 0.03 }).box("#b8a27a/0.95", w - 0.1, 0.09, d - 0.1, 0, 1.2, 0).box("glow#6fd3ea/0.35", w - 0.1, 0.7, 0.01, 0, 1.28, -d / 2 + 0.05);
            for (let i = 0; i < 9; i++) { const x = (r() - 0.5) * (w - 0.4), z = (r() - 0.5) * 0.4; k.rod("#3e7a45/0.7", [x, 1.28, z], [x + (r() - 0.5) * 0.12, 1.55 + r() * 0.3, z], 0.018, 0.006, 6); }
            for (let i = 0; i < 7; i++) { const x = (r() - 0.5) * (w - 0.5), y = 1.45 + r() * 0.5, z = 0.1 + r() * 0.2, c = ["#e8742a/0.4", "#d63a2a/0.4", "#e9d9b0/0.4"][i % 3]; k.ball(c, 0.08, 0.04, 0.022, x, y, z, 10).box(c, 0.06, 0.07, 0.008, x + 0.09, y - 0.035, z); } break;
        case "rug_plain": case "rug_persian": k.box(shape === "rug_plain" ? "#a8966f/1" : "#5a1a1c/1", w, 0.022, d, 0, 0, 0, { r: 0.008 }).card(`pic:${shape}`, w - 0.04, d - 0.04, 0, 0.026, 0, [-Math.PI / 2, 0, 0]); for (const s of [-1, 1]) for (let i = 0; i < 40; i++) k.box("#d9cda9/1", 0.07, 0.008, 0.012, s * (w / 2 + 0.02), 0.004, -d / 2 + 0.04 + (i * (d - 0.08)) / 39, { r: 0 }); break;
        case "landscape": case "calligraphy": case "poster": { const f = shape === "poster" ? 0 : 0.05; k.box(shape === "poster" ? "#d9d5ca/0.8" : shape === "landscape" ? "rosewood" : "#3b2a1e/0.4", w, h, shape === "poster" ? 0.012 : 0.07, 0, -h / 2, -d / 2 + (shape === "poster" ? 0.008 : 0.037), { r: 0.01 }).card(`pic:${shape}`, w - f * 2, h - f * 2, 0, 0, -d / 2 + (shape === "poster" ? 0.018 : 0.075)); break; }
        case "clock": k.lathe("#8a2a22/0.35", [[0, 0], [0.33, 0], [0.35, 0.03], [0.35, 0.09], [0.31, 0.11], [0.3, 0.07], [0, 0.07]], 0, 0, -d / 2, { rot: [Math.PI / 2, 0, 0], seg: 36 }).card("pic:clock", 0.6, 0.6, 0, 0, -d / 2 + 0.078); break;
        case "screen": for (let i = 0; i < 4; i++) { const pw = w / 4, a = (i % 2 ? -1 : 1) * 0.3; k.move((i - 1.5) * pw * 0.985, 0, 0, a); for (const s of [-1, 1]) k.box("rosewood", 0.07, h, 0.07, s * (pw / 2 - 0.03), 0, 0, { r: 0.015 }); for (const y of [0.12, 0.75, 2.6, h - 0.1]) k.box("rosewood", pw - 0.1, 0.07, 0.05, 0, y, 0); k.box("wall_lattice", pw - 0.12, 1.8, 0.02, 0, 0.82, 0, { r: 0 }).box("rosewood", pw - 0.12, 0.56, 0.03, 0, 0.19, 0); k.cyl(GOLD, 0.13, 0.13, 0.05, 0, 0.47, -0.025, { rot: [Math.PI / 2, 0, 0], seg: 20 }); } k.move(); break;
        case "shrine": carcass(k, "#8c2a1f/0.4", w, 1.35, d, 0.08); k.box("#a83626/0.35", w + 0.08, 0.08, d + 0.02, 0, 1.33, 0, { r: 0.02 }); for (const s of [-1, 1]) k.box("#a83626/0.4", w / 2 - 0.08, 1.02, 0.03, s * w / 4, 0.18, d / 2 - 0.02).cyl(GOLD, 0.07, 0.07, 0.02, s * 0.1, 0.72, d / 2 - 0.01, { rot: [Math.PI / 2, 0, 0], seg: 18 });
            for (const s of [-1, 1]) k.box("#a83626/0.35", 0.09, 1.1, 0.09, s * (w / 2 - 0.08), 1.41, -0.1); k.box("#7a1c16/0.5", w - 0.1, 1.1, 0.05, 0, 1.41, -d / 2 + 0.06).card("pic:kwan", 0.86, 1.02, 0, 1.94, -d / 2 + 0.092).box(GOLD, w + 0.02, 0.16, 0.5, 0, 2.5, -0.1, { r: 0.04 }).box("#a83626/0.35", w + 0.14, 0.06, 0.58, 0, 2.63, -0.1, { r: 0.02 });
            // 神像、香爐、紅燈
            k.lathe("#2f6b46/0.5", [[0, 0], [0.17, 0], [0.2, 0.14], [0.13, 0.36], [0.1, 0.42], [0, 0.42]], 0, 1.41, -0.12).ball("#b5452f/0.5", 0.075, 0.09, 0.075, 0, 1.9, -0.12, 14).box("#17120f/0.7", 0.05, 0.16, 0.03, 0, 1.72, -0.04, { r: 0.012 }).rod("#c9b06a/0.4", [0.2, 1.42, -0.06], [0.24, 2.12, -0.08], 0.012).box("#c9ccd0/0.25", 0.1, 0.2, 0.012, 0.25, 2.08, -0.08, { r: 0.004 }).lathe("#2f6b46/0.5", [[0.1, 0], [0.06, 0.07], [0, 0.08]], 0, 1.95, -0.12, { seg: 14 });
            k.lathe(BRASS, [[0, 0], [0.08, 0], [0.13, 0.08], [0.11, 0.15], [0.13, 0.17], [0, 0.15]], 0, 1.41, 0.17, { seg: 18 }); for (const x of [-0.04, 0, 0.04]) k.rod("#8f5a35/0.9", [x, 1.55, 0.17], [x * 1.4, 1.86, 0.17], 0.006, 0.006, 5).ball("glow#ff7a2a/2", 0.009, 0.009, 0.009, x * 1.4, 1.865, 0.17, 6);
            for (const s of [-1, 1]) k.cyl(GOLD, 0.05, 0.04, 0.12, s * 0.45, 1.41, 0.12, { seg: 14 }).lathe("glow#ff2a1a/1.1", [[0.03, 0], [0.06, 0.07], [0.04, 0.16], [0, 0.22]], s * 0.45, 1.53, 0.12, { seg: 14 }); for (const [x, y, z] of [[0.26, 0, 0.18], [0.34, 0, 0.18], [0.3, 0.07, 0.18]]) k.ball("#e07b1f/0.6", 0.045, 0.042, 0.045, x, 1.46 + y, z, 12); break;
        case "vase": k.box("rosewood", 0.6, 0.1, 0.6, 0, 0, 0, { r: 0.03 }).lathe(CHINA, [[0, 0], [0.16, 0], [0.2, 0.05], [0.33, 0.55], [0.34, 0.8], [0.26, 1.08], [0.13, 1.24], [0.12, 1.4], [0.19, 1.54], [0.17, 1.56], [0.1, 1.4], [0, 1.3]], 0, 0.1, 0, { seg: 36 }); for (const [y, q] of [[0.22, 0.241], [0.3, 0.262], [1.02, 0.315], [1.1, 0.282], [1.5, 0.143]]) k.lathe("#25477f/0.15", [[q, 0], [q, 0.03]], 0, y, 0, { seg: 36 }); for (let i = 0; i < 7; i++) { const t = i * 0.898; for (let j = 0; j < 5; j++) { const a = j * 1.256; k.ball("#2f5795/0.15", 0.045, 0.045, 0.02, C(t) * 0.335 + C(a) * 0.05 * -S(t), 0.75 + S(a) * 0.06, S(t) * 0.335 + C(a) * 0.05 * C(t), 8); } } break;
        case "grandclock": k.box("rosewood", w, 0.5, d, 0, 0, 0, { r: 0.03 }).box("rosewood", w - 0.22, 1.7, d - 0.12, 0, 0.5, 0, { r: 0.02 }).box("rosewood", w, 0.95, d, 0, 2.2, 0, { r: 0.03 }).box("rosewood", w + 0.04, 0.09, d + 0.02, 0, 3.15, 0, { r: 0.03 }).box("rosewood", w * 0.5, 0.14, d * 0.6, 0, 3.24, 0, { r: 0.05 }).box("#0e0b0a/0.2", w - 0.42, 1.45, 0.02, 0, 0.62, d / 2 - 0.06).rod(BRASS, [0, 2.0, d / 2 - 0.03], [0.07, 1.0, d / 2 - 0.03], 0.012).cyl(BRASS, 0.13, 0.13, 0.03, 0.07, 0.95, d / 2 - 0.04, { rot: [Math.PI / 2, 0, 0], seg: 24 }).cyl(BRASS, 0.36, 0.36, 0.02, 0, 2.67, d / 2 - 0.005, { rot: [Math.PI / 2, 0, 0], seg: 36 }).card("pic:clock", 0.62, 0.62, 0, 2.67, d / 2 + 0.018); break;
        case "sandbag": k.rod(STEEL, [-0.5, 0.04, -0.5], [0.5, 0.04, -0.5], 0.05).rod(STEEL, [-0.5, 0.04, -0.5], [-0.5, 0.04, 0.5], 0.05).rod(STEEL, [0.5, 0.04, -0.5], [0.5, 0.04, 0.5], 0.05).rod(STEEL, [0, 0.04, -0.5], [0, 3.3, -0.5], 0.055).rod(STEEL, [0, 3.3, -0.54], [0, 3.3, 0.15], 0.05).rod(STEEL, [0, 2.7, -0.5], [0, 3.27, 0.02], 0.03); for (let i = 0; i < 4; i++) { const t = i * 1.57; k.rod(CHROME, [C(t) * 0.18, 2.55, 0.1 + S(t) * 0.18], [0, 3.27, 0.1], 0.01); } k.lathe("#8e211c/0.45", [[0, 0], [0.24, 0.02], [0.27, 0.07], [0.27, 1.72], [0.24, 1.78], [0, 1.8]], 0, 0.78, 0.1, { seg: 28 }).lathe("#17181a/0.5", [[0.274, 0], [0.274, 0.16]], 0, 2.3, 0.1, { seg: 28 }).lathe("#17181a/0.5", [[0.274, 0], [0.274, 0.16]], 0, 0.9, 0.1, { seg: 28 }); break;
        case "coatrack": k.lathe("walnut", [[0, 0], [0.34, 0], [0.34, 0.05], [0.08, 0.12], [0.045, 0.3], [0.04, 2.85], [0.07, 2.92], [0, 3]], 0, 0, 0); for (let i = 0; i < 6; i++) { const t = i * 1.047; k.tube("walnut", [[C(t) * 0.03, 2.5, S(t) * 0.03], [C(t) * 0.22, 2.52, S(t) * 0.22], [C(t) * 0.33, 2.7, S(t) * 0.33]], 0.02); } k.box("#2c3440/0.9", 0.34, 1.05, 0.16, 0.24, 1.55, 0.08, { r: 0.07, puff: 0.02, rot: [0, 0.4, 0.04] }).lathe("#6b5138/0.9", [[0.26, 0], [0.25, 0.02], [0.14, 0.03], [0.13, 0.15], [0, 0.18]], -0.24, 2.66, 0.12, { seg: 22, rot: [0.1, 0, 0.3] }); break;
        case "piano": k.box("#121214/0.12", w, h - 0.05, 0.62, 0, 0.05, -d / 2 + 0.31, { r: 0.02 }).box("#121214/0.12", w + 0.02, 0.06, 0.66, 0, h - 0.05, -d / 2 + 0.32, { r: 0.02 }).box("#121214/0.12", w - 0.02, 0.16, 0.5, 0, 1.02, 0.25, { r: 0.03 }).box("#f2efe6/0.2", w - 0.3, 0.03, 0.26, 0, 1.18, 0.33, { r: 0.004 }).box("#121214/0.12", w - 0.2, 0.07, 0.1, 0, 1.18, 0.14); for (let i = 0; i < 36; i++) if (![2, 6].includes(i % 7)) k.box("#121214/0.2", 0.032, 0.03, 0.15, -w / 2 + 0.2 + i * ((w - 0.34) / 36) + 0.03, 1.205, 0.27, { r: 0 }); for (const s of [-1, 1]) k.box("#121214/0.12", 0.1, 1.05, 0.12, s * (w / 2 - 0.07), 0, d / 2 - 0.12, { r: 0.02 }).box("#121214/0.12", 0.06, 0.24, 0.5, s * (w / 2 - 0.04), 1.02, 0.25, { r: 0.02 }); for (const x of [-0.12, 0, 0.12]) k.box(BRASS, 0.05, 0.02, 0.16, x, 0.1, 0.16); k.box("#f0ece0/0.8", 0.7, 0.42, 0.012, 0, 1.42, -d / 2 + 0.66, { rot: [-0.12, 0, 0] }); break;
        case "luckycat": k.lathe("#e9b83a/0.25", [[0, 0], [0.13, 0], [0.17, 0.06], [0.16, 0.2], [0.1, 0.27], [0, 0.28]], 0, 0, 0, { seg: 24 }).ball("#e9b83a/0.25", 0.13, 0.115, 0.115, 0, 0.36, 0.01, 22).rod("#e9b83a/0.25", [0.12, 0.2, 0.05], [0.17, 0.46, 0.06], 0.035, 0.03).ball("#e9b83a/0.25", 0.04, 0.045, 0.04, 0.17, 0.48, 0.06, 12); for (const s of [-1, 1]) k.lathe("#e9b83a/0.25", [[0.04, 0], [0, 0.07]], s * 0.08, 0.44, 0.01, { seg: 8 }).ball("#1a1512/0.3", 0.014, 0.02, 0.01, s * 0.05, 0.38, 0.115, 8); k.lathe("#b9261e/0.4", [[0.115, 0], [0.115, 0.03]], 0, 0.265, 0.005).ball(GOLD, 0.025, 0.025, 0.025, 0, 0.26, 0.12, 10).box("#d4412f/0.4", 0.1, 0.14, 0.02, -0.04, 0.08, 0.16, { r: 0.01 }).ball("#c02c22/0.4", 0.014, 0.01, 0.01, 0, 0.35, 0.125, 6); break;
        // ---- 電器 ----
        case "tv14": case "tv21": case "tv29": crt(k, body, w, h, d); break;
        case "tvrear": k.box(body, w, h * 0.33, d * 0.8, 0, 0.03, 0.05, { r: 0.04 }).box(body, w, h * 0.65, d * 0.55, 0, h * 0.34, d / 2 - d * 0.28, { r: 0.05 }).box(body, w * 0.8, h * 0.5, d * 0.5, 0, h * 0.34, -d * 0.2, { r: 0.1 }).box("#0c0d0f/0.25", w - 0.1, h * 0.58, 0.02, 0, h * 0.375, d / 2 - 0.004).card("pic:wide", w - 0.18, (w - 0.18) * 0.5625, 0, h * 0.665, d / 2 + 0.012).box("#101113/0.8", w - 0.16, h * 0.22, 0.02, 0, 0.1, d / 2 - 0.05); break;
        case "tvplasma": k.box(body, 0.8, 0.03, d, 0, 0, 0, { r: 0.012 }).box(body, 0.3, 0.14, 0.09, 0, 0.02, -0.02).box(body, w, h - 0.13, 0.1, 0, 0.13, 0, { r: 0.025 }).box("#08090b/0.2", w - 0.1, h - 0.24, 0.01, 0, 0.19, 0.05).card("pic:wide", w - 0.16, (w - 0.16) * 0.5625, 0, 0.17 + (h - 0.2) / 2, 0.06); break;
        case "cdradio": k.box(body, w, h - 0.08, d, 0, 0, 0, { r: 0.07 }); for (const s of [-1, 1]) k.cyl("#0e0f11/0.8", 0.095, 0.095, 0.02, s * 0.22, 0.12, d / 2 - 0.01, { rot: [Math.PI / 2, 0, 0], seg: 22 }); k.box("glow#ff8a3a/0.7", 0.14, 0.05, 0.01, 0, 0.14, d / 2).tube(STEEL, [[-0.26, 0.2, 0], [-0.2, 0.3, 0], [0.2, 0.3, 0], [0.26, 0.2, 0]], 0.014); break;
        case "mini": deck(k, body, 0.5, h, d - 0.04, 0, 0, 0); for (const s of [-1, 1]) speaker(k, body, 0.32, h - 0.02, d - 0.1, s * 0.45, 0, 0); break;
        case "vinyl": k.box(skin === "silver" ? body : "walnut", w, 0.14, d, 0, 0.03, 0, { r: 0.025 }).cyl("#111214/0.25", 0.27, 0.27, 0.025, -0.06, 0.17, 0, { seg: 36 }).cyl("#b8402c/0.6", 0.09, 0.09, 0.006, -0.06, 0.195, 0, { seg: 24 }).cyl(CHROME, 0.012, 0.012, 0.03, -0.06, 0.2, 0, { seg: 8 }).cyl(STEEL, 0.045, 0.04, 0.08, w / 2 - 0.1, 0.17, -d / 2 + 0.14).rod(CHROME, [w / 2 - 0.1, 0.24, -d / 2 + 0.14], [0.13, 0.21, 0.14], 0.01).box(DARK, 0.04, 0.03, 0.07, 0.12, 0.19, 0.16); for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl(DARK, 0.035, 0.035, 0.03, x * (w / 2 - 0.08), 0, z * (d / 2 - 0.08), { seg: 10 }); break;
        case "tower": k.box(DARK, 0.78, 0.05, d - 0.08, 0, 0.04, 0); for (let i = 0; i < 5; i++) deck(k, body, 0.74, 0.24, d - 0.14, 0, 0.1 + i * 0.26, 0, ["#4fd0ff", "#66ff9a", "#ffb04a"][i % 3]); for (const s of [-1, 1]) speaker(k, body, 0.5, h - 0.05, d - 0.1, s * 0.72, 0, 0); break;
        case "cinema": carcass(k, DARK, 1.5, 0.75, d, 0.06); for (let i = 0; i < 2; i++) deck(k, body, 0.9, 0.24, d - 0.1, 0, 0.12 + i * 0.28, 0.06); k.box(body, 0.9, 0.2, 0.3, 0, 0.76, 0, { r: 0.03 }).cyl("#0d0e10/0.8", 0.07, 0.07, 0.02, -0.25, 0.86, 0.15, { rot: [Math.PI / 2, 0, 0] }).cyl("#0d0e10/0.8", 0.07, 0.07, 0.02, 0.25, 0.86, 0.15, { rot: [Math.PI / 2, 0, 0] }); for (const s of [-1, 1]) speaker(k, body, 0.44, h - 0.05, d - 0.16, s * (w / 2 - 0.24), 0, 0); break;
        case "ac1": case "ac15": case "ac2": case "ac3": case "acinv": k.box(body, w, h, d, 0, -h / 2, 0, { r: 0.07 }).box("#c9ccce/0.5", w - 0.12, 0.012, 0.01, 0, h * 0.02, d / 2 - 0.002).box("#33373b/0.6", w - 0.16, 0.07, 0.05, 0, -h / 2 + 0.03, d / 2 - 0.06, { r: 0.01, rot: [0.5, 0, 0] }).box(`glow#${shape === "acinv" ? "4aa8ff" : "57e08a"}/0.9`, 0.05, 0.02, 0.01, w / 2 - 0.2, -h * 0.12, d / 2).rod("#e6e4de/0.7", [w / 2 - 0.05, -h / 2 + 0.1, -d / 2 + 0.05], [w / 2 + 0.03, -h / 2 + 0.06, -d / 2 + 0.05], 0.03); break;
        case "lampshade": k.lathe("walnut", [[0, 0], [0.24, 0], [0.24, 0.04], [0.05, 0.1], [0.03, 0.2], [0.03, 2.1], [0, 2.1]], 0, 0, 0).lathe(lampGlow(skin, 0.75), [[0.42, 0], [0.26, 0.62]], 0, 2.12, 0, { seg: 30 }).lathe(lampGlow(skin, 1.4), [[0.4, 0.02], [0, 0.03]], 0, 2.12, 0, { seg: 30 }).lathe(lampGlow(skin, 1.2), [[0.26, 0.6], [0, 0.6]], 0, 2.12, 0, { seg: 30 }); break;
        case "lamptube": k.cyl(DARK, 0.26, 0.26, 0.05, 0, 0, 0).lathe(lampGlow(skin, 0.8), [[0.24, 0], [0.24, 2.25], [0, 2.26]], 0, 0.06, 0, { seg: 28 }); for (let i = 1; i < 12; i++) k.lathe("#b8a684/0.9", [[0.246, 0], [0.246, 0.015]], 0, i * 0.19, 0, { seg: 28 }); break;
        case "lamparc": k.cyl("#dcd9d2/0.3", 0.28, 0.28, 0.12, -w / 2 + 0.3, 0, 0, { seg: 28 }).tube(CHROME, [[-w / 2 + 0.3, 0.1, 0], [-w / 2 + 0.3, 1.8, 0], [-0.25, 2.9, 0], [0.3, 3.05, 0], [w / 2 - 0.3, 2.6, 0]], 0.025).lathe(STEEL, [[0.3, 0], [0.27, 0.16], [0.08, 0.3], [0, 0.31]], w / 2 - 0.3, 2.3, 0).lathe(lampGlow(skin, 1.8), [[0.28, 0.03], [0, 0.03]], w / 2 - 0.3, 2.3, 0); break;
        case "lamppalace": k.box("rosewood", 0.5, 0.08, 0.5, 0, 0, 0, { r: 0.02 }).box("rosewood", 0.08, 1.7, 0.08, 0, 0.08, 0).lathe(lampGlow(skin, 0.8), [[0.24, 0], [0.31, 0.45], [0.24, 0.85]], 0, 1.82, 0, { seg: 6 }).lathe("rosewood", [[0, 0], [0.28, 0], [0.28, 0.06], [0, 0.06]], 0, 1.77, 0, { seg: 6 }).lathe("rosewood", [[0, 0], [0.34, 0], [0.18, 0.12], [0.04, 0.16], [0, 0.22]], 0, 2.66, 0, { seg: 6 }); for (let i = 0; i < 6; i++) { const t = i * 1.047; k.rod("rosewood", [C(t) * 0.25, 1.82, S(t) * 0.25], [C(t) * 0.32, 2.27, S(t) * 0.32], 0.014).rod("rosewood", [C(t) * 0.32, 2.27, S(t) * 0.32], [C(t) * 0.25, 2.67, S(t) * 0.25], 0.014).rod("#b8261e/0.7", [C(t) * 0.33, 2.62, S(t) * 0.33], [C(t) * 0.33, 2.3, S(t) * 0.33], 0.01, 0.022); } break;
        case "lampneon": k.box("#17181b/0.35", 0.44, 0.09, 0.44, 0, 0, 0, { r: 0.03 }); for (const [i, c] of (skin === "warm" ? ["#ff3f8e", "#ffb03a", "#ff3f8e"] : ["#38d8ff", "#8a5cff", "#38d8ff"]).entries()) k.rod(`glow#${c.slice(1)}/2`, [(i - 1) * 0.12, 0.09, 0], [(i - 1) * 0.12, h - 0.1 - Math.abs(i - 1) * 0.5, 0], 0.028); k.box("#17181b/0.35", 0.06, h - 0.3, 0.04, 0, 0.09, -0.07); break;
        case "pccrt": case "pclcd": case "pcdesk": {
            const y = shape === "pcdesk" ? 1.22 : 0;
            if (y) { k.box("teak", w, 0.07, d, 0, y - 0.07, 0, { r: 0.02 }); for (const s of [-1, 1]) k.box("teak", 0.06, y - 0.07, d - 0.06, s * (w / 2 - 0.05), 0, 0); k.box("teak", w - 0.1, 0.5, 0.04, 0, 0.6, -d / 2 + 0.06).box("teak", w - 0.1, 0.05, 0.36, 0, h - 0.05, -d / 2 + 0.2); for (const s of [-1, 1]) k.box("teak", 0.05, h - y, 0.36, s * (w / 2 - 0.05), y, -d / 2 + 0.2); k.box("teak", w - 0.4, 0.04, 0.5, 0, y - 0.26, 0.24); }
            const lcd = shape === "pclcd", mx = y ? 0.12 : 0.18, f = y ? 0.28 : 0.3;
            if (lcd) k.box(body, 0.36, 0.03, 0.26, mx, 0, 0, { r: 0.012 }).box(body, 0.08, 0.26, 0.05, mx, 0.02, -0.05).box(body, 0.86, 0.68, 0.06, mx, 0.24, 0, { r: 0.02 }).card("pic:desktop", 0.78, 0.585, mx, 0.58, 0.035);
            else { k.box(body, 0.42, 0.06, 0.4, mx, y, -0.08).box(body, 0.78, 0.68, 0.3, mx, y + 0.09, 0.06, { r: 0.04 }).box(body, 0.6, 0.54, 0.36, mx, y + 0.13, -0.22, { r: 0.08 }).box("#0b0c0e/0.25", 0.66, 0.52, 0.01, mx, y + 0.19, 0.21).card("pic:desktop", 0.62, 0.465, mx, y + 0.45, 0.22); }
            k.box(body, 0.32, 0.8, 0.72, -w / 2 + 0.24, y ? 0.02 : 0, -0.02, { r: 0.02 }); const cz = 0.34; k.box("#0f1012/0.4", 0.24, 0.05, 0.01, -w / 2 + 0.24, (y ? 0.02 : 0) + 0.66, cz).box("glow#57e08a/1", 0.02, 0.02, 0.012, -w / 2 + 0.3, (y ? 0.02 : 0) + 0.42, cz).box("#8d9095/0.4", 0.09, 0.02, 0.01, -w / 2 + 0.2, (y ? 0.02 : 0) + 0.54, cz);
            k.box(body, 0.72, 0.04, 0.24, mx, y ? y - 0.22 : 0, y ? 0.3 : f, { r: 0.012, rot: [0.05, 0, 0] }).box("#f2f1ec/0.6", 0.66, 0.012, 0.18, mx, y ? y - 0.18 : 0.036, y ? 0.3 : f, { r: 0 }).ball(body, 0.045, 0.025, 0.07, mx + 0.46, (y ? y - 0.22 : 0) + 0.02, y ? 0.3 : f, 12); break;
        }
        case "laptop": k.box(body, w, 0.05, 0.44, 0, 0, 0.02, { r: 0.015 }).box("#101113/0.6", w - 0.1, 0.01, 0.2, 0, 0.046, 0, { r: 0 }).box(body, w, 0.44, 0.03, 0, 0.05, -0.24, { r: 0.012, rot: [-0.25, 0, 0] }).card("pic:desktop", w - 0.07, 0.375, 0, 0.275, -0.222, [-0.25, 0, 0]); break;
        case "rack": k.box(skin === "beige" ? "#c9c2ae/0.5" : "#1a1b1e/0.45", w, h - 0.05, d, 0, 0.05, 0, { r: 0.02 }).box("#08090b/0.35", w - 0.16, h - 0.3, 0.02, 0, 0.17, d / 2 - 0.005); for (let i = 0; i < 12; i++) { k.box("#2c3036/0.45", w - 0.24, 0.17, 0.02, 0, 0.24 + i * 0.238, d / 2 + 0.004); for (let j = 0; j < 4; j++) if (r() < 0.7) k.box(`glow#${r() < 0.75 ? "57e08a" : "ffb03a"}/1.2`, 0.025, 0.02, 0.01, -w / 2 + 0.22 + j * 0.07, 0.32 + i * 0.238, d / 2 + 0.018, { r: 0 }); } break;
        // ---- 大廈設備 ----
        case "fx_kitchen": k.box("#d7d3c8/0.5", w, h - 0.1, d - 0.06, 0, 0, -0.03, { r: 0.01 }).box("#3b3d40/0.25", w, 0.07, d, 0, h - 0.1, 0, { r: 0.015 }); for (let i = 0; i < 4; i++) k.box("#eceae3/0.4", w / 4 - 0.04, h - 0.34, 0.03, (i - 1.5) * (w / 4), 0.14, d / 2 - 0.05).rod(STEEL, [(i - 1.5) * (w / 4) - 0.09, h - 0.28, d / 2 - 0.015], [(i - 1.5) * (w / 4) + 0.09, h - 0.28, d / 2 - 0.015], 0.012); k.box(STEEL, 0.62, 0.02, 0.5, -0.62, h - 0.035, 0, { r: 0.006 }).box("#6d7276/0.3", 0.5, 0.012, 0.38, -0.62, h - 0.016, 0).tube(CHROME, [[-0.62, h - 0.03, -0.3], [-0.62, h + 0.26, -0.3], [-0.62, h + 0.28, -0.1], [-0.62, h + 0.18, -0.06]], 0.018).box("#15171a/0.2", 0.76, 0.04, 0.52, 0.56, h - 0.035, 0, { r: 0.012 }); for (const x of [0.37, 0.75]) k.lathe(STEEL, [[0.1, 0], [0.13, 0.03], [0.1, 0.035], [0.05, 0.02]], x, h + 0.005, 0, { seg: 20 }); k.lathe(STEEL, [[0, 0], [0.16, 0], [0.17, 0.2], [0.15, 0.2], [0.15, 0.03], [0, 0.03]], 0.37, h + 0.04, 0, { seg: 24 }).box(DARK, 0.3, 0.025, 0.04, 0.68, h + 0.18, 0, { r: 0.01 }); break;
        case "fx_toilet": k.box(CHINA, 0.72, 0.62, 0.3, 0, 0.66, -d / 2 + 0.17, { r: 0.05 }).box(CHINA, 0.76, 0.06, 0.33, 0, 1.26, -d / 2 + 0.17, { r: 0.02 }).lathe(CHINA, [[0, 0], [0.2, 0], [0.17, 0.25], [0.29, 0.62], [0.31, 0.68], [0.24, 0.68], [0.2, 0.6], [0, 0.45]], 0, 0, 0.16, { seg: 28, sz: 1.32 }).lathe("#f3f2ee/0.3", [[0.32, 0], [0.32, 0.05], [0.21, 0.06], [0.2, 0]], 0, 0.68, 0.16, { seg: 28, sz: 1.32 }).cyl(CHROME, 0.04, 0.04, 0.02, 0, 1.32, -d / 2 + 0.17); break;
        case "fx_basin": k.lathe(CHINA, [[0, 0], [0.2, 0], [0.13, 0.2], [0.13, 0.95], [0.2, 1.05], [0, 1.05]], 0, 0, -0.06, { seg: 20 }).lathe(CHINA, [[0, 0], [0.24, 0], [0.42, 0.22], [0.44, 0.28], [0.36, 0.28], [0.22, 0.14], [0, 0.1]], 0, 1.02, 0, { seg: 30, sz: 0.8 }).tube(CHROME, [[0, 1.28, -0.3], [0, 1.5, -0.3], [0, 1.52, -0.12], [0, 1.44, -0.08]], 0.02); break;
    }
    return k;
}
const lampGlow = (skin: string, k: number) => `glow#${skin === "warm" ? "ffc27a" : "e6f0ff"}/${k}`;
/** 企燈照到地下嘅光（顏色、喺邊、幾大） */
export function lampLight(g: HomeGood): { color: string; x: number; r: number } | null {
    if (g.cat !== "企燈") return null;
    if (g.shape === "lampneon") return { color: g.skin === "warm" ? "#ff5f9e" : "#5fb8ff", x: 0, r: 2.6 };
    return { color: g.skin === "warm" ? "#ffb76a" : "#d6e6ff", x: g.shape === "lamparc" ? g.w / 2 - 0.3 : 0, r: 2.9 };
}
