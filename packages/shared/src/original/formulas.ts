/**
 * 原裝《古惑仔Online》戰鬥、成長公式
 *
 * 來源：Old_GDD/GameSystem.html（方程式）、Old_GDD/formula.xls（逐級試算表）、原裝 client 狀態欄（0x112d）。
 * 原裝伺服器已經冇咗，所以公式以企劃書為準；企劃書冇寫嘅細節用 ORIGINAL_RULES 入面嘅預設值，
 * 每個預設都喺 docs/original-port-questions.md 有記錄，等擁有人確認。
 *
 * 屬性（出街 client 狀態欄同 Model.2GC 一樣，五項 + 能力點數）：
 *   str   攻擊力／力量（ATK）     sta   防守力／耐力（DEF）
 *   sc    命中（SC）              parry 敏捷（PARRY／DEX）
 *   force 爆炸力（FORCE）
 * 企劃書另有「體力 CON」，出街 client 冇顯示；照試算表當隱藏值，每級自動 +1（CON = 29 + 等級）。
 */
import { MAX_EXP } from "./data.js";

export const ORIGINAL_RULES = {
    MAX_LEVEL: 300,
    BASE_HP: 207,               // 試算表 P.LV HP（第 1 級前）
    BASE_VP: 207,               // 試算表 P.LV VIT（第 1 級前）
    HIT_MIN: 0.10, HIT_MAX: 0.99,
    CRIT_MIN: 0.10, CRIT_MAX: 0.99,
    SPECIAL_BAR_MAX: 400,
    // ---- 企劃書冇寫、暫定（見問題清單）----
    CRIT_MULTIPLIER: 1.5,       // 會心一擊傷害倍數
    STAT_POINTS_PER_LEVEL: 5,   // 每升一級畀幾多能力點（試算表每級五項屬性各 +1）
    KILLS_PER_LEVEL: 10,        // 打同級敵人大約幾多隻升一級（決定每隻嘅基本經驗）
    DEFAULT_MODEL: "900",       // 未有創角畫面之前，新角色用嘅模板
} as const;

/** 戰鬥用屬性：基本五項 + 等級 + 武器（WEA_）同其他裝備（EQ_）加成 */
export interface CombatStats {
    level: number;
    str: number; sta: number; sc: number; parry: number; force: number;
    weaAtk?: number; weaDef?: number; weaSc?: number; weaParry?: number; weaForce?: number;
    atkPct?: number;            // 真子彈、武器技能、神打：攻擊力 +%
    defPct?: number;            // 神打：防守力 +%
    possessed?: boolean;        // 神打上身緊（對方八掛有效）
    godResist?: number;         // 八掛：神打攻擊 −%（原裝表係負數）
    firearm?: boolean;          // 用緊火器（對方避彈衣有效）
    gunResist?: number;         // 避彈衣：鎗械傷害 −%（原裝表係負數）
    eqAtk?: number; eqDef?: number; eqSc?: number; eqParry?: number; eqForce?: number;
}

/** 隱藏體力 CON：試算表每級 +1，第 1 級 30 */
export function hiddenCon(level: number): number {
    return 29 + level;
}

/** 生命上限：207 + 每級加 CON × 1.5（第 1 級 252、第 100 級 12132） */
export function maxHpForLevel(level: number): number {
    const sumCon = 29 * level + (level * (level + 1)) / 2;
    return Math.round(ORIGINAL_RULES.BASE_HP + 1.5 * sumCon);
}

/** 升一級加幾多氣（VP）：(CON + 耐力) / 2 */
export function vpGainOnLevel(level: number, sta: number): number {
    return (hiddenCon(level) + sta) / 2;
}

/** 第 1 級嘅氣上限 */
export function startingMaxVp(sta: number): number {
    return Math.round(ORIGINAL_RULES.BASE_VP + vpGainOnLevel(1, sta));
}

/** 攻擊力（隱藏）ATK2 = 力量×1.5 + 武器攻擊/2 + 裝備攻擊/8 + 等級；真子彈再 +% */
export function attackPower(s: CombatStats): number {
    return (s.str * 1.5 + (s.weaAtk ?? 0) / 2 + (s.eqAtk ?? 0) / 8 + s.level) * (1 + (s.atkPct ?? 0) / 100);
}

/** 防守力（隱藏）DEF2 = (耐力×1.2 + 武器防守/1.5 + 裝備防守×1.5 + 等級) / 1.5 */
export function defencePower(s: CombatStats): number {
    return (s.sta * 1.2 + (s.weaDef ?? 0) / 1.5 + (s.eqDef ?? 0) * 1.5 + s.level) / 1.5 * (1 + (s.defPct ?? 0) / 100);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 命中率 SC2（10%–99%）：(攻方命中 − 守方敏捷 + 80 + (守方等級 − 攻方等級)/100) / 100 */
export function hitChance(a: CombatStats, d: CombatStats): number {
    const atk = a.sc + (a.weaSc ?? 0) / 10 + (a.eqSc ?? 0) / 10;
    const def = d.parry + (d.weaParry ?? 0) / 10 + (d.eqParry ?? 0) / 10;
    return clamp((atk - def + 80 + (d.level - a.level) / 100) / 100, ORIGINAL_RULES.HIT_MIN, ORIGINAL_RULES.HIT_MAX);
}

/** 會心一擊率 FORCE2（10%–99%）：(攻方爆炸力 − 守方爆炸力 + 10 + 守方等級×1.9 − 攻方等級×1.9) / 100 */
export function critChance(a: CombatStats, d: CombatStats): number {
    const fa = a.force + (a.weaForce ?? 0) / 10 + (a.eqForce ?? 0) / 10;
    const fd = d.force + (d.weaForce ?? 0) / 10 + (d.eqForce ?? 0) / 10;
    return clamp((fa - fd + 10 + d.level * 1.9 - a.level * 1.9) / 100, ORIGINAL_RULES.CRIT_MIN, ORIGINAL_RULES.CRIT_MAX);
}

/** 基本傷害 DMG = ((攻方 ATK2×0.3) − (守方 DEF2×0.1) + 攻方等級×1.7) × 1.7 + Special Attack（最少 1） */
export function baseDamage(a: CombatStats, d: CombatStats, special = 0): number {
    let dmg = Math.max(1, (attackPower(a) * 0.3 - defencePower(d) * 0.1 + a.level * 1.7) * 1.7) + special;
    if (a.firearm) dmg *= 1 + (d.gunResist ?? 0) / 100;
    if (a.possessed) dmg *= 1 + (d.godResist ?? 0) / 100;
    return Math.max(1, dmg);
}

export interface AttackResult { hit: boolean; crit: boolean; damage: number; }

/** 一下攻擊：先擲命中，再擲會心；rand 可以傳入固定值方便測試 */
export function rollAttack(a: CombatStats, d: CombatStats, rand: () => number = Math.random): AttackResult {
    if (rand() >= hitChance(a, d)) return { hit: false, crit: false, damage: 0 };
    const crit = rand() < critChance(a, d);
    const dmg = baseDamage(a, d) * (crit ? ORIGINAL_RULES.CRIT_MULTIPLIER : 1);
    return { hit: true, crit, damage: Math.max(1, Math.round(dmg)) };
}

/** 負重上限 = (CON + 力量)×0.82 + 等級×1.53 */
export function maxWeight(level: number, str: number): number {
    return Math.round((hiddenCon(level) + str) * 0.82 + level * 1.53);
}

/** 特技棒速度 = (CON + 耐力)/1.5 − 等級×1.3（上限 400） */
export function specialBarSpeed(level: number, sta: number): number {
    return Math.min(ORIGINAL_RULES.SPECIAL_BAR_MAX, (hiddenCon(level) + sta) / 1.5 - level * 1.3);
}

/** 第 level 級要累積到幾多經驗先升級（試算表 MAX_EXP）；滿級回傳 Infinity */
export function expToLevelUp(level: number): number {
    if (level >= ORIGINAL_RULES.MAX_LEVEL) return Infinity;
    return MAX_EXP[level - 1];
}

/** 第 level 級本身要嘅經驗（今級上限 − 上級上限） */
export function expForThisLevel(level: number): number {
    const lo = level <= 1 ? 0 : MAX_EXP[level - 2];
    return MAX_EXP[Math.min(level, ORIGINAL_RULES.MAX_LEVEL) - 1] - lo;
}

/** 經驗按等級差調整（原裝表）：對方高六級或以上 +10% … 低六級或以下 −60% */
export function expLevelModifier(killerLevel: number, targetLevel: number): number {
    const diff = targetLevel - killerLevel;
    if (diff >= 6) return 1.10;
    const higher = [1.00, 1.01, 1.03, 1.05, 1.07, 1.09];
    if (diff >= 0) return higher[diff];
    const lower = Math.min(6, -diff);
    return 1 - lower * 0.10;
}

/** 打低一個等級 targetLevel 嘅對手攞幾多經驗（打玩家多 10%） */
export function killExp(killerLevel: number, targetLevel: number, targetIsPlayer: boolean): number {
    const base = expForThisLevel(Math.max(1, Math.min(targetLevel, ORIGINAL_RULES.MAX_LEVEL))) / ORIGINAL_RULES.KILLS_PER_LEVEL;
    const mod = expLevelModifier(killerLevel, targetLevel) * (targetIsPlayer ? 1.10 : 1);
    return Math.max(1, Math.round(base * mod));
}

/**
 * NPC／敵人冇自己嘅屬性：當佢係「標準角色」——第 1 級 = 16 個原裝模板（Model.2GC）嘅平均值
 * （唔計自由能力點），之後每級每項 +1，冇裝備。
 * 企劃試算表第 1 級每項 30，但出街模板只有 9–19；用試算表數會令同級敵人遠強過玩家，所以跟出街比例。
 */
export const STANDARD_BASE = { str: 18, sta: 14, sc: 11, parry: 7, force: 9 } as const;

export function standardStats(level: number): CombatStats {
    const g = Math.max(0, level - 1);
    return {
        level,
        str: STANDARD_BASE.str + g, sta: STANDARD_BASE.sta + g, sc: STANDARD_BASE.sc + g,
        parry: STANDARD_BASE.parry + g, force: STANDARD_BASE.force + g,
    };
}
