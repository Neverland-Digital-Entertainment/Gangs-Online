/** 神打：神靈上緊身嘅玩家，腳下有光圈，身邊有光升起（顏色跟神靈） */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import { spiritDef } from "@gangs-online/shared";

interface Aura { id: string; mesh: BABYLON.AbstractMesh; parts: BABYLON.Mesh[] }

export class SpiritAuraSystem {
    private auras = new Map<string, Aura>();
    private glow: BABYLON.DynamicTexture;
    private beam: BABYLON.DynamicTexture;

    constructor(private room: Room, private scene: BABYLON.Scene, private bodyOf: (sid: string) => BABYLON.AbstractMesh | undefined) {
        // 光圈：中間透明、邊位最光；光柱：由下而上散開
        this.glow = this.paint(128, 128, (g) => {
            const r = g.createRadialGradient(64, 64, 14, 64, 64, 63);
            r.addColorStop(0, "rgba(255,255,255,0.10)"); r.addColorStop(0.72, "rgba(255,255,255,0.75)"); r.addColorStop(1, "rgba(255,255,255,0)");
            g.fillStyle = r; g.fillRect(0, 0, 128, 128);
        });
        this.beam = this.paint(64, 128, (g) => {
            for (let i = 0; i < 9; i++) { // 幾條長短唔同嘅光
                const h = 60 + ((i * 37) % 60);
                for (let x = 0; x < 7; x++) { // 中間光、兩邊淡
                    const l = g.createLinearGradient(0, 128, 0, 128 - h);
                    l.addColorStop(0, `rgba(255,255,255,${0.5 * Math.sin(((x + 0.5) / 7) * Math.PI)})`); l.addColorStop(1, "rgba(255,255,255,0)");
                    g.fillStyle = l; g.fillRect(i * 7 + x, 128 - h, 1, h);
                }
            }
        });
        scene.registerBeforeRender(() => this.update());
    }

    private paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): BABYLON.DynamicTexture {
        const t = new BABYLON.DynamicTexture("spiritTex", { width: w, height: h }, this.scene, true);
        const g = t.getContext() as unknown as CanvasRenderingContext2D;
        g.clearRect(0, 0, w, h);
        draw(g);
        t.hasAlpha = true;
        t.update();
        return t;
    }

    private update(): void {
        const players = (this.room.state as any).players;
        players?.forEach((p: any, sid: string) => {
            const mesh = this.bodyOf(sid);
            const cur = this.auras.get(sid);
            if (cur && (cur.id !== p.spirit || cur.mesh !== mesh)) this.remove(sid);
            if (p.spirit && mesh && !this.auras.has(sid)) this.add(sid, p.spirit, mesh);
        });
        const t = performance.now() / 1000;
        for (const [sid, a] of this.auras) {
            if (!players?.has(sid) || a.mesh.isDisposed()) { this.remove(sid); continue; }
            const [ring, beam] = a.parts;
            const on = a.mesh.isEnabled();
            for (const m of a.parts) m.setEnabled(on);
            ring.position.set(a.mesh.position.x, a.mesh.position.y + 0.06, a.mesh.position.z);
            beam.position.set(a.mesh.position.x, a.mesh.position.y + 1.25, a.mesh.position.z);
            beam.rotation.y = t * 0.9;
            const s = 1 + Math.sin(t * 3) * 0.05;
            ring.scaling.set(s, s, s);
        }
    }

    private add(sid: string, id: string, mesh: BABYLON.AbstractMesh): void {
        const def = spiritDef(id);
        if (!def) return;
        const color = BABYLON.Color3.FromHexString(def.color);
        const mat = (tex: BABYLON.DynamicTexture, add: boolean) => {
            const m = new BABYLON.StandardMaterial(`spirit_${sid}`, this.scene);
            m.disableLighting = true;
            m.emissiveColor = color;
            m.opacityTexture = tex;
            if (add) m.alphaMode = BABYLON.Engine.ALPHA_ADD; // 光圈唔用加色：淺色行人路上面會變白
            m.backFaceCulling = false;
            m.disableDepthWrite = true;
            return m;
        };
        const ring = BABYLON.MeshBuilder.CreateGround(`spiritRing_${sid}`, { width: 2.6, height: 2.6 }, this.scene);
        ring.material = mat(this.glow, false);
        const beam = BABYLON.MeshBuilder.CreateCylinder(`spiritBeam_${sid}`, { height: 2.5, diameter: 1.5, tessellation: 20, cap: BABYLON.Mesh.NO_CAP }, this.scene);
        beam.material = mat(this.beam, true);
        for (const m of [ring, beam]) m.isPickable = false;
        this.auras.set(sid, { id, mesh, parts: [ring, beam] });
    }

    private remove(sid: string): void {
        const a = this.auras.get(sid);
        a?.parts.forEach((m) => { m.material?.dispose(false, false); m.dispose(); });
        this.auras.delete(sid);
    }
}
