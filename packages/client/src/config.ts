import { GameConfig } from "./types";

/**
 * 遊戲配置 (Phase 12: Firebase Integration)
 */
export const config: GameConfig = {
    // Production server URL - DO NOT CHANGE
    serverUrl: import.meta.env.VITE_SERVER_URL || "wss://gangs-online.onrender.com",
    moveSpeed: 0.15,
};

/**
 * 詳細 log 開關。
 *
 * NPC / 敵人每隻生成時會印近十行（模型 ID、載入路徑、座標、縮放、mesh 數…），
 * 場景一多就會把真正重要的訊息（override 套用結果、連線錯誤）沖走。
 * 預設關閉；要追模型載入問題時設 `VITE_DEBUG_VERBOSE=true` 重新 build 即可。
 */
export const debugVerbose = import.meta.env.VITE_DEBUG_VERBOSE === "true";

/**
 * 3D模型配置
 */
export const modelConfig = {
    baseUrl: "https://models.babylonjs.com/",
    characterModel: "HVGirl.glb",
    characterScale: 0.15,
};

/**
 * 角色碰撞（玩家同敵人共用）
 * 碰撞橢球底部比腳底高 stepHeight：行人路邊（約 0.2m）呢類矮級唔會擋住，
 * 高度由每幀貼地處理；大廈碰撞方塊由地底開始，照樣擋得住。
 */
export const characterCollisionConfig = {
    radius: 0.5,
    halfHeight: 1.0,
    stepHeight: 0.35,
};

/**
 * 相機配置（跟原裝：2:1 等角 = 仰角 30°，街道喺畫面上係 ±26.57° 斜線）
 *
 * - yaw：鏡頭喺目標嘅邊個方位（度；0 = 世界 +Z，90 = +X）。旺角街道網格轉咗 10°，
 *   所以係 45 − 10 = 35，兩個方向嘅街先會左右對稱。
 * - zoom：畫面高度嘅一半（米）。原裝角色約佔畫面高 12%，12 即係一樣大。
 * - portraitZoom：直向手機畫面好窄，用返闊啲嘅視野。
 */
const CAMERA_ELEVATION = 30;
const CAMERA_YAW = 35;
const CAMERA_DISTANCE = 34;
const rad = (deg: number) => (deg * Math.PI) / 180;
export const cameraConfig = {
    zoom: 12,
    portraitZoom: 14,
    elevation: CAMERA_ELEVATION,
    yaw: CAMERA_YAW,
    offset: {
        x: CAMERA_DISTANCE * Math.cos(rad(CAMERA_ELEVATION)) * Math.sin(rad(CAMERA_YAW)),
        y: CAMERA_DISTANCE * Math.sin(rad(CAMERA_ELEVATION)),
        z: CAMERA_DISTANCE * Math.cos(rad(CAMERA_ELEVATION)) * Math.cos(rad(CAMERA_YAW)),
    },
    followSpeed: 0.1,
};

/**
 * 光影配置：太陽喺畫面右邊，右面牆光、左面牆暗、影向左拉（跟原裝大廈圖）。
 * 原裝嘅太陽仲要再後啲（約 +232），但我哋係真影：咁樣南北行嘅大街會成條喺影入面，
 * 所以轉前到 +305，等彌敦道、西洋菜南街呢啲主要街道有陽光，影大約蓋到近牆嘅行人路。
 */
export const sunConfig = {
    /** 太陽方位 = 鏡頭方位 + 呢個角度 */
    azimuthFromCamera: 305,
    elevation: 53,
    sunIntensity: 3.8,
    sunColor: [1.0, 0.95, 0.86],
    skyIntensity: 0.7,
    skyColor: [0.86, 0.91, 1.0],
    groundColor: [0.42, 0.4, 0.37],
    /** 畫面對比（材質 shader 入面計，唔使後期處理） */
    contrast: 1.3,
};

/**
 * 武器配置
 */
export const weaponConfig = {
    bat: {
        height: 0.6,
        diameter: 0.08,
        color: "#8B4513",
        emissiveColor: { r: 0.2, g: 0.1, b: 0.05 },
    },
};

