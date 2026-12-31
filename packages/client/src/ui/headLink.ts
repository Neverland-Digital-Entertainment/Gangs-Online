import * as BABYLON from "@babylonjs/core";
import * as GUI from "@babylonjs/gui";
import { cameraConfig } from "../config";

/**
 * 貼住角色頭頂嘅 UI（名牌、血條、對話泡）。
 *
 * 以前用固定像素（-120 / -130），視窗大咗、鏡頭拉近咗就會遮住個頭。
 * 而家按鏡頭縮放同視窗高度，計返「3.4 米高嘅角色喺畫面上有幾多像素」，再加固定空隙。
 */

/** 角色連頭髮嘅高度（米） */
const CHARACTER_HEIGHT = 3.4;

const linked = new Map<GUI.Control, { gap: number; tall: number }>();
const offset = (l: { gap: number; tall: number }) => -(headPx * l.tall + l.gap);
const hooked = new WeakSet<GUI.AdvancedDynamicTexture>();
let headPx = 0;

function headOffset(texture: GUI.AdvancedDynamicTexture): number {
    const scene = texture.getScene();
    const cam = scene?.activeCamera;
    if (!scene || !cam) return headPx;
    const zoom = cam.orthoTop ?? cameraConfig.zoom;
    const onScreen = CHARACTER_HEIGHT * Math.cos(BABYLON.Tools.ToRadians(cameraConfig.elevation));
    return Math.round((onScreen / (zoom * 2)) * scene.getEngine().getRenderHeight() / texture.idealRatio);
}

/**
 * @param gap 控件中心離頭頂幾遠（UI 像素）
 * @param tall 高度比例（1 = 大人；細路、狗矮啲）
 */
export function linkAboveHead(texture: GUI.AdvancedDynamicTexture, control: GUI.Control, mesh: BABYLON.AbstractMesh, gap: number, tall = 1): void {
    if (!hooked.has(texture)) {
        hooked.add(texture);
        headPx = headOffset(texture);
        // 視窗改大細、手機打橫之後要重新計
        texture.onBeginRenderObservable.add(() => {
            const px = headOffset(texture);
            if (px === headPx) return;
            headPx = px;
            linked.forEach((l, c) => { c.linkOffsetY = offset(l); });
        });
    }
    control.linkWithMesh(mesh);
    const link = { gap, tall };
    control.linkOffsetY = offset(link);
    linked.set(control, link);
    control.onDisposeObservable.addOnce(() => linked.delete(control));
}
