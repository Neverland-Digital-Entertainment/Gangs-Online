/**
 * 影一件模型嘅相（舖頭、裝修頁、車行用）。
 *
 * 唔用 Babylon 嘅 CreateScreenshotUsingRenderTarget：佢影嗰陣會將成個遊戲畫面暫時改做相片大細，玩家會見到畫面閃。
 * 呢度自己開張離屏貼圖，淨係畫嗰件模型，影完就收返。
 */
import * as BABYLON from "@babylonjs/core";

const BG = new BABYLON.Color4(0.17, 0.18, 0.21, 1);
const pause = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** cam 只需要擺好位置、方向、fov、近遠面；影完由叫嗰個自己收 cam 同 root */
export async function photograph(scene: BABYLON.Scene, root: BABYLON.TransformNode, cam: BABYLON.FreeCamera, width: number, height: number): Promise<string> {
    const t = new BABYLON.RenderTargetTexture("modelPhoto", { width, height }, scene, false, false, BABYLON.Constants.TEXTURETYPE_UNSIGNED_BYTE);
    try {
        t.samples = 4;
        t.renderList = root.getChildMeshes();
        t.activeCamera = cam;
        t.clearColor = BG;
        // 鏡頭比例跟張相，唔跟個畫面
        cam.freezeProjectionMatrix(BABYLON.Matrix.PerspectiveFovLH(cam.fov, width / height, cam.minZ, cam.maxZ, scene.getEngine().isNDCHalfZRange));
        for (let i = 0; i < 60 && !t.isReadyForRendering(); i++) await pause(50);
        scene.incrementRenderId();
        scene.resetCachedMaterial();
        t.render(true);
        const px = await t.readPixels();
        if (!px) throw new Error("readPixels");
        const c = document.createElement("canvas"); c.width = width; c.height = height;
        const g = c.getContext("2d")!, d = g.createImageData(width, height), src = new Uint8Array(px.buffer, px.byteOffset, px.byteLength), row = width * 4;
        for (let y = 0; y < height; y++) d.data.set(src.subarray((height - 1 - y) * row, (height - y) * row), y * row); // 上下反轉
        for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
        g.putImageData(d, 0, 0);
        return c.toDataURL("image/png");
    } finally { t.dispose(); }
}
