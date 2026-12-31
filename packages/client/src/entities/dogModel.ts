/**
 * 唐狗（任務 NPC「狗」用）：程式砌，頭向 +Z，原點喺四隻腳中間嘅地面。
 *
 * 用真狗尺寸（米）砌，再放大到同角色（3.4 米高）相稱；成隻狗得一個 mesh，顏色寫喺頂點。
 */
import * as BABYLON from "@babylonjs/core";

const SCALE = 1.9;
/** 連名牌都要矮啲：狗企高 ÷ 角色企高 */
export const DOG_TALL = 0.46;

type P3 = [number, number, number];
const COAT = "#d8b383", DARK = "#7a5a3c", PALE = "#efdcbc", NOSE = "#171311";

/** @param unit 根 mesh 自己嘅 scaling（同角色一樣會被縮細，要除返佢） */
export function createDog(id: string, unit: number, scene: BABYLON.Scene): { meshes: BABYLON.AbstractMesh[]; animationGroups: BABYLON.AnimationGroup[]; dispose: () => void } {
    const root = new BABYLON.Mesh(`dog_${id}`, scene);
    const paint = (m: BABYLON.Mesh, hex: string): BABYLON.Mesh => {
        const c = BABYLON.Color3.FromHexString(hex).toLinearSpace(), n = m.getTotalVertices(), col = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, 1], i * 4);
        m.setVerticesData(BABYLON.VertexBuffer.ColorKind, col);
        return m;
    };
    /** 沿住幾點拉一條管，頭尾粗幼可以唔同 */
    const tube = (pts: P3[], r0: number, r1: number, hex: string): BABYLON.Mesh => {
        const path = BABYLON.Curve3.CreateCatmullRomSpline(pts.map((p) => new BABYLON.Vector3(...p)), 5).getPoints();
        return paint(BABYLON.MeshBuilder.CreateTube("t", {
            path, tessellation: 10, cap: BABYLON.Mesh.CAP_ALL, radiusFunction: (i) => r0 + ((r1 - r0) * i) / (path.length - 1),
        }, scene), hex);
    };
    const ball = (p: P3, d: P3, hex: string): BABYLON.Mesh => {
        const m = BABYLON.MeshBuilder.CreateSphere("s", { segments: 8, diameterX: d[0], diameterY: d[1], diameterZ: d[2] }, scene);
        m.position.set(...p);
        return paint(m, hex);
    };
    const parts = [
        tube([[0, 0.45, -0.27], [0, 0.45, 0], [0, 0.46, 0.25]], 0.105, 0.135, COAT),
        ball([0, 0.45, -0.27], [0.21, 0.22, 0.2], COAT), ball([0, 0.46, 0.25], [0.27, 0.29, 0.22], COAT), ball([0, 0.4, 0.27], [0.18, 0.18, 0.16], PALE),
        tube([[0, 0.5, 0.24], [0, 0.6, 0.32], [0, 0.69, 0.37]], 0.095, 0.075, COAT),
        ball([0, 0.72, 0.4], [0.18, 0.17, 0.21], COAT),
        tube([[0, 0.7, 0.46], [0, 0.69, 0.53], [0, 0.68, 0.59]], 0.056, 0.036, PALE), ball([0, 0.695, 0.6], [0.045, 0.04, 0.04], NOSE),
    ];
    for (const s of [-1, 1]) {
        const ear = BABYLON.MeshBuilder.CreateCylinder("e", { height: 0.11, diameterTop: 0.008, diameterBottom: 0.075, tessellation: 8 }, scene);
        ear.position.set(0.06 * s, 0.835, 0.36); ear.rotation.z = -0.18 * s;
        parts.push(
            paint(ear, DARK), ball([0.05 * s, 0.745, 0.485], [0.028, 0.028, 0.02], NOSE),
            tube([[0.075 * s, 0.42, 0.22], [0.08 * s, 0.22, 0.235], [0.08 * s, 0.03, 0.22]], 0.048, 0.027, COAT), ball([0.08 * s, 0.025, 0.24], [0.07, 0.05, 0.1], PALE),
            tube([[0.075 * s, 0.44, -0.24], [0.09 * s, 0.27, -0.17], [0.09 * s, 0.17, -0.28], [0.09 * s, 0.03, -0.26]], 0.075, 0.027, COAT), ball([0.09 * s, 0.025, -0.235], [0.07, 0.05, 0.1], PALE),
        );
    }
    const mat = new BABYLON.StandardMaterial(`dogMat_${id}`, scene);
    mat.diffuseColor = new BABYLON.Color3(0.5, 0.5, 0.5); // 同汽車一樣：太陽光好強，壓返一半
    mat.specularColor = new BABYLON.Color3(0.03, 0.03, 0.03);
    const finish = (list: BABYLON.Mesh[], pivot: P3): BABYLON.Mesh => {
        list.forEach((m) => m.removeVerticesData(BABYLON.VertexBuffer.UVKind));
        const one = BABYLON.Mesh.MergeMeshes(list, true, true)!;
        one.setPivotPoint(new BABYLON.Vector3(...pivot));
        one.material = mat;
        one.parent = root;
        one.scaling.setAll(SCALE / unit);
        return one;
    };
    const body = finish(parts, [0, 0, 0]);
    // 條尾分開，會擺
    const tail = finish([tube([[0, 0.48, -0.33], [0, 0.6, -0.42], [0, 0.72, -0.41], [0, 0.78, -0.33]], 0.034, 0.016, COAT)], [0, 0.48, -0.33]);
    tail.position.set(0, 0, 0);

    const wag = new BABYLON.Animation("wag", "rotation.z", 30, BABYLON.Animation.ANIMATIONTYPE_FLOAT, BABYLON.Animation.ANIMATIONLOOPMODE_CYCLE);
    wag.setKeys([{ frame: 0, value: -0.45 }, { frame: 7, value: 0.45 }, { frame: 14, value: -0.45 }]);
    const idle = new BABYLON.AnimationGroup("Idle", scene);
    idle.addTargetedAnimation(wag, tail);
    return { meshes: [root, body, tail], animationGroups: [idle], dispose: () => { idle.dispose(); mat.dispose(); } };
}
