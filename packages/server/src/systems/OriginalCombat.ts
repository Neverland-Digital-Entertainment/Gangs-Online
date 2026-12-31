/**
 * 原裝戰鬥同成長（伺服器端）：將 shared/original/formulas.ts 接上 Player / Enemy
 *
 * - 玩家：五項屬性（str/sta/sc/parry/force）+ 等級 + 武器加成（暫時用 Phase 21 武器嘅 attackBonus 當武器攻擊；
 *   其他裝備加成等裝備系統做好先加）
 * - 敵人／NPC：當試算表「標準角色」（每項 = 29 + 等級）
 * - 升級：試算表累計經驗表；每級 +能力點、HP = 該級 HP 上限、氣 + (CON + 耐力)/2
 */
import { Player, Enemy } from "../rooms/schema/GameState";
import {
    CombatStats, AttackResult, ORIGINAL_MODELS, ORIGINAL_RULES,
    rollAttack, standardStats, maxHpForLevel, startingMaxVp, vpGainOnLevel, expToLevelUp, killExp,
    isRanged, isFirearm, loadedAmmo, skillAttackPct, spiritDef, rollSpecial,
} from "@gangs-online/shared";
import { equipmentBonus } from "./OriginalItems";

export type StatKey = "str" | "sta" | "sc" | "parry" | "force";
export const STAT_KEYS: StatKey[] = ["str", "sta", "sc", "parry", "force"];

export function playerStats(p: Player): CombatStats {
    const b = equipmentBonus(p);
    // 冇裝原裝武器時，沿用 Phase 21 武器（強化系統）嘅攻擊加成當武器攻擊
    const weapon = p.equipment.get("weapon");
    const now = Date.now();
    const s: CombatStats = {
        level: p.level,
        str: p.str + (p.buffs.atkUntil > now ? p.buffs.atk : 0),
        sta: p.sta + (p.buffs.defUntil > now ? p.buffs.def : 0),
        sc: p.sc, parry: p.parry, force: p.force,
        ...b,
        weaAtk: weapon ? b.weaAtk : (p.attackBonus || 0),
    };
    // 自製藥：隨機一項能力 +%、另一項 −%
    if (p.pill && p.pill.until > now) {
        s[p.pill.up] *= 1 + p.pill.pct / 100;
        s[p.pill.down] *= 1 - p.pill.pct / 100;
    }
    // 原裝武器技能：等級越高攻擊力越強
    s.atkPct = skillAttackPct(p.skills, activeWeaponId(p));
    // 原裝神打：神靈上身
    const god = spiritDef(p.spirit);
    if (god) {
        s.possessed = true;
        s.atkPct += god.atk;
        s.defPct = god.def;
        s.parry *= 1 + god.parry / 100;
    }
    // 原裝鎗、弩：攻擊力要計子彈；冇子彈就當赤手空拳
    if (isRanged(weapon?.baseId)) {
        const ammo = loadedAmmo(p);
        if (ammo) {
            s.weaAtk = b.weaAtk + (ammo.def.atk ?? 0);
            s.atkPct += ammo.def.atk2 ?? 0;
            s.firearm = isFirearm(weapon!.baseId);
        } else {
            s.weaAtk = 0;
        }
    }
    return s;
}

/** 而家真係用緊嘅武器（鎗冇子彈 = 空手） */
export function activeWeaponId(p: Player): string | undefined {
    const id = p.equipment.get("weapon")?.baseId;
    return isRanged(id) && !loadedAmmo(p) ? undefined : id;
}

export function enemyStats(e: Enemy): CombatStats {
    return standardStats(Math.max(1, e.level || 1));
}

export const playerHitsPlayer = (a: Player, d: Player): AttackResult => rollAttack(playerStats(a), playerStats(d));
export const playerHitsEnemy = (a: Player, e: Enemy): AttackResult => rollAttack(playerStats(a), enemyStats(e));
/** 特技其中一下（shared/original/moves.ts） */
export const specialHitsPlayer = (a: Player, d: Player, power: number, n: number): AttackResult => rollSpecial(playerStats(a), playerStats(d), power, n);
export const specialHitsEnemy = (a: Player, e: Enemy, power: number, n: number): AttackResult => rollSpecial(playerStats(a), enemyStats(e), power, n);
export const enemyHitsPlayer = (e: Enemy, d: Player): AttackResult => rollAttack(enemyStats(e), playerStats(d));

/** 新角色：用 Model.2GC 模板嘅起始屬性同能力點數 */
export function initOriginalStats(p: Player, modelId: string = ORIGINAL_RULES.DEFAULT_MODEL): void {
    const m = ORIGINAL_MODELS[modelId] ?? ORIGINAL_MODELS[ORIGINAL_RULES.DEFAULT_MODEL];
    p.modelId = ORIGINAL_MODELS[modelId] ? modelId : ORIGINAL_RULES.DEFAULT_MODEL;
    p.str = m.atk;
    p.sta = m.def;
    p.sc = m.sc;
    p.parry = m.parry;
    p.force = m.force;
    p.statPoints = m.point;
    p.level = 1;
    p.xp = 0;
    p.maxXp = expToLevelUp(1);
    p.maxHp = maxHpForLevel(1);
    p.hp = p.maxHp;
    p.maxVp = startingMaxVp(p.sta);
    p.vp = p.maxVp;
}

/**
 * 舊存檔（未有原裝屬性）：按模板補屬性，按等級補返每級能力點；HP、經驗上限按原裝表重計。
 * 舊經驗係「今級進度」（每級歸零），換成原裝累計制：上一級上限 + 舊進度。
 */
export function migrateToOriginal(p: Player): void {
    const level = Math.min(Math.max(1, p.level || 1), ORIGINAL_RULES.MAX_LEVEL);
    const oldProgress = p.xp || 0;
    initOriginalStats(p);
    p.level = level;
    p.statPoints += (level - 1) * ORIGINAL_RULES.STAT_POINTS_PER_LEVEL;
    p.maxHp = maxHpForLevel(level);
    p.hp = p.maxHp;
    let vp = startingMaxVp(p.sta);
    for (let l = 2; l <= level; l++) vp += vpGainOnLevel(l, p.sta);
    p.maxVp = Math.round(vp);
    p.vp = p.maxVp;
    const floor = level <= 1 ? 0 : expToLevelUp(level - 1);
    p.xp = Math.min(floor + oldProgress, expToLevelUp(level) - 1);
    p.maxXp = expToLevelUp(level);
}

/** 加經驗（累計制），夠就連升；回傳升咗去邊級（冇升級回傳 null） */
export function gainExp(p: Player, amount: number): number | null {
    if (amount <= 0 || p.level >= ORIGINAL_RULES.MAX_LEVEL) return null;
    p.xp += Math.round(amount);
    let leveled = false;
    while (p.level < ORIGINAL_RULES.MAX_LEVEL && p.xp >= expToLevelUp(p.level)) {
        p.level++;
        p.statPoints += ORIGINAL_RULES.STAT_POINTS_PER_LEVEL;
        p.maxHp = maxHpForLevel(p.level);
        p.maxVp = Math.round(p.maxVp + vpGainOnLevel(p.level, p.sta));
        leveled = true;
    }
    p.maxXp = expToLevelUp(p.level);
    if (leveled) {
        // 升級回滿 HP、氣（沿用 Gangs Online 做法；原裝企劃冇寫）
        p.hp = p.maxHp;
        p.vp = p.maxVp;
        return p.level;
    }
    return null;
}

// 原裝傳銷：手下打鬥攞經驗，上線分成（OriginalDownline 註冊）
let fightExpHook: ((p: Player, amount: number) => void) | null = null;
export function setFightExpHook(fn: (p: Player, amount: number) => void): void { fightExpHook = fn; }
export function notifyFightExp(p: Player, amount: number): void { fightExpHook?.(p, amount); }

/** 打鬥經驗（殺 NPC／玩家／守衛）：加經驗，再通知傳銷系統 */
export function gainFightExp(p: Player, amount: number): number | null {
    const lv = gainExp(p, amount);
    notifyFightExp(p, amount);
    return lv;
}

/** 打低敵人／玩家攞幾多經驗（原裝等級差表；打玩家 +10%） */
export function expForKill(killer: Player, targetLevel: number, targetIsPlayer: boolean): number {
    return killExp(killer.level, Math.max(1, targetLevel || 1), targetIsPlayer);
}

/** 分配能力點；回傳錯誤訊息或 null */
export function allocateStat(p: Player, stat: string, amount: number): string | null {
    if (!STAT_KEYS.includes(stat as StatKey)) return "冇呢項屬性";
    const n = Math.floor(amount);
    if (!(n > 0)) return "點數要大過 0";
    if (n > p.statPoints) return `能力點數唔夠（剩 ${p.statPoints}）`;
    p[stat as StatKey] += n;
    p.statPoints -= n;
    return null;
}

/** 戰鬥字（client 喺目標頭頂顯示）：Miss、會心、扣血數 */
export function combatText(r: AttackResult): string {
    if (!r.hit) return "Miss";
    return r.crit ? `會心 -${r.damage}` : `-${r.damage}`;
}
