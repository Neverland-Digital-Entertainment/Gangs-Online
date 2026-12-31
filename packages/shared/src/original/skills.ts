/**
 * 原裝十二項技能（Old_GDD/GamePlay.htm「狀態、技能、裝備」、「道具合成」）
 *
 * - 每項技能有自己嘅經驗同等級；升級要「技能等級 × 20」經驗
 * - 格鬥、斬劈、揮打、械武：用嗰系武器攻擊就有經驗，等級越高攻擊力越強
 * - 急救：救醒倒地隊友，等級越高越快
 * - 縫紉、製藥、電腦、金工木工、機械：要先完成小遊戲學識（training.ts）
 * - 合成：成功 +1、失敗 +2（失敗乃成功之母）
 * - 每個職業有擅長嘅技能，得到嘅經驗較多
 */
import { ITEM_STYLE as S, originalItem } from "./items.js";

export type SkillId =
    | "fist" | "slash" | "swing" | "machine" | "firstaid" | "sewing"
    | "cooking" | "pharmacy" | "computer" | "smith" | "mechanic" | "spirit";

export interface SkillDef { id: SkillId; name: string; desc: string; learn: boolean }

/** learn = 要完成小遊戲先學識（未學識係 0 級） */
export const SKILLS: readonly SkillDef[] = [
    { id: "fist", name: "格鬥技巧", desc: "空手或者用格鬥武器攻擊", learn: false },
    { id: "slash", name: "斬劈技巧", desc: "用刀、斧頭攻擊", learn: false },
    { id: "swing", name: "揮打技巧", desc: "用棍、鎚攻擊", learn: false },
    { id: "machine", name: "械武技巧", desc: "用電棒、電鋸、鎗攻擊", learn: false },
    { id: "firstaid", name: "急救", desc: "社團戰救醒倒地隊友，等級越高越快", learn: false },
    { id: "sewing", name: "縫紉", desc: "整手裝備、衫、鞋", learn: true },
    { id: "cooking", name: "廚藝", desc: "整食物", learn: false },
    { id: "pharmacy", name: "製藥", desc: "整藥", learn: true },
    { id: "computer", name: "電腦", desc: "砌電腦、入侵股票行", learn: true },
    { id: "smith", name: "金工木工", desc: "整武器、眼鏡、飾物", learn: true },
    { id: "mechanic", name: "機械", desc: "整器械武器", learn: true },
    { id: "spirit", name: "神打", desc: "請神上身幫手打，等級越高越容易成功", learn: false },
];
const DEF = new Map(SKILLS.map((s) => [s.id, s]));
export const skillDef = (id: string | undefined | null): SkillDef | undefined => DEF.get(id as SkillId);
export const isCombatSkill = (id: SkillId): boolean => id === "fist" || id === "slash" || id === "swing" || id === "machine";

export const SKILL_RULES = {
    // ---- 原裝 ----
    EXP_PER_LEVEL: 20,          // 升級要 等級 × 20
    CRAFT_SUCCESS_EXP: 1,
    CRAFT_FAIL_EXP: 2,
    MAX_LEVEL: 99,              // 合成配方最高寫到 Lv99
    // ---- 暫定 ----
    HIT_EXP: 1,                 // 打中一下
    REVIVE_EXP: 5,              // 救醒一個隊友
    FAVOUR_RATE: 1.5,           // 擅長技能經驗倍數（原裝淨係寫「較多」）
    ATTACK_PCT_PER_LEVEL: 0.5,  // 武器技能每高一級，攻擊力 +0.5%
    REVIVE_MS_MAX: 10_000,      // 急救 Lv1 要幾耐
    REVIVE_MS_MIN: 2_000,       // 急救滿級要幾耐
} as const;

/** 各職業擅長嘅技能（原裝） */
export const FAVOURED_SKILLS: Record<string, readonly SkillId[]> = {
    citizen: ["mechanic", "sewing", "cooking", "pharmacy"],
    triad: ["slash", "swing", "smith", "spirit"],
    police: ["fist", "machine", "computer", "firstaid"],
};

export interface SkillState { lv: number; exp: number }
export type SkillBook = Record<SkillId, SkillState>;

/** 由存檔還原；冇嘅、壞嘅用新角色嘅起始值 */
export function normaliseSkills(raw?: unknown): SkillBook {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, Partial<SkillState>>;
    const book = {} as SkillBook;
    for (const s of SKILLS) {
        const r = src[s.id];
        const min = s.learn ? 0 : 1;
        const lv = Math.floor(Number(r?.lv));
        const exp = Number(r?.exp);
        book[s.id] = {
            lv: Number.isFinite(lv) ? Math.min(SKILL_RULES.MAX_LEVEL, Math.max(min, lv)) : min,
            exp: Number.isFinite(exp) && exp > 0 ? exp : 0,
        };
    }
    return book;
}

/** 由呢級升上一級要幾多經驗；滿級 Infinity */
export function skillExpToNext(lv: number): number {
    return lv >= SKILL_RULES.MAX_LEVEL ? Infinity : Math.max(1, lv) * SKILL_RULES.EXP_PER_LEVEL;
}

/** 加技能經驗（未學識唔加；擅長有加成）；回傳升咗去邊級，冇升級回傳 null */
export function addSkillExp(book: SkillBook, id: SkillId, amount: number, role?: string): number | null {
    const s = book[id];
    if (!s || s.lv < 1 || !(amount > 0) || s.lv >= SKILL_RULES.MAX_LEVEL) return null;
    s.exp += amount * (FAVOURED_SKILLS[role ?? ""]?.includes(id) ? SKILL_RULES.FAVOUR_RATE : 1);
    let up = false;
    while (s.exp >= skillExpToNext(s.lv)) {
        s.exp -= skillExpToNext(s.lv);
        s.lv++;
        up = true;
    }
    if (s.lv >= SKILL_RULES.MAX_LEVEL) s.exp = 0;
    return up ? s.lv : null;
}

/** 用緊呢把武器係練邊項技能（冇武器 = 格鬥） */
export function weaponSkillOf(weaponId: string | undefined | null): SkillId {
    switch (originalItem(weaponId)?.style) {
        case S.SLASH_WEAPON: return "slash";
        case S.SWING_WEAPON: return "swing";
        case S.MACHINE_WEAPON: case S.OTHER_WEAPON: case S.GUN: return "machine";
        default: return "fist";
    }
}

/** 武器技能令攻擊力加幾多 %（Lv1 = 0） */
export function skillAttackPct(book: SkillBook | undefined, weaponId: string | undefined | null): number {
    const lv = book?.[weaponSkillOf(weaponId)]?.lv ?? 1;
    return Math.max(0, lv - 1) * SKILL_RULES.ATTACK_PCT_PER_LEVEL;
}

/** 急救一個人要幾耐（毫秒） */
export function reviveMs(lv: number): number {
    const t = (Math.min(SKILL_RULES.MAX_LEVEL, Math.max(1, lv)) - 1) / (SKILL_RULES.MAX_LEVEL - 1);
    return Math.round(SKILL_RULES.REVIVE_MS_MAX + (SKILL_RULES.REVIVE_MS_MIN - SKILL_RULES.REVIVE_MS_MAX) * t);
}
