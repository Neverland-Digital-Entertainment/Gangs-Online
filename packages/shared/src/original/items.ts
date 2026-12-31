/**
 * 原裝物品規則（client 同伺服器共用）
 *
 * 物品目錄 ORIGINAL_ITEMS（data.ts，628 件，來自原裝 Item.dat）；背包入面嘅物品用 baseId = "tb_<編號>" 對返目錄。
 * 裝備位跟出街 client：武器 + 手、眼、身、腳、飾物。
 */
import { ORIGINAL_ITEMS, OriginalItem } from "./data.js";
import { ORIGINAL_NAMES } from "./names.js";
import { COMPUTER_PRICES, CRAFTED_ITEMS, MATERIAL_PRICES } from "./crafted.js";
import { EXTRA_ITEMS } from "./extraItems.js";
import { SPIRIT_PRICES } from "./spirit.js";

// 有《古惑仔》授權名嘅物品改名（docs/original-names.csv 嘅 item_<id> 行）
for (const it of ORIGINAL_ITEMS) {
    const n = ORIGINAL_NAMES[`item_${it.id}`];
    if (n) {
        it.desc = it.desc.replace(it.name, n); // 說明入面有返個名（例如「葉○歡的鎗」）都一齊改
        it.name = n;
    }
    if (it.desc.includes("《古惑仔》漫畫")) it.desc = it.desc.replace("《古惑仔》漫畫的精品", "限量版精品");
}

export type EquipSlot = "weapon" | "hand" | "eye" | "body" | "foot" | "accessory";
export const EQUIP_SLOTS: EquipSlot[] = ["weapon", "hand", "eye", "body", "foot", "accessory"];
export const EQUIP_SLOT_NAMES: Record<EquipSlot, string> = {
    weapon: "武器", hand: "手", eye: "眼", body: "身", foot: "腳", accessory: "飾物",
};

/** 原裝物品分類（Item.dat 嘅 Style） */
export const ITEM_STYLE = {
    RECOVERY: 1, HAND: 2, EYE: 3, BODY: 4, FOOT: 5, ACCESSORY: 6, AMMO: 7,
    FIST_WEAPON: 8, SLASH_WEAPON: 9, SWING_WEAPON: 10, MACHINE_WEAPON: 11, OTHER_WEAPON: 12,
    QUEST: 13, COMBINE: 14, SPIRIT: 15, GUN: 17, WEAPON_PART: 18,
} as const;

const WEAPON_STYLES = new Set<number>([8, 9, 10, 11, 12, 17]);
const SLOT_BY_STYLE: Record<number, EquipSlot> = { 2: "hand", 3: "eye", 4: "body", 5: "foot", 6: "accessory" };

// 合成材料、工具原裝冇寫價錢 → 補暫定價
for (const it of ORIGINAL_ITEMS) if (!it.price) it.price = MATERIAL_PRICES[it.id] ?? COMPUTER_PRICES[it.id] ?? it.price;

for (const it of [...ORIGINAL_ITEMS, ...EXTRA_ITEMS]) if (!it.price && SPIRIT_PRICES[it.id]) it.price = SPIRIT_PRICES[it.id];

// 自製品、後期任務道具唔入 ORIGINAL_ITEMS（商店、戰利品唔會出現），但係查得到
const BY_ID = new Map([...ORIGINAL_ITEMS, ...EXTRA_ITEMS, ...CRAFTED_ITEMS].map((i) => [i.id, i]));

/** 由 baseId（tb_<編號>）攞原裝物品資料 */
export function originalItem(baseId: string | undefined | null): OriginalItem | undefined {
    return baseId ? BY_ID.get(baseId) : undefined;
}

/** 呢件嘢裝喺邊個位（唔係裝備就 null） */
export function equipSlotOf(def: OriginalItem): EquipSlot | null {
    if (WEAPON_STYLES.has(def.style)) return "weapon";
    return SLOT_BY_STYLE[def.style] ?? null;
}

/** 背包用嘅物品類型 */
export function itemTypeOf(def: OriginalItem): 'consumable' | 'weapon' | 'equipment' | 'quest' | 'ammo' | 'material' {
    if (def.style === ITEM_STYLE.RECOVERY) return "consumable";
    if (WEAPON_STYLES.has(def.style)) return "weapon";
    if (SLOT_BY_STYLE[def.style]) return "equipment";
    if (def.style === ITEM_STYLE.QUEST) return "quest";
    if (def.style === ITEM_STYLE.AMMO) return "ammo";
    return "material";
}

/** 重量（原裝 Heavy；冇寫當 0） */
export function weightOf(baseId: string | undefined | null): number {
    return originalItem(baseId)?.heavy ?? 0;
}

/** 物品屬性一句講晒（介面用）：攻 +3、防 +15、補 HP 80… */
export function describeStats(def: OriginalItem): string {
    const parts: string[] = [];
    const add = (label: string, v?: number) => { if (v) parts.push(`${label} ${v > 0 ? "+" : ""}${v}`); };
    add("攻擊", def.atk); add("防守", def.def); add("命中", def.sc); add("敏捷", def.parry); add("爆炸力", def.force);
    if (def.hp) parts.push(`補 HP ${def.hp}`);
    if (def.vp) parts.push(`補氣 ${def.vp}`);
    if (def.hp2) parts.push(`補氣 ${def.hp2}%`);
    if (def.atk2) parts.push(`攻擊 +${def.atk2}%`);
    if (def.bullet) parts.push(`${def.bullet} 發`);
    if (def.gun) parts.push(`鎗械傷害 ${def.gun}%`);
    if (def.god) parts.push(`神打傷害 ${def.god}%`);
    if (!parts.length && def.no > 91000) parts.push(def.desc); // 自製藥、食物
    return parts.join("、");
}
