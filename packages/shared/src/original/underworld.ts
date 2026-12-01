/**
 * 原裝街頭玩法：新手禮物、追殺令、收保護費、六合彩
 * （Old_GDD/GameIntro.htm、GamePlay.htm「追殺令」「賺錢途徑 — 六合彩」、MoneyMission.htm「收保護費」）
 *
 * - 新手：「玩家登記後可以獲得一件隨機的武器及金錢」
 * - 追殺令：古惑仔去 NPC 處發追殺令（目標名、酬金）或者執行追殺任務；執行追殺任務殺人唔會被通緝
 * - 收保護費：$10–$10,000，每 $10 一個單位，每收 $10 扣一點善惡值；對象係舖頭入面嘅人
 * - 六合彩：每日晚上七點搞珠；去博彩會買彩票（揀 6 個號碼）；得獎者攞彩票返博彩會攞獎金
 * 數字冇寫嘅係暫定（記錄喺問題清單）。
 */

export const STARTER_KIT = {
    MONEY: 500,                                                     // 暫定
    WEAPONS: ["tb_40001", "tb_50001", "tb_60004", "tb_80001"],      // 鐵指環、小刀、木棒、殺蟲水（原裝 Lv1、$50 普通武器）
};

export const BOUNTY_RULES = {
    MIN_REWARD: 100,                // 暫定
    EXPIRE_MS: 24 * 3600_000,       // 暫定：一日冇人殺到就退錢
    NPC_RANGE: 4,                   // 要行近 NPC 幾多米
};

export const PROTECTION_RULES = {
    MIN: 10,
    MAX: 10_000,
    UNIT: 10,                       // 每 $10 扣 1 點善惡值
    COOLDOWN_MS: 60 * 60_000,       // 暫定：同一間舖一個鐘收一次
    NPC_RANGE: 4,
};

export const MARK6_RULES = {
    DRAW_HOUR: 19,                  // 每日晚上七點搞珠（香港時間）
    PRICE: 10,                      // 暫定：一注 $10
    PICK: 6,
    MAX_NUMBER: 49,
    TICKET_BASE_ID: "mark6_ticket",
};

/** 六合彩獎金（暫定，照香港六合彩獎級，獎金固定） */
export const MARK6_PRIZES: { name: string; match: number; special: boolean; prize: number }[] = [
    { name: "頭獎", match: 6, special: false, prize: 1_000_000 },
    { name: "二獎", match: 5, special: true, prize: 200_000 },
    { name: "三獎", match: 5, special: false, prize: 20_000 },
    { name: "四獎", match: 4, special: true, prize: 9_600 },
    { name: "五獎", match: 4, special: false, prize: 640 },
    { name: "六獎", match: 3, special: true, prize: 320 },
    { name: "七獎", match: 3, special: false, prize: 40 },
];

/** 對獎：回傳獎級（冇中就 null） */
export function mark6Prize(picked: number[], drawn: number[], special: number): { name: string; prize: number } | null {
    const match = picked.filter((n) => drawn.includes(n)).length;
    const hasSpecial = picked.includes(special);
    for (const p of MARK6_PRIZES) {
        if (match === p.match && (!p.special || hasSpecial)) return { name: p.name, prize: p.prize };
    }
    return null;
}

/** 彩票屬於邊一期：香港時間晚上七點前買 = 當日；七點後 = 第二日 */
export function mark6DrawIdFor(now: number): string {
    const hk = new Date(now + 8 * 3600_000);
    if (hk.getUTCHours() >= MARK6_RULES.DRAW_HOUR) hk.setUTCDate(hk.getUTCDate() + 1);
    return hk.toISOString().slice(0, 10);
}
