/**
 * 格鬥動作（原裝 CGList.htm 嘅招式組合）
 *
 * 角色模型淨係得企同行嘅動畫，所以出拳、踢腳、揮刀都係即時計：每幀動畫郁完之後，
 * 將手腳嘅骨骼擰去指定方向。每個動作 = 起手 + 打中兩個姿勢，中間補間。
 *
 * 方向用 [外, 上, 前]：「外」= 嗰隻手腳自己嗰邊；前 = 面向嘅方向。
 */
import * as BABYLON from "@babylonjs/core";
import { MOVE_RULES, Pose } from "@gangs-online/shared";

type Dir = readonly [number, number, number];
/** RA／LA 上臂、RF／LF 前臂、RT／LT 大髀、RS／LS 小腿 */
type Limb = "RA" | "RF" | "LA" | "LF" | "RT" | "RS" | "LT" | "LS";
type Key = Partial<Record<Limb, Dir>> & {
    twist?: number;  // 上身擰（度；正 = 右肩向前）
    lean?: number;   // 向前彎（度）
    drop?: number;   // 踎低（米）
    lift?: number;   // 跳起（米）
    turn?: number;   // 成個人轉（度）
};
interface PoseDef { wind: Key; hit: Key; spin?: boolean; rel?: boolean }

const LIMBS: Record<Limb, [string, string]> = {
    RA: ["RightArm", "RightForeArm"], RF: ["RightForeArm", "RightHand"], LA: ["LeftArm", "LeftForeArm"], LF: ["LeftForeArm", "LeftHand"],
    RT: ["RightUpLeg", "RightLeg"], RS: ["RightLeg", "RightFoot"], LT: ["LeftUpLeg", "LeftLeg"], LS: ["LeftLeg", "LeftFoot"],
};
const ORDER = Object.keys(LIMBS) as Limb[]; // 由身體向外：上臂先過前臂

const flipLimb = (l: Limb): Limb => ((l[0] === "R" ? "L" : "R") + l[1]) as Limb;
const flip = (k: Key): Key => {
    const out: Key = { ...k, twist: -(k.twist ?? 0), turn: -(k.turn ?? 0) };
    for (const l of ORDER) { const v = k[flipLimb(l)]; if (v) out[l] = v; else delete out[l]; }
    return out;
};
const mirror = (p: PoseDef): PoseDef => ({ ...p, wind: flip(p.wind), hit: flip(p.hit) });

/** 拳架 */
const GUARD: Key = { RA: [0.35, -0.8, 0.45], RF: [-0.35, 0.75, 0.6], LA: [0.35, -0.75, 0.55], LF: [-0.35, 0.7, 0.7] };
const LG: Key = { LA: GUARD.LA, LF: GUARD.LF };

const JAB_R: PoseDef = {
    wind: { ...GUARD, twist: -22 },
    hit: { ...LG, RA: [0, 0.02, 1], RF: [-0.08, 0.02, 1], twist: 30, lean: 8 },
};
const HOOK_R: PoseDef = {
    wind: { ...LG, RA: [1, -0.1, -0.25], RF: [0.3, 0, 1], twist: -38 },
    hit: { ...LG, RA: [0.45, 0.05, 0.9], RF: [-1, 0.05, 0.35], twist: 42, lean: 5 },
};
const UPPER_R: PoseDef = {
    wind: { ...LG, RA: [0.3, -1, -0.25], RF: [0.1, -0.3, 1], twist: -28, drop: 0.12, lean: 15 },
    hit: { ...LG, RA: [0.05, 0.35, 1], RF: [-0.1, 1, 0.25], twist: 32, lean: -8 },
};
const JUMP_R: PoseDef = {
    wind: { ...GUARD, lift: 0.2, RT: [0.2, 0.3, 0.8], RS: [0, -0.6, -0.8], LT: [0.1, -0.6, 0.5], LS: [0, -0.6, -0.8] },
    hit: { ...GUARD, lift: 0.55, RT: [0.1, 0.4, 1], RS: [0, 0.5, 1], LT: [0.1, -0.3, 0.6], LS: [0, -0.6, -0.9], lean: -20, twist: 15 },
};

const POSES: Record<Pose, PoseDef> = {
    jabR: JAB_R, jabL: mirror(JAB_R), hookR: HOOK_R, hookL: mirror(HOOK_R), upperR: UPPER_R, upperL: mirror(UPPER_R),
    elbowR: {
        wind: { ...LG, RA: [1, 0.1, -0.3], RF: [-0.6, 0, 1], twist: -40 },
        hit: { ...LG, RA: [0.35, 0.15, 1], RF: [-1, 0, -0.15], twist: 58, lean: 8 },
    },
    knee: {
        wind: { RA: [0.1, 0.1, 1], RF: [-0.1, 0.1, 1], LA: [0.1, 0.1, 1], LF: [-0.1, 0.1, 1], RT: [0.1, -1, -0.3], RS: [0, -0.7, -0.7] },
        hit: { RA: [0.2, -0.6, 0.6], RF: [0, -0.3, 1], LA: [0.2, -0.6, 0.6], LF: [0, -0.3, 1], RT: [0, 0.35, 1], RS: [0, -1, -0.15], lean: -8 },
    },
    kickR: { // 踢頭
        wind: { ...GUARD, RT: [0.5, -0.4, 0.6], RS: [0.3, -0.8, -0.5], twist: -20 },
        hit: { ...LG, RA: [0.6, -0.7, -0.3], RF: [0.2, -0.5, 0.5], RT: [0.2, 0.55, 1], RS: [0, 0.7, 1], lean: -26, turn: 25 },
    },
    kickUp: { // 向上直踢
        wind: { ...GUARD, RT: [0.05, -0.7, -0.5], RS: [0, -0.7, -0.7], lean: 6 },
        hit: { ...GUARD, RT: [0, 1, 0.6], RS: [0, 1, 0.3], lean: -28 },
    },
    backkick: { // 轉身後踢
        spin: true,
        wind: { ...GUARD, turn: 120, RT: [0, -0.3, 0.6], RS: [0, -1, 0] },
        hit: { ...GUARD, turn: 180, RT: [0, 0.2, 1], RS: [0, 0.25, 1], lean: -42 },
    },
    stomp: { // 直踩
        wind: { ...GUARD, RT: [0, 0.6, 0.9], RS: [0, -0.9, 0.1], lean: 5 },
        hit: { ...GUARD, RT: [0, 0.1, 1], RS: [0, -0.12, 1], lean: -16 },
    },
    axe: { // 舉高腳劈落嚟
        wind: { ...GUARD, RT: [0, 1, 0.35], RS: [0, 1, 0.3], lean: -20 },
        hit: { ...GUARD, RT: [0, -0.1, 1], RS: [0, -0.4, 1], lean: 14 },
    },
    sidekick: { // 側身踢
        wind: { ...GUARD, turn: 70, RT: [0.2, 0.3, 0.8], RS: [0, -0.8, -0.4] },
        hit: { ...GUARD, turn: 80, RT: [0, 0.35, 1], RS: [0, 0.35, 1], lean: -36 },
    },
    lowkick: {
        wind: { ...GUARD, RT: [0.5, -0.8, -0.3], RS: [0.4, -0.6, -0.7], twist: -20 },
        hit: { ...GUARD, RT: [0.1, -0.7, 0.9], RS: [-0.2, -0.55, 1], twist: 28, lean: -8 },
    },
    jumpR: JUMP_R, jumpL: mirror(JUMP_R),
    sweep: { // 踎低掃堂腿
        spin: true, rel: true,
        wind: { ...GUARD, turn: 90, drop: 0.45, LT: [0.4, 0, 1], LS: [0, -0.9, -0.5], RT: [1, -0.35, 0.2], RS: [1, -0.25, 0.1], lean: 20 },
        hit: { ...GUARD, turn: 290, drop: 0.5, LT: [0.4, 0, 1], LS: [0, -0.9, -0.5], RT: [1, -0.3, 0.3], RS: [1, -0.2, 0.2], lean: 24 },
    },
    whirl: { // 旋風腿
        spin: true, rel: true,
        wind: { turn: 100, lift: 0.25, RT: [1, 0.05, 0.2], RS: [1, 0.1, 0.1], RA: [1, 0.1, 0], RF: [1, 0.1, 0], LA: [1, 0.1, 0], LF: [1, 0.1, 0] },
        hit: { turn: 270, lift: 0.35, RT: [1, 0.15, 0.2], RS: [1, 0.2, 0.1], RA: [1, 0.1, 0], RF: [1, 0.1, 0], LA: [1, 0.1, 0], LF: [1, 0.1, 0] },
    },
    chop: { // 由上揮落
        wind: { RA: [0.3, 1, 0], RF: [0, 0.6, -0.8], twist: -20, lean: -8 },
        hit: { RA: [-0.05, 0, 1], RF: [-0.1, -0.5, 1], twist: 25, lean: 18 },
    },
    chop2: { // 雙手由上揮落
        wind: { RA: [0.05, 1, 0.15], RF: [-0.3, 0.5, -0.8], LA: [0.05, 1, 0.15], LF: [-0.3, 0.5, -0.8], lean: -10 },
        hit: { RA: [-0.15, -0.1, 1], RF: [-0.2, -0.5, 1], LA: [-0.15, -0.1, 1], LF: [-0.2, -0.5, 1], lean: 28, drop: 0.1 },
    },
    swingRL: {
        wind: { RA: [1, 0.1, -0.4], RF: [1, 0.2, 0.1], twist: -45 },
        hit: { RA: [-0.4, 0, 1], RF: [-1, 0, 0.7], twist: 45, lean: 6 },
    },
    swingLR: {
        wind: { RA: [-0.6, 0.1, 0.8], RF: [-1, 0.1, 0], twist: 45 },
        hit: { RA: [0.7, 0.1, 0.8], RF: [0.8, 0.1, 0.6], twist: -35, lean: 6 },
    },
    rising: { // 由下揮上
        wind: { RA: [0.4, -1, -0.4], RF: [0.3, -1, -0.2], twist: -30, drop: 0.1, lean: 16 },
        hit: { RA: [0, 0.7, 1], RF: [-0.1, 1, 0.6], twist: 25, lean: -6 },
    },
    thrust: {
        wind: { RA: [0.4, -0.7, -0.7], RF: [0, -0.1, 1], twist: -35 },
        hit: { RA: [0, 0, 1], RF: [0, 0, 1], twist: 38, lean: 15 },
    },
    spin: { // 揸住武器轉圈
        spin: true, rel: true,
        wind: { turn: 100, RA: [1, 0.05, 0.3], RF: [1, 0.05, 0.3], LA: [0.9, -0.2, 0.3], LF: [0.8, 0.1, 0.4], drop: 0.03 },
        hit: { turn: 270, RA: [1, 0.05, 0.3], RF: [1, 0.05, 0.3], LA: [0.9, -0.2, 0.3], LF: [0.8, 0.1, 0.4], drop: 0.03 },
    },
    shoot: {
        wind: { RA: [-0.1, 0, 1], RF: [-0.12, 0, 1], LA: [-0.35, -0.1, 1], LF: [-0.35, 0.05, 1] },
        hit: { RA: [-0.08, 0.18, 1], RF: [-0.1, 0.32, 1], LA: [-0.33, 0.08, 1], LF: [-0.33, 0.24, 1], lean: -5 },
    },
    burst: { // 腰間掃射
        wind: { RA: [0.4, -0.9, 0], RF: [0, 0, 1], LA: [0, -0.5, 0.8], LF: [-0.5, 0.05, 1], twist: -24 },
        hit: { RA: [0.4, -0.9, -0.08], RF: [0, 0.06, 1], LA: [0, -0.5, 0.8], LF: [-0.5, 0.08, 1], twist: 24, lean: -4 },
    },
    spray: {
        wind: { RA: [0, -0.2, 1], RF: [-0.1, 0.1, 1], twist: 0 },
        hit: { RA: [0, 0, 1], RF: [-0.1, 0.1, 1], twist: 12 },
    },
    pray: { // 雙手合十請神
        wind: { RA: [0.25, -0.7, 0.5], RF: [-0.75, 0.6, 0.6], LA: [0.25, -0.7, 0.5], LF: [-0.75, 0.6, 0.6], lean: 16 },
        hit: { RA: [0.15, 0.5, 0.7], RF: [-0.45, 1, 0.2], LA: [0.15, 0.5, 0.7], LF: [-0.45, 1, 0.2], lean: -6 },
    },
};
/** 雙手武器：呢啲動作兩隻手一齊揮 */
const TWO_HANDED = new Set<Pose>(["swingRL", "swingLR", "rising", "thrust", "chop", "chop2", "spin"]);

interface Frame { t: number; key: Key; rel: boolean }
interface Rig { root: BABYLON.AbstractMesh; bones: Map<string, BABYLON.TransformNode>; side: number }
interface Action { rig: Rig; start: number; end: number; frames: Frame[]; face: (() => BABYLON.Vector3 | null) | null; still: () => boolean }

export interface Actor { mesh: BABYLON.AbstractMesh; currentAnim?: string }

const RAD = Math.PI / 180;
const smooth = (k: number) => k * k * (3 - 2 * k);
const REST_MS = 260; // 打完收招
const MODEL_TALL = 1.65; // 遊戲入面嘅人大約 2.9 米高；上面踎低、跳起用真人尺寸寫

export class CombatAnimator {
    private rigs = new WeakMap<BABYLON.AbstractMesh, Rig | null>();
    private actions = new Map<string, Action>();
    /** 而家幾點（毫秒）；測試可以換走 */
    clock: () => number = () => performance.now();

    constructor(private scene: BABYLON.Scene, private locate: (id: string) => Actor | undefined) {
        scene.onAfterAnimationsObservable.add(() => this.update());
    }

    /** 做緊動作（特技嗰陣唔好俾普通攻擊冚咗） */
    busy(id: string): boolean {
        const a = this.actions.get(id);
        return !!a && a.end - REST_MS > this.clock();
    }

    /**
     * 做一連串動作；第 i 下喺 windup + i × gap 打中（同伺服器計傷害嘅時間一樣）
     */
    play(id: string, poses: readonly Pose[], o: { targetId?: string; windup?: number; gap?: number; twoHanded?: boolean } = {}): void {
        const actor = this.locate(id);
        const rig = actor && this.rigOf(actor.mesh);
        if (!actor || !rig || !poses.length) return;
        const windup = o.windup ?? MOVE_RULES.WINDUP_MS, gap = o.gap ?? MOVE_RULES.STRIKE_GAP_MS;
        const frames: Frame[] = [{ t: 0, key: {}, rel: false }];
        let base = 0; // 之前轉咗幾多圈
        poses.forEach((name, i) => {
            const p = POSES[name];
            const at = windup + i * gap;
            const both = o.twoHanded && TWO_HANDED.has(name);
            const make = (k: Key): Key => {
                const out: Key = { ...k, turn: base + (k.turn ?? 0) };
                if (both && k.RA && k.RF) { out.LA = [-k.RA[0], k.RA[1], k.RA[2]]; out.LF = [-k.RF[0], k.RF[1], k.RF[2]]; }
                return out;
            };
            frames.push({ t: at - Math.min(110, windup * 0.5), key: make(p.wind), rel: !!p.rel });
            frames.push({ t: at - 5, key: make(p.hit), rel: !!p.rel });
            if (p.spin) base += 360;
            else frames.push({ t: at + Math.min(70, gap * 0.25), key: make(p.hit), rel: !!p.rel });
        });
        const last = windup + (poses.length - 1) * gap;
        frames.push({ t: last + REST_MS, key: { turn: base }, rel: false });
        const target = o.targetId;
        this.actions.set(id, {
            rig, frames, start: this.clock(), end: this.clock() + last + REST_MS,
            face: target ? () => this.locate(target)?.mesh.position ?? null : null,
            still: () => actor.currentAnim !== "run",
        });
    }

    private rigOf(root: BABYLON.AbstractMesh): Rig | null {
        const known = this.rigs.get(root);
        if (known !== undefined) return known;
        const bones = new Map<string, BABYLON.TransformNode>();
        for (const n of root.getDescendants(false)) {
            const m = /^mixamorig:([A-Za-z0-9]+)/.exec(n.name);
            if (m && n instanceof BABYLON.TransformNode && !bones.has(m[1])) bones.set(m[1], n);
        }
        const need = ["Hips", "Spine", ...Object.values(LIMBS).flat()];
        let rig: Rig | null = null;
        if (need.every((b) => bones.has(b))) {
            // 模型入咗左手座標之後左右會調轉：睇下「右手」實際喺邊邊
            root.computeWorldMatrix(true);
            const inv = root.getWorldMatrix().clone().invert();
            const x = (b: string) => { const n = bones.get(b)!; n.computeWorldMatrix(true); return BABYLON.Vector3.TransformCoordinates(n.getAbsolutePosition(), inv).x; };
            rig = { root, bones, side: x("RightUpLeg") >= x("LeftUpLeg") ? 1 : -1 };
        }
        this.rigs.set(root, rig);
        return rig;
    }

    private update(): void {
        if (!this.actions.size) return;
        const now = this.clock();
        for (const [id, a] of this.actions) {
            if (now >= a.end || a.rig.root.isDisposed()) { this.actions.delete(id); continue; }
            if (!a.rig.root.isEnabled()) continue;
            this.apply(a, now - a.start);
        }
    }

    private apply(a: Action, t: number): void {
        const { rig, frames } = a;
        const { root, bones, side } = rig;
        if (a.face && a.still()) { // 企定先轉身望住對手；行緊就由行路嗰邊話事
            const p = a.face();
            if (p) root.rotation.y = Math.atan2(p.x - root.position.x, p.z - root.position.z);
        }
        let i = 0;
        while (i < frames.length - 2 && frames[i + 1].t <= t) i++;
        const A = frames[i], B = frames[i + 1];
        const k = smooth(Math.min(1, Math.max(0, (t - A.t) / Math.max(1, B.t - A.t))));
        const mix = (f: "twist" | "lean" | "drop" | "lift" | "turn") => (A.key[f] ?? 0) * (1 - k) + (B.key[f] ?? 0) * k;

        const yaw = root.rotation.y;
        const up = BABYLON.Axis.Y;
        const fwd = new BABYLON.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new BABYLON.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)); // 畫面座標嘅「右」
        const turn = mix("turn") * -side * RAD; // 正 = 右邊嗰隻手腳向前

        const hips = bones.get("Hips")!, spine = bones.get("Spine")!;
        hips.parent?.computeWorldMatrix(true);
        // 踎低、跳起：郁盆骨（每幀動畫都會重設位置，唔會越加越多）
        const dy = (mix("lift") - mix("drop")) * MODEL_TALL;
        if (dy && hips.parent) {
            const inv = hips.parent.getWorldMatrix().clone().invert();
            hips.position.addInPlace(BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, dy, 0), inv));
        }
        if (turn) this.rotate(hips, BABYLON.Quaternion.RotationAxis(up, turn));
        const lean = mix("lean") * RAD, twist = mix("twist") * -side * RAD;
        if (lean) this.rotate(spine, BABYLON.Quaternion.RotationAxis(right, lean));
        if (twist) this.rotate(spine, BABYLON.Quaternion.RotationAxis(up, twist));

        const spun = BABYLON.Quaternion.RotationAxis(up, turn);
        const toWorld = (limb: Limb, d: Dir, rel: boolean): BABYLON.Vector3 => {
            const out = limb[0] === "R" ? side : -side;
            const v = right.scale(d[0] * out).add(up.scale(d[1])).add(fwd.scale(d[2])).normalize();
            return rel ? v.applyRotationQuaternion(spun) : v;
        };
        for (const limb of ORDER) {
            const da = A.key[limb], db = B.key[limb];
            if (!da && !db) continue;
            let dir: BABYLON.Vector3, w = 1;
            if (da && db) dir = BABYLON.Vector3.Lerp(toWorld(limb, da, A.rel), toWorld(limb, db, B.rel), k).normalize();
            else if (db) { dir = toWorld(limb, db, B.rel); w = k; } else { dir = toWorld(limb, da!, A.rel); w = 1 - k; }
            this.aim(bones.get(LIMBS[limb][0])!, bones.get(LIMBS[limb][1])!, dir, w);
        }
    }

    /** 將骨骼擰到指住 dir（w = 0–1 擰幾多） */
    private aim(node: BABYLON.TransformNode, child: BABYLON.TransformNode, dir: BABYLON.Vector3, w: number): void {
        node.computeWorldMatrix(true);
        child.computeWorldMatrix(true);
        const cur = child.getAbsolutePosition().subtract(node.getAbsolutePosition()).normalize();
        const q = new BABYLON.Quaternion();
        BABYLON.Quaternion.FromUnitVectorsToRef(cur, dir, q);
        this.rotate(node, w < 1 ? BABYLON.Quaternion.Slerp(BABYLON.Quaternion.Identity(), q, w) : q);
    }

    /** 喺世界座標轉一轉個骨骼：local' = P⁻¹ · q · P · local */
    private rotate(node: BABYLON.TransformNode, q: BABYLON.Quaternion): void {
        const parent = node.parent as BABYLON.TransformNode | null;
        const local = node.rotationQuaternion ?? BABYLON.Quaternion.FromEulerVector(node.rotation);
        parent?.computeWorldMatrix(true);
        const P = parent ? parent.absoluteRotationQuaternion.clone() : BABYLON.Quaternion.Identity();
        node.rotationQuaternion = BABYLON.Quaternion.Inverse(P).multiply(q).multiply(P).multiply(local).normalize();
        node.computeWorldMatrix(true);
    }
}
