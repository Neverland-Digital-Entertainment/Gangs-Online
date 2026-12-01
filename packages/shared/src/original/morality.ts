/**
 * 原裝善惡值、通緝、稱號、監禁、賞金（Old_GDD/GamePlay.htm「職業」「善惡值」「警察」）
 *
 * - 善惡值 −9999 至 +9999；殺 NPC 或玩家 −5（指定 NPC 除外：Gangs Online 當街頭古惑仔／守衛係可以打嘅）；殺警察 −50
 * - 通緝（紅名）：殺無辜玩家或者市民／警察 NPC；出獄先清
 * - 善惡值 ≤ −1000 或者通緝：警察出動追捕，先追善惡值最低嗰個
 * - 被警察打低：坐監，最少 5 分鐘、最多 15 分鐘（視善惡值）
 * - 市民打低通緝犯有獎金
 * 企劃書冇寫嘅數字（稱號門檻、刑期換算、獎金）用 MORAL_RULES 暫定，見 docs/original-port-questions.md
 */
export const MORAL_RULES = {
    MIN: -9999,
    MAX: 9999,
    KILL_PENALTY: 5,
    KILL_POLICE_PENALTY: 50,
    POLICE_CHASE_MORAL: -1000,
    PRISON_MIN_MS: 5 * 60_000,
    PRISON_MAX_MS: 15 * 60_000,
    // ---- 暫定 ----
    BOUNTY_PER_LEVEL: 50,          // 市民打低通緝犯：獎金 = 對方等級 × 50
    POLICE_PER_CHASE: 2,           // 每次出動幾多個警察
    POLICE_DROP_CHANCE: 0.01,      // 殺警察 1% 跌警棍或警鎗（原裝）
} as const;

export function clampMoral(v: number): number {
    return Math.max(MORAL_RULES.MIN, Math.min(MORAL_RULES.MAX, Math.round(v)));
}

/** 市民稱號（原裝：良好市民→…→香港領袖；警司警誡犯→…→頭號重犯）；門檻暫定 */
const GOOD_TITLES: [number, string][] = [[8000, "香港領袖"], [5000, "太平紳士"], [3000, "傑出青年"], [1500, "模範市民"], [500, "良好市民"]];
const BAD_TITLES: [number, string][] = [[-8000, "頭號重犯"], [-5000, "通緝犯"], [-3000, "嚴重罪犯"], [-1000, "罪犯"], [-100, "警司警誡犯"]];

export function citizenTitle(moral: number): string {
    for (const [min, t] of GOOD_TITLES) if (moral >= min) return t;
    for (const [max, t] of BAD_TITLES) if (moral <= max) return t;
    return "普通市民";
}

/** 刑期：善惡值 −1000 或以上 5 分鐘，跌到 −10000 時 15 分鐘，中間線性 */
export function prisonMs(moral: number): number {
    const extra = Math.max(0, -moral - 1000) / 9000;
    const ms = MORAL_RULES.PRISON_MIN_MS + extra * (MORAL_RULES.PRISON_MAX_MS - MORAL_RULES.PRISON_MIN_MS);
    return Math.round(Math.min(MORAL_RULES.PRISON_MAX_MS, ms));
}

/** 警察會唔會追呢個玩家 */
export function policeWillChase(moral: number, wanted: boolean): boolean {
    return wanted || moral <= MORAL_RULES.POLICE_CHASE_MORAL;
}
