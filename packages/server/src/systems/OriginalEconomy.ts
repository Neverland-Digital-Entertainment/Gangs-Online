/**
 * 原裝經濟（伺服器端）：銀行、大押、醫院、玩家交易
 *
 * 設施位置見 shared FACILITIES；玩家要行近（INTERACT_RANGE）先用得。
 * 交易：邀請 → 接受 → 雙方揀物品同金錢（改咗就雙方解鎖）→ 雙方鎖定 → 雙方確認 → 一次過交換。
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player, Item } from "../rooms/schema/GameState";
import {
    FACILITIES, FacilityDef, FacilityKind, ECONOMY_RULES, HOSPITAL_TREATMENTS,
    originalItem, streetToWorld, weightOf, roundsPerBox,
} from "@gangs-online/shared";
import { carriedWeight, weightLimit, cloneItem } from "./OriginalItems";

const FACILITY_POS = new Map(FACILITIES.map((f) => [f.id, streetToWorld(f.u, f.v)]));

/** 玩家身邊有冇呢類設施 */
export function nearFacility(p: Player, kind: FacilityKind): FacilityDef | null {
    for (const f of FACILITIES) {
        if (f.kind !== kind) continue;
        const w = FACILITY_POS.get(f.id)!;
        if (Math.hypot(p.x - w.x, p.z - w.z) <= ECONOMY_RULES.INTERACT_RANGE) return f;
    }
    return null;
}

const positive = (n: unknown) => Math.floor(Number(n)) > 0 ? Math.floor(Number(n)) : 0;

export function bankDeposit(p: Player, amount: unknown): string {
    if (!nearFacility(p, "bank")) return "要喺銀行或者提款機先存得錢";
    const n = Math.min(positive(amount), p.money);
    if (n <= 0) return "冇錢可以存";
    p.money -= n;
    p.bank += n;
    return `存咗 $${n}（存款 $${p.bank}）`;
}

export function bankWithdraw(p: Player, amount: unknown): string {
    if (!nearFacility(p, "bank")) return "要喺銀行或者提款機先攞得錢";
    const n = Math.min(positive(amount), p.bank);
    if (n <= 0) return "冇存款可以攞";
    p.bank -= n;
    p.money += n;
    return `攞咗 $${n}（存款 $${p.bank}）`;
}

/** 大押收價（唔收就 0） */
export function pawnPrice(item: Item | undefined): number {
    const def = originalItem(item?.baseId);
    if (!def?.price) return 0;
    const full = roundsPerBox(def.id); // 用過嘅子彈按剩返幾多發計
    const left = full ? Math.min(1, Math.max(0, item!.value) / full) : 1;
    return Math.floor(def.price * ECONOMY_RULES.PAWN_RATE * left);
}

export function pawnSell(p: Player, index: number, onRemoved: (i: number) => void): string {
    if (!nearFacility(p, "pawn")) return "要喺大押先賣得嘢";
    const it = p.inventory.at(index);
    if (!it) return "冇呢件物品";
    const price = pawnPrice(it);
    if (price <= 0) return `大押唔收 ${it.name}`;
    p.inventory.deleteAt(index);
    onRemoved(index);
    p.money += price;
    return `${it.name} 賣咗 $${price}`;
}

export function hospitalTreat(p: Player, id: unknown): string {
    if (!nearFacility(p, "hospital")) return "要喺醫院先做得手術";
    const t = HOSPITAL_TREATMENTS.find((x) => x.id === id);
    if (!t) return "冇呢種手術";
    if (p.hp >= p.maxHp) return "你好健康，唔使做手術";
    if (p.money < t.price) return `${t.name}要 $${t.price}，你得 $${p.money}`;
    p.money -= t.price;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * t.healRatio));
    p.poison = null; // 做完手術順便解毒
    return `${t.name}完成：HP +${p.hp - before}（$${t.price}）`;
}

// ==================== 交易 ====================

interface Offer { items: number[]; ids: string[]; money: number; locked: boolean; confirmed: boolean; }
interface TradeSession { a: string; b: string; offers: Record<string, Offer>; }

export class TradeManager {
    private invites = new Map<string, { from: string; until: number }>(); // 被邀請者 → 邀請
    private sessions = new Map<string, TradeSession>();                   // 雙方 sessionId → 同一個 session

    constructor(
        private players: MapSchema<Player>,
        private clientOf: (sid: string) => Client | undefined,
        private onRemoved: (p: Player, index: number) => void,
    ) {}

    private near(a: Player, b: Player): boolean {
        return Math.hypot(a.x - b.x, a.z - b.z) <= ECONOMY_RULES.TRADE_RANGE;
    }

    request(fromSid: string, toSid: string): string | null {
        const a = this.players.get(fromSid), b = this.players.get(toSid);
        if (!a || !b || fromSid === toSid) return "搵唔到對方";
        if (this.sessions.has(fromSid) || this.sessions.has(toSid)) return "有人交易緊";
        if (!this.near(a, b)) return "行近啲先可以交易";
        this.invites.set(toSid, { from: fromSid, until: Date.now() + 30_000 });
        this.clientOf(toSid)?.send("tradeInvite", { fromId: fromSid, fromName: a.name });
        return null;
    }

    respond(toSid: string, fromSid: string, accept: boolean): string | null {
        const inv = this.invites.get(toSid);
        this.invites.delete(toSid);
        if (!inv || inv.from !== fromSid || inv.until < Date.now()) return "邀請已經過期";
        if (!accept) {
            this.clientOf(fromSid)?.send("notification", `${this.players.get(toSid)?.name ?? "對方"} 拒絕交易`);
            return null;
        }
        if (this.sessions.has(fromSid) || this.sessions.has(toSid)) return "有人交易緊";
        const blank = (): Offer => ({ items: [], ids: [], money: 0, locked: false, confirmed: false });
        const s: TradeSession = { a: fromSid, b: toSid, offers: { [fromSid]: blank(), [toSid]: blank() } };
        this.sessions.set(fromSid, s);
        this.sessions.set(toSid, s);
        this.push(s);
        return null;
    }

    offer(sid: string, items: unknown, money: unknown): string | null {
        const s = this.sessions.get(sid);
        const p = this.players.get(sid);
        if (!s || !p) return "未開始交易";
        const list = Array.isArray(items) ? [...new Set(items.map((i) => Math.floor(Number(i))))] : [];
        if (list.some((i) => !(i >= 0 && i < p.inventory.length))) return "物品唔啱";
        const m = Math.min(Math.max(0, Math.floor(Number(money) || 0)), p.money);
        s.offers[sid].items = list;
        s.offers[sid].ids = list.map((i) => p.inventory.at(i)!.id); // 記住係邊件：背包變咗（用咗、買咗嘢）就唔可以照個位置交換
        s.offers[sid].money = m;
        // 任何一方改咗出價，雙方要重新鎖定、確認
        for (const k of [s.a, s.b]) { s.offers[k].locked = false; s.offers[k].confirmed = false; }
        this.push(s);
        return null;
    }

    lock(sid: string): void {
        const s = this.sessions.get(sid);
        if (!s) return;
        s.offers[sid].locked = true;
        this.push(s);
    }

    confirm(sid: string): string | null {
        const s = this.sessions.get(sid);
        if (!s) return "未開始交易";
        if (!s.offers[s.a].locked || !s.offers[s.b].locked) return "雙方都要先鎖定";
        s.offers[sid].confirmed = true;
        if (s.offers[s.a].confirmed && s.offers[s.b].confirmed) return this.execute(s);
        this.push(s);
        return null;
    }

    cancel(sid: string, reason = "交易取消"): void {
        const s = this.sessions.get(sid);
        this.invites.delete(sid);
        if (!s) return;
        this.close(s, reason);
    }

    private close(s: TradeSession, reason: string): void {
        this.sessions.delete(s.a);
        this.sessions.delete(s.b);
        for (const k of [s.a, s.b]) this.clientOf(k)?.send("tradeClosed", { reason });
    }

    private execute(s: TradeSession): string | null {
        const A = this.players.get(s.a), B = this.players.get(s.b);
        if (!A || !B) { this.close(s, "對方離開咗"); return null; }
        if (!this.near(A, B)) { this.close(s, "雙方離得太遠，交易取消"); return null; }
        const oa = s.offers[s.a], ob = s.offers[s.b];
        const valid = (p: Player, o: Offer) => o.money <= p.money && o.items.every((i, k) => p.inventory.at(i)?.id === o.ids[k]);
        if (!valid(A, oa) || !valid(B, ob)) { this.close(s, "物品或金錢已經變咗，交易取消"); return null; }
        const w = (p: Player, o: Offer) => o.items.reduce((t, i) => t + weightOf(p.inventory.at(i)?.baseId), 0);
        if (carriedWeight(A) - w(A, oa) + w(B, ob) > weightLimit(A)) { this.close(s, `${A.name} 負重唔夠，交易取消`); return null; }
        if (carriedWeight(B) - w(B, ob) + w(A, oa) > weightLimit(B)) { this.close(s, `${B.name} 負重唔夠，交易取消`); return null; }

        const take = (p: Player, o: Offer): Item[] => {
            const items = o.items.map((i) => cloneItem(p.inventory.at(i)!));
            [...o.items].sort((x, y) => y - x).forEach((i) => { p.inventory.deleteAt(i); this.onRemoved(p, i); });
            p.money -= o.money;
            return items;
        };
        const fromA = take(A, oa), fromB = take(B, ob);
        fromA.forEach((it) => B.inventory.push(it));
        fromB.forEach((it) => A.inventory.push(it));
        A.money += ob.money;
        B.money += oa.money;
        console.log(`🤝 [Trade] ${A.name} ⇄ ${B.name}：${fromA.length} 件 + $${oa.money} ⇄ ${fromB.length} 件 + $${ob.money}`);
        this.close(s, "交易完成");
        return null;
    }

    /** 將交易狀態送畀雙方（各自睇到自己同對方） */
    private push(s: TradeSession): void {
        for (const me of [s.a, s.b]) {
            const other = me === s.a ? s.b : s.a;
            const pMe = this.players.get(me), pOther = this.players.get(other);
            const view = (p: Player | undefined, o: Offer) => ({
                items: o.items.map((i) => ({ index: i, name: p?.inventory.at(i)?.name ?? "?" })),
                money: o.money, locked: o.locked, confirmed: o.confirmed,
            });
            this.clientOf(me)?.send("tradeState", {
                partnerId: other, partnerName: pOther?.name ?? "?",
                mine: view(pMe, s.offers[me]), theirs: view(pOther, s.offers[other]),
            });
        }
    }
}
