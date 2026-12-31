/**
 * 原裝房屋（Old_GDD/GamePlay.htm「購買房屋、裝修房屋」、GameSystem.html「配匙」、Interior.html 地產舖／室內設計公司／傢俬店）
 *
 * 原裝規則：
 * - 地產公司：先揀地區、再揀大廈，睇到地區、大廈種類、XY、價錢、業主、剩餘單位數、介紹；可以購買、睇樓、取消
 * - 買完得到鎖匙，同埋話你知大廈密碼；自己跟 XY 行去大廈
 * - 裝修公司買牆紙地板、傢俬店買傢俬、電器舖買電器 → 得到收據 → 返屋企用收據 → 擺放 → 確定
 * - 配匙俾其他玩家；想收返就去大堂管理員換門鎖
 * - 賣屋：地產公司揀邊間、入價錢
 * - 有衣櫃、鞋櫃就可以隨時換衫、換鞋
 * 出街版 client 有句「樓宇系統暫未開放。」，即係原裝未開過；價錢、戶型、單位數目冇寫，全部暫定（見問題清單）。
 */
import { streetToWorld } from "../index.js";
import { homeGood, HomeGood, HOME_GOODS } from "./homeGoods.js";

export type HouseTypeId = "cubicle" | "tonglau" | "yeunglau" | "modern" | "luxury";

export const HOUSING_RULES = {
    // ---- 暫定 ----
    MAX_FLATS: 3,             // 每人最多幾多個單位
    LOCK_PRICE: 500,          // 換門鎖
    QUICK_SALE: 0.5,          // 即刻賣返俾地產公司：原價幾成
    MAX_PRICE: 99_999_999,    // 叫價上限
    MAX_ITEMS: 60,            // 一個單位最多擺幾多件
    CABINET_SLOTS: 20,        // 每個衣櫃／鞋櫃放到幾多件
    KEY_RANGE: 6,             // 配匙：對方要幾近
    DOOR_RANGE: 2.4,          // 屋入面行近大門幾多先出得去
    WALL_H: 4.6, WALL_T: 0.16, CUT_H: 1.2, // 牆高、間隔牆厚、間隔牆切到幾高（等睇到入面）
    SNAP: 0.25,
} as const;

/** 擺咗嘅嘢：a = 沿左後牆（向畫面左下）、b = 沿右後牆（向畫面右下），由最入面嗰個牆角起計；r = 轉咗幾多個 90° */
export interface PlacedGood { g: string; a: number; b: number; r: number }
export interface HomeRect { a0: number; b0: number; a1: number; b1: number }
/** wall 0 = 左後牆（b = 0，沿 a 行）；1 = 右後牆（a = 0，沿 b 行） */
export interface HomeWindow { wall: 0 | 1; at: number; w: number; y0: number; y1: number }

export interface HouseType {
    id: HouseTypeId; name: string; key: string; price: number; rooms: string;
    w: number; d: number;           // a、b 方向幾大
    door: number;                   // 大門喺右後牆嘅位置（b）
    windows: HomeWindow[];
    walls: HomeRect[];              // 間隔牆（中線）
    clear: HomeRect[];              // 房門位，唔好擺嘢
    fixed: PlacedGood[];
    finish: { wall: string; floor: string };
    show: PlacedGood[];             // 示範單位（睇樓）
}

const win = (wall: 0 | 1, at: number, w: number, y0 = 1.5, y1 = 3.5): HomeWindow => ({ wall, at, w, y0, y1 });
const seg = (a0: number, b0: number, a1: number, b1: number): HomeRect => ({ a0, b0, a1, b1 });
const put = (g: string, a: number, b: number, r = 0): PlacedGood => ({ g, a, b, r });

export const HOUSE_TYPES: Record<HouseTypeId, HouseType> = {
    cubicle: {
        id: "cubicle", name: "板間房", key: "tb_30045", price: 80_000, rooms: "一間房，公用廁所",
        w: 6, d: 5.5, door: 4.4, windows: [win(0, 3.4, 1.5)], walls: [], clear: [], fixed: [],
        finish: { wall: "wall_mint", floor: "floor_vinyl" },
        show: [put("bed1", 5, 1.8), put("desk_teak", 1.4, 0.65), put("tv14_black", 2, 0.65), put("fold_red", 1.4, 1.75, 2),
            put("drawer_teak", 0.5, 2.6, 1), put("clock", 0, 1.4, 1), put("lamptube_warm", 3.6, 0.4)],
    },
    tonglau: {
        id: "tonglau", name: "唐樓單位", key: "tb_30046", price: 250_000, rooms: "開放式，有廚廁",
        w: 8, d: 10, door: 9, windows: [win(0, 1.7, 1.8), win(0, 6.4, 1.8)],
        walls: [seg(5.2, 7.2, 8, 7.2), seg(5.2, 7.2, 5.2, 7.9), seg(5.2, 9.3, 5.2, 10)], clear: [seg(4.5, 7.9, 6, 9.3)],
        fixed: [put("fx_kitchen", 6.8, 7.8), put("fx_toilet", 7.3, 9.4, 3)],
        finish: { wall: "wall_cream", floor: "floor_cementred" },
        show: [put("bed2", 6.4, 1.8), put("wardrobe_teak", 3.8, 0.55), put("shrine", 0.4, 1.5, 1), put("rug_plain", 2.7, 4.75, 1),
            put("tvcab_teak", 0.5, 4.75, 1), put("tv21_black", 0.5, 4.75, 1), put("sofa2_brown", 4.25, 4.75, 3), put("coffee_teak", 2.5, 4.75, 1),
            put("round_teak", 2.75, 8.25), put("stool_red", 2.75, 6.75), put("stool_red", 2.75, 9.6), put("ac1_white", 3.9, 0), put("landscape", 0, 4.75, 1)],
    },
    yeunglau: {
        id: "yeunglau", name: "洋樓單位", key: "tb_30047", price: 600_000, rooms: "兩房一廳",
        w: 10, d: 12, door: 10.6, windows: [win(0, 2.4, 2), win(0, 7.5, 2), win(1, 6.6, 2.4)],
        walls: [seg(0, 4.6, 3.2, 4.6), seg(4.6, 4.6, 5.4, 4.6), seg(6.8, 4.6, 10, 4.6), seg(5, 0, 5, 4.6), seg(6.8, 8.8, 10, 8.8), seg(6.8, 8.8, 6.8, 9.6), seg(6.8, 11, 6.8, 12)],
        clear: [seg(3.2, 4, 4.6, 5.2), seg(5.4, 4, 6.8, 5.2), seg(6.2, 9.6, 7.5, 11)],
        fixed: [put("fx_kitchen", 8.8, 9.4), put("fx_toilet", 9.3, 11.4, 3)],
        finish: { wall: "wall_beigestripe", floor: "floor_parquet" },
        show: [put("bed2", 1.6, 1.85), put("wardrobe_white", 4.35, 1.3, 3), put("bed1", 9, 1.8), put("desk_white", 6.5, 0.65), put("pccrt_beige", 6.5, 0.65), put("office_black", 6.5, 1.9, 2),
            put("rug_plain", 2.75, 6.6, 1), put("tvcab_walnut", 0.5, 6.6, 1), put("tv29_silver", 0.55, 6.6, 1), put("coffee_glass", 2.5, 6.6, 1), put("sofa2_linen", 4.5, 6.75, 3),
            put("lampshade_warm", 0.5, 8.9), put("dining_teak", 3.75, 10.3), put("chair_teak", 3.2, 9.05), put("chair_teak", 4.4, 9.05), put("chair_teak", 3.2, 11.55, 2), put("chair_teak", 4.4, 11.55, 2),
            put("moneytree", 9.4, 7.9), put("ac15_white", 0, 6.6, 1), put("clock", 0, 8.9, 1)],
    },
    modern: {
        id: "modern", name: "新式大廈單位", key: "tb_30048", price: 1_200_000, rooms: "三房兩廳",
        w: 12, d: 13, door: 11.7, windows: [win(0, 2.1, 2.2), win(0, 6.2, 2.2), win(0, 10.1, 2), win(1, 7.4, 3.6, 0.9, 3.6)],
        walls: [seg(0, 4.6, 2.7, 4.6), seg(4, 4.6, 4.6, 4.6), seg(5.9, 4.6, 8.6, 4.6), seg(9.9, 4.6, 12, 4.6), seg(4.2, 0, 4.2, 4.6), seg(8.2, 0, 8.2, 4.6),
            seg(8.6, 9.4, 12, 9.4), seg(8.6, 9.4, 8.6, 10.2), seg(8.6, 11.6, 8.6, 13)],
        clear: [seg(2.7, 4, 4, 5.2), seg(4.6, 4, 5.9, 5.2), seg(8.6, 4, 9.9, 5.2), seg(8, 10.2, 9.3, 11.6)],
        fixed: [put("fx_kitchen", 10.8, 10), put("fx_basin", 11.5, 11.35, 3), put("fx_toilet", 11.3, 12.4, 3)],
        finish: { wall: "wall_cream", floor: "floor_oak" },
        show: [put("bed2", 1.5, 1.85), put("wardrobe_walnut", 3.55, 1.3, 3), put("bed1", 5.25, 1.8), put("drawer_white", 7.25, 0.5), put("cdradio_silver", 7.25, 0.5),
            put("desk_teak", 10.25, 0.65), put("pclcd_black", 10.25, 0.65), put("office_black", 10.25, 1.9, 2), put("book_walnut", 8.7, 2.9, 1),
            put("rug_persian", 3, 7.4, 1), put("tvcab_walnut", 0.5, 7.4, 1), put("tvplasma_silver", 0.5, 7.4, 1), put("coffee_glass", 2.5, 7.4, 1), put("sofaL_black", 5.4, 7.3, 3),
            put("fishtank", 0.45, 9.85, 1), put("dining_glass", 5.25, 10.9), put("chair_black", 4.65, 9.65), put("chair_black", 5.85, 9.65), put("chair_black", 4.65, 12.15, 2), put("chair_black", 5.85, 12.15, 2),
            put("moneytree", 11.4, 5.4), put("lamparc_warm", 7.6, 5.6, 3), put("acinv_white", 0, 7.4, 1), put("ac1_white", 2.1, 0), put("calligraphy", 0, 9.9, 1)],
    },
    luxury: {
        id: "luxury", name: "豪宅", key: "tb_30049", price: 5_000_000, rooms: "三房兩廳，落地大窗",
        w: 15, d: 16, door: 14.5, windows: [win(0, 3, 3.4, 0.9, 3.7), win(0, 8.3, 2.6, 0.9, 3.7), win(0, 12.8, 2.6, 0.9, 3.7), win(1, 9.4, 6, 0.3, 3.7)],
        walls: [seg(0, 5.4, 4.4, 5.4), seg(5.7, 5.4, 6.5, 5.4), seg(7.8, 5.4, 11.1, 5.4), seg(12.4, 5.4, 15, 5.4), seg(6, 0, 6, 5.4), seg(10.6, 0, 10.6, 5.4),
            seg(10.8, 11.6, 15, 11.6), seg(10.8, 11.6, 10.8, 12.6), seg(10.8, 14, 10.8, 16)],
        clear: [seg(4.4, 4.8, 5.7, 6), seg(6.5, 4.8, 7.8, 6), seg(11.1, 4.8, 12.4, 6), seg(10.2, 12.6, 11.5, 14)],
        fixed: [put("fx_kitchen", 12.6, 12.2), put("fx_basin", 14.5, 13.8, 3), put("fx_toilet", 14.3, 15.2, 3)],
        finish: { wall: "wall_cream", floor: "floor_fretstone" },
        show: [put("rug_persian", 2.75, 3), put("bed2", 2.75, 1.9), put("lampshade_warm", 0.6, 0.6), put("wardrobe_rosewood", 5.35, 1.3, 3),
            put("bed1", 7.25, 1.8), put("drawer_rosewood", 9.5, 0.5), put("luckycat", 9.5, 0.45), put("desk_rosewood", 13, 0.65), put("laptop_black", 13, 0.65), put("office_black", 13, 1.9, 2), put("book_rosewood", 11.05, 3.2, 1),
            put("rug_persian", 3.5, 9.4, 1), put("tvcab_rosewood", 0.5, 9.4, 1), put("tvplasma_black", 0.5, 9.4, 1), put("coffee_rosewood", 3, 9.4, 1), put("sofaL_brown", 6.25, 9.4, 3), put("chaise_brown", 3, 6.9),
            put("grandclock", 0.35, 6.9, 1), put("vase", 0.55, 12.15), put("piano", 13.5, 8), put("stool_black", 13.5, 9.25), put("screen", 8, 15.4),
            put("round_rosewood", 5.5, 13.5), put("master_red", 5.5, 11.95), put("master_red", 7.1, 13.5, 3), put("master_red", 3.9, 13.5, 1), put("lamppalace_warm", 9.75, 11), put("moneytree", 14.25, 6.25),
            put("ac3_white", 0, 9.4, 1), put("ac2_white", 3, 0), put("calligraphy", 0, 13.05, 1)],
    },
};

// 示範單位掛牆嘅嘢：貼返實幅牆
for (const t of Object.values(HOUSE_TYPES)) for (const p of t.show) {
    const g = homeGood(p.g);
    if (g?.layer === "wall") { if (p.r === 0) p.b = g.d / 2; else p.a = g.d / 2; }
}

export interface HomeBuilding { id: string; name: string; area: string; type: HouseTypeId; floors: number; perFloor: number; u: number; v: number; intro: string }

/**
 * 大廈（虛構名；門口全部喺驗證過行得通嘅行人路上面）。
 * 單位編號靠呢個次序計出屋內場景位置，新大廈要加喺最後。
 */
export const HOME_BUILDINGS: readonly HomeBuilding[] = [
    { id: "kamfat", name: "金發樓", area: "上海街", type: "cubicle", floors: 6, perFloor: 4, u: -150.7, v: 5, intro: "樓下成條街都係五金舖，夜晚嘈少少，平靚正。" },
    { id: "fuktai", name: "福泰樓", area: "上海街", type: "tonglau", floors: 6, perFloor: 2, u: -132.9, v: -15, intro: "舊式唐樓，花階磚保養得好，冇升降機。" },
    { id: "shunking", name: "順景樓", area: "砵蘭街", type: "tonglau", floors: 6, perFloor: 2, u: -76, v: 126, intro: "街尾單邊，窗口望到成條砵蘭街。" },
    { id: "chuiming", name: "翠鳴大廈", area: "登打士街", type: "yeunglau", floors: 8, perFloor: 2, u: 16, v: -66, intro: "兩房一廳四正實用，落樓就係彌敦道。" },
    { id: "pohang", name: "寶恆大廈", area: "上海街", type: "yeunglau", floors: 8, perFloor: 2, u: -134.6, v: 135, intro: "近街市，街坊好相處。" },
    { id: "wuichui", name: "匯翠軒", area: "通菜街", type: "modern", floors: 10, perFloor: 2, u: 142, v: 80.2, intro: "新落成，有管理員，鄰近女人街。" },
    { id: "chunyin", name: "雋賢閣", area: "登打士街", type: "modern", floors: 10, perFloor: 2, u: 136, v: -55.9, intro: "鬧中帶靜，廳房光猛。" },
    { id: "lingsiu", name: "凌霄臺", area: "彌敦道", type: "luxury", floors: 6, perFloor: 1, u: -23.2, v: -172, intro: "一梯一伙，落地大窗望晒彌敦道夜景。" },
];

export function homeBuilding(id: string | undefined): HomeBuilding | null {
    return HOME_BUILDINGS.find((b) => b.id === id) ?? null;
}

/** 單位：id = 「大廈-序號」，序號由低層數上去 */
export interface FlatRef { id: string; building: HomeBuilding; index: number; slot: number; type: HouseType; label: string }

const FLATS = new Map<string, FlatRef>();
{
    let slot = 1; // 0 留俾「睇樓」
    for (const building of HOME_BUILDINGS) for (let i = 0; i < building.floors * building.perFloor; i++) {
        const floor = Math.floor(i / building.perFloor) + 1, room = "ABCD"[i % building.perFloor];
        FLATS.set(`${building.id}-${i}`, {
            id: `${building.id}-${i}`, building, index: i, slot: slot++, type: HOUSE_TYPES[building.type],
            label: `${building.name} ${floor} 樓${building.perFloor > 1 ? ` ${room} 室` : ""}`,
        });
    }
}
export function flatRef(id: string | undefined): FlatRef | null {
    return (id && FLATS.get(id)) || null;
}
export function flatsOf(buildingId: string): FlatRef[] {
    return [...FLATS.values()].filter((f) => f.building.id === buildingId);
}

/** 房屋鎖匙、收據嘅資料寫喺物品 id 度（交易、跌落地、存檔都會跟住） */
export const homeKeyPrefix = (flat: string, lock: number) => `key:${flat}:${lock}:`;
export const homeReceiptPrefix = (good: string) => `rcpt:${good}:`;
export function receiptGood(itemId: string | undefined): HomeGood | null {
    const m = /^rcpt:([^:]+):/.exec(itemId ?? "");
    return m ? homeGood(m[1]) : null;
}

/** 收據喺邊類舖頭攞：邊間舖賣邊版 */
export const homeStock = (page: string | undefined): HomeGood[] => HOME_GOODS.filter((g) => g.page === page);

// ==================== 屋內座標 ====================

/** 屋內場景喺地圖外（街道座標 4 公里外），每個單位相隔 80 米：附近判定、本地傾偈唔會同第二間撞 */
const SLOT_GAP = 80, SLOT_COLS = 16, SLOT_AT = 4000;

/** 單位入面 (a, b) → 遊戲世界座標 */
export function homeToWorld(slot: number, a: number, b: number): { x: number; z: number } {
    return streetToWorld(SLOT_AT + (slot % SLOT_COLS) * SLOT_GAP - a, SLOT_AT + Math.floor(slot / SLOT_COLS) * SLOT_GAP - b);
}
/** 遊戲世界座標 → 單位入面 (a, b) */
export function worldToHome(slot: number, x: number, z: number): { a: number; b: number } {
    const o = homeToWorld(slot, 0, 0), A = homeToWorld(slot, 1, 0), B = homeToWorld(slot, 0, 1);
    const dx = x - o.x, dz = z - o.z;
    return { a: dx * (A.x - o.x) + dz * (A.z - o.z), b: dx * (B.x - o.x) + dz * (B.z - o.z) };
}
/** 入屋企喺邊：大門入面少少 */
export const homeEntry = (t: HouseType) => ({ a: 1.1, b: t.door });

// ==================== 擺放檢查 ====================

export function goodRect(g: HomeGood, p: { a: number; b: number; r: number }): HomeRect {
    const odd = p.r % 2 === 1, w = (odd ? g.d : g.w) / 2, d = (odd ? g.w : g.d) / 2;
    return { a0: p.a - w, b0: p.b - d, a1: p.a + w, b1: p.b + d };
}
const EPS = 0.011;
const hit = (x: HomeRect, y: HomeRect) => x.a0 < y.a1 - EPS && y.a0 < x.a1 - EPS && x.b0 < y.b1 - EPS && y.b0 < x.b1 - EPS;
const wallRect = (s: HomeRect): HomeRect => {
    const t = HOUSING_RULES.WALL_T / 2;
    return s.a0 === s.a1 ? { a0: s.a0 - t, b0: s.b0, a1: s.a1 + t, b1: s.b1 } : { a0: s.a0, b0: s.b0 - t, a1: s.a1, b1: s.b1 + t };
};
export const doorRect = (t: HouseType): HomeRect => ({ a0: 0, b0: t.door - 0.8, a1: 1.7, b1: t.door + 0.8 });

/** 呢件嘢擺咗喺邊件嘅面頭（冇就 −1，即係企地） */
export function hostOf(placed: readonly PlacedGood[], i: number, item: PlacedGood = placed[i]): number {
    if (homeGood(item.g)?.layer !== "top") return -1;
    return placed.findIndex((p, k) => {
        const g = homeGood(p.g);
        if (k === i || !g?.surface || g.layer !== "solid") return false;
        const r = goodRect(g, p);
        return item.a > r.a0 && item.a < r.a1 && item.b > r.b0 && item.b < r.b1;
    });
}

/** 將滑鼠位置執正：格位、貼牆、唔好出界 */
export function snapGood(t: HouseType, item: PlacedGood): PlacedGood {
    const g = homeGood(item.g);
    if (!g) return item;
    const s = HOUSING_RULES.SNAP, r = g.layer === "wall" ? item.r % 2 : ((item.r % 4) + 4) % 4;
    const half = r % 2 ? { a: g.d / 2, b: g.w / 2 } : { a: g.w / 2, b: g.d / 2 };
    const fit = (v: number, h: number, max: number) => Math.round(Math.min(max - h, Math.max(h, Math.round(v / s) * s)) * 1000) / 1000;
    const a = fit(item.a, half.a, t.w), b = fit(item.b, half.b, t.d);
    if (g.layer !== "wall") return { g: item.g, a, b, r };
    return r === 0 ? { g: item.g, a, b: g.d / 2, r } : { g: item.g, a: g.d / 2, b, r };
}

/** 擺唔擺得落：得就 null，唔得就講原因。ignore = 自己（郁緊嗰件） */
export function placeError(t: HouseType, placed: readonly PlacedGood[], item: PlacedGood, ignore = -1): string | null {
    const g = homeGood(item.g);
    if (!g || g.layer === "finish") return "呢樣嘢擺唔到";
    if (![item.a, item.b].every(Number.isFinite) || ![0, 1, 2, 3].includes(item.r)) return "位置唔啱";
    const me = goodRect(g, item);
    if (me.a0 < -EPS || me.b0 < -EPS || me.a1 > t.w + EPS || me.b1 > t.d + EPS) return "超出咗間屋";
    const others = placed.map((p, i) => ({ p, i, g: homeGood(p.g)! })).filter((o) => o.i !== ignore && o.g);

    if (g.layer === "wall") {
        if (item.r > 1) return "要掛喺後面兩幅牆";
        if (Math.abs((item.r === 0 ? item.b : item.a) - g.d / 2) > 0.02) return "要貼住牆";
        const at = item.r === 0 ? item.a : item.b, y0 = g.mount! - g.h / 2, y1 = g.mount! + g.h / 2;
        const clash = (c: number, w: number, a: number, b: number) => Math.abs(c - at) < (w + g.w) / 2 - EPS && y0 < b - EPS && y1 > a + EPS;
        if (t.windows.some((x) => x.wall === item.r && clash(x.at, x.w, x.y0, x.y1))) return "窗口掛唔到嘢";
        if (item.r === 1 && clash(t.door, 1.5, 0, 3.6)) return "大門上面掛唔到嘢";
        for (const o of others) if (o.g.layer === "wall" && o.p.r === item.r && clash(item.r === 0 ? o.p.a : o.p.b, o.g.w, o.g.mount! - o.g.h / 2, o.g.mount! + o.g.h / 2)) return `掛咗${o.g.name}`;
        return null;
    }
    if (t.walls.some((s) => hit(me, wallRect(s)))) return "撞到間隔牆";
    if (t.fixed.some((f) => hit(me, goodRect(homeGood(f.g)!, f)))) return "撞到廚廁設備";
    if (g.layer === "rug") {
        const r = others.find((o) => o.g.layer === "rug" && hit(me, goodRect(o.g, o.p)));
        return r ? `撞到${r.g.name}` : null;
    }
    const host = ignore >= 0 ? hostOf(placed, ignore, item) : hostOf(placed, -1, item);
    if (host < 0) {
        if (hit(me, doorRect(t))) return "唔好塞住大門";
        if (t.clear.some((c) => hit(me, c))) return "唔好塞住房門";
    }
    for (const o of others) {
        if (o.g.layer === "rug" || o.g.layer === "wall" || o.i === host || !hit(me, goodRect(o.g, o.p))) continue;
        // 面頭嘅嘢只會撞到同一個面頭嘅嘢；企地嘅嘢只會撞到企地嘅嘢
        if (hostOf(placed, o.i) === host) return `撞到${o.g.name}`;
    }
    return null;
}

/** 擺咗喺面頭嘅嘢有幾高 */
export function goodHeight(placed: readonly PlacedGood[], i: number, item: PlacedGood = placed[i]): number {
    const g = homeGood(item.g), host = hostOf(placed, i, item);
    if (g?.layer === "rug") return 0.01;
    return host >= 0 ? homeGood(placed[host].g)!.surface! : 0;
}

/** 間屋有幾多格衣櫃／鞋櫃 */
export function cabinetSlots(placed: readonly PlacedGood[], kind: "clothes" | "shoes"): number {
    return placed.filter((p) => homeGood(p.g)?.store === kind).length * HOUSING_RULES.CABINET_SLOTS;
}
