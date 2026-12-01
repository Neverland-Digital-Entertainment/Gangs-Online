/**
 * 原裝職業（Old_GDD/GamePlay.htm「職業」）：普通市民（開始）、古惑仔、警察
 *
 * - 古惑仔、警察要做任務先轉；轉咗唔可以再轉
 * - 古惑仔：入預設社團（原裝係五大社團各自嘅入會劇情）；殺非古惑仔玩家或 NPC 先紅名；職銜 10 級
 * - 警察：只可以攻擊通緝犯；唔可以執地上嘢；只可以用警棍、警鎗；有定時薪金；職銜 15 級
 *
 * 原裝社團名（洪興、東英…）係《古惑仔》漫畫授權內容，Gangs Online 唔可以用，換咗原創名（見問題清單）。
 */
import { nameOf } from "./names.js";

export type Profession = "citizen" | "triad" | "police";

export const PROFESSION_NAMES: Record<Profession, string> = { citizen: "普通市民", triad: "古惑仔", police: "警察" };

/** 五個預設社團（原裝五大社團嘅位置；名由 docs/original-names.csv 決定，見 names.ts） */
export const DEFAULT_SOCIETIES: readonly { id: string; name: string; nameKey: string }[] = [
    { id: "yiwo", name: nameOf("soc_hn"), nameKey: "soc_hn" },
    { id: "donglyun", name: nameOf("soc_ty"), nameKey: "soc_ty" },
    { id: "hungsing", name: nameOf("soc_ht"), nameKey: "soc_ht" },
    { id: "fukyi", name: nameOf("soc_lf"), nameKey: "soc_lf" },
    { id: "seihoi", name: nameOf("soc_ts"), nameKey: "soc_ts" },
];

/** 原裝古惑仔職銜（低 → 高）同人數上限（每個社團）；0 = 唔限 */
export const TRIAD_RANKS = [
    { name: "會員", limit: 0 }, { name: "合子", limit: 200 }, { name: "三索", limit: 100 },
    { name: "草頭", limit: 60 }, { name: "金牌打手", limit: 30 }, { name: "揸fit人", limit: 12 },
    { name: "紅花帥", limit: 6 }, { name: "白先生", limit: 3 }, { name: "管數人", limit: 2 }, { name: "龍頭", limit: 1 },
] as const;

/** 原裝警察職銜（低 → 高）；最高三級原裝由 GM／指定玩家擔任 */
export const POLICE_RANKS = [
    "警員", "高級警員", "警長", "警署警長", "見習督察", "督察", "高級督察", "總督察",
    "警司", "高級警司", "總警司", "警務處助理處長", "警務處高級助理處長", "副警務署長", "警務署長",
] as const;

/** 警察可以用嘅武器（原裝：警棍、警鎗） */
export const POLICE_WEAPONS = new Set(["tb_60008", "tb_70010", "tb_70029", "tb_70038"]);

export const PROFESSION_RULES = {
    // ---- 暫定 ----
    POLICE_SALARY_PER_LEVEL: 50,          // 警察薪金：每 SALARY_INTERVAL 發 等級 × $50
    POLICE_SALARY_INTERVAL_MS: 30 * 60_000,
    POLICE_ARRESTS_PER_RANK: 10,          // 每拉 10 個通緝犯升一級（原裝要考試，未做）
    POLICE_MIN_MORAL: 0,                  // 投考警隊要善惡值 ≥ 0、冇通緝
} as const;

/** 顯示用稱號 */
export function professionTitle(role: string, rank: number, citizenTitleText: string): string {
    if (role === "triad") return TRIAD_RANKS[Math.min(Math.max(rank, 0), TRIAD_RANKS.length - 1)].name;
    if (role === "police") return POLICE_RANKS[Math.min(Math.max(rank, 0), POLICE_RANKS.length - 1)];
    return citizenTitleText;
}

/**
 * 原裝警察細節（Old_GDD/GamePlay.htm「警察」、「善惡值」）
 * - 每天可搜身十次，搜到違禁品即時沒收，對方會收到訊息
 * - 可到監獄放犯，但放咗犯人會直接降職
 * - 善惡值係正數：保釋已入獄同伴嘅價錢平啲（數值越高越平）
 * - 社團頻道會變為警隊頻道
 */
export const POLICE_EXTRA_RULES = {
    FRISK_PER_DAY: 10,
    FRISK_RANGE: 3,
    CONTRABAND_CATS: ["鎗械", "子彈"],     // 暫定：非警察配槍嘅鎗同子彈
    BAIL_PER_MINUTE: 200,                   // 暫定：保釋金 = 剩餘分鐘 × $200
    BAIL_MAX_DISCOUNT: 0.5,                 // 暫定：善惡值 +9999 減一半
};

export function bailPrice(remainingMs: number, bailerMoral: number): number {
    const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
    const discount = Math.min(POLICE_EXTRA_RULES.BAIL_MAX_DISCOUNT, Math.max(0, bailerMoral) / 9999 * POLICE_EXTRA_RULES.BAIL_MAX_DISCOUNT);
    return Math.ceil(minutes * POLICE_EXTRA_RULES.BAIL_PER_MINUTE * (1 - discount));
}
