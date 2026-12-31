/**
 * 原裝特技（Old_GDD/CGList.htm「絕招」、Item3.html「支援特技」、GamePlay.htm「攻擊、特技、死亡」、formula.xls）
 *
 * - 特技向指定師傅學；唔同武器系、唔同師傅，特技都唔同（武館都學得到）
 * - 特技棒儲滿先出得；出完重新儲氣，快慢 = ((CON + 耐力)/1.5 − 等級×1.3)，上限 400
 * - 傷害 = 普通攻擊傷害 + Special Attack（formula.xls）；技能等級越高攻擊力越強
 * - 每招嘅動作組合、用咩武器、邊招打到一群人，全部跟原裝；有名嘅先入表
 *
 * 原裝冇寫低：每招嘅 Special Attack 數值、學費、等級要求、特技棒長度 → 暫定（見問題清單）
 */
import type { CombatStats, AttackResult } from "./formulas.js";
import { ORIGINAL_RULES, baseDamage, critChance, hitChance, specialBarSpeed } from "./formulas.js";
import { ITEM_STYLE as S, originalItem } from "./items.js";
import { WEAPON_MOVE_GROUPS } from "./weaponMovesData.js";

/** 一下動作（client 用嚟砌動畫）；一個特技由幾下組成 */
export type Pose =
    | "jabL" | "jabR" | "hookL" | "hookR" | "upperL" | "upperR" | "elbowR" | "knee"
    | "kickR" | "kickUp" | "backkick" | "stomp" | "axe" | "sidekick" | "lowkick" | "jumpL" | "jumpR" | "sweep" | "whirl"
    | "chop" | "chop2" | "swingRL" | "swingLR" | "rising" | "thrust" | "spin"
    | "shoot" | "burst" | "spray" | "pray";

export type DojoMaster = "fist" | "blade" | "heavy" | "gun";

export interface MoveDef {
    id: number;               // 原裝動作編號（AC316 → 316）
    no: number;               // 特技第幾
    name: string;
    combo: string;            // 原裝動作組合
    steps: readonly Pose[];   // 每下一個動作 = 打一下
    lv: number;               // 要幾多級先學得、用得
    price: number;            // 學費（0 = 冇得買，任務先學到）
    master: DojoMaster | null;
    area?: "around" | "cone"; // 攻擊複數敵人：身邊一圈，或者前面扇形
    atkLv?: number;           // 威力當幾多級計（冇寫 = lv）
}

export const MOVE_RULES = {
    // ---- 暫定 ----
    BAR_SIZE: 400,            // 特技棒幾長（速度上限 400 = 最快一秒儲滿）
    BAR_MIN_SPEED: 10,        // 高級冇加耐力，公式會變負數 → 最慢都有呢個速度
    STRIKE_GAP_MS: 320,       // 一下同下一下之間
    WINDUP_MS: 220,           // 出招到第一下打中
    POWER_PER_STRIKE: 0.7,    // 每下 Special Attack = 同級普通攻擊嘅幾多倍
    AREA_POWER: 0.6,          // 打一群人嘅招威力打折
    POWER_PCT_PER_SKILL: 1,   // 武器技能每高一級，Special Attack +1%
    AROUND_RANGE: 4,          // 身邊一圈（米）
    CONE_DEG: 100,            // 扇形幾闊（度）
    AREA_MAX_TARGETS: 6,      // 一下最多打到幾多個
    SLOTS: 10,                // 快捷鍵格數（原裝 F1–F12；瀏覽器霸咗 F11、F12）
} as const;

const m = (id: number, no: number, name: string, combo: string, steps: Pose[], master: DojoMaster | null, lv: number, more: Partial<MoveDef> = {}): MoveDef =>
    ({ id, no, name, combo, steps, master, lv, price: master ? Math.round((100 + lv * lv * 8) / 100) * 100 : 0, ...more });

/** 全部有名嘅特技（編號、名、組合、武器系照原裝；等級、學費暫定） */
export const MOVES: readonly MoveDef[] = [
    // 格鬥（空手、格鬥武器）
    m(316, 1, "格鬥之拳", "左直拳 ×2、右直拳", ["jabL", "jabL", "jabR"], "fist", 1),
    m(322, 7, "飛昇拳", "下勾拳、向上直踢", ["upperR", "kickUp"], "fist", 5),
    m(324, 9, "獨腳踢", "直踩、舉高腳劈落嚟", ["stomp", "axe"], "fist", 10),
    m(325, 10, "連腳", "右踢頭、側身踢", ["kickR", "sidekick"], "fist", 15),
    m(323, 8, "盛意拳", "左下勾拳、右下勾拳、膝挫", ["upperL", "upperR", "knee"], "fist", 20),
    m(318, 3, "大回腿", "右踢頭、右腳後踢", ["kickR", "backkick"], "fist", 25),
    m(320, 5, "龍虎之拳", "右下勾拳、左下勾拳、右批爭", ["upperR", "upperL", "elbowR"], "fist", 30),
    m(326, 11, "李三腳", "低踢腳、側踩、轉身後踢", ["lowkick", "sidekick", "backkick"], "fist", 35),
    m(337, 22, "旋風掃堂腿", "右踢頭、轉身踎低掃堂腿", ["kickR", "sweep"], "fist", 40),
    m(338, 23, "時間差三段", "右勾拳、跳起左回踢、右直拳", ["hookR", "jumpL", "jabR"], "fist", 45),
    m(317, 2, "神風機關拳", "連環拳 ×4、直踩", ["jabR", "jabL", "jabR", "jabL", "stomp"], "fist", 50),
    m(336, 21, "空中百烈腳", "跳起右踢、空中左踢、空中右踢", ["jumpR", "jumpL", "jumpR"], "fist", 60),
    m(340, 25, "風神腿", "跳起左回踢、空中右腳橫掃、落地左腳回踢", ["jumpL", "jumpR", "backkick"], "fist", 70),
    m(341, 26, "百烈旋風腿", "旋風腿", ["whirl", "whirl", "whirl"], "fist", 80, { area: "around" }),
    // 刀、斧、棒、鎚（單手）
    m(329, 14, "直上", "交叉攻擊、直踩", ["swingRL", "stomp"], "blade", 1),
    m(330, 15, "連環斬", "三連直攻擊", ["chop", "chop", "chop"], "blade", 10),
    m(333, 18, "交錯斬", "交叉二連擊、刺", ["swingRL", "swingLR", "thrust"], "blade", 20),
    m(349, 33, "時間差揮打", "下揮向上、手擘轉圈再由下揮向上", ["rising", "rising"], "blade", 30),
    m(331, 16, "米字訣", "右向左、左向右、下向上、上向下", ["swingRL", "swingLR", "rising", "chop"], "blade", 40),
    m(335, 20, "流雲一擊", "揮打、回打、轉身回踢", ["swingRL", "swingLR", "backkick"], "blade", 50),
    m(351, 35, "落井下石", "刺不拔出、左勾拳、左橫鞭搥、拔出", ["thrust", "hookL", "jabL"], "blade", 60),
    m(343, 28, "超級旋風", "旋轉式揮打", ["spin", "spin"], "blade", 80, { area: "around" }),
    m(350, 34, "大殺四方", "右揮向左半圈、左揮向右半圈", ["swingRL", "swingLR"], null, 1, { area: "around", atkLv: 50 }),
    // 雙手武器、長棍
    m(319, 4, "棍法二連", "刺、由上而下攻擊", ["thrust", "chop2"], "heavy", 10),
    m(327, 12, "野牛十字斬", "右至左橫向揮打、由上向下揮打", ["swingRL", "chop2"], "heavy", 10),
    m(328, 13, "一開二段", "上揮到下、下揮到上", ["chop2", "rising"], "heavy", 25),
    m(342, 27, "點陣訣", "刺、直踩、左上揮向右下", ["thrust", "stomp", "chop2"], "heavy", 45),
    m(345, 29, "爆旋陀螺", "陀螺式旋轉", ["spin", "spin", "spin"], "heavy", 70, { area: "around" }),
    // 鎗、弩（每下用一發子彈）
    m(346, 30, "集中射擊", "右腳踏前、連開三鎗", ["shoot", "shoot", "shoot"], "gun", 15),
    m(347, 31, "大暴走", "快速左右亂掃", ["burst", "burst", "burst", "burst"], "gun", 30, { area: "cone" }),
    m(357, 0, "弩連射", "連射", ["shoot", "shoot", "shoot"], "gun", 35),
    m(348, 32, "連續射擊", "右手單手開鎗、轉鎗、再開鎗", ["shoot", "shoot"], "gun", 40),
];
const BY_ID = new Map(MOVES.map((x) => [x.id, x]));
export const moveDef = (id: unknown): MoveDef | undefined => BY_ID.get(Number(id));

/** 任務學到嘅特技：做完呢個記號就識 */
export const QUEST_MOVES: Record<string, number> = { skill_dasha: 350 };

export const DOJO_NAMES: Record<DojoMaster, string> = { fist: "格鬥師傅", blade: "刀棒師傅", heavy: "重兵器師傅", gun: "鎗械教練" };

// ==================== 武器支援邊啲動作 ====================

const FIST = [301, 302, 303, 304, 316, 317, 318, 320, 322, 323, 324, 325, 326, 336, 337, 338, 340];
const ONE_HAND = [305, 306, 309, 329, 330, 333, 349, 350, 351];
const TWO_HAND = [305, 307, 309, 310, 327, 328, 342, 345];
const BY_ITEM = new Map<number, readonly number[]>();
for (const g of WEAPON_MOVE_GROUPS) for (const no of g.items) BY_ITEM.set(no, g.codes);
// 原裝表入面 M870 散彈鎗寫咗舊編號（AC63、AC113）→ 用返動作表嘅散彈鎗動作
for (const no of [70004, 70007]) BY_ITEM.set(no, [313, 348]);
// 動作表有名、寫明用咩武器，但係武器表冇列出嘅招：跟動作表
const EXTRA: readonly [number, number][] = [[316, 341], [330, 331], [330, 335], [330, 343]];

/** 呢把武器做到邊啲動作（冇武器 = 空手格鬥） */
export function weaponMoves(weaponId: string | undefined | null): readonly number[] {
    const def = originalItem(weaponId);
    let codes: readonly number[] = FIST;
    if (def) {
        codes = BY_ITEM.get(def.no) ?? (def.style === S.SLASH_WEAPON || def.style === S.SWING_WEAPON || def.style === S.OTHER_WEAPON ? ONE_HAND
            : def.style === S.MACHINE_WEAPON ? TWO_HAND : FIST);
    }
    return [...codes, ...EXTRA.filter(([has]) => codes.includes(has)).map(([, id]) => id)];
}

export const canUseMove = (id: number, weaponId: string | undefined | null): boolean => weaponMoves(weaponId).includes(id);

/** 普通攻擊嘅動作（AC301–AC314 等） */
const NORMAL_POSES: Record<number, readonly Pose[]> = {
    301: ["jabL", "jabR"], 302: ["upperR"], 303: ["kickR"], 304: ["stomp"], 305: ["chop"], 306: ["thrust"], 307: ["chop2"], 308: ["spray"],
    309: ["swingRL", "swingLR"], 310: ["swingRL", "swingLR"], 311: ["shoot"], 312: ["burst"], 313: ["shoot"], 314: ["hookR", "hookL"],
    321: ["shoot"], 332: ["shoot"], 334: ["burst"], 339: ["swingRL"], 344: ["thrust"], 356: ["thrust"], 358: ["chop2"], 7: ["chop2"], 10: ["swingRL"],
};
export function normalPoses(weaponId: string | undefined | null): Pose[] {
    const out = weaponMoves(weaponId).flatMap((c) => NORMAL_POSES[c] ?? []);
    return out.length ? out : ["jabR"];
}

// ==================== 特技棒 ====================

/** 儲滿特技棒要幾耐（毫秒） */
export function specialBarMs(level: number, sta: number): number {
    return Math.round((MOVE_RULES.BAR_SIZE / Math.max(MOVE_RULES.BAR_MIN_SPEED, specialBarSpeed(level, sta))) * 1000);
}

// ==================== 威力 ====================

/** Special Attack：成招加埋加幾多傷害（同級普通攻擊大約 15 + 3.9 ×（等級 − 1）） */
export function movePower(def: MoveDef, skillLv = 1): number {
    const lv = def.atkLv ?? def.lv;
    const perStrike = (15 + 3.9 * (lv - 1)) * MOVE_RULES.POWER_PER_STRIKE * (def.area ? MOVE_RULES.AREA_POWER : 1);
    return Math.round(def.steps.length * perStrike * (1 + (Math.max(1, skillLv) - 1) * MOVE_RULES.POWER_PCT_PER_SKILL / 100));
}

/** 特技其中一下：（普通傷害 + Special Attack）平均分落每下；每下各自擲命中同會心 */
export function rollSpecial(a: CombatStats, d: CombatStats, power: number, strikes: number, rand: () => number = Math.random): AttackResult {
    if (rand() >= hitChance(a, d)) return { hit: false, crit: false, damage: 0 };
    const crit = rand() < critChance(a, d);
    const dmg = (baseDamage(a, d, power) / Math.max(1, strikes)) * (crit ? ORIGINAL_RULES.CRIT_MULTIPLIER : 1);
    return { hit: true, crit, damage: Math.max(1, Math.round(dmg)) };
}

// ==================== 存檔 ====================

/** learned = 學咗嘅特技；slots = 快捷鍵（0 = 冇） */
export interface MoveBook { learned: number[]; slots: number[] }

export function normaliseMoves(raw?: unknown): MoveBook {
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<MoveBook>;
    const learned = [...new Set((Array.isArray(r.learned) ? r.learned : []).map(Number))].filter((id) => BY_ID.has(id));
    const seen = new Set<number>();
    const slots = Array.from({ length: MOVE_RULES.SLOTS }, (_, i) => {
        const id = Number(Array.isArray(r.slots) ? r.slots[i] : 0);
        if (!BY_ID.has(id) || seen.has(id)) return 0;
        seen.add(id);
        return id;
    });
    return { learned, slots };
}
