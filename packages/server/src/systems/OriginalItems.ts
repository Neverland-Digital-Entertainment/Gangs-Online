/**
 * 原裝物品同裝備（伺服器端）
 *
 * - 背包物品用 baseId = "tb_<編號>" 對返原裝目錄（shared ORIGINAL_ITEMS）
 * - 裝備：由背包搬去 player.equipment[slot]；同位有嘢就互換；要夠等級
 * - 負重：背包 + 裝備嘅原裝重量唔可以超過負重上限（執嘢、攞嘢時檢查）
 * - 使用：回復品補 HP／氣
 * - 丟棄：放落地，任何人可以執
 */
import { Player, Item } from "../rooms/schema/GameState";
import {
    ORIGINAL_ITEMS, OriginalItem, EquipSlot, EQUIP_SLOTS, EQUIP_SLOT_NAMES,
    originalItem, equipSlotOf, itemTypeOf, weightOf, maxWeight, ITEM_STYLE, POLICE_WEAPONS, roundsPerBox,
    craftedEffect, CRAFT_RULES,
} from "@gangs-online/shared";

let itemSeq = 0;

/** 由原裝目錄整一件背包物品 */
export function makeOriginalItem(def: OriginalItem): Item {
    const item = new Item();
    item.id = `${def.id}_${Date.now().toString(36)}_${(itemSeq++).toString(36)}`;
    item.baseId = def.id;
    item.name = def.name;
    item.type = itemTypeOf(def);
    item.value = roundsPerBox(def.id) || (def.hp ?? def.atk ?? def.price ?? 0); // 子彈：剩返幾多發
    return item;
}

export function makeOriginalItemById(baseId: string): Item | null {
    const def = originalItem(baseId);
    return def ? makeOriginalItem(def) : null;
}

/** 複製一件物品（schema 物件唔可以同時屬於兩個 parent） */
export function cloneItem(src: Item): Item {
    const it = new Item();
    it.id = src.id; it.name = src.name; it.type = src.type; it.value = src.value;
    it.baseId = src.baseId; it.enhanceLevel = src.enhanceLevel; it.failCount = src.failCount;
    return it;
}

/** 而家背住幾重（背包 + 裝備） */
export function carriedWeight(p: Player): number {
    let w = 0;
    p.inventory.forEach((it) => { w += weightOf(it?.baseId); });
    p.equipment.forEach((it) => { w += weightOf(it?.baseId); });
    return w;
}

export function weightLimit(p: Player): number {
    return maxWeight(p.level, p.str);
}

/** 加一件物品落背包；超重就唔加，回傳錯誤訊息 */
export function canCarry(p: Player, baseId: string | undefined): string | null {
    const w = weightOf(baseId);
    if (w > 0 && carriedWeight(p) + w > weightLimit(p)) {
        return `太重喇（${carriedWeight(p)} + ${w} > 負重上限 ${weightLimit(p)}）`;
    }
    return null;
}

/** 裝備加成：武器 → WEA_*；其他位 → EQ_*（原裝公式分開計） */
export function equipmentBonus(p: Player) {
    const b = { weaAtk: 0, weaDef: 0, weaSc: 0, weaParry: 0, weaForce: 0, eqAtk: 0, eqDef: 0, eqSc: 0, eqParry: 0, eqForce: 0, gunResist: 0, godResist: 0 };
    p.equipment.forEach((it, slot) => {
        const d = originalItem(it?.baseId);
        if (!d) return;
        if (slot === "weapon") {
            b.weaAtk += d.atk ?? 0; b.weaDef += d.def ?? 0; b.weaSc += d.sc ?? 0; b.weaParry += d.parry ?? 0; b.weaForce += d.force ?? 0;
        } else {
            b.eqAtk += d.atk ?? 0; b.eqDef += d.def ?? 0; b.eqSc += d.sc ?? 0; b.eqParry += d.parry ?? 0; b.eqForce += d.force ?? 0;
            b.gunResist += d.gun ?? 0; // 避彈衣（負數）
            b.godResist += d.god ?? 0; // 八掛（負數）
        }
    });
    return b;
}

/**
 * 裝備背包第 index 件；成功回傳 null，失敗回傳原因。
 * onRemoved：背包刪除後通知（修正 Phase 21 武器 index）
 */
export function equipItem(p: Player, index: number, onRemoved: (i: number) => void): string | null {
    const it = p.inventory.at(index);
    if (!it) return "冇呢件物品";
    const def = originalItem(it.baseId);
    if (!def) return "呢件唔係原裝裝備";
    const slot = equipSlotOf(def);
    if (!slot) return `${def.name} 唔可以裝備`;
    if ((def.lv ?? 0) > p.level) return `${def.name} 要 Lv${def.lv} 先用得（你 Lv${p.level}）`;
    if (slot === "weapon" && p.role === "police" && !POLICE_WEAPONS.has(def.id)) return "警察只可以用警棍、警鎗";

    const incoming = cloneItem(it);
    p.inventory.deleteAt(index);
    onRemoved(index);
    const old = p.equipment.get(slot);
    if (old) p.inventory.push(cloneItem(old));
    p.equipment.set(slot, incoming);
    // 原裝武器同 Phase 21 武器（強化系統）唔可以同時用：裝原裝武器就卸低舊嗰把
    if (slot === "weapon") {
        p.equippedWeaponIndex = -1;
        p.equippedWeaponName = "";
        p.attackBonus = 0;
    }
    return null;
}

export function unequipItem(p: Player, slot: string): string | null {
    if (!EQUIP_SLOTS.includes(slot as EquipSlot)) return "冇呢個裝備位";
    const it = p.equipment.get(slot);
    if (!it) return `${EQUIP_SLOT_NAMES[slot as EquipSlot]}冇裝嘢`;
    p.inventory.push(cloneItem(it));
    p.equipment.delete(slot);
    return null;
}

/**
 * 用原裝回復品：補 HP／氣，用完扣一件。
 * 回傳通知文字；唔係原裝回復品回傳 null（由舊邏輯處理）
 */
export function useOriginalItem(p: Player, index: number, onRemoved: (i: number) => void): string | null {
    const it = p.inventory.at(index);
    const def = originalItem(it?.baseId);
    if (!it || !def || def.style !== ITEM_STYLE.RECOVERY) return null;
    const parts: string[] = [];
    if (def.hp) {
        const before = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + def.hp);
        parts.push(`HP +${Math.round(p.hp - before)}`);
    }
    if (def.vp) {
        const before = p.vp;
        p.vp = Math.min(p.maxVp, p.vp + def.vp);
        parts.push(`氣 +${Math.round(p.vp - before)}`);
    }
    if (def.hp2) { // 紫河車酒：補氣百分比
        const before = p.vp;
        p.vp = Math.min(p.maxVp, p.vp + p.maxVp * def.hp2 / 100);
        parts.push(`氣 +${Math.round(p.vp - before)}`);
    }
    // 自製藥、食物、有毒食物
    const fx = craftedEffect(def.id);
    if (fx) {
        const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);
        const heal = fx.hp ? between(fx.hp) : fx.hpPct ? p.maxHp * between(fx.hpPct) / 100 : 0;
        if (heal) {
            const before = p.hp;
            p.hp = Math.min(p.maxHp, Math.round(p.hp + heal));
            parts.push(`HP +${Math.round(p.hp - before)}`);
        }
        const until = Date.now() + CRAFT_RULES.EFFECT_MS;
        if (fx.pill) {
            const names = { str: "攻擊力", sta: "防守力", sc: "命中", parry: "敏捷", force: "爆炸力" };
            const keys = Object.keys(names) as (keyof typeof names)[];
            const up = keys.splice(Math.floor(Math.random() * keys.length), 1)[0];
            const down = keys[Math.floor(Math.random() * keys.length)];
            p.pill = { up, down, pct: fx.pill, until };
            parts.push(`${names[up]} +${fx.pill}%、${names[down]} −${fx.pill}%（5 分鐘）`);
        }
        if (fx.poisonPct) { p.poison = { pct: fx.poisonPct, until }; parts.push(`中毒！每秒扣 HP ${fx.poisonPct}%（5 分鐘，去醫院可以解毒）`); }
    }
    // 酒：短暫升攻擊／防守（time 秒）；再飲就重新計時，唔會疊加
    if (def.time && (def.atk || def.def)) {
        const until = Date.now() + def.time * 1000;
        const mins = Math.round(def.time / 60);
        if (def.atk) { p.buffs.atk = def.atk; p.buffs.atkUntil = until; parts.push(`攻擊力 +${def.atk}（${mins} 分鐘）`); }
        if (def.def) { p.buffs.def = def.def; p.buffs.defUntil = until; parts.push(`防守力 +${def.def}（${mins} 分鐘）`); }
    }
    p.inventory.deleteAt(index);
    onRemoved(index);
    return `用咗 ${def.name}：${parts.join("、") || "冇效果"}`;
}

/** 平價回復品（怪物掉落用） */
export const CHEAP_RECOVERY: OriginalItem[] = ORIGINAL_ITEMS.filter(
    (i) => i.style === ITEM_STYLE.RECOVERY && (i.price ?? Infinity) <= 30 && (i.hp || i.vp));
