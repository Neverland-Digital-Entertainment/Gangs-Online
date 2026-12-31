/**
 * 任務指引：追蹤框顯示方向箭嘴同距離，目的地上面有個金色記號，等候嘅任務倒數。
 *
 * 目的地由伺服器跟 bpQuestTaskStart 一齊送（x／z，或者會行路嘅 NPC 就送 entityId）；冇送就唔顯示。
 */
import * as BABYLON from "@babylonjs/core";
import { IBPQuestTaskStart } from "@gangs-online/shared";

const NEAR = 4;             // 幾近當「就喺度」
const MARK_HEIGHT = 5.4;    // 記號離地（名牌上面）

export class QuestGuideSystem {
    private target: IBPQuestTaskStart | null = null;
    private marker: BABYLON.TransformNode | null = null;
    private lastText = 0;

    constructor(
        private scene: BABYLON.Scene,
        private playerPos: () => BABYLON.Vector3 | null,
        private entityPos: (id: string) => BABYLON.Vector3 | null,
    ) {}

    /** 換目標（null = 收埋） */
    setTarget(t: IBPQuestTaskStart | null): void {
        this.target = t;
        this.lastText = 0;
        if (!t) this.marker?.setEnabled(false);
    }

    private position(): { x: number; z: number } | null {
        const t = this.target;
        if (!t) return null;
        if (t.entityId) {
            const e = this.entityPos(t.entityId);
            if (e) return e;
        }
        return t.x !== undefined && t.z !== undefined ? { x: t.x, z: t.z } : null;
    }

    private buildMarker(): BABYLON.TransformNode {
        const root = new BABYLON.TransformNode("questMarker", this.scene);
        const mat = new BABYLON.StandardMaterial("questMarkerMat", this.scene);
        mat.disableLighting = true;
        mat.emissiveColor = BABYLON.Color3.FromHexString("#FFC93C").toLinearSpace();
        const cone = BABYLON.MeshBuilder.CreateCylinder("questMarkerCone", { height: 1.3, diameterTop: 1.1, diameterBottom: 0, tessellation: 4 }, this.scene);
        cone.rotation.y = Math.PI / 4;
        const ring = BABYLON.MeshBuilder.CreateTorus("questMarkerRing", { diameter: 3, thickness: 0.14, tessellation: 40 }, this.scene);
        ring.scaling.y = 0.25;
        for (const m of [cone, ring]) { m.material = mat; m.parent = root; m.isPickable = false; }
        return root;
    }

    /** 每幀 */
    update(): void {
        const me = this.playerPos();
        if (!this.target || !me) return;
        const now = performance.now();
        const at = this.position();
        if (at) {
            this.marker ??= this.buildMarker();
            const near = Math.hypot(at.x - me.x, at.z - me.z) < 90;
            this.marker.setEnabled(near);
            if (near) {
                this.marker.position.set(at.x, 0, at.z);
                const [cone, ring] = this.marker.getChildMeshes(true);
                cone.position.y = MARK_HEIGHT + Math.sin(now / 260) * 0.3;
                cone.rotation.y = now / 700;
                ring.position.y = 0.3; // 行人路面高 0.2
                const s = 1 + Math.sin(now / 400) * 0.08;
                ring.scaling.x = ring.scaling.z = s;
            }
        } else this.marker?.setEnabled(false);

        if (now - this.lastText < 150) return;
        this.lastText = now;
        const el = document.getElementById("bp-quest-guide");
        if (!el) return;
        if (this.target.until) {
            const s = Math.max(0, Math.ceil((this.target.until - Date.now()) / 1000));
            el.innerHTML = `⏳ 仲要等 <b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</b>`;
            el.style.display = "block";
            return;
        }
        if (!at) { el.style.display = "none"; return; }
        el.style.display = "block";
        const dx = at.x - me.x, dz = at.z - me.z, dist = Math.hypot(dx, dz);
        if (dist < NEAR) { el.textContent = "📍 就喺度"; return; }
        // 世界方向 → 畫面方向（鏡頭角度固定，斜望落地面所以上下壓扁）
        const cam = this.scene.activeCamera!;
        const right = cam.getDirection(BABYLON.Axis.X), up = cam.getDirection(BABYLON.Axis.Y);
        const sx = dx * right.x + dz * right.z, sy = dx * up.x + dz * up.z;
        const deg = Math.round((Math.atan2(-sy, sx) * 180) / Math.PI);
        el.innerHTML = `<span style="display:inline-block;transform:rotate(${deg}deg);font-size:20px;line-height:20px;vertical-align:middle;">➤</span>
            <b style="margin-left:6px;vertical-align:middle;">${Math.round(dist)} 米</b>`;
    }
}
