/**
 * 原裝商店、黑市暗號、銀行保險箱（伺服器端；規則見 shared/original/shops.ts）
 *
 * - 商店：行近舖頭先買得；檢查現金同負重；一次一種、最多 MAX_QTY 件
 * - 警察裝備部：淨係警察；$0 嘅配備（警棍、警鎗）每人袋一件
 * - 黑市：「天文台」$500 → 7 個字暗號（有時限）→ 黑市門口講啱先入到；行開就要再講過
 * - 保險箱：銀行存取物品（唔計負重、死亡唔會跌）；跟玩家存檔
 */
import { Player, Item } from "../rooms/schema/GameState";
import {
    FACILITIES, ECONOMY_RULES, SHOP_RULES as R, SHOP_NAMES, ShopId, shopSells, streetToWorld, weightOf, isAmmo, roundsPerBox,
} from "@gangs-online/shared";
import { nearFacility } from "./OriginalEconomy";
import { canCarry, carriedWeight, cloneItem, makeOriginalItem, weightLimit } from "./OriginalItems";

const near = (p: Player, test: (f: (typeof FACILITIES)[number]) => boolean): boolean =>
    FACILITIES.some((f) => {
        if (!test(f)) return false;
        const w = streetToWorld(f.u, f.v);
        return Math.hypot(p.x - w.x, p.z - w.z) <= ECONOMY_RULES.INTERACT_RANGE;
    });

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 冇 I O 0 1，免得睇錯

/** 戶口 → 暗號。成個伺服器共用：冇人嘅時候房間會收起，暗號唔可以跟住冇咗 */
const codes = new Map<string, { code: string; until: number }>();

export class ShopsSystem {
    private inside = new Set<string>();                                 // 已經入咗黑市

    // ==================== 商店 ====================

    buy(p: Player, shop: ShopId, baseId: string, qty: unknown): string {
        if (!SHOP_NAMES[shop]) return "冇呢間舖";
        if (!near(p, (f) => f.shop === shop)) return `要行近${SHOP_NAMES[shop]}先買得`;
        if (shop === "police" && p.role !== "police") return "警察裝備淨係發俾警察";
        if (shop === "blackmarket" && !this.isInside(p)) return "守衞：暗號呢？";
        const def = shopSells(shop, String(baseId));
        if (!def) return `${SHOP_NAMES[shop]}冇呢件嘢賣`;
        let n = Math.floor(Number(qty) || 1);
        if (!(n >= 1 && n <= R.MAX_QTY)) return `一次最多買 ${R.MAX_QTY} 件`;
        const price = def.price ?? 0;
        if (price === 0) {
            let has = false;
            p.inventory.forEach((it) => { if (it?.baseId === def.id) has = true; });
            p.equipment.forEach((it) => { if (it?.baseId === def.id) has = true; });
            if (has) return `你已經有 ${def.name}`;
            n = 1;
        }
        const total = price * n;
        if (p.money < total) return `${def.name}${n > 1 ? ` ×${n}` : ""} 要 $${total}，你得 $${p.money}`;
        const w = weightOf(def.id) * n;
        if (w > 0 && carriedWeight(p) + w > weightLimit(p)) return `太重喇（${carriedWeight(p)} + ${w} > 負重上限 ${weightLimit(p)}）`;
        p.money -= total;
        for (let i = 0; i < n; i++) p.inventory.push(makeOriginalItem(def));
        console.log(`🛒 [Shop] ${p.name} 喺${SHOP_NAMES[shop]}買 ${def.name} ×${n}（$${total}）`);
        return total ? `買咗 ${def.name}${n > 1 ? ` ×${n}` : ""}（$${total}）` : `領咗 ${def.name}`;
    }

    // ==================== 黑市 ====================

    private key(p: Player): string { return p.firebaseUid || p.sessionId; }

    /** 天文台：俾 $500 攞暗號；回傳 { text, code } */
    buyCode(p: Player): { text: string; code?: string; until?: number } {
        if (!nearFacility(p, "informant")) return { text: "要搵到「天文台」先問得" };
        if (p.role === "police") return { text: "天文台：阿 Sir，我乜都唔知㗎" };
        const old = codes.get(this.key(p));
        if (old && old.until > Date.now()) return { text: `天文台：咪講咗俾你聽囉，「${old.code}」`, ...old };
        if (p.money < R.BLACK_MARKET_CODE_PRICE) return { text: `天文台：$${R.BLACK_MARKET_CODE_PRICE}，冇錢免問` };
        p.money -= R.BLACK_MARKET_CODE_PRICE;
        const code = Array.from({ length: R.BLACK_MARKET_CODE_LENGTH }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
        const rec = { code, until: Date.now() + R.BLACK_MARKET_CODE_MS };
        codes.set(this.key(p), rec);
        return { text: `天文台：暗號係「${code}」，${Math.round(R.BLACK_MARKET_CODE_MS / 60_000)} 分鐘之後就轉，上海街西邊黑市門口同守衞講`, ...rec };
    }

    /** 黑市門口：講暗號 */
    enter(p: Player, input: unknown): string {
        if (!nearFacility(p, "blackmarket")) return "要行到黑市門口先";
        if (p.role === "police") return "守衞：呢度冇嘢睇，阿 Sir";
        const rec = codes.get(this.key(p));
        const said = String(input ?? "").trim().toUpperCase();
        if (!rec || rec.until <= Date.now() || said !== rec.code) return "守衞：暗號唔啱，走！";
        this.inside.add(p.sessionId);
        return "守衞：入嚟啦，手腳快啲";
    }

    isInside(p: Player): boolean {
        return this.inside.has(p.sessionId);
    }

    /** 每秒：行開咗就要再講暗號 */
    tick(players: { get(sid: string): Player | undefined }): void {
        const now = Date.now();
        for (const [k, c] of codes) if (c.until <= now) codes.delete(k);
        for (const sid of this.inside) {
            const p = players.get(sid);
            if (!p || !nearFacility(p, "blackmarket")) this.inside.delete(sid);
        }
    }

    onLeave(sid: string): void {
        this.inside.delete(sid);
    }
}

// ==================== 保險箱 ====================

type BoxItem = { id: string; name: string; type: string; value: number; baseId: string; enhanceLevel: number; failCount: number };

export function boxItems(p: Player): BoxItem[] {
    try { const a = JSON.parse(p.safeBoxJson || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}

const nearBox = (p: Player) => near(p, (f) => !!f.safeBox);

export function boxDeposit(p: Player, index: unknown, onRemoved: (i: number) => void): string {
    if (!nearBox(p)) return "要去銀行先用得保險箱（提款機冇）";
    const i = Math.floor(Number(index));
    const it = i >= 0 ? p.inventory.at(i) : undefined;
    if (!it) return "冇呢件物品";
    const box = boxItems(p);
    if (box.length >= R.SAFE_BOX_SLOTS) return `保險箱滿咗（${R.SAFE_BOX_SLOTS} 件）`;
    box.push({ id: it.id, name: it.name, type: it.type, value: it.value, baseId: it.baseId || "", enhanceLevel: it.enhanceLevel || 0, failCount: it.failCount || 0 });
    const name = it.name;
    p.inventory.deleteAt(i);
    onRemoved(i);
    p.safeBoxJson = JSON.stringify(box);
    return `${name} 放咗入保險箱`;
}

export function boxWithdraw(p: Player, index: unknown): string {
    if (!nearBox(p)) return "要去銀行先用得保險箱（提款機冇）";
    const box = boxItems(p);
    const i = Math.floor(Number(index));
    const d = i >= 0 ? box[i] : undefined;
    if (!d) return "保險箱冇呢件嘢";
    const err = canCarry(p, d.baseId);
    if (err) return err;
    box.splice(i, 1);
    p.safeBoxJson = JSON.stringify(box);
    p.inventory.push(cloneItem(Object.assign(new Item(), d)));
    return `攞返 ${d.name}`;
}

/** 舊存檔嘅子彈記住嘅係攻擊力／價錢，唔係剩返幾多發 → 當一盒新嘅 */
export function normaliseAmmo(p: Player): void {
    p.inventory.forEach((it) => {
        if (!it || !isAmmo(it.baseId)) return;
        const full = roundsPerBox(it.baseId);
        if (!(it.value > 0) || it.value > full) it.value = full;
    });
}
