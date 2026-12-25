import * as BABYLON from "@babylonjs/core";

/**
 * 浮動原點（繪圖用）
 *
 * 地圖用 HK1980 座標（約 835000、819000）。GPU 嘅 float32 喺呢個大細只有約 6cm 精度，
 * 頂點會跳格、真影會起鋸齒同條紋。呢度喺「交矩陣俾 GPU」嗰一下，先減去一個原點：
 *
 *   world          → 平移減 origin
 *   view / viewProjection / lightMatrix → 左乘 origin 平移（補返）
 *   vEyePosition   → 減 origin
 *
 * 數學上結果一樣，只係 GPU 入面嘅數字細咗。mesh.position、伺服器座標、碰撞、點擊全部唔變。
 * 做法同 Babylon 8 官方嘅 Large World Rendering 一樣（我哋用緊 7.54，未有呢個功能）。
 *
 * 要配合 createEngine 嘅 useHighPrecisionMatrix（CPU 矩陣用 float64），否則減之前已經冇咗精度。
 * 粒子唔經 world 矩陣，要自己設 worldOffset（睇 systems/ParticleSystem.ts）。
 */

/** 鏡頭離原點幾遠先重設（米）；2 km 內 float32 精度約 0.1 mm */
const RECENTER_DIST = 2000;

const origin = new BABYLON.Vector3(0, 0, 0);
/** 粒子用：等於 -origin（同一個物件，原點改咗會自動跟） */
export const particleWorldOffset = new BABYLON.Vector3(0, 0, 0);
let version = 0;
let installed = false;

type Cached = { flag: number; version: number; m: BABYLON.Matrix };
const cache = new WeakMap<BABYLON.Matrix, Cached>();

function relative(src: BABYLON.Matrix, isWorld: boolean): BABYLON.Matrix {
    let c = cache.get(src);
    if (c && c.flag === src.updateFlag && c.version === version) return c.m;
    if (!c) {
        c = { flag: -1, version: -1, m: new BABYLON.Matrix() };
        cache.set(src, c);
    }
    const s = src.m;
    const { x, y, z } = origin;
    const t0 = isWorld ? s[12] - x : x * s[0] + y * s[4] + z * s[8] + s[12];
    const t1 = isWorld ? s[13] - y : x * s[1] + y * s[5] + z * s[9] + s[13];
    const t2 = isWorld ? s[14] - z : x * s[2] + y * s[6] + z * s[10] + s[14];
    const t3 = isWorld ? s[15] : x * s[3] + y * s[7] + z * s[11] + s[15];
    BABYLON.Matrix.FromValuesToRef(
        s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11],
        t0, t1, t2, t3, c.m);
    c.flag = src.updateFlag;
    c.version = version;
    return c.m;
}

function convert(name: string, m: BABYLON.Matrix): BABYLON.Matrix {
    if (version === 0) return m;
    if (name === "world") return relative(m, true);
    if (name === "viewProjection" || name === "view" || name.startsWith("lightMatrix")) return relative(m, false);
    return m;
}

/** 改 Babylon 交矩陣嘅入口。一定要喺建立 Scene 之前叫（UniformBuffer 喺建構時已經揀定函數） */
export function installFloatingOrigin(): void {
    if (installed) return;
    installed = true;

    const effectProto = BABYLON.Effect.prototype as any;
    const setMatrix = effectProto.setMatrix;
    effectProto.setMatrix = function (name: string, m: BABYLON.Matrix) {
        return setMatrix.call(this, name, convert(name, m));
    };

    const uboProto = BABYLON.UniformBuffer.prototype as any;
    const updateMatrix = uboProto._updateMatrixForUniform;
    uboProto._updateMatrixForUniform = function (name: string, m: BABYLON.Matrix) {
        updateMatrix.call(this, name, convert(name, m));
    };

    // 鏡頭位置（PBR 反光用）
    const sceneProto = BABYLON.Scene.prototype as any;
    const bindEye = sceneProto.bindEyePosition;
    sceneProto.bindEyePosition = function (effect: BABYLON.Effect | null, variableName = "vEyePosition", isVector3 = false) {
        const v: BABYLON.Vector4 = bindEye.call(this, null);
        v.x -= origin.x; v.y -= origin.y; v.z -= origin.z;
        if (effect) {
            if (isVector3) effect.setFloat3(variableName, v.x, v.y, v.z);
            else effect.setVector4(variableName, v);
        }
        return v;
    };

    // InstancedMesh（後台擺放嘅資產）：world 矩陣直接寫入 instance buffer，唔經 setMatrix
    let writingInstances = false;
    const matrixProto = BABYLON.Matrix.prototype as any;
    const copyToArray = matrixProto.copyToArray;
    matrixProto.copyToArray = function (array: Float32Array | number[], offset = 0) {
        return copyToArray.call(writingInstances ? relative(this, true) : this, array, offset);
    };
    const meshProto = BABYLON.Mesh.prototype as any;
    const updateInstanced = meshProto._updateInstancedBuffers;
    meshProto._updateInstancedBuffers = function (...args: any[]) {
        writingInstances = version > 0;
        try {
            return updateInstanced.apply(this, args);
        } finally {
            writingInstances = false;
        }
    };
}

/** 每幀叫一次（render 之前）：鏡頭離原點太遠就將原點搬去鏡頭附近（開場、入監獄、出監獄） */
export function updateFloatingOrigin(scene: BABYLON.Scene, cameraPosition: BABYLON.Vector3): void {
    if (!installed) return;
    if (version > 0 && BABYLON.Vector3.DistanceSquared(cameraPosition, origin) < RECENTER_DIST * RECENTER_DIST) return;
    origin.set(Math.round(cameraPosition.x), 0, Math.round(cameraPosition.z));
    particleWorldOffset.set(-origin.x, 0, -origin.z);
    version++;
    (scene as any)._viewUpdateFlag = -1; // 迫 Scene 重新上載 view / viewProjection
}
