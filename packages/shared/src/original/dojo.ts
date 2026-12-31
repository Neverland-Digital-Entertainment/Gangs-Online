/**
 * 原裝武館（Old_GDD/Interior.html「武館」）：有唔同級數嘅武館弟子俾人練功，每五分鐘重生一次；亦學到唔同特技
 * 弟子等級、人數、位置暫定（街邊行人路，gen_ambient_lanes.py 驗證過行得通）
 */
export const DOJO_RULES = { RESPAWN_MS: 5 * 60_000 } as const;

export const DOJO_DISCIPLES: readonly { id: string; lv: number; u: number; v: number }[] = [
    { id: "dojo_1", lv: 5, u: -93.5, v: -162.2 },
    { id: "dojo_2", lv: 15, u: -97.5, v: -162.3 },
    { id: "dojo_3", lv: 30, u: -109.5, v: -162.4 },
    { id: "dojo_4", lv: 50, u: -120, v: -162.6 },
];
