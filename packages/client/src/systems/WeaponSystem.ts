import * as BABYLON from "@babylonjs/core";
import { ITEM_STYLE as S, canUseMove, originalItem } from "@gangs-online/shared";

/** 手上武器嘅外形（按原裝武器系分；拳套、手套唔使畫） */
type Look = "blade" | "greatblade" | "bat" | "hammer" | "staff" | "machine" | "pistol" | "smg" | "shotgun" | "bow";

/** 遊戲入面嘅人大約 2.9 米高，武器跟住放大（下面尺寸係真實米數） */
const TALL = 1.65;
/** 武器同前臂嘅角度：拎刀棒微微向前；鎗順住手臂 */
const TILT = 38 * (Math.PI / 180);
/** 右手骨骼座標入面：手指方向、垂低手嗰陣嘅前面（由 HVGirl 企定動畫量返嚟） */
const ALONG = new BABYLON.Vector3(-0.25, 0.97, 0.01).normalize();
const FRONT = new BABYLON.Vector3(0.94, 0.243, -0.24).normalize();

function lookOf(baseId: string | undefined): Look | null {
    const d = originalItem(baseId);
    if (!d) return null;
    if (d.style === S.GUN || d.style === S.OTHER_WEAPON) {
        if (canUseMove(357, baseId)) return "bow";
        if (canUseMove(347, baseId)) return "smg";
        if (canUseMove(348, baseId)) return "shotgun";
        if (d.style === S.GUN) return canUseMove(346, baseId) ? "pistol" : "smg";
    }
    if (canUseMove(319, baseId)) return "staff";
    const two = canUseMove(327, baseId);
    if (d.style === S.SLASH_WEAPON) return two ? "greatblade" : "blade";
    if (d.style === S.SWING_WEAPON) return two ? "hammer" : "bat";
    if (d.style === S.MACHINE_WEAPON) return "machine";
    return null;
}

/**
 * 武器系統：玩家裝備咗武器就喺右手畫返一把（換武器即刻換）
 */
export class WeaponSystem {
    private mats: Record<string, BABYLON.StandardMaterial> = {};
    private held = new Map<BABYLON.AbstractMesh, { look: Look | null; mesh: BABYLON.Mesh | null }>();

    /** 角色而家揸咩武器；外形冇變就唔會重整 */
    show(root: BABYLON.AbstractMesh, baseId: string | undefined, scene: BABYLON.Scene): void {
        const look = lookOf(baseId);
        const cur = this.held.get(root);
        if (cur && cur.look === look) return;
        cur?.mesh?.dispose();
        if (!cur) root.onDisposeObservable.addOnce(() => this.held.delete(root));
        const hand = look && root.getDescendants(false).find((n) => n.name.startsWith("mixamorig:RightHand") && !/RightHand[A-Z]/.test(n.name)) as BABYLON.TransformNode | undefined;
        this.held.set(root, { look, mesh: look && hand ? this.hold(hand, look, scene) : null });
    }

    private hold(hand: BABYLON.TransformNode, look: Look, scene: BABYLON.Scene): BABYLON.Mesh {
        const w = this.build(look, scene);
        w.name = `weapon_${look}`;
        w.isPickable = false;
        hand.computeWorldMatrix(true);
        const gun = look === "pistol" || look === "smg" || look === "shotgun" || look === "bow";
        const tilt = gun ? 0 : TILT;
        const up = ALONG.scale(Math.cos(tilt)).add(FRONT.scale(Math.sin(tilt)));
        const face = FRONT.scale(Math.cos(tilt)).subtract(ALONG.scale(Math.sin(tilt)));
        w.parent = hand;
        w.scaling.setAll(TALL / hand.absoluteScaling.x);
        w.rotationQuaternion = BABYLON.Quaternion.RotationQuaternionFromAxis(BABYLON.Vector3.Cross(up, face), up, face);
        w.position = ALONG.scale((0.07 * TALL) / hand.absoluteScaling.x);
        return w;
    }

    private mat(name: string, color: string, spec: number, scene: BABYLON.Scene): BABYLON.StandardMaterial {
        if (!this.mats[name]) {
            const m = new BABYLON.StandardMaterial(`weapon_${name}`, scene);
            m.diffuseColor = BABYLON.Color3.FromHexString(color);
            m.specularColor = new BABYLON.Color3(spec, spec, spec);
            m.specularPower = 48;
            this.mats[name] = m;
        }
        return this.mats[name];
    }

    /** 握手位喺原點，向 +Y 伸出；+Z = 刀口／鎗底嗰邊 */
    private build(look: Look, scene: BABYLON.Scene): BABYLON.Mesh {
        const steel = this.mat("steel", "#6f767d", 0.35, scene), wood = this.mat("wood", "#4a2e18", 0.05, scene);
        const grip = this.mat("grip", "#1e1a18", 0.1, scene), dark = this.mat("dark", "#2b2d30", 0.35, scene);
        const box = (x: number, y: number, z: number, cy: number, m: BABYLON.Material, cz = 0) => {
            const b = BABYLON.MeshBuilder.CreateBox("w", { width: x, height: y, depth: z }, scene);
            b.position.set(0, cy, cz); b.material = m; return b;
        };
        const rod = (h: number, d0: number, d1: number, cy: number, m: BABYLON.Material, cz = 0) => {
            const c = BABYLON.MeshBuilder.CreateCylinder("w", { height: h, diameterBottom: d0, diameterTop: d1, tessellation: 10 }, scene);
            c.position.set(0, cy, cz); c.material = m; return c;
        };
        const parts: Record<Look, () => BABYLON.Mesh[]> = {
            blade: () => [box(0.03, 0.14, 0.035, 0, grip), box(0.035, 0.015, 0.09, 0.08, dark), box(0.008, 0.46, 0.05, 0.315, steel)],
            greatblade: () => [rod(0.28, 0.034, 0.034, -0.05, grip), box(0.05, 0.015, 0.09, 0.1, dark), box(0.009, 0.8, 0.045, 0.505, steel)],
            bat: () => [rod(0.72, 0.028, 0.06, 0.26, wood), rod(0.02, 0.045, 0.045, -0.1, wood)],
            hammer: () => [rod(1.05, 0.034, 0.034, 0.3, wood), box(0.11, 0.12, 0.24, 0.82, dark)],
            staff: () => [rod(1.7, 0.032, 0.032, 0.2, wood)],
            machine: () => [box(0.1, 0.22, 0.2, 0.05, this.mat("tool", "#b8481f", 0.2, scene)), box(0.02, 0.48, 0.08, 0.38, steel)],
            pistol: () => [box(0.03, 0.19, 0.04, 0.07, dark, -0.03), box(0.028, 0.045, 0.11, -0.005, grip, 0.03)],
            smg: () => [box(0.045, 0.42, 0.07, 0.12, dark, -0.03), rod(0.16, 0.02, 0.02, 0.4, dark, -0.03), box(0.03, 0.04, 0.17, 0.14, grip, 0.07), box(0.03, 0.045, 0.11, 0, grip, 0.05)],
            shotgun: () => [rod(0.6, 0.032, 0.032, 0.38, dark, -0.04), box(0.04, 0.2, 0.06, 0.02, dark, -0.03), box(0.035, 0.28, 0.07, -0.2, wood, 0), rod(0.18, 0.045, 0.045, 0.36, wood, 0)],
            bow: () => [box(0.045, 0.6, 0.05, 0.14, wood, -0.02), box(0.5, 0.03, 0.03, 0.4, dark, -0.02), box(0.03, 0.045, 0.1, 0, grip, 0.05)],
        };
        const merged = BABYLON.Mesh.MergeMeshes(parts[look](), true, true, undefined, false, true)!;
        return merged;
    }
}
