import * as BABYLON from "@babylonjs/core";
import { BODY_PARTS, BodyPart, NpcOutfit } from "./npcOutfit";

/**
 * NPC 身體：將預設角色模型（HVGirl.glb）11 個分開嘅部件合成一個 mesh，
 * 每個部位用一格色票上色。
 *
 * - 換衫淨係換一張 16×1 色票貼圖，唔使再逐個部件複製材質
 * - 每個 NPC 由 11 次繪圖減到 1 次（影都係）
 * - 男裝同女裝各一份：原模型係女仔，有個髻；男裝將髻壓平做短髮，胸口收平
 */

const PALETTE_SIZE = 16;
const FEMALE = "npcBodyF";
const MALE = "npcBodyM";

/** 骨名（冇前綴、冇左右）→ 邊部分，用嚟拆皮膚同靴 */
const ARM = /Arm$/;
const LEG = /(UpLeg|Leg)$/;

/** 每個三角形屬於邊個部位：睇原本嘅材質，再睇佢跟邊條骨 */
function partOf(material: string, bone: string): BodyPart {
    switch (material) {
        case "skin": return LEG.test(bone) ? "legs" : ARM.test(bone) ? "arms" : "skin";
        case "brown": return /Leg$/.test(bone) ? "shins" : "shoes"; // 靴筒當褲腳／襪
        case "short": return "bottom";
        case "T-shirt": return "top";
        case "hair": return "hair";
        case "white": return /Hips|Spine/.test(bone) ? "buckle" : "white"; // 腰帶上面嘅釘
        case "black": return /Hips|Spine/.test(bone) ? "belt" : "black";
        case "belt": return "buckle";
        default: return "iris";
    }
}

/** 男裝腰身：腰位加闊、盆骨收窄少少（跟高度線性插值） */
const MALE_WIDTH: [number, number][] = [[9.5, 1], [11, 0.95], [12.2, 1.14], [13.2, 1.24], [14.6, 1.08], [15.6, 1]];
function maleWidth(y: number): number {
    if (y <= MALE_WIDTH[0][0]) return 1;
    for (let i = 1; i < MALE_WIDTH.length; i++) {
        const [y1, w1] = MALE_WIDTH[i], [y0, w0] = MALE_WIDTH[i - 1];
        if (y <= y1) return w0 + ((w1 - w0) * (y - y0)) / (y1 - y0);
    }
    return 1;
}

/** 男裝：頭髮貼返頭形（冇髻），胸口收平，腰身收直 */
function toMale(part: BodyPart, p: number[]): void {
    if (part === "hair") {
        const c = [0, 19.45, -0.25], r = [2.62, 2.45, 2.7];
        const d = [0, 1, 2].map((k) => (p[k] - c[k]) / r[k]);
        const len = Math.hypot(d[0], d[1], d[2]);
        if (len > 1) for (let k = 0; k < 3; k++) p[k] = c[k] + (d[k] / len) * r[k];
    } else if (part === "top" || part === "bottom" || part === "belt" || part === "buckle") {
        p[0] *= maleWidth(p[1]);
        if (part === "top" && p[2] > 1.1) p[2] = 1.1 + (p[2] - 1.1) * 0.35;
    }
}

function buildBody(name: string, parts: BABYLON.Mesh[], male: boolean, scene: BABYLON.Scene): BABYLON.Mesh {
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
    const boneIdx: number[] = [], boneW: number[] = [];
    const skeleton = parts[0].skeleton!;
    for (const m of parts) {
        const P = m.getVerticesData(BABYLON.VertexBuffer.PositionKind)!;
        const N = m.getVerticesData(BABYLON.VertexBuffer.NormalKind)!;
        const J = m.getVerticesData(BABYLON.VertexBuffer.MatricesIndicesKind)!;
        const W = m.getVerticesData(BABYLON.VertexBuffer.MatricesWeightsKind)!;
        const I = m.getIndices()!;
        const bone = (v: number) => {
            let best = 0;
            for (let k = 1; k < 4; k++) if (W[v * 4 + k] > W[v * 4 + best]) best = k;
            return skeleton.bones[J[v * 4 + best]].name;
        };
        const added = new Map<string, number>(); // 頂點 + 部位 → 新編號（部位交界嘅頂點要分開）
        for (let t = 0; t < I.length; t += 3) {
            const part = partOf(m.material!.name, bone(I[t]));
            for (let k = 0; k < 3; k++) {
                const v = I[t + k], key = `${v}/${part}`;
                let n = added.get(key);
                if (n === undefined) {
                    n = positions.length / 3;
                    added.set(key, n);
                    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
                    if (male) toMale(part, p);
                    positions.push(...p);
                    normals.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
                    uvs.push((BODY_PARTS.indexOf(part) + 0.5) / PALETTE_SIZE, 0.5);
                    for (let q = 0; q < 4; q++) { boneIdx.push(J[v * 4 + q]); boneW.push(W[v * 4 + q]); }
                }
                indices.push(n);
            }
        }
    }
    const data = new BABYLON.VertexData();
    data.positions = positions; data.normals = normals; data.uvs = uvs; data.indices = indices;
    data.matricesIndices = boneIdx; data.matricesWeights = boneW;
    const src = parts[0];
    const body = new BABYLON.Mesh(name, scene);
    data.applyToMesh(body);
    body.parent = src.parent;
    body.position.copyFrom(src.position);
    body.scaling.copyFrom(src.scaling);
    body.rotationQuaternion = src.rotationQuaternion?.clone() ?? null;
    body.skeleton = skeleton;
    body.numBoneInfluencers = src.numBoneInfluencers;
    body.material = src.material;
    return body;
}

/** 將模型容器入面嘅部件換成男、女兩個合成身體。唔係預設角色模型（材質名對唔上）就唔郁，回傳 false */
export function mergeBody(container: BABYLON.AssetContainer, scene: BABYLON.Scene): boolean {
    const parts = container.meshes.filter((m) => m.getTotalVertices() > 0) as BABYLON.Mesh[];
    const names = new Set(parts.map((m) => m.material?.name));
    if (!["skin", "hair", "T-shirt", "short"].every((n) => names.has(n)) || !parts.every((m) => m.skeleton)) return false;
    for (const body of [buildBody(FEMALE, parts, false, scene), buildBody(MALE, parts, true, scene)]) {
        scene.removeMesh(body); // 樣板淨係擺喺容器，唔入場景
        container.meshes.push(body);
    }
    for (const m of parts) {
        container.meshes.splice(container.meshes.indexOf(m), 1);
        m.dispose(false, false);
    }
    return true;
}

/** 幫複製出嚟嘅 NPC 著衫（唔係合成身體就唔郁）。回傳清理用嘅函數 */
export function dressNpc(root: BABYLON.AbstractMesh, outfit: NpcOutfit, scene: BABYLON.Scene): () => void {
    const keep = outfit.male ? MALE : FEMALE;
    let body: BABYLON.AbstractMesh | undefined;
    for (const m of root.getChildMeshes(false)) {
        if (m.name.startsWith(keep)) body = m;
        else if (m.name.startsWith(FEMALE) || m.name.startsWith(MALE)) m.dispose();
    }
    if (!body) return () => {};

    const pixels = new Uint8Array(PALETTE_SIZE * 4).fill(255);
    BODY_PARTS.forEach((part, i) => {
        const c = BABYLON.Color3.FromHexString(outfit.colors[part]);
        pixels.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)], i * 4);
    });
    const palette = BABYLON.RawTexture.CreateRGBATexture(pixels, PALETTE_SIZE, 1, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
    palette.wrapU = palette.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    const mat = body.material!.clone(`npcMat_${root.name}`) as BABYLON.PBRMaterial; // 保留 glTF 嘅雙面、繞向設定
    mat.albedoColor = BABYLON.Color3.White();
    mat.albedoTexture = palette;
    mat.metallic = 0;
    mat.roughness = 0.8;
    body.material = mat;
    return () => { mat.dispose(); palette.dispose(); };
}
