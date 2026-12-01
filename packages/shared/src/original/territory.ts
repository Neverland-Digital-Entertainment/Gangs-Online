/**
 * 原裝勢力範圍（地盤）同守衛（Old_GDD/GamePlay.htm「遊戲目的、勢力範圍、守衞」、「招聘守衛」、「守衛分佈」）
 *
 * - 無主地盤：打低範圍內嘅守衛 NPC 就得到該地盤（守衛防守力奇高，一個人打唔晒）
 * - 社團佔咗之後：地盤有一個守衛 NPC；揸fit人或以上可以再招聘，每塊地盤最多 10 個
 * - 守衛分兩種：被動型（玩家打佢先還手）、主動型（唔係自己社團嘅玩家入咗範圍就打），主動型貴啲
 * - 守衛能力同價錢成正比；招聘咗先存喺社團，要「守衛分佈」先會擺落地盤
 * - 有勢力範圍先可以招聘守衛、先可以發動社戰；已佔地盤只可以靠社戰搶
 */
export type GuardKind = "passive" | "active";
export const GUARD_KIND_NAMES: Record<GuardKind, string> = { passive: "被動型", active: "主動型" };

/** 守衛等級表：價錢越高能力越高（原裝冇數字，暫定；level = 守衛嘅角色等級） */
export const GUARD_TIERS: { tier: number; level: number; price: number }[] = [
    { tier: 1, level: 10, price: 5_000 },
    { tier: 2, level: 20, price: 12_000 },
    { tier: 3, level: 30, price: 25_000 },
    { tier: 4, level: 45, price: 50_000 },
    { tier: 5, level: 60, price: 100_000 },
    { tier: 6, level: 80, price: 200_000 },
];

export const TERRITORY_RULES = {
    MAX_GUARDS: 10,                 // 原裝「每個勢力範圍最多可擁有１０個守衞NPC」（招聘一節寫 5 個，記錄喺問題清單）
    ACTIVE_PRICE_MULTIPLIER: 1.5,   // 主動型比被動型貴
    NEUTRAL_GUARDS: 3,              // 無主地盤嘅守衛數目
    NEUTRAL_GUARD_LEVEL: 40,        // 無主地盤守衛等級（防守力奇高）
    DEFAULT_GUARD_TIER: 1,          // 佔咗地盤之後送嘅預設守衛（被動型）
    GUARD_RESPAWN_MS: 10 * 60_000,  // 平時被打低嘅守衛幾耐之後重生
    GUARD_ATTACK_INTERVAL_MS: 1500, // 主動型守衛出手間隔
    GUARD_POST_RADIUS: 3,           // 守衛崗位離地盤中心幾遠
};

export function guardTier(tier: number) {
    return GUARD_TIERS[Math.min(GUARD_TIERS.length, Math.max(1, Math.floor(tier))) - 1];
}

export function guardPrice(tier: number, kind: GuardKind): number {
    const base = guardTier(tier).price;
    return kind === "active" ? Math.round(base * TERRITORY_RULES.ACTIVE_PRICE_MULTIPLIER) : base;
}

/**
 * 預設地盤（數據庫冇地盤嗰陣用）：街道座標 (u, v) 中心 + 半闊（米）。
 * 中心已喺遊戲入面用射線掃過：中心半徑 5 米都係街面（唔係大廈），守衛崗位喺中心 3 米內；
 * 離禁區候選 38 米以上、離出生點 45 米以上、離醫院 40 米以上、離銀行／櫃員機／大押 22 米以上
 * （避免主動型守衛喺出生點打新手、避免同禁區警察重疊）。
 * 世界座標由 server 用 streetToWorld 計（避免 shared 模組循環 import）。
 */
export interface TerritoryBox { id: string; name: string; u: number; v: number; hu: number; hv: number; }
export const DEFAULT_TERRITORY_BOXES: TerritoryBox[] = [
    { id: "terr_nathan_s", name: "彌敦道南", u: -12, v: -100, hu: 12, hv: 12 },
    { id: "terr_west", name: "西邊橫街", u: -68, v: 12, hu: 12, hv: 12 },
    { id: "terr_se", name: "東南後巷", u: 44, v: -120, hu: 12, hv: 12 },
    { id: "terr_east", name: "東邊後街", u: 52, v: 68, hu: 12, hv: 12 },
    { id: "terr_nathan_n", name: "彌敦道北", u: -16, v: 140, hu: 12, hv: 12 },
];

/** 地盤長方形四個角（街道座標），交俾 streetToWorld 轉世界座標 */
export function territoryBoxCorners(b: TerritoryBox): [number, number][] {
    return [[b.u - b.hu, b.v - b.hv], [b.u + b.hu, b.v - b.hv], [b.u + b.hu, b.v + b.hv], [b.u - b.hu, b.v + b.hv]];
}
