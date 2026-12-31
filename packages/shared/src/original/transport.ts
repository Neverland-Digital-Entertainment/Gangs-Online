/**
 * 原裝交通工具（Old_GDD/GamePlay.htm「地鐵站」「巴士」「的士」、Image/MTR-HK.gif）
 *
 * - 地鐵：2001 年嘅路線圖；車費按站數 $6／7／8／9，過海 $13；警察搭所有交通工具免費
 * - 巴士：去地鐵去唔到嘅地方，$4–$11
 * - 的士：去邊都得，但係貴
 * 原裝每一區都有地圖；Gangs Online 而家淨係得旺角，所以未有場景嘅站照樣顯示，但係「未開放」。
 */
import { findRoadPath, nearestRoad } from "./roads.js";

export type TransportKind = "mtr" | "bus" | "taxi";

export interface MtrLine { id: string; name: string; color: string; stations: string[] }
/** 2001 年路線（原裝圖）；同一個站名 = 轉車站 */
export const MTR_LINES: readonly MtrLine[] = [
    { id: "tw", name: "荃灣綫", color: "#d32f2f", stations: ["荃灣", "大窩口", "葵興", "葵芳", "荔景", "美孚", "荔枝角", "長沙灣", "深水埗", "太子", "旺角", "油麻地", "佐敦", "尖沙咀", "金鐘", "中環"] },
    { id: "kt", name: "觀塘綫", color: "#2e9e4f", stations: ["油麻地", "旺角", "太子", "石硤尾", "九龍塘", "樂富", "黃大仙", "鑽石山", "彩虹", "九龍灣", "牛頭角", "觀塘", "藍田", "鰂魚涌"] },
    { id: "is", name: "港島綫", color: "#1565c0", stations: ["上環", "中環", "金鐘", "灣仔", "銅鑼灣", "天后", "炮台山", "北角", "鰂魚涌", "太古", "西灣河", "筲箕灣", "杏花邨", "柴灣"] },
    { id: "tc", name: "東涌綫", color: "#f39c12", stations: ["香港", "九龍", "奧運", "荔景", "青衣", "東涌"] },
    { id: "ae", name: "機場快綫", color: "#1a4a5e", stations: ["香港", "九龍", "青衣", "機場"] },
];
/** 行得通但係唔同名嘅轉車站 */
const WALK_LINKS: [string, string][] = [["香港", "中環"]];
const ISLAND = new Set(["上環", "中環", "金鐘", "灣仔", "銅鑼灣", "天后", "炮台山", "北角", "鰂魚涌", "太古", "西灣河", "筲箕灣", "杏花邨", "柴灣", "香港"]);

export const MTR_FARE = { CROSS_HARBOUR: 13, STEPS: [[3, 6], [7, 7], [11, 8]] as const, FAR: 9 } as const;

const links = new Map<string, Set<string>>();
const link = (a: string, b: string) => { for (const [x, y] of [[a, b], [b, a]]) { if (!links.has(x)) links.set(x, new Set()); links.get(x)!.add(y); } };
for (const l of MTR_LINES) l.stations.forEach((s, i) => { if (i) link(l.stations[i - 1], s); });
for (const [a, b] of WALK_LINKS) link(a, b);

/** 兩個站之間最少幾多個站 */
export function mtrStops(a: string, b: string): number | null {
    if (!links.has(a) || !links.has(b)) return null;
    const dist = new Map([[a, 0]]);
    const q = [a];
    for (const x of q) {
        if (x === b) return dist.get(x)!;
        for (const y of links.get(x)!) if (!dist.has(y)) { dist.set(y, dist.get(x)! + 1); q.push(y); }
    }
    return null;
}
export function mtrFare(a: string, b: string): number | null {
    const n = mtrStops(a, b);
    if (!n) return null;
    if (ISLAND.has(a) !== ISLAND.has(b)) return MTR_FARE.CROSS_HARBOUR;
    for (const [max, fare] of MTR_FARE.STEPS) if (n <= max) return fare;
    return MTR_FARE.FAR;
}

/** 原裝巴士路線（全部去新界，未有場景） */
export const BUS_ROUTES: readonly { name: string; fare: number }[] = [
    { name: "沙田", fare: 4 }, { name: "馬鞍山", fare: 5 }, { name: "將軍澳", fare: 6 }, { name: "屯門", fare: 7 },
    { name: "天水圍", fare: 8 }, { name: "元朗", fare: 9 }, { name: "大埔", fare: 10 }, { name: "上水", fare: 11 },
];

export const TRANSPORT_RULES = {
    POLICE_FREE: true,              // 原裝：警察可免費乘搭所有交通工具
    // ---- 暫定 ----
    LOCAL_BUS_FARE: 4,              // 旺角區內巴士站之間（跟原裝最平嗰程）
    TAXI_FLAG: 50, TAXI_PER_M: 0.5, // 的士：起錶 + 每米
    RIDE_MS: 2600,                  // 上車到落車（睇住架車開走）
} as const;

/** 的士去一點：落客位（最近嘅馬路）同車費 */
export function taxiQuote(from: { u: number; v: number }, to: { u: number; v: number }): { u: number; v: number; metres: number; fare: number } | null {
    if (!Number.isFinite(to.u) || !Number.isFinite(to.v)) return null;
    const stop = nearestRoad(to.u, to.v, 40);
    const start = nearestRoad(from.u, from.v, 40);
    const path = stop && start && findRoadPath([start.u, start.v], [stop.u, stop.v]);
    if (!stop || !start || !path) return null;
    let metres = 0, a: [number, number] = [start.u, start.v];
    for (const b of path) { metres += Math.hypot(b[0] - a[0], b[1] - a[1]); a = b; }
    return { u: stop.u, v: stop.v, metres, fare: taxiFare(metres) };
}

export const taxiFare = (metres: number): number => Math.ceil((TRANSPORT_RULES.TAXI_FLAG + metres * TRANSPORT_RULES.TAXI_PER_M) / 5) * 5;
