import * as BABYLON from "@babylonjs/core";
import { cameraConfig, sunConfig } from "../config";
import { SunShadowSystem } from "../systems/SunShadowSystem";
import { installFloatingOrigin } from "./floatingOrigin";

/**
 * Babylon.js 工具函数
 */

/**
 * 創建引擎（帶性能優化）
 */
export function createEngine(canvas: HTMLCanvasElement): BABYLON.Engine {
    installFloatingOrigin(); // 地圖座標約 835000，要喺建立場景之前裝
    const engine = new BABYLON.Engine(canvas, true, {
        preserveDrawingBuffer: true,
        stencil: true,
        disableWebGL2Support: false, // Use WebGL2 if available for better performance
        powerPreference: "high-performance", // Request high-performance GPU
        useHighPrecisionMatrix: true, // CPU 矩陣用 float64（配合 floatingOrigin）
    });

    // Optimize for mobile devices
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) {
        console.log("📱 Mobile device detected, applying optimizations...");
        engine.setHardwareScalingLevel(1.5); // Reduce resolution on mobile for better performance
    }

    return engine;
}

/**
 * 創建等軸測相機
 */
export function createIsometricCamera(scene: BABYLON.Scene, engine: BABYLON.Engine): BABYLON.FreeCamera {
    const camera = new BABYLON.FreeCamera(
        "isoCamera",
        new BABYLON.Vector3(
            cameraConfig.offset.x,
            cameraConfig.offset.y,
            cameraConfig.offset.z
        ),
        scene
    );
    camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    camera.setTarget(BABYLON.Vector3.Zero());

    // Phase 15: 設定裁剪平面，避免建築物被切掉
    // 正交相機從斜角觀察時，需要負的 minZ 才能看到完整場景
    camera.minZ = -1000;  // 近裁剪面（負值以包含相機後方的物件）
    camera.maxZ = 2000;   // 遠裁剪面（確保能看到整個場景）

    // 初始化正交邊界
    updateCameraOrtho(camera, engine);

    return camera;
}

/**
 * 更新相機正交邊界（當畫面大小改變時調用）
 */
export function updateCameraOrtho(camera: BABYLON.FreeCamera, engine: BABYLON.Engine, scale = 1): void {
    const aspect = engine.getAspectRatio(camera);
    const zoom = (aspect < 1 ? cameraConfig.portraitZoom : cameraConfig.zoom) * scale;
    camera.orthoTop = zoom;
    camera.orthoBottom = -zoom;
    camera.orthoLeft = -zoom * aspect;
    camera.orthoRight = zoom * aspect;
}

/**
 * 更新相機跟隨玩家
 */
export function updateCameraFollow(
    camera: BABYLON.FreeCamera,
    playerMesh: { position: BABYLON.Vector3 }
): void {
    camera.position.x = BABYLON.Scalar.Lerp(
        camera.position.x,
        playerMesh.position.x + cameraConfig.offset.x,
        cameraConfig.followSpeed
    );
    camera.position.z = BABYLON.Scalar.Lerp(
        camera.position.z,
        playerMesh.position.z + cameraConfig.offset.z,
        cameraConfig.followSpeed
    );
    camera.position.y = BABYLON.Scalar.Lerp(
        camera.position.y,
        playerMesh.position.y + cameraConfig.offset.y,
        cameraConfig.followSpeed
    );
}

/**
 * 即時傳送相機到指定位置（不使用 Lerp）
 * 用於玩家傳送時，避免相機慢慢移動
 */
export function teleportCamera(
    camera: BABYLON.FreeCamera,
    targetPosition: BABYLON.Vector3
): void {
    camera.position.x = targetPosition.x + cameraConfig.offset.x;
    camera.position.y = targetPosition.y + cameraConfig.offset.y;
    camera.position.z = targetPosition.z + cameraConfig.offset.z;
}

/**
 * 創建基礎場景設置（光照、碰撞等）
 * @returns 太陽真影系統（大廈、道具、角色載入後要登記）
 */
export function setupScene(scene: BABYLON.Scene): SunShadowSystem {
    // --- ENABLE GLOBAL COLLISIONS ---
    scene.collisionsEnabled = true;
    scene.gravity = new BABYLON.Vector3(0, -9.81, 0); // Standard Gravity

    // --- Lighting ---
    // 天空光：影入面唔會全黑；太陽由 SunShadowSystem 建立
    const sky = new BABYLON.HemisphericLight("sky", new BABYLON.Vector3(0, 1, 0), scene);
    sky.intensity = sunConfig.skyIntensity;
    sky.diffuse = BABYLON.Color3.FromArray(sunConfig.skyColor);
    sky.groundColor = BABYLON.Color3.FromArray(sunConfig.groundColor);
    sky.specular = BABYLON.Color3.Black();

    scene.imageProcessingConfiguration.contrast = sunConfig.contrast;

    return new SunShadowSystem(scene);
}
