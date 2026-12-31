/**
 * 程式砌嘅車（汽車、電單車、巴士）：車頭向 +Z，原點喺四條轆中間嘅地面。
 *
 * 用真車尺寸（米）砌，最後成架放大 CAR_SCALE（角色 3.4 米高，真車咁細會好似玩具）。
 * 同一種材質嘅件會合埋一個 mesh，一架車大約 8 個 draw call。
 */
import * as BABYLON from "@babylonjs/core";
import { ParsedCarSpec } from "@gangs-online/shared";

export const CAR_SCALE = 1.5;

type V3 = [number, number, number];
interface Shape {
    L: number; W: number; H: number;
    belt: number;                                   // 窗底高度
    top: [number, number][];                        // 車身頂線 [z, y]（由車尾到車頭）
    cabin: [number, number, number, number];        // 後擋風底、頂；前擋風頂、底（z）
    wheel: number; axle: [number, number];          // 轆半徑；後軸、前軸 z
    nose: number;                                   // 車頭車尾喺平面上收窄幾多
}
const SHAPES: Record<string, Shape> = {
    mini: { L: 3.5, W: 1.55, H: 1.46, belt: 0.94, top: [[-1.75, 0.9], [-1.5, 0.95], [0.85, 0.94], [1.5, 0.8], [1.75, 0.66]], cabin: [-1.66, -1.38, 0.3, 0.98], wheel: 0.28, axle: [-1.12, 1.15], nose: 0.1 },
    hatch: { L: 4.2, W: 1.65, H: 1.32, belt: 0.9, top: [[-2.1, 0.86], [-1.75, 0.92], [0.65, 0.9], [1.75, 0.76], [2.1, 0.62]], cabin: [-1.85, -0.95, 0.12, 0.82], wheel: 0.3, axle: [-1.2, 1.25], nose: 0.1 },
    sedan: { L: 4.6, W: 1.74, H: 1.42, belt: 0.95, top: [[-2.3, 0.88], [-2.05, 0.98], [-1.35, 1.0], [0.85, 0.95], [1.95, 0.8], [2.3, 0.66]], cabin: [-1.55, -0.85, 0.3, 1.02], wheel: 0.31, axle: [-1.35, 1.35], nose: 0.12 },
    sport: { L: 4.55, W: 1.8, H: 1.28, belt: 0.88, top: [[-2.28, 0.86], [-2.0, 0.94], [-1.4, 0.95], [0.6, 0.88], [1.85, 0.7], [2.28, 0.54]], cabin: [-1.75, -0.75, 0.05, 0.85], wheel: 0.33, axle: [-1.32, 1.33], nose: 0.16 },
    limo: { L: 5.1, W: 1.86, H: 1.46, belt: 0.99, top: [[-2.55, 0.92], [-2.3, 1.02], [-1.5, 1.04], [0.95, 0.99], [2.2, 0.86], [2.55, 0.7]], cabin: [-1.75, -1.05, 0.35, 1.1], wheel: 0.34, axle: [-1.5, 1.6], nose: 0.12 },
};

const lerpAt = (pts: [number, number][], z: number): number => {
    if (z <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) {
        const [a, ya] = pts[i - 1], [b, yb] = pts[i];
        return ya + ((yb - ya) * (z - a)) / (b - a);
    }
    return pts[pts.length - 1][1];
};

export class CarBuilder {
    private mats = new Map<string, BABYLON.StandardMaterial>();
    constructor(private scene: BABYLON.Scene) {}

    /** 共用材質（同色嘅車用同一隻） */
    private mat(key: string, hex: string, o: { spec?: number; power?: number; glow?: number; alpha?: number } = {}): BABYLON.StandardMaterial {
        const k = `${key}|${hex}`;
        let m = this.mats.get(k);
        if (!m) {
            m = new BABYLON.StandardMaterial(`car_${k}`, this.scene);
            m.diffuseColor = BABYLON.Color3.FromHexString(hex).toLinearSpace().scale(0.5);
            const s = o.spec ?? 0.1;
            m.specularColor = new BABYLON.Color3(s, s, s);
            m.specularPower = o.power ?? 48;
            if (o.glow) m.emissiveColor = BABYLON.Color3.FromHexString(hex).scale(o.glow);
            m.backFaceCulling = false;
            this.mats.set(k, m);
        }
        return m;
    }

    private custom(name: string, pos: number[], idx: number[], smooth: boolean): BABYLON.Mesh {
        const m = new BABYLON.Mesh(name, this.scene);
        const d = new BABYLON.VertexData();
        d.positions = pos; d.indices = idx;
        d.normals = [];
        BABYLON.VertexData.ComputeNormals(pos, idx, d.normals);
        d.applyToMesh(m);
        if (!smooth) m.convertToFlatShadedMesh();
        return m;
    }

    /** 一格格橫切面連成曲面；每個切面點數一樣 */
    private loft(name: string, rings: V3[][], smooth = true, caps = true): BABYLON.Mesh {
        const n = rings[0].length, pos: number[] = [], idx: number[] = [];
        rings.forEach((r) => r.forEach((p) => pos.push(...p)));
        for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < n; j++) {
            const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
            idx.push(a, b, c, b, d, c);
        }
        if (caps) for (const [ring, flip] of [[0, true], [rings.length - 1, false]] as [number, boolean][]) {
            // 兩頭另外開點，邊位先會利落
            const at = pos.length / 3;
            const r = rings[ring], c: V3 = [0, r.reduce((s, p) => s + p[1], 0) / n, r[0][2]];
            pos.push(...c); r.forEach((p) => pos.push(...p));
            for (let j = 0; j < n; j++) { const a = at + 1 + j, b = at + 1 + ((j + 1) % n); flip ? idx.push(at, b, a) : idx.push(at, a, b); }
        }
        return this.custom(name, pos, idx, smooth);
    }

    private box(w: number, h: number, d: number, x: number, y: number, z: number, rot?: V3): BABYLON.Mesh {
        const b = BABYLON.MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, this.scene);
        b.position.set(x, y, z);
        if (rot) b.rotation.set(...rot);
        return b;
    }
    private bar(a: V3, b: V3, r: number, tess = 6): BABYLON.Mesh {
        return BABYLON.MeshBuilder.CreateTube("t", { path: [new BABYLON.Vector3(...a), new BABYLON.Vector3(...b)], radius: r, tessellation: tess, cap: BABYLON.Mesh.CAP_ALL }, this.scene);
    }

    /** 收集同材質嘅件，最後合埋 */
    private group() {
        const bins = new Map<BABYLON.Material, BABYLON.Mesh[]>();
        return {
            add: (m: BABYLON.Material, ...ms: BABYLON.Mesh[]) => { bins.set(m, [...(bins.get(m) ?? []), ...ms]); },
            build: (name: string): BABYLON.Mesh => {
                const root = new BABYLON.Mesh(name, this.scene);
                bins.forEach((ms, mat) => {
                    ms.forEach((m) => m.removeVerticesData(BABYLON.VertexBuffer.UVKind)); // 冇貼圖；自己砌嘅件冇 UV，唔一樣合唔到
                    const one = BABYLON.Mesh.MergeMeshes(ms, true, true)!;
                    one.material = mat;
                    one.parent = root;
                    one.isPickable = false;
                });
                root.scaling.setAll(CAR_SCALE);
                root.isPickable = false;
                return root;
            },
        };
    }

    private wheels(g: ReturnType<CarBuilder["group"]>, r: number, x: number, zs: number[], width: number, rimHex: string): void {
        const tyre = this.mat("tyre", "#17181a", { spec: 0.05, power: 16 }), rim = this.mat("rim", rimHex, { spec: 0.7, power: 40 }), dark = this.mat("dark", "#0c0d0f", { spec: 0.05 });
        for (const z of zs) for (const s of [-1, 1]) {
            const cyl = (d: number, w: number, dx: number, m: BABYLON.Material, tess = 24) => {
                const c = BABYLON.MeshBuilder.CreateCylinder("w", { diameter: d, height: w, tessellation: tess }, this.scene);
                c.rotation.z = Math.PI / 2;
                c.position.set(s * (x + dx), r, z);
                g.add(m, c);
            };
            cyl(r * 2, width, -width / 2, tyre);
            cyl(r * 1.36, 0.012, 0.002, dark);
            const ring = BABYLON.MeshBuilder.CreateTorus("r", { diameter: r * 1.3, thickness: r * 0.12, tessellation: 20 }, this.scene);
            ring.rotation.z = Math.PI / 2; ring.position.set(s * (x + 0.004), r, z);
            const parts = [ring];
            for (let k = 0; k < 5; k++) {
                const a = (k / 5) * Math.PI * 2;
                const b = this.box(0.022, r * 0.62, r * 0.17, s * (x + 0.012), r + Math.cos(a) * r * 0.32, z + Math.sin(a) * r * 0.32);
                b.rotation.x = a;
                parts.push(b);
            }
            g.add(rim, ...parts);
        }
    }

    /** 汽車；taxi = 紅色的士（銀頂、頂燈） */
    car(spec: ParsedCarSpec, taxi = false): BABYLON.Mesh {
        const s = SHAPES[spec.model.id] ?? SHAPES.sedan, look = spec.look, g = this.group();
        const paint = this.mat("paint", spec.color, { spec: 0.55, power: 90 });
        const trim = this.mat("dark", "#0c0d0f", { spec: 0.05 });
        const glass = this.mat("glass", ["#53656f", "#5a4326", "#0b0c0e"][look.glass] ?? "#53656f", { spec: 0.9, power: 160 });
        const chrome = this.mat("rim", "#c4c8cc", { spec: 0.7, power: 40 });
        const hw = s.W / 2, L2 = s.L / 2;

        // 車身：由車尾到車頭嘅橫切面
        const zs: number[] = [];
        for (const [z] of s.top) zs.push(z);
        for (const z of [-L2, -L2 + 0.06, -L2 + 0.18, -L2 + 0.45, -0.5, 0.2, L2 - 0.5, L2 - 0.2, L2 - 0.06, L2]) zs.push(z);
        const width = (z: number) => {
            const e = Math.max(0, Math.abs(z) - (L2 - 0.55)) / 0.55; // 0 → 1 去到兩頭
            return hw * (1 - s.nose * e * e) - (e > 0.88 ? (e - 0.88) * 0.5 : 0);
        };
        const uniq = [...new Set(zs.map((z) => Math.round(z * 1000) / 1000))].sort((a, b) => a - b);
        const ring = (z: number): V3[] => {
            const w = width(z), top = lerpAt(s.top, z), end = Math.max(0, Math.abs(z) - (L2 - 0.12)) / 0.12;
            const y0 = 0.19 + end * 0.08, mid = (top + 0.3) / 2 + 0.06;
            const half: [number, number][] = [
                [0, y0], [w * 0.86, y0], [w * 0.955, y0 + 0.08], [w * 0.99, mid - 0.14], [w, mid], [w * 0.985, top - 0.13],
                [w * 0.95, top - 0.045], [w * 0.88, top - 0.008], [w * 0.55, top + 0.018], [0, top + 0.03],
            ];
            const pts: V3[] = half.map(([x, y]) => [x, y, z]);
            for (let i = half.length - 2; i > 0; i--) pts.push([-half[i][0], half[i][1], z]);
            return pts.reverse(); // 由左經車頂去右：面向出面
        };
        g.add(paint, this.loft("body", uniq.map(ring)));

        // 車廂：玻璃成個罩，再疊返車頂同窗柱
        const [rb, rt, ft, fb] = s.cabin, bw = hw * 0.89, tw = hw * 0.69;
        const cab = (z: number, y: number, w: number): V3[] => [[-w, s.belt - 0.03, z], [-w * (y > s.belt ? tw / bw : 1), y, z], [w * (y > s.belt ? tw / bw : 1), y, z], [w, s.belt - 0.03, z]];
        const yTop = s.H - 0.045;
        g.add(glass, this.loft("glass", [cab(rb, s.belt, bw), cab(rt, yTop, bw), cab(ft, yTop, bw), cab(fb, s.belt, bw)], false));
        const roofMat = taxi ? this.mat("paint", "#b9bdc1", { spec: 0.55, power: 90 }) : paint;
        const roofRing = (z: number, k: number, y: number): V3[] => { const w = tw * k; return [[-w - 0.035, y - 0.05, z], [-w + 0.03, y, z], [-w * 0.5, y + 0.022, z], [w * 0.5, y + 0.022, z], [w - 0.03, y, z], [w + 0.035, y - 0.05, z]]; };
        g.add(roofMat, this.loft("roof", [roofRing(rt - 0.1, 0.97, yTop - 0.02), roofRing(rt + 0.12, 1, yTop + 0.02), roofRing((rt + ft) / 2, 1, yTop + 0.035), roofRing(ft - 0.1, 1, yTop + 0.02), roofRing(ft + 0.08, 0.97, yTop - 0.02)]));
        const mid = (rt + ft) / 2 - 0.05;
        for (const k of [-1, 1]) {
            g.add(roofMat, this.bar([k * bw * 0.99, s.belt - 0.02, fb - 0.02], [k * tw * 1.0, yTop - 0.02, ft], 0.032), this.bar([k * bw * 0.99, s.belt - 0.02, rb + 0.03], [k * tw * 1.0, yTop - 0.02, rt], 0.05));
            g.add(trim, this.bar([k * bw * 1.0, s.belt - 0.02, mid - 0.02], [k * tw * 1.02, yTop - 0.03, mid], 0.035));
            // 門縫、門柄、輪拱
            for (const z of [fb - 0.12, mid, spec.model.seats > 2 && s.L > 4 ? rt - 0.12 : NaN]) if (z === z) g.add(trim, this.box(0.008, s.belt - 0.42, 0.014, k * (hw + 0.001), (s.belt + 0.32) / 2, z));
            g.add(chrome, this.box(0.02, 0.022, 0.13, k * (hw + 0.004), s.belt - 0.17, mid - 0.16));
            for (const z of s.axle) {
                const arch = BABYLON.MeshBuilder.CreateCylinder("arch", { diameter: s.wheel * 2.32, height: 0.05, tessellation: 24 }, this.scene);
                arch.rotation.z = Math.PI / 2; arch.position.set(k * (hw - 0.018), s.wheel + 0.02, z);
                g.add(trim, arch);
            }
            // 倒後鏡
            const race = look.mirror === 1;
            g.add(race ? trim : paint, this.box(race ? 0.12 : 0.17, race ? 0.08 : 0.12, race ? 0.14 : 0.1, k * (bw + 0.13), s.belt + 0.05, fb - 0.12));
        }
        this.wheels(g, s.wheel, hw + 0.012, s.axle, 0.2, ["#b9bdc1", "#b08d3a", "#1d1e20", "#e6e6e2"][look.rim] ?? "#b9bdc1");

        // 車頭：燈、鬼面罩、泵把、車牌（香港：前白後黃）
        const fy = lerpAt(s.top, L2 - 0.05), fw = width(L2 - 0.04), rw = width(-L2 + 0.04), ry = lerpAt(s.top, -L2 + 0.05);
        const lamp = look.lamp === 1 ? this.mat("lampw", "#eef6ff", { spec: 0.9, glow: 0.75 }) : this.mat("lampy", "#fff0c4", { spec: 0.9, glow: 0.4 });
        const tail = this.mat("tail", "#b3101a", { spec: 0.6, glow: 0.35 });
        for (const k of [-1, 1]) {
            g.add(lamp, this.box(0.34, 0.12, 0.1, k * (fw - 0.2), fy - 0.12, L2 - 0.045, [0, k * 0.16, 0]));
            g.add(tail, this.box(0.36, 0.13, 0.08, k * (rw - 0.2), ry - 0.13, -L2 + 0.035, [0, -k * 0.12, 0]));
        }
        g.add(trim, this.box(fw * 0.85, 0.1, 0.06, 0, fy - 0.13, L2 - 0.012), this.box(fw * 1.45, 0.1, 0.08, 0, 0.32, L2 - 0.03));
        g.add(this.mat("platew", "#f1f1ec", { spec: 0.2 }), this.box(0.44, 0.11, 0.02, 0, 0.43, L2 + 0.012));
        g.add(this.mat("platey", "#e2b21d", { spec: 0.2 }), this.box(0.44, 0.11, 0.02, 0, ry - 0.3, -L2 - 0.008));
        if (spec.model.id === "limo") g.add(chrome, this.box(fw * 0.8, 0.14, 0.04, 0, fy - 0.14, L2 + 0.012));

        // 外觀改裝
        const kit = (n: number) => (n === 2 ? trim : paint);
        if (look.front) g.add(kit(look.front), this.box(fw * 1.72, look.front === 2 ? 0.045 : 0.12, 0.2, 0, look.front === 2 ? 0.2 : 0.24, L2 - 0.02));
        if (look.rear) g.add(kit(look.rear), this.box(rw * 1.94, look.rear === 2 ? 0.06 : 0.14, 0.24, 0, 0.23, -L2));
        if (look.side) for (const k of [-1, 1]) g.add(kit(look.side), this.box(0.07, look.side === 2 ? 0.06 : 0.12, s.axle[1] - s.axle[0] - s.wheel * 2.4, k * (hw + 0.012), 0.21, (s.axle[0] + s.axle[1]) / 2));
        const deck = lerpAt(s.top, -L2 + 0.25);
        if (look.wing === 1) g.add(paint, this.box(rw * 1.7, 0.04, 0.24, 0, deck + 0.075, -L2 + 0.12, [0.32, 0, 0]));
        if (look.wing === 2) {
            g.add(trim, this.box(s.W * 0.92, 0.035, 0.3, 0, deck + 0.36, -L2 + 0.12, [0.14, 0, 0]));
            for (const k of [-1, 1]) g.add(trim, this.box(0.03, 0.34, 0.1, k * hw * 0.55, deck + 0.18, -L2 + 0.16), this.box(0.02, 0.15, 0.32, k * s.W * 0.46, deck + 0.36, -L2 + 0.12));
        }
        // 貼住車頂線嘅長條（碳纖維車頭蓋、雙白線）
        const strip = (xa: number, xb: number, z0: number, z1: number, lift: number): BABYLON.Mesh => {
            const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
            const z = [z0, ...s.top.map(([q]) => q).filter((q) => q > z0 && q < z1), z1].sort((a, b) => a - b), pos: number[] = [], idx: number[] = [];
            z.forEach((q, i) => {
                const y = lerpAt(s.top, q) + 0.03 + lift;
                pos.push(x0, y, q, x1, y, q);
                if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
            });
            return this.custom("strip", pos, idx, false);
        };
        if (look.hood) g.add(this.mat("carbon", "#1a1b1e", { spec: 0.5, power: 30 }), strip(-hw * 0.72, hw * 0.72, fb + 0.06, L2 - 0.14, 0.004));
        if (look.sticker === 1) {
            const white = this.mat("sticker", "#f2f2ee", { spec: 0.4 });
            for (const k of [-1, 1]) {
                g.add(white, strip(k * 0.12, k * 0.3, fb + 0.04, L2 - 0.1, 0.012), this.box(0.18, 0.012, ft - rt - 0.05, k * 0.21, yTop + 0.055, (ft + rt) / 2));
                if (rb > -L2 + 0.35) g.add(white, strip(k * 0.12, k * 0.3, -L2 + 0.08, rb - 0.04, 0.012));
            }
        }
        if (look.sticker === 2) {
            const bolt: [number, number][] = [[0.95, 0.62], [0.1, 0.74], [0.18, 0.6], [-0.55, 0.72], [-1.0, 0.5], [-0.3, 0.55], [-0.38, 0.66], [0.3, 0.5], [0.24, 0.62]];
            for (const k of [-1, 1]) {
                const pos: number[] = [], idx: number[] = [];
                bolt.forEach(([z, y]) => pos.push(k * (hw + 0.006), y * (s.belt / 0.95), z));
                for (const t of [[0, 1, 8], [1, 2, 8], [2, 7, 8], [2, 6, 7], [2, 3, 6], [3, 5, 6], [3, 4, 5]]) idx.push(...t);
                const m = this.custom("bolt", pos, idx, false);
                const nor = m.getVerticesData(BABYLON.VertexBuffer.NormalKind)!;
                m.setVerticesData(BABYLON.VertexBuffer.NormalKind, nor.map((_, i) => (i % 3 === 0 ? k : 0))); // 全部向出面
                g.add(this.mat("bolt", "#e8c21c", { spec: 0.4 }), m);
            }
        }
        if (taxi) g.add(this.mat("sign", "#fff4d0", { glow: 0.6 }), this.box(0.5, 0.13, 0.16, 0, yTop + 0.12, ft - 0.35));
        return g.build("car");
    }

    /** 電單車連司機（企喺度行路嘅角色坐唔到落去，用簡單人形） */
    bike(spec: ParsedCarSpec, rider: boolean): BABYLON.Mesh {
        const g = this.group(), scooter = spec.model.id === "scooter";
        const paint = this.mat("paint", spec.color, { spec: 0.55, power: 90 }), trim = this.mat("dark", "#0c0d0f", { spec: 0.05 });
        const metal = this.mat("rim", "#b9bdc1", { spec: 0.7, power: 40 }), tyre = this.mat("tyre", "#17181a", { spec: 0.05, power: 16 });
        const r = scooter ? 0.25 : 0.31, ax = scooter ? 0.64 : 0.7;
        for (const z of [-ax, ax]) {
            const t = BABYLON.MeshBuilder.CreateTorus("t", { diameter: r * 1.72, thickness: r * 0.42, tessellation: 24 }, this.scene);
            t.rotation.z = Math.PI / 2; t.position.set(0, r, z);
            const d = BABYLON.MeshBuilder.CreateCylinder("d", { diameter: r * 1.2, height: 0.05, tessellation: 12 }, this.scene);
            d.rotation.z = Math.PI / 2; d.position.set(0, r, z);
            g.add(tyre, t); g.add(metal, d);
        }
        const blob = (w: number, h: number, d: number, y: number, z: number, m: BABYLON.Material, rx = 0) => {
            const e = BABYLON.MeshBuilder.CreateSphere("e", { diameterX: w, diameterY: h, diameterZ: d, segments: 8 }, this.scene);
            e.position.set(0, y, z); e.rotation.x = rx; g.add(m, e);
        };
        for (const k of [-1, 1]) g.add(metal, this.bar([k * 0.08, r, ax], [k * 0.08, 0.86, ax - 0.24], 0.022), this.bar([k * 0.07, r, -ax], [k * 0.09, 0.46, -0.1], 0.025));
        g.add(trim, this.bar([-0.33, 0.98, ax - 0.34], [0.33, 0.98, ax - 0.34], 0.018), this.box(0.24, 0.07, 0.62, 0, 0.8, -0.32));
        g.add(this.mat("lampy", "#fff0c4", { spec: 0.9, glow: 0.4 }), this.box(0.17, 0.12, 0.06, 0, 0.8, ax - 0.04));
        g.add(this.mat("tail", "#b3101a", { spec: 0.6, glow: 0.35 }), this.box(0.16, 0.06, 0.05, 0, 0.82, -ax - 0.02));
        if (scooter) {
            blob(0.36, 0.5, 0.75, 0.55, -0.38, paint); blob(0.42, 0.72, 0.2, 0.62, 0.36, paint, -0.25);
            g.add(trim, this.box(0.3, 0.05, 0.46, 0, 0.3, 0.05));
        } else {
            blob(0.3, 0.32, 0.58, 0.83, 0.16, paint, 0.12); blob(0.36, 0.46, 0.62, 0.68, 0.44, paint, -0.2); blob(0.2, 0.17, 0.42, 0.88, -0.62, paint, 0.2);
            blob(0.32, 0.34, 0.46, 0.44, 0.06, trim);
            g.add(metal, this.bar([0.13, 0.3, 0.1], [0.17, 0.42, -0.78], 0.045, 10));
        }
        if (rider) {
            const jacket = this.mat("jacket", "#23262c", { spec: 0.15 }), jeans = this.mat("jeans", "#2d3a52", { spec: 0.04 }), helmet = this.mat("helmet", spec.color, { spec: 0.7, power: 90 });
            const lean = scooter ? 0.05 : 0.28;
            g.add(jacket, this.bar([0, 0.86, -0.28], [0, 1.36, -0.28 + lean], 0.17, 10));
            for (const k of [-1, 1]) {
                g.add(jeans, this.bar([k * 0.1, 0.88, -0.24], [k * 0.2, 0.72, 0.16], 0.085, 8), this.bar([k * 0.2, 0.72, 0.16], [k * 0.17, 0.34, 0.0], 0.07, 8));
                g.add(jacket, this.bar([k * 0.2, 1.32, -0.24 + lean], [k * 0.27, 1.06, 0.06 + lean / 2], 0.055, 8), this.bar([k * 0.27, 1.06, 0.06 + lean / 2], [k * 0.27, 0.99, ax - 0.34], 0.045, 8));
            }
            const h = BABYLON.MeshBuilder.CreateSphere("h", { diameterX: 0.27, diameterY: 0.3, diameterZ: 0.31, segments: 10 }, this.scene);
            h.position.set(0, 1.58, -0.24 + lean); g.add(helmet, h);
            g.add(this.mat("glass", "#08090a", { spec: 0.9, power: 160 }), this.box(0.2, 0.09, 0.08, 0, 1.59, -0.11 + lean));
        }
        return g.build("bike");
    }

    /** 雙層巴士（自己嘅顏色，唔跟任何巴士公司） */
    bus(): BABYLON.Mesh {
        const g = this.group(), W = 2.5, L = 9.6, H = 4.2, hw = W / 2, L2 = L / 2;
        const cream = this.mat("paint", "#d8d2bd", { spec: 0.3 }), teal = this.mat("paint", "#1f6a66", { spec: 0.4 }), glass = this.mat("glass", "#53656f", { spec: 0.9, power: 160 }), trim = this.mat("dark", "#0c0d0f", { spec: 0.05 });
        const ring = (z: number, w: number, y0: number, y1: number): V3[] => { const c = 0.12; return [[-w + c, y0, z], [w - c, y0, z], [w, y0 + c, z], [w, y1 - c, z], [w - c, y1, z], [-w + c, y1, z], [-w, y1 - c, z], [-w, y0 + c, z]].reverse() as V3[]; };
        const shell = (y0: number, y1: number, m: BABYLON.Material) => g.add(m, this.loft("bus", [ring(-L2, hw - 0.06, y0, y1), ring(-L2 + 0.1, hw, y0, y1), ring(L2 - 0.16, hw, y0, y1), ring(L2, hw - 0.1, y0, y1)], false));
        shell(0.3, 1.25, teal); shell(1.05, H, cream);
        for (const [y, h] of [[1.75, 0.85], [3.35, 0.8]]) {
            for (const k of [-1, 1]) for (let i = 0; i < 6; i++) g.add(glass, this.box(0.03, h, 1.3, k * hw, y, -L2 + 1.15 + i * 1.46));
            g.add(glass, this.box(W * 0.86, h * 1.05, 0.03, 0, y, L2 + 0.004), this.box(W * 0.76, h * 0.7, 0.03, 0, y, -L2 - 0.004));
        }
        const board = this.mat("board", "#ffb52e", { glow: 0.5 });
        g.add(trim, this.box(1.7, 0.36, 0.05, 0, 2.55, L2 + 0.01)); g.add(board, this.box(0.36, 0.18, 0.02, -0.6, 2.55, L2 + 0.04), this.box(0.8, 0.18, 0.02, 0.2, 2.55, L2 + 0.04));
        for (const k of [-1, 1]) { g.add(this.mat("lampy", "#fff0c4", { spec: 0.9, glow: 0.4 }), this.box(0.3, 0.18, 0.05, k * 0.85, 0.7, L2 + 0.005)); g.add(this.mat("tail", "#b3101a", { spec: 0.6, glow: 0.35 }), this.box(0.16, 0.4, 0.05, k * 1.0, 0.85, -L2 - 0.005)); }
        this.wheels(g, 0.48, hw + 0.01, [-2.6, 3.0], 0.3, "#8d9196");
        return g.build("bus");
    }

    build(spec: ParsedCarSpec, rider = true): BABYLON.Mesh {
        return spec.model.bike ? this.bike(spec, rider) : this.car(spec);
    }

    /**
     * 影一張車嘅相（車行、停車場、車房用）；同一款只影一次。
     * 一定要逐張影：Babylon 影相嗰陣會暫時改咗畫面大細，幾張同時影就會還原錯，主畫面會縮到得返 320×180。
     */
    private thumbs = new Map<string, Promise<string>>();
    private thumbQueue: Promise<unknown> = Promise.resolve();
    thumb(key: string, spec: ParsedCarSpec, near: BABYLON.Vector3): Promise<string> {
        const hit = this.thumbs.get(key);
        if (hit) return hit;
        const job = this.thumbQueue.then(async () => {
            // 擺喺地底好深，鏡頭淨係睇到架車
            const root = this.build(spec, false);
            root.position.set(near.x, near.y - 400, near.z);
            root.rotation.y = 1.2;
            const cam = new BABYLON.FreeCamera("carThumb", new BABYLON.Vector3(near.x + 5, near.y - 400 + 5, near.z + 12), this.scene);
            cam.setTarget(new BABYLON.Vector3(near.x, near.y - 400 + 0.85, near.z));
            cam.fov = spec.model.bike ? 0.2 : 0.34;
            cam.minZ = 1; cam.maxZ = 40;
            try {
                return await BABYLON.Tools.CreateScreenshotUsingRenderTargetAsync(this.scene.getEngine(), cam, { width: 320, height: 180 }, "image/png", 4, false);
            } finally { cam.dispose(); root.dispose(); }
        });
        this.thumbQueue = job.catch(() => undefined);
        this.thumbs.set(key, job);
        job.catch(() => this.thumbs.delete(key));
        return job;
    }
}
