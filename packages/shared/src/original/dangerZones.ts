/**
 * 原裝禁區（Old_GDD/GameIntro.htm）：「每個小時都有數個區域變成禁區，當中會有警察把守，
 * 如進入禁區會被警察發現而被逮捕」
 *
 * Gangs Online 場景用真實地圖，所以禁區候選地點揀出生點 ±150m 入面嘅真實街口／街段（街道座標 u, v，米）。
 * 避開出生點同醫院（重生點）。
 */
export interface DangerZoneDef { id: string; name: string; u: number; v: number; radius: number; }

export const DANGER_ZONE_RULES = {
    PERIOD_MS: 60 * 60_000,     // 每個鐘轉一次（原裝）
    ACTIVE_COUNT: 2,            // 每輪幾多個禁區（暫定）
    GRACE_MS: 10_000,           // 行入禁區幾耐唔走就被捕（暫定；原裝係即捕）
    GUARD_LEVEL: 10,            // 把守警察等級（暫定）
    GUARDS_PER_ZONE: 2,
} as const;

// 中心點已喺遊戲入面用射線檢查過：落喺行人路或者馬路，周圍 6 米都係街面（唔係大廈）
export const DANGER_ZONE_CANDIDATES: DangerZoneDef[] = [
    { id: "dz_dundas", name: "登打士街口", u: 2, v: -55, radius: 14 },
    { id: "dz_soy", name: "豉油街口", u: 2, v: 72, radius: 14 },
    { id: "dz_gala", name: "家樂坊旁休憩處", u: 50, v: -80, radius: 14 },
    { id: "dz_nathan_n", name: "彌敦道（荷李活商業中心對出）", u: -6, v: 103, radius: 14 },
    { id: "dz_nathan_w", name: "彌敦道（信和中心對出）", u: -16, v: 30, radius: 14 },
    { id: "dz_sino_back", name: "信和中心後街", u: 54, v: 20, radius: 14 },
];
