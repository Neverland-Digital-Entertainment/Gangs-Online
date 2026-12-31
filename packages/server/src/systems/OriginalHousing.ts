/**
 * 原裝房屋（伺服器端；規則、戶型、目錄見 shared/original/housing.ts、homeGoods.ts）
 *
 * - 地產公司：買新單位、買二手、放售、即刻賣返俾地產公司
 * - 大廈大堂：密碼 → 有鎖匙先入到單位；管理員換門鎖（舊鎖匙全部冇用）；業主可以配匙俾其他玩家
 * - 裝修：三間舖買完得到收據；返屋企用收據擺放；收返起就變返收據
 * - 衣櫃、鞋櫃：業主存放同即刻換衫、換鞋
 * 單位資料存喺 houses 集合（每個有業主嘅單位一份）；成個伺服器共用一份記憶體副本。
 * 賣樓收到嘅錢先記喺 houses/_owed，賣家喺線（或者下次上線）先入佢銀行，唔會漏。
 */
import { Player, Item } from "../rooms/schema/GameState";
import {
    HOUSING_RULES as R, HOUSE_TYPES, HOME_BUILDINGS, HOME_PAGE_NAMES, HOME_RECEIPTS, FACILITIES, ECONOMY_RULES,
    PlacedGood, HomeGood, FlatRef, flatRef, flatsOf, homeBuilding, homeGood, homeToWorld, worldToHome, homeEntry, homeKeyPrefix, homeReceiptPrefix,
    receiptGood, snapGood, placeError, hostOf, goodRect, cabinetSlots, streetToWorld, originalItem, equipSlotOf,
} from "@gangs-online/shared";
import { getFirestore } from "../services/FirebaseService";
import { canCarry, cloneItem, equipItem, makeOriginalItem } from "./OriginalItems";
import { nearFacility } from "./OriginalEconomy";

type Kind = "clothes" | "shoes";
type BoxItem = { id: string; name: string; type: string; value: number; baseId: string; enhanceLevel: number; failCount: number };
interface FlatDoc {
    id: string; owner: string; ownerName: string; lock: number;
    wall: string; floor: string; items: PlacedGood[];
    price: number;                  // 放售叫價（0 = 冇放售）
    clothes: BoxItem[]; shoes: BoxItem[];
    boughtAt: number;
}

// ==================== 資料（成個伺服器共用；冇人嘅時候房間會收起，唔可以跟住冇咗） ====================

const flats = new Map<string, FlatDoc>();
let passwords: Record<string, string> = {};
let owed: Record<string, { amount: number; note: string }> = {};
let ready = false;
let loading: Promise<void> | null = null;

const col = () => getFirestore()?.collection("houses") ?? null;
const write = (id: string, data: object | null) => {
    const c = col();
    if (!c) return;
    const job = data ? c.doc(id).set(JSON.parse(JSON.stringify(data))) : c.doc(id).delete();
    Promise.resolve(job).catch((e) => console.error(`[Housing] 存檔失敗 ${id}:`, e));
};

async function load(): Promise<void> {
    const c = col();
    if (c) {
        const snap = await c.get();
        snap.docs.forEach((d: any) => {
            const x = d.data();
            if (d.id === "_buildings") { passwords = x.passwords ?? {}; return; }
            if (d.id === "_owed") { owed = x.owed ?? {}; return; }
            if (!flatRef(d.id)) return;
            flats.set(d.id, {
                id: d.id, owner: String(x.owner), ownerName: String(x.ownerName ?? ""), lock: Number(x.lock) || 1,
                wall: homeGood(x.wall) ? x.wall : flatRef(d.id)!.type.finish.wall, floor: homeGood(x.floor) ? x.floor : flatRef(d.id)!.type.finish.floor,
                items: (Array.isArray(x.items) ? x.items : []).filter((p: any) => homeGood(p?.g)), price: Number(x.price) || 0,
                clothes: Array.isArray(x.clothes) ? x.clothes : [], shoes: Array.isArray(x.shoes) ? x.shoes : [], boughtAt: Number(x.boughtAt) || 0,
            });
        });
    }
    // 大廈密碼：開服嗰次隨機，之後唔變
    if (HOME_BUILDINGS.some((b) => !passwords[b.id])) {
        for (const b of HOME_BUILDINGS) passwords[b.id] ??= String(Math.floor(Math.random() * 10_000)).padStart(4, "0");
        write("_buildings", { passwords });
    }
    ready = true;
    console.log(`🏠 [Housing] 載入 ${flats.size} 個有業主嘅單位`);
}

const save = (f: FlatDoc) => write(f.id, f);
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const near = (p: Player, building: string) => {
    const f = FACILITIES.find((x) => x.building === building);
    if (!f) return false;
    const w = streetToWorld(f.u, f.v);
    return Math.hypot(p.x - w.x, p.z - w.z) <= ECONOMY_RULES.INTERACT_RANGE;
};
/** 單位大廈門口（出屋、下線、存檔用） */
export function homeDoorstep(flat: string): { x: number; z: number } | null {
    const r = flatRef(flat);
    return r ? streetToWorld(r.building.u, r.building.v) : null;
}
const owns = (p: Player) => [...flats.values()].filter((f) => p.firebaseUid && f.owner === p.firebaseUid);
let seq = 0;
const tail = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

function makeKey(ref: FlatRef, lock: number): Item {
    const it = makeOriginalItem(originalItem(ref.type.key)!);
    it.id = homeKeyPrefix(ref.id, lock) + tail();
    it.name = `房屋鎖匙（${ref.label}）`;
    return it;
}
function makeReceipt(g: HomeGood): Item {
    const it = makeOriginalItem(originalItem(HOME_RECEIPTS[g.page])!);
    it.id = homeReceiptPrefix(g.id) + tail();
    it.name = `${HOME_PAGE_NAMES[g.page]}收據（${g.name}）`;
    return it;
}
function hasKey(p: Player, f: FlatDoc): boolean {
    const prefix = homeKeyPrefix(f.id, f.lock);
    return Array.from(p.inventory).some((it) => !!it?.id?.startsWith(prefix));
}

interface Deps {
    players: { forEach(cb: (p: Player, sid: string) => void): void; get(sid: string): Player | undefined };
    send: (p: Player, type: string, msg: unknown) => void;
    teleport: (p: Player, x: number, z: number) => void;
    onItemRemoved: (p: Player, index: number) => void;
    persist: (p: Player) => void;
}

export class HousingSystem {
    private unlocked = new Map<string, Set<string>>(); // sessionId → 講啱咗密碼嘅大廈

    constructor(private d: Deps) {
        loading ??= load().catch((e) => { loading = null; console.error("[Housing] 載入失敗，暫停買賣:", e); });
    }

    /** 未載入好（或者數據庫出事）就唔好開門：否則會當全部單位都冇業主 */
    private closed(): string | null {
        if (ready) return null;
        loading ??= load().catch((e) => { loading = null; console.error("[Housing] 載入失敗，暫停買賣:", e); });
        return "地產公司未開門，等陣再嚟";
    }

    // ==================== 地產公司 ====================

    estate(p: Player): void {
        const listed = [...flats.values()].filter((f) => f.price > 0);
        this.d.send(p, "estateInfo", {
            open: ready, uid: p.firebaseUid,
            buildings: HOME_BUILDINGS.map((b) => ({ id: b.id, left: flatsOf(b.id).filter((r) => !flats.has(r.id)).length })),
            resale: listed.map((f) => ({ flat: f.id, price: f.price, owner: f.ownerName, mine: f.owner === p.firebaseUid })),
            mine: owns(p).map((f) => ({ flat: f.id, price: f.price, password: passwords[flatRef(f.id)!.building.id], key: hasKey(p, f) })),
        });
    }

    private canBuy(p: Player, price: number, ref: FlatRef): string | null {
        if (!nearFacility(p, "estate")) return "要去地產公司先買得樓";
        if (!p.firebaseUid) return "要登入咗戶口先買得樓";
        if (owns(p).length >= R.MAX_FLATS) return `每人最多 ${R.MAX_FLATS} 個單位`;
        if (p.money < price) return `${ref.label}要 ${money(price)}，你現金得 ${money(p.money)}`;
        return canCarry(p, ref.type.key);
    }

    private handOver(p: Player, f: FlatDoc, price: number): string {
        const ref = flatRef(f.id)!;
        p.money -= price;
        p.inventory.push(makeKey(ref, f.lock));
        save(f);
        this.d.persist(p);
        console.log(`🏠 [Housing] ${p.name} 買咗 ${ref.label}（${money(price)}）`);
        return `恭喜！買咗${ref.label}（${money(price)}）。鎖匙放咗入背包，大廈密碼係 ${passwords[ref.building.id]}，去${ref.building.area}搵${ref.building.name}`;
    }

    buy(p: Player, buildingId: unknown): string {
        const shut = this.closed();
        if (shut) return shut;
        const b = homeBuilding(String(buildingId));
        if (!b) return "冇呢座大廈";
        const ref = flatsOf(b.id).find((r) => !flats.has(r.id));
        if (!ref) return `${b.name}賣晒喇`;
        const err = this.canBuy(p, ref.type.price, ref);
        if (err) return err;
        const f: FlatDoc = { id: ref.id, owner: p.firebaseUid, ownerName: p.name, lock: 1, wall: ref.type.finish.wall, floor: ref.type.finish.floor, items: [], price: 0, clothes: [], shoes: [], boughtAt: Date.now() };
        flats.set(ref.id, f);
        return this.handOver(p, f, ref.type.price);
    }

    /** 買二手：連屋入面嘅傢俬；price = 買家見到嘅價錢（業主啱啱改咗價就唔好照買） */
    buyResale(p: Player, id: unknown, price: unknown): string {
        const shut = this.closed();
        if (shut) return shut;
        const f = flats.get(String(id));
        if (!f || !f.price) return "呢個單位冇放售";
        if (f.owner === p.firebaseUid) return "呢個單位本身就係你嘅";
        if (Number(price) !== f.price) return `業主改咗價，而家係 ${money(f.price)}`;
        const ref = flatRef(f.id)!, paid = f.price;
        const err = this.canBuy(p, paid, ref);
        if (err) return err;
        const due = owed[f.owner];
        owed[f.owner] = { amount: (due?.amount ?? 0) + paid, note: `${due ? due.note + "；" : ""}${ref.label}賣咗俾 ${p.name}（${money(paid)}）` };
        write("_owed", { owed });
        this.clearOut(f.id, "間屋賣咗，請離開");
        Object.assign(f, { owner: p.firebaseUid, ownerName: p.name, lock: f.lock + 1, price: 0, boughtAt: Date.now() });
        return this.handOver(p, f, paid);
    }

    private mineAt(p: Player, id: unknown): FlatDoc | string {
        const shut = this.closed();
        if (shut) return shut;
        const f = flats.get(String(id));
        return f && p.firebaseUid && f.owner === p.firebaseUid ? f : "呢個單位唔係你嘅";
    }

    list(p: Player, id: unknown, price: unknown): string {
        if (!nearFacility(p, "estate")) return "要去地產公司先賣得樓";
        const f = this.mineAt(p, id);
        if (typeof f === "string") return f;
        const n = Math.floor(Number(price));
        if (!(n >= 0 && n <= R.MAX_PRICE)) return `叫價要喺 $1 至 ${money(R.MAX_PRICE)} 之間`;
        if (n > 0 && f.clothes.length + f.shoes.length) return "衣櫃、鞋櫃入面仲有嘢，攞晒先好放售";
        f.price = n;
        save(f);
        return n ? `${flatRef(f.id)!.label}放咗售，叫價 ${money(n)}（連入面嘅傢俬）；賣出咗錢會入你銀行` : `${flatRef(f.id)!.label}唔賣喇`;
    }

    quickSell(p: Player, id: unknown): string {
        if (!nearFacility(p, "estate")) return "要去地產公司先賣得樓";
        const f = this.mineAt(p, id);
        if (typeof f === "string") return f;
        if (f.clothes.length + f.shoes.length) return "衣櫃、鞋櫃入面仲有嘢，攞晒先好賣";
        const ref = flatRef(f.id)!, get = Math.floor(ref.type.price * R.QUICK_SALE);
        this.clearOut(f.id, "間屋賣咗，請離開");
        flats.delete(f.id);
        write(f.id, null);
        p.money += get;
        this.d.persist(p);
        return `${ref.label}賣返俾地產公司，收到 ${money(get)}`;
    }

    /** 睇樓：新樓睇示範單位，二手睇真實屋況（連傢俬） */
    view(p: Player, i: any): string {
        if (!nearFacility(p, "estate")) return "要去地產公司先睇得樓";
        const b = homeBuilding(String(i?.building));
        if (b) {
            const t = HOUSE_TYPES[b.type];
            this.d.send(p, "homeView", { type: t.id, label: `${b.name}（示範單位，傢俬唔包）`, wall: t.finish.wall, floor: t.finish.floor, items: t.show });
            return "";
        }
        const f = flats.get(String(i?.flat));
        if (!f || (!f.price && f.owner !== p.firebaseUid)) return "呢個單位冇得睇";
        this.d.send(p, "homeView", { ...this.look(f), label: `${flatRef(f.id)!.label}（連傢俬）` });
        return "";
    }

    // ==================== 裝修公司、傢俬店、電器舖 ====================

    shop(p: Player, id: unknown): string {
        const g = homeGood(String(id));
        if (!g || !g.price) return "冇呢件貨";
        const f = nearFacility(p, "homeshop");
        if (!f || f.page !== g.page) return `要去${HOME_PAGE_NAMES[g.page]}舖先買得`;
        if (!owns(p).length) return "你未有屋，買咗都冇地方擺；去地產公司買樓先";
        if (p.money < g.price) return `${g.name}要 ${money(g.price)}，你得 ${money(p.money)}`;
        const err = canCarry(p, HOME_RECEIPTS[g.page]);
        if (err) return err;
        p.money -= g.price;
        p.inventory.push(makeReceipt(g));
        return `買咗${g.name}（${money(g.price)}），攞住收據返屋企擺`;
    }

    // ==================== 大堂 ====================

    lobby(p: Player, buildingId: unknown): void {
        const b = homeBuilding(String(buildingId));
        if (!b || !near(p, b.id)) return;
        const open = !!this.unlocked.get(p.sessionId)?.has(b.id);
        const here = [...flats.values()].filter((f) => flatRef(f.id)!.building.id === b.id);
        const mine = here.filter((f) => p.firebaseUid && f.owner === p.firebaseUid);
        this.d.send(p, "homeLobby", {
            building: b.id, open, password: mine.length ? passwords[b.id] : "",
            flats: open ? here.filter((f) => mine.includes(f) || hasKey(p, f)).map((f) => ({ flat: f.id, owner: f.ownerName, mine: mine.includes(f), key: hasKey(p, f) })) : [],
        });
    }

    password(p: Player, buildingId: unknown, said: unknown): string {
        const b = homeBuilding(String(buildingId));
        if (!b || !near(p, b.id)) return "要行到大廈門口先";
        if (String(said ?? "").trim() !== passwords[b.id]) return "密碼唔啱，道門冇開";
        if (!this.unlocked.has(p.sessionId)) this.unlocked.set(p.sessionId, new Set());
        this.unlocked.get(p.sessionId)!.add(b.id);
        this.lobby(p, b.id);
        return "";
    }

    private atLobby(p: Player, id: unknown): FlatDoc | string {
        const f = flats.get(String(id)), b = f && flatRef(f.id)!.building.id;
        if (!f || !b) return "冇呢個單位";
        if (!near(p, b)) return "要行到大廈門口先";
        if (!this.unlocked.get(p.sessionId)?.has(b)) return "大堂道門未開，要入密碼先";
        return f;
    }

    enter(p: Player, id: unknown): string {
        const f = this.atLobby(p, id);
        if (typeof f === "string") return f;
        if (!hasKey(p, f)) return f.owner === p.firebaseUid ? "你唔見咗鎖匙，搵管理員換門鎖啦" : "你冇呢個單位嘅鎖匙";
        if (p.inCombatWith || p.inCombatWithEnemy) return "打緊交，入唔到屋";
        const ref = flatRef(f.id)!, e = homeEntry(ref.type), w = homeToWorld(ref.slot, e.a, e.b);
        p.home = f.id;
        this.d.send(p, "homeEnter", this.look(f, p));
        this.d.teleport(p, w.x, w.z);
        return "";
    }

    changeLock(p: Player, id: unknown): string {
        const f = this.atLobby(p, id);
        if (typeof f === "string") return f;
        if (f.owner !== p.firebaseUid) return "管理員：你唔係業主喎";
        if (p.money < R.LOCK_PRICE) return `換門鎖要 ${money(R.LOCK_PRICE)}`;
        const ref = flatRef(f.id)!, prefix = `key:${f.id}:`;
        // 自己舊嗰條已經冇用，順手收埋
        for (let i = p.inventory.length - 1; i >= 0; i--) if (p.inventory.at(i)?.id.startsWith(prefix)) { p.inventory.deleteAt(i); this.d.onItemRemoved(p, i); }
        const err = canCarry(p, ref.type.key);
        p.money -= R.LOCK_PRICE;
        f.lock += 1;
        p.inventory.push(makeKey(ref, f.lock));
        save(f);
        this.lobby(p, ref.building.id);
        return err ? `換咗${ref.label}嘅門鎖（你已經超重）` : `換咗${ref.label}嘅門鎖，以前配出去嘅鎖匙全部冇用`;
    }

    /** 原裝互動選單「配匙」：複製一條鎖匙俾對方 */
    copyKey(p: Player, targetId: unknown, id: unknown): string {
        const f = this.mineAt(p, id);
        if (typeof f === "string") return f;
        const t = this.d.players.get(String(targetId));
        if (!t || t === p) return "搵唔到對方";
        if (Math.hypot(p.x - t.x, p.z - t.z) > R.KEY_RANGE) return "行近啲先配得匙";
        if (!hasKey(p, f)) return "你自己都冇鎖匙，搵管理員換門鎖先";
        if (hasKey(t, f)) return `${t.name} 已經有鎖匙`;
        if (canCarry(t, flatRef(f.id)!.type.key)) return `${t.name} 太重，攞唔到鎖匙`;
        const ref = flatRef(f.id)!;
        t.inventory.push(makeKey(ref, f.lock));
        this.d.send(t, "notification", `${p.name} 配咗條${ref.label}嘅鎖匙俾你，大廈密碼係 ${passwords[ref.building.id]}`);
        return `配咗條${ref.label}嘅鎖匙俾 ${t.name}`;
    }

    // ==================== 屋入面 ====================

    private look(f: FlatDoc, p?: Player) {
        return { flat: f.id, type: flatRef(f.id)!.type.id, label: flatRef(f.id)!.label, owner: f.ownerName, mine: !!p && f.owner === p.firebaseUid, wall: f.wall, floor: f.floor, items: f.items };
    }

    leave(p: Player): string {
        const at = homeDoorstep(p.home);
        if (!at) return "";
        this.forget(p);
        this.d.teleport(p, at.x, at.z);
        return "";
    }

    /** 唔再喺屋入面（唔負責搬人） */
    forget(p: Player): void {
        if (!p.home) return;
        p.home = "";
        this.d.send(p, "homeLeft", {});
    }

    private clearOut(id: string, why: string): void {
        this.d.players.forEach((q) => { if (q.home === id) { this.leave(q); this.d.send(q, "notification", why); } });
    }

    /** 喺屋入面行路：唔可以行出牆 */
    clamp(p: Player, x: number, z: number): { x: number; z: number } {
        const ref = flatRef(p.home);
        if (!ref || !Number.isFinite(x) || !Number.isFinite(z)) return { x: p.x, z: p.z };
        const h = worldToHome(ref.slot, x, z), m = 0.45;
        return homeToWorld(ref.slot, Math.min(ref.type.w - m, Math.max(m, h.a)), Math.min(ref.type.d - m, Math.max(m, h.b)));
    }

    private inside(p: Player, x: number, z: number, slack: number): boolean {
        const ref = flatRef(p.home);
        if (!ref) return false;
        const h = worldToHome(ref.slot, x, z);
        return h.a > -slack && h.b > -slack && h.a < ref.type.w + slack && h.b < ref.type.d + slack;
    }

    /** client 自己搬位（例如 H 回出生點）：去咗屋外面就當離開 */
    moved(p: Player, x: number, z: number): { x: number; z: number } {
        if (!p.home) return { x, z };
        if (this.inside(p, x, z, 3)) return this.clamp(p, x, z);
        this.forget(p);
        return { x, z };
    }

    private home(p: Player): { f: FlatDoc; ref: FlatRef } | string {
        const f = flats.get(p.home), ref = flatRef(p.home);
        if (!f || !ref) return "要喺屋企先得";
        return f.owner === p.firebaseUid ? { f, ref } : "你唔係業主，唔可以郁人哋間屋";
    }

    private changed(f: FlatDoc): void {
        save(f);
        this.d.players.forEach((q) => { if (q.home === f.id) this.d.send(q, "homeUpdate", this.look(f, q)); });
    }

    private blocked(f: FlatDoc, ref: FlatRef, item: PlacedGood): string | null {
        const g = homeGood(item.g)!;
        if (g.layer === "rug" || g.layer === "wall" || hostOf(f.items, -1, item) >= 0) return null;
        const r = goodRect(g, item), m = 0.35;
        let who = "";
        this.d.players.forEach((q) => {
            if (q.home !== f.id) return;
            const h = worldToHome(ref.slot, q.x, q.z);
            if (h.a > r.a0 - m && h.a < r.a1 + m && h.b > r.b0 - m && h.b < r.b1 + m) who = q.name;
        });
        return who ? `${who} 企咗喺度，行開先` : null;
    }

    decor(p: Player, i: any): string {
        const h = this.home(p);
        if (typeof h === "string") return h;
        const { f, ref } = h, t = ref.type;
        const at = (): PlacedGood => ({ g: "", a: Number(i?.a), b: Number(i?.b), r: Math.floor(Number(i?.r)) || 0 });

        if (i?.op === "place" || i?.op === "finish") {
            // 用收據 id 認，唔用背包位置：背包郁咗都唔會用錯第二張
            const index = Array.from(p.inventory).findIndex((it) => it?.id === i?.receipt);
            const g = index >= 0 ? receiptGood(p.inventory.at(index)!.id) : null;
            if (!g) return "冇呢張收據";
            if (g.layer === "finish") {
                if ((g.finish === "wall" ? f.wall : f.floor) === g.id) return `而家已經係${g.name}`;
                if (g.finish === "wall") f.wall = g.id; else f.floor = g.id;
            } else {
                if (f.items.length >= R.MAX_ITEMS) return `最多擺 ${R.MAX_ITEMS} 件`;
                const item = snapGood(t, { ...at(), g: g.id });
                const err = placeError(t, f.items, item) ?? this.blocked(f, ref, item);
                if (err) return err;
                f.items.push(item);
            }
            p.inventory.deleteAt(index);
            this.d.onItemRemoved(p, index);
            this.changed(f);
            return g.layer === "finish" ? `鋪好咗${g.name}` : `擺好咗${g.name}`;
        }

        const k = Math.floor(Number(i?.index)), old = f.items[k], g = homeGood(old?.g);
        if (!old || !g || old.g !== i?.g) return "搵唔到呢件嘢";
        if (f.items.some((_, n) => n !== k && hostOf(f.items, n) === k)) return `${g.name}上面仲有嘢，攞開先`;
        if (i?.op === "move") {
            const item = snapGood(t, { ...at(), g: old.g });
            const err = placeError(t, f.items, item, k) ?? this.blocked(f, ref, item);
            if (err) return err;
            f.items[k] = item;
            this.changed(f);
            return "";
        }
        if (i?.op === "remove") {
            const left = f.items.filter((_, n) => n !== k);
            if (g.store && f[g.store].length > cabinetSlots(left, g.store)) return `${g.name}入面仲有嘢，攞晒先好收`;
            const err = canCarry(p, HOME_RECEIPTS[g.page]);
            if (err) return err;
            f.items = left;
            p.inventory.push(makeReceipt(g));
            this.changed(f);
            return `收起咗${g.name}，變返收據`;
        }
        return "";
    }

    // ==================== 衣櫃、鞋櫃 ====================

    sendCabinet(p: Player, kind: Kind): void {
        const h = this.home(p);
        if (typeof h !== "string") this.d.send(p, "homeCabinet", { kind, slots: cabinetSlots(h.f.items, kind), items: h.f[kind] });
    }

    cabinet(p: Player, i: any): string {
        const h = this.home(p);
        if (typeof h === "string") return h;
        const kind: Kind = i?.kind === "shoes" ? "shoes" : "clothes", name = kind === "shoes" ? "鞋櫃" : "衣櫃";
        const { f, ref } = h, box = f[kind], me = worldToHome(ref.slot, p.x, p.z);
        const close = f.items.some((x) => {
            const g = homeGood(x.g);
            if (g?.store !== kind) return false;
            const r = goodRect(g, x);
            return Math.hypot(Math.max(r.a0 - me.a, 0, me.a - r.a1), Math.max(r.b0 - me.b, 0, me.b - r.b1)) <= 3;
        });
        if (!close) return `要行近${name}先得`;
        const n = Math.floor(Number(i?.index));
        let said = "";
        const pack = (it: Item): BoxItem => ({ id: it.id, name: it.name, type: it.type, value: it.value, baseId: it.baseId || "", enhanceLevel: it.enhanceLevel || 0, failCount: it.failCount || 0 });
        if (i?.op === "in") {
            const it = p.inventory.at(n), slot = equipSlotOf(originalItem(it?.baseId) as any);
            if (!it) return "冇呢件物品";
            if (kind === "shoes" ? slot !== "foot" : !["body", "eye", "hand", "accessory"].includes(slot ?? "")) return `${it.name}唔可以放入${name}`;
            if (f.price) return "間屋放緊售，唔好放嘢入去住";
            if (box.length >= cabinetSlots(f.items, kind)) return `${name}滿咗`;
            box.push(pack(it));
            said = `${it.name} 放咗入${name}`;
            p.inventory.deleteAt(n);
            this.d.onItemRemoved(p, n);
        } else {
            const d = box[n];
            if (!d) return `${name}冇呢件嘢`;
            const it = cloneItem(Object.assign(new Item(), d));
            if (i?.op === "wear") {
                const before = p.inventory.length;
                p.inventory.push(it);
                const err = equipItem(p, before, (x) => this.d.onItemRemoved(p, x));
                if (err) { p.inventory.deleteAt(before); return err; }
                box.splice(n, 1);
                const old = p.inventory.length > before ? p.inventory.at(before) : undefined; // 除低嗰件放返入櫃
                if (old) { box.splice(n, 0, pack(old)); p.inventory.deleteAt(before); }
                said = `著咗 ${d.name}`;
            } else {
                const err = canCarry(p, d.baseId);
                if (err) return err;
                box.splice(n, 1);
                p.inventory.push(it);
                said = `攞返 ${d.name}`;
            }
        }
        save(f);
        this.sendCabinet(p, kind);
        return said;
    }

    // ==================== 每幀、每秒 ====================

    tick(): void {
        this.d.players.forEach((p) => {
            // 俾人搬走咗（監獄、醫院、GM…）就唔再當喺屋企
            if (p.home && (p.inPrison || !this.inside(p, p.x, p.z, 1))) this.forget(p);
            const due = p.firebaseUid ? owed[p.firebaseUid] : undefined;
            if (due) {
                delete owed[p.firebaseUid];
                p.bank += due.amount;
                write("_owed", { owed });
                this.d.persist(p);
                this.d.send(p, "notification", `${due.note}，${money(due.amount)} 入咗你銀行`);
            }
        });
    }

    onLeave(sid: string): void {
        this.unlocked.delete(sid);
    }
}
