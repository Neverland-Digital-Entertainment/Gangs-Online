/**
 * 原裝商店、黑市、保險箱（Old_GDD/Interior.html）
 *
 * - 五金店賣武器；雜貨店賣藥品；食店賣食物；時裝店、鞋店賣著嘅；警署賣警察配備
 * - 黑市：俾 $500「天文台」攞暗號（電腦隨機 7 個字），再同黑市門口嘅守衞講；賣普通商店買唔到嘅嘢
 * - 銀行保險箱：銀行職員度存取物品（提款機冇）
 *
 * 價錢、等級、重量全部跟原裝 Item.dat。邊間舖賣邊樣，原裝淨係寫咗大概，逐件分類係暫定（見問題清單）。
 */
import { ORIGINAL_ITEMS, OriginalItem } from "./data.js";
import { EXTRA_ITEMS } from "./extraItems.js";
import { SPIRIT_PRICES } from "./spirit.js";
import { BLACK_MARKET_MATERIALS, COMPUTER_PRICES, MATERIAL_PRICES } from "./crafted.js";
import { ITEM_STYLE as S, originalItem } from "./items.js";
import { POLICE_WEAPONS } from "./professions.js";
import { isAirGun, isRealAmmo } from "./weapons.js";

export type ShopId = "hardware" | "grocery" | "cafe" | "clothes" | "shoes" | "jewelry" | "airgun" | "police" | "blackmarket" | "craft" | "computer" | "temple";

export const SHOP_NAMES: Record<ShopId, string> = {
    hardware: "五金舖", grocery: "雜貨店", cafe: "茶餐廳", clothes: "時裝店", shoes: "鞋店",
    jewelry: "金舖", airgun: "氣鎗舖", police: "警察裝備部", blackmarket: "黑市", craft: "工藝材料行", computer: "電腦舖", temple: "廟祝",
};

export const SHOP_RULES = {
    MAX_QTY: 20,                         // 一次最多買幾多件
    // ---- 原裝 ----
    BLACK_MARKET_CODE_PRICE: 500,        // 「天文台」收費
    BLACK_MARKET_CODE_LENGTH: 7,         // 暗號幾多個字
    // ---- 暫定 ----
    BLACK_MARKET_CODE_MS: 30 * 60_000,   // 暗號幾耐過期
    SAFE_BOX_SLOTS: 30,                  // 保險箱放到幾多件
} as const;

const BLACK_MARKET_LEVEL = 35;           // 暫定：Lv35 或以上嘅武器五金舖冇得賣，要去黑市

/** 藥品（中西藥、藥油、補品）：雜貨店 */
const MEDICINE = new Set([27, 28, 29, 30, 111, 112, 113, 114, 115, 116, 117, 118, 120, 121, 122, 123, 164, 165, 166, 167, 168]);
const inRange = (n: number, a: number, b: number) => n >= a && n <= b;
/** 包裝零食、飲品、酒：雜貨店；其餘食物：茶餐廳 */
const isGrocery = (n: number) => MEDICINE.has(n) || [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 101].includes(n) || inRange(n, 31, 65);
/** 手鍊、手錶、頸鍊、介指：金舖 */
const JEWELRY = new Set([10013, 10014, 10015, 10016, 10023, 10024, 10025, 10026, 14005, 14006, 14007, 14008, 30065]);
/** 盾：普通舖頭買唔到 */
const SHIELDS = new Set([10018, 10019, 10020, 10021, 10022]);
/** 花、畫具：雜貨店（原裝商店賣嘅任務用道具） */
const SUNDRIES = new Set([30066, 30140, 30141, 30142]);

/** 呢件嘢邊間舖有得賣；冇得賣就 null */
export function shopOf(it: OriginalItem): ShopId | null {
    const n = it.no;
    // 警察配備：警棍、警鎗（有啲原價 $0）同 .38 子彈
    if (n === 60008 || n === 70010 || n === 70029 || n === 30156) return "police";
    if (POLICE_WEAPONS.has(it.id) || !it.price) return null;
    if (COMPUTER_PRICES[it.id]) return "computer";
    if (SPIRIT_PRICES[it.id]) return "temple";
    if (JEWELRY.has(n)) return "jewelry";
    if (SUNDRIES.has(n)) return "grocery";
    if (SHIELDS.has(n)) return "blackmarket";
    switch (it.style) {
        case S.RECOVERY: return isGrocery(n) ? "grocery" : "cafe";
        case S.HAND: case S.EYE: return "clothes";
        case S.BODY: return it.gun ? "blackmarket" : "clothes";
        case S.FOOT: return "shoes";
        case S.AMMO: return isRealAmmo(it) ? "blackmarket" : "airgun";
        case S.GUN: return isAirGun(it) ? "airgun" : "blackmarket";
        case S.FIST_WEAPON: case S.SLASH_WEAPON: case S.SWING_WEAPON: case S.MACHINE_WEAPON: case S.OTHER_WEAPON:
            return (it.lv ?? 0) >= BLACK_MARKET_LEVEL ? "blackmarket" : "hardware";
        case S.COMBINE: return BLACK_MARKET_MATERIALS.has(it.id) ? "blackmarket" : MATERIAL_PRICES[it.id] ? "craft" : null;
        default: return null;
    }
}

const STOCK: Record<ShopId, OriginalItem[]> = {
    hardware: [], grocery: [], cafe: [], clothes: [], shoes: [], jewelry: [], airgun: [], police: [], blackmarket: [], craft: [], computer: [], temple: [],
};
const seen = new Set<string>();
for (const it of [...ORIGINAL_ITEMS, ...EXTRA_ITEMS]) {
    const s = shopOf(it);
    if (!s || seen.has(it.id)) continue;   // 訓練用警鎗喺原裝表出現兩次
    seen.add(it.id);
    STOCK[s].push(it);
}
for (const list of Object.values(STOCK)) list.sort((a, b) => a.style - b.style || (a.lv ?? 0) - (b.lv ?? 0) || (a.price ?? 0) - (b.price ?? 0));

/** 呢間舖賣咩（按分類、等級、價錢排） */
export function shopStock(shop: ShopId): readonly OriginalItem[] {
    return STOCK[shop] ?? [];
}

/** 呢間舖有冇呢件嘢賣 */
export function shopSells(shop: ShopId, baseId: string): OriginalItem | null {
    const it = originalItem(baseId);
    return it && shopStock(shop).some((x) => x.id === baseId) ? it : null;
}
