/**
 * 原裝禁區：喺地上畫紅色半透明圓圈（伺服器 state.dangerZones 入面 active 嘅禁區）
 * 每秒對一次 state，開咗就畫、閂咗就拆。
 */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";

export class DangerZoneRenderer {
    private discs = new Map<string, BABYLON.Mesh>();
    private material: BABYLON.StandardMaterial;

    constructor(private room: Room, private scene: BABYLON.Scene) {
        this.material = new BABYLON.StandardMaterial("dangerZoneMat", scene);
        this.material.diffuseColor = new BABYLON.Color3(0.9, 0.1, 0.1);
        this.material.emissiveColor = new BABYLON.Color3(0.6, 0.05, 0.05);
        this.material.alpha = 0.3;
        this.material.backFaceCulling = false;
        this.material.zOffset = -2;   // 壓過路面，唔好 z-fighting
        window.setInterval(() => this.sync(), 1000);
    }

    private sync(): void {
        const zones = (this.room.state as any).dangerZones;
        if (!zones) return;
        const seen = new Set<string>();
        zones.forEach((z: any, id: string) => {
            if (!z.active) return;
            seen.add(id);
            if (this.discs.has(id)) return;
            const disc = BABYLON.MeshBuilder.CreateDisc(`dangerZone_${id}`, { radius: z.radius, tessellation: 48 }, this.scene);
            disc.rotation.x = Math.PI / 2;
            disc.position.set(z.x, 0.3, z.z);
            disc.material = this.material;
            disc.isPickable = false;
            disc.alphaIndex = 0;       // 早過淡出嘅大廈畫，否則會俾大廈切走
            this.discs.set(id, disc);
        });
        this.discs.forEach((disc, id) => {
            if (seen.has(id)) return;
            disc.dispose();
            this.discs.delete(id);
        });
    }
}
