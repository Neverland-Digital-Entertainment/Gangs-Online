/**
 * 原裝神打（Old_GDD/Interior.html「廟宇」、GamePlay.htm 技能「神打」）
 *
 * - 請神靈上身幫助戰鬥；一定要有「香」、神靈嘅肖像同符水，全部向廟祝買
 * - 關公：攻擊 +10%、防禦 +5%、敏捷 −10%
 * - 孫悟空：攻擊 +10%、防禦 −10%、敏捷 +5%
 * - 哪叱：攻擊 +5%、防禦 −5%、敏捷 +10%
 * - 神打等級越高成功率越高；用神打就有技能經驗；八掛飾物減少神打攻擊
 *
 * 原裝冇寫低：成功率數值、上身幾耐、道具價錢 → 暫定（見問題清單）
 */
export type SpiritId = "guan" | "wukong" | "nezha";

export interface SpiritDef { id: SpiritId; name: string; statue: string; atk: number; def: number; parry: number; color: string }

export const SPIRITS: readonly SpiritDef[] = [
    { id: "guan", name: "關公", statue: "tb_30102", atk: 10, def: 5, parry: -10, color: "#ff3b2f" },
    { id: "wukong", name: "孫悟空", statue: "tb_30103", atk: 10, def: -10, parry: 5, color: "#ffc22e" },
    { id: "nezha", name: "哪叱", statue: "tb_30104", atk: 5, def: -5, parry: 10, color: "#ff6fc4" },
];
const BY_ID = new Map(SPIRITS.map((s) => [s.id as string, s]));
export const spiritDef = (id: unknown): SpiritDef | undefined => BY_ID.get(String(id ?? ""));

export const INCENSE = "tb_30288";     // 香燭
export const TALISMAN = "tb_20001";    // 符水

export const SPIRIT_RULES = {
    // ---- 暫定 ----
    CAST_MS: 2_000,           // 請神要幾耐
    DURATION_MS: 180_000,     // 上身 3 分鐘
    CHANCE_BASE: 0.5,         // Lv1 成功率
    CHANCE_PER_LEVEL: 0.005,  // 每級 +0.5%
    EXP: 5,                   // 每次請神（成敗都有）
} as const;

/** 廟祝賣嘅嘢（原裝冇寫價錢，暫定） */
export const SPIRIT_PRICES: Record<string, number> = { [INCENSE]: 20, [TALISMAN]: 50, tb_30102: 500, tb_30103: 500, tb_30104: 500 };

export function spiritChance(lv: number): number {
    return Math.min(0.99, SPIRIT_RULES.CHANCE_BASE + (Math.max(1, lv) - 1) * SPIRIT_RULES.CHANCE_PER_LEVEL);
}

/** 神靈加減講一句 */
export function describeSpirit(s: SpiritDef): string {
    const n = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v)}%`;
    return `攻擊 ${n(s.atk)}、防禦 ${n(s.def)}、敏捷 ${n(s.parry)}`;
}
