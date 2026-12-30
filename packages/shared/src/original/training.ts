/**
 * 學技能嘅小遊戲（Old_GDD/Minigames.html；GamePlay.htm ※ = 完成小遊戲先用得嘅技能）
 *
 * - 製藥：記住試管閃動次序再倒入試杯；三次玩到七次就學識，之後冇上限，每完成一級得到同級數一樣嘅技能經驗（原裝）
 * - 電腦：砌電腦，跟次序裝好（原裝步驟）
 * - 縫紉：沿住路線車衫，出界就失敗（原裝玩法；學識要過三關係暫定）
 * - 金工木工：揼釘，指針去到中間嗰陣落鎚（原裝「裝修工人」；操作係暫定）
 * - 機械：揀啱齒輪接駁 Start 同 End（原裝「裝配機器」）
 *
 * 題目由伺服器出，答案返去伺服器核對。喺職業介紹所玩。
 */
import type { SkillId } from "./skills.js";

export type TrainSkill = "pharmacy" | "computer" | "sewing" | "smith" | "mechanic";
export const TRAIN_SKILLS: readonly { id: TrainSkill; game: string; from: number; learnAt: number; help: string }[] = [
    { id: "pharmacy", game: "調藥", from: 3, learnAt: 7, help: "記住試管閃動嘅次序，再順次序㩒返" },
    { id: "sewing", game: "車衫", from: 1, learnAt: 3, help: "由綠點按住，沿住虛線拖到紅點，唔好出界" },
    { id: "smith", game: "揼釘", from: 1, learnAt: 3, help: "指針行到中間綠色嗰格就落鎚" },
    { id: "mechanic", game: "裝齒輪", from: 1, learnAt: 3, help: "順次序揀齒輪，令相鄰兩個啱啱掂到" },
    { id: "computer", game: "砌電腦", from: 1, learnAt: 3, help: "跟正確次序將零件裝好" },
];
export const trainDef = (id: unknown) => TRAIN_SKILLS.find((t) => t.id === id);
// 型別檢查：小遊戲技能一定係十二項技能之一
const _check: readonly SkillId[] = TRAIN_SKILLS.map((t) => t.id);
void _check;

export type Challenge =
    | { kind: "pharmacy"; stage: number; limitMs: number; tubes: number; sequence: number[] }
    | { kind: "sewing"; stage: number; limitMs: number; path: [number, number][]; tol: number }
    | { kind: "smith"; stage: number; limitMs: number; nails: number; periodMs: number; window: number }
    | { kind: "mechanic"; stage: number; limitMs: number; start: number; end: number; gaps: number[]; gears: number[] }
    | { kind: "computer"; stage: number; limitMs: number; parts: string[] };

/** 砌電腦嘅零件（原裝步驟）；step 細嘅要先裝，一樣嘅唔分先後 */
export const PC_PARTS: readonly { id: string; name: string; step: number }[] = [
    { id: "cpu", name: "CPU（裝上底板）", step: 1 },
    { id: "ram", name: "RAM（裝上底板）", step: 1 },
    { id: "board", name: "底板（裝入機箱）", step: 2 },
    { id: "vga", name: "Display card", step: 3 },
    { id: "modem", name: "Modem", step: 3 },
    { id: "hdd", name: "Harddisk（裝入機箱）", step: 4 },
    { id: "cover", name: "機箱蓋", step: 5 },
];

const int = (rand: () => number, lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
function shuffle<T>(a: T[], rand: () => number): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = int(rand, 0, i); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}

/** 出一題；stage 越高越難、時間越短 */
export function makeChallenge(skill: TrainSkill, stage: number, rand: () => number = Math.random): Challenge {
    const limit = (base: number) => Math.max(8, base - stage * 1.5) * 1000;
    switch (skill) {
        case "pharmacy":
            return { kind: "pharmacy", stage, limitMs: (8 + stage * 2.5) * 1000, tubes: 6, sequence: Array.from({ length: stage }, () => int(rand, 0, 5)) };
        case "sewing": {
            const n = 5 + Math.min(stage, 6);
            const path: [number, number][] = Array.from({ length: n }, (_, i) => [0.06 + (0.88 * i) / (n - 1), 0.2 + rand() * 0.6]);
            return { kind: "sewing", stage, limitMs: limit(30), path, tol: Math.max(0.045, 0.085 - stage * 0.007) };
        }
        case "smith":
            return { kind: "smith", stage, limitMs: limit(30), nails: 5 + Math.min(stage, 5), periodMs: Math.max(700, 1900 - stage * 200), window: Math.max(0.05, 0.13 - stage * 0.012) };
        case "mechanic": {
            const slots = 2 + Math.min(stage, 4);
            const start = int(rand, 2, 4);
            const pick = Array.from({ length: slots }, () => int(rand, 2, 9));
            const end = int(rand, 2, 4);
            const all = [start, ...pick, end];
            const gaps = all.slice(1).map((r, i) => r + all[i]);
            const gears = shuffle([...pick, int(rand, 2, 9), int(rand, 2, 9)], rand); // 多兩個用唔着
            return { kind: "mechanic", stage, limitMs: limit(45), start, end, gaps, gears };
        }
        case "computer":
            return { kind: "computer", stage, limitMs: limit(20), parts: shuffle(PC_PARTS.map((p) => p.id), rand) };
    }
}

/** 揼釘：由開始計 t 毫秒，指針喺邊（0–1 來回） */
export function hammerPos(t: number, periodMs: number): number {
    const k = (((t % periodMs) + periodMs) % periodMs) / periodMs;
    return k < 0.5 ? k * 2 : 2 - k * 2;
}

/** 點 (x, y) 離折線幾遠 */
export function distToPath(x: number, y: number, path: readonly (readonly [number, number])[]): number {
    let best = Infinity;
    for (let i = 1; i < path.length; i++) {
        const [ax, ay] = path[i - 1], [bx, by] = path[i];
        const dx = bx - ax, dy = by - ay;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
}

const numbers = (a: unknown, max: number): number[] | null =>
    Array.isArray(a) && a.length <= max && a.every((v) => typeof v === "number" && Number.isFinite(v)) ? (a as number[]) : null;

/** 核對答案（elapsed = 由出題到收到答案幾多毫秒） */
export function checkAnswer(c: Challenge, answer: unknown, elapsed: number): boolean {
    if (elapsed > c.limitMs + 2000) return false; // 俾少少網絡時間
    switch (c.kind) {
        case "pharmacy": {
            const a = numbers(answer, 200);
            return !!a && a.length === c.sequence.length && a.every((v, i) => v === c.sequence[i]);
        }
        case "computer": {
            if (!Array.isArray(answer) || answer.length !== PC_PARTS.length || new Set(answer).size !== answer.length) return false;
            const steps = answer.map((id) => PC_PARTS.find((p) => p.id === id)?.step ?? -1);
            return steps.every((s, i) => s > 0 && (i === 0 || s >= steps[i - 1]));
        }
        case "mechanic": {
            const a = numbers(answer, 20);
            if (!a || a.length !== c.gaps.length - 1 || new Set(a).size !== a.length) return false;
            const r = [c.start, ...a.map((i) => c.gears[i] ?? NaN), c.end];
            return c.gaps.every((g, i) => r[i] + r[i + 1] === g);
        }
        case "smith": {
            const a = numbers(answer, 50);
            if (!a || a.length !== c.nails) return false;
            return a.every((t, i) => t >= 0 && t <= Math.min(c.limitMs, elapsed + 500) && (i === 0 || t - a[i - 1] >= 120)
                && Math.abs(hammerPos(t, c.periodMs) - 0.5) <= c.window + 0.01);
        }
        case "sewing": {
            if (!Array.isArray(answer) || answer.length < c.path.length || answer.length > 4000) return false;
            const pts = answer as unknown[];
            let next = 0; // 路線上面嘅點要順次序經過
            for (const p of pts) {
                const q = numbers(p, 2);
                if (!q || q.length !== 2 || distToPath(q[0], q[1], c.path) > c.tol * 1.15) return false;
                while (next < c.path.length && Math.hypot(q[0] - c.path[next][0], q[1] - c.path[next][1]) <= c.tol * 1.6) next++;
            }
            return next >= c.path.length;
        }
    }
}
