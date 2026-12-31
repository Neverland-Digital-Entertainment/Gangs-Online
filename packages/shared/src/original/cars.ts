/**
 * 原裝汽車系統（Old_GDD/CarVer2.html、GamePlay.htm「駕駛汽車」）
 *
 * 原裝有寫：汽車行買車、停車場取車、揸車行馬路快過行路好多；性能同外觀改裝；速度公式；
 * 「馬力每 Lv ×1.1、重量每 Lv ×0.985」；性能改裝要逐級升；兩部車嘅數（125ps／1200kg 掀背、29.4kW／128kg 電單車）。
 * 其餘車款、價錢、最高改裝等級、外觀零件重量原裝冇寫 → 暫定。車名全部虛構。
 */
export type EngineType = "NA" | "Turbo";
export interface CarModel {
    id: string; name: string; bike?: boolean;
    engine: EngineType;
    ps: number;                 // 汽車：匹數；電單車：kW
    cc?: number;
    kg: number; seats: number; drive: string; gear: number; price: number;
}
export const CAR_MODELS: readonly CarModel[] = [
    { id: "scooter", name: "通勤 125", bike: true, engine: "NA", ps: 8.8, cc: 124, kg: 110, seats: 2, drive: "鏈", gear: 1.2, price: 12_000 },
    { id: "rbt", name: "RBT250R", bike: true, engine: "NA", ps: 29.4, cc: 249, kg: 128, seats: 2, drive: "鏈", gear: 1.6, price: 38_000 },
    { id: "mini", name: "小豆 1.0", engine: "NA", ps: 64, kg: 780, seats: 4, drive: "FF", gear: 1.3, price: 28_000 },
    { id: "hatch", name: "A86 掀背", engine: "NA", ps: 125, kg: 1200, seats: 4, drive: "FR", gear: 1.6, price: 58_000 },
    { id: "sedan", name: "雅馳 2000", engine: "NA", ps: 150, kg: 1350, seats: 5, drive: "FF", gear: 1.5, price: 88_000 },
    { id: "sport", name: "疾風 GT-T", engine: "Turbo", ps: 250, kg: 1300, seats: 2, drive: "4WD", gear: 1.8, price: 180_000 },
    { id: "limo", name: "豪庭 S", engine: "Turbo", ps: 300, kg: 1800, seats: 5, drive: "FR", gear: 1.6, price: 320_000 },
];
export const carModel = (id: unknown): CarModel | undefined => CAR_MODELS.find((m) => m.id === id);

export const CAR_RULES = {
    // ---- 原裝 ----
    PS_PER_LEVEL: 1.1, KG_PER_LEVEL: 0.985,
    // ---- 暫定 ----
    MAX_CARS: 3,
    SELL_RATE: 0.5,             // 賣返車俾車行收幾多（車價 + 改裝費）
    BASE_KMH: 147.5,            // 呢個時速 = 行路 BASE_MULT 倍
    BASE_MULT: 3.2, MIN_MULT: 2.6, MAX_MULT: 6,
    ENTER_RANGE: 7,             // 幾近先上到車
    PARK_SEARCH: 25,            // 停車場、落車搵馬路嘅範圍
    ACCEL_MS: 2600,             // 加速力 1 嘅車由零到最高速要幾耐
} as const;

/** 性能零件：每級對馬力（ps +1 = ×1.1）、重量（kg +1 = ÷0.985、−1 = ×0.985）嘅影響，箭咀方向跟原裝表 */
export interface TunePart { id: string; name: string; only?: EngineType; bike?: boolean; ps?: number; kg?: number; gear?: number; turbo?: number; max: number; price: number }
export const TUNE_PARTS: readonly TunePart[] = [
    { id: "engine", name: "引擎", ps: 1, kg: 1, max: 3, price: 12_000 },
    { id: "cooler", name: "冷卻器", ps: 1, kg: 1, max: 1, price: 6_000 },
    { id: "ecu", name: "電腦系統", ps: 1, kg: 1, max: 2, price: 8_000 },
    { id: "exhaust", name: "排氣喉", ps: 1, kg: 1, max: 1, price: 5_000 },
    { id: "lighten", name: "引擎輕量化", ps: 1, kg: -1, max: 1, price: 9_000 },
    { id: "polish", name: "引擎打磨", ps: 1, kg: -1, max: 1, price: 7_000 },
    { id: "bore", name: "排氣量提升", only: "NA", ps: 1, max: 2, price: 10_000 },
    { id: "turbo", name: "渦輪增壓器", only: "Turbo", kg: 1, turbo: 0.25, max: 3, price: 12_000 },
    { id: "body", name: "車身輕量化", kg: -1, max: 5, price: 6_000 },
    { id: "gear", name: "齒輪比", gear: 0.2, max: 3, price: 5_000 },
    { id: "frame", name: "車身強化", bike: true, kg: -1, max: 5, price: 3_000 },
    { id: "shock", name: "避震器", bike: true, kg: -1, max: 3, price: 2_000 },
];
export const partsFor = (m: CarModel): TunePart[] => TUNE_PARTS.filter((p) => !!p.bike === !!m.bike && (!p.only || p.only === m.engine));
/** 升去第 lv 級要幾錢：越高級越貴 */
export const tunePrice = (p: TunePart, lv: number): number => p.price * lv;

/** 外觀零件：每款揀一個；kg = 加減幾多公斤 */
export interface LookPart { id: string; name: string; bike?: boolean; options: { name: string; price: number; kg: number }[] }
const o = (name: string, price = 0, kg = 0) => ({ name, price, kg });
export const LOOK_PARTS: readonly LookPart[] = [
    { id: "front", name: "前泵把", options: [o("原廠"), o("運動款", 3_000, 4), o("賽車款", 6_000, -3)] },
    { id: "side", name: "車側包圍", options: [o("冇"), o("運動款", 2_500, 5), o("賽車款", 5_000, 3)] },
    { id: "rear", name: "後泵把", options: [o("原廠"), o("運動款", 3_000, 4), o("賽車款", 6_000, -3)] },
    { id: "mirror", name: "倒後鏡", options: [o("原廠"), o("賽車鏡", 1_500, -1)] },
    { id: "wing", name: "定風翼", options: [o("冇"), o("鴨尾", 2_500, 3), o("大尾翼", 6_000, 8)] },
    { id: "lamp", name: "車頭燈", options: [o("原廠黃光"), o("氙氣白光", 3_500, 1)] },
    { id: "hood", name: "車頭蓋", options: [o("原廠"), o("碳纖維", 7_000, -8)] },
    { id: "glass", name: "擋風玻璃", options: [o("透明"), o("茶色", 1_000), o("全黑", 1_500)] },
    { id: "rim", name: "轆鈴", options: [o("銀色"), o("金色", 4_000, -3), o("黑色", 4_000, -3), o("白色", 3_000, -2)] },
    { id: "sticker", name: "貼紙", options: [o("冇"), o("雙白線", 800), o("側面閃電", 1_200)] },
];
export const CAR_COLORS: readonly { name: string; hex: string }[] = [
    { name: "白", hex: "#e8e8e6" }, { name: "銀", hex: "#a9adb2" }, { name: "黑", hex: "#1b1c1f" }, { name: "紅", hex: "#a81f22" },
    { name: "藍", hex: "#1f3f86" }, { name: "深綠", hex: "#1e4a34" }, { name: "黃", hex: "#d8a81c" }, { name: "橙", hex: "#c9591c" },
    { name: "紫", hex: "#4d2c6b" }, { name: "天藍", hex: "#5b9cc4" }, { name: "香檳", hex: "#b7a27c" }, { name: "酒紅", hex: "#5c1626" },
];
export const PAINT_PRICE = 2_000;
export const looksFor = (m: CarModel): LookPart[] => (m.bike ? [] : [...LOOK_PARTS]);

/** 一架車；tune = 性能零件等級，look = 外觀零件款式 */
export interface OwnedCar { uid: string; model: string; color: number; tune: Record<string, number>; look: Record<string, number>; spent: number }

export function normaliseGarage(raw: unknown): OwnedCar[] {
    const out: OwnedCar[] = [];
    for (const c of Array.isArray(raw) ? raw : []) {
        const m = carModel(c?.model);
        if (!m || typeof c.uid !== "string" || out.length >= CAR_RULES.MAX_CARS) continue;
        const tune: Record<string, number> = {}, look: Record<string, number> = {};
        for (const p of partsFor(m)) { const lv = Math.min(p.max, Math.max(0, Math.floor(Number(c.tune?.[p.id])) || 0)); if (lv) tune[p.id] = lv; }
        for (const p of looksFor(m)) { const k = Math.floor(Number(c.look?.[p.id])) || 0; if (k > 0 && k < p.options.length) look[p.id] = k; }
        out.push({ uid: c.uid, model: m.id, color: CAR_COLORS[c.color] ? c.color : 0, tune, look, spent: Math.max(m.price, Math.floor(Number(c.spent)) || 0) });
    }
    return out;
}

export interface CarStats { ps: number; kg: number; kmh: number; accel: number; mult: number }
/** 原裝公式：汽車 kmh = (ps×1.5)/(kg/400)+85；電單車 kmh = kW/(kg/400)+85；加速力 = 渦輪 × 齒輪比 */
export function carStats(c: Pick<OwnedCar, "model" | "tune" | "look">): CarStats {
    const m = carModel(c.model)!;
    let ps = m.ps, kg = m.kg, gear = m.gear, turbo = 1;
    for (const p of partsFor(m)) {
        const lv = c.tune[p.id] ?? 0;
        if (!lv) continue;
        if (p.ps) ps *= CAR_RULES.PS_PER_LEVEL ** (p.ps * lv);
        if (p.kg) kg *= CAR_RULES.KG_PER_LEVEL ** (-p.kg * lv);
        gear += (p.gear ?? 0) * lv;
        turbo += (p.turbo ?? 0) * lv;
    }
    for (const p of looksFor(m)) kg += p.options[c.look[p.id] ?? 0]?.kg ?? 0;
    const kmh = (m.bike ? ps : ps * 1.5) / (kg / 400) + 85;
    const mult = Math.min(CAR_RULES.MAX_MULT, Math.max(CAR_RULES.MIN_MULT, (kmh / CAR_RULES.BASE_KMH) * CAR_RULES.BASE_MULT));
    return { ps, kg, kmh, accel: turbo * gear, mult };
}

/** 同步俾其他玩家睇嘅短字串：model|color|look（按 LOOK_PARTS 次序）|速度倍數|加速力 */
export function carSpec(c: OwnedCar): string {
    const s = carStats(c);
    return [c.model, c.color, LOOK_PARTS.map((p) => c.look[p.id] ?? 0).join(""), s.mult.toFixed(2), s.accel.toFixed(2)].join("|");
}
export interface ParsedCarSpec { model: CarModel; color: string; look: Record<string, number>; mult: number; accel: number }
export function parseCarSpec(spec: string): ParsedCarSpec | null {
    const [id, color, look, mult, accel] = spec.split("|");
    const model = carModel(id);
    if (!model) return null;
    return {
        model, color: CAR_COLORS[Number(color)]?.hex ?? CAR_COLORS[0].hex,
        look: Object.fromEntries(LOOK_PARTS.map((p, i) => [p.id, Number(look?.[i]) || 0])),
        mult: Number(mult) || CAR_RULES.MIN_MULT, accel: Number(accel) || 1,
    };
}
export const carSellPrice = (c: OwnedCar): number => Math.floor(c.spent * CAR_RULES.SELL_RATE);
