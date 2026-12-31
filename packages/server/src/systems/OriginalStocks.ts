/**
 * 原裝股票買賣同入侵股票行（伺服器端；規則見 shared/original/stocks.ts）
 *
 * - 股價成個伺服器共用，定時跳；有 Firestore 就會存低，重開伺服器唔會變返原價
 * - 買賣要背包有手提電腦；入侵仲要有 Modem 同學識電腦
 * - 入侵嘅題目同核對都喺伺服器；失手越多越易俾人發現，發現就入獄
 */
import { Client } from "colyseus";
import { Player } from "../rooms/schema/GameState";
import {
    STOCKS, STOCK_RULES as R, LAPTOP, MODEM, stockDef, nextPrice, roundPrice, buyCost, sellValue,
    makeHack, checkHack, caughtChance, HackChallenge, SkillId,
} from "@gangs-online/shared";
import { getFirestore } from "../services/FirebaseService";

const DOC = ["worldState", "stocks"] as const;
const SAVE_MS = 5 * 60_000;

const gauss = (): number => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** 股市：成個伺服器共用（冇人嘅時候房間會收起，股價唔可以跟住冇咗） */
class Market {
    price = new Map<string, number>(STOCKS.map((s) => [s.id, s.base]));
    hist = new Map<string, number[]>();
    private last = Date.now();
    private saved = Date.now();
    private loaded = false;

    constructor() {
        // 開市先行 HISTORY 步，走勢圖唔會空白
        for (const s of STOCKS) this.hist.set(s.id, [s.base]);
        for (let i = 1; i < R.HISTORY; i++) this.step();
    }

    get nextAt(): number { return this.last + R.TICK_MS; }

    private step(): void {
        for (const s of STOCKS) this.set(s.id, nextPrice(s, this.price.get(s.id)!, gauss()));
    }
    private set(id: string, p: number): void {
        this.price.set(id, p);
        const h = this.hist.get(id)!;
        h.push(p);
        if (h.length > R.HISTORY) h.shift();
    }

    /** 入侵：即刻改價，計埋上下限 */
    shock(id: string, ratio: number): number {
        const s = stockDef(id)!;
        const p = roundPrice(Math.min(s.base * R.MAX_RATIO, Math.max(s.base * R.MIN_RATIO, this.price.get(id)! * ratio)));
        this.set(id, p);
        return p;
    }

    tick(now: number): void {
        let n = Math.min(R.HISTORY, Math.floor((now - this.last) / R.TICK_MS)); // 冇人玩嗰陣停市，返嚟補返走勢
        if (n < 1) return;
        this.last = now;
        while (n-- > 0) this.step();
        if (now - this.saved >= SAVE_MS) { this.saved = now; this.save(); }
    }

    async load(): Promise<void> {
        const db = getFirestore();
        if (!db || this.loaded) return;
        this.loaded = true;
        try {
            const d = (await db.collection(DOC[0]).doc(DOC[1]).get()).data() as any;
            for (const s of STOCKS) {
                const p = Number(d?.price?.[s.id]);
                if (p > 0) { this.price.set(s.id, p); this.hist.set(s.id, [p]); }
            }
        } catch (e) { console.error("[Stocks] 載入失敗:", e); }
    }
    private save(): void {
        const db = getFirestore();
        if (!db) return;
        db.collection(DOC[0]).doc(DOC[1]).set({ price: Object.fromEntries(this.price) }).catch((e: any) => console.error("[Stocks] 寫入失敗:", e));
    }
}
export const market = new Market();

type Hack = { phase: "play"; c: HackChallenge; at: number } | { phase: "choose"; misses: number; until: number };
/** 戶口 → 上次入侵時間（重新登入都要等） */
const lastHack = new Map<string, number>();

export class StocksSystem {
    private hacks = new Map<string, Hack>();

    constructor(private d: {
        clientOf: (sid: string) => Client | undefined;
        gain: (p: Player, skill: SkillId, amount: number) => void;
        jail: (p: Player) => void;
        announce: (text: string) => void;
    }) {}

    private key(p: Player): string { return p.firebaseUid || p.sessionId; }
    private has(p: Player, id: string): boolean {
        let ok = false;
        p.inventory.forEach((it) => { if (it?.baseId === id) ok = true; });
        return ok;
    }

    list(p: Player): void {
        if (!this.has(p, LAPTOP)) return;
        this.d.clientOf(p.sessionId)?.send("stockList", {
            now: Date.now(), nextAt: market.nextAt,
            rows: STOCKS.map((s) => ({ id: s.id, price: market.price.get(s.id), hist: market.hist.get(s.id) })),
            book: p.stocks, hackAt: (lastHack.get(this.key(p)) ?? -R.HACK_COOLDOWN_MS) + R.HACK_COOLDOWN_MS,
        });
    }

    trade(p: Player, buy: boolean, id: unknown, lots: unknown): string {
        if (!this.has(p, LAPTOP)) return "要有手提電腦先買賣到股票";
        const s = stockDef(id);
        const n = Math.floor(Number(lots)) * R.LOT;
        if (!s || !(n > 0)) return "冇呢隻股票";
        const price = market.price.get(s.id)!;
        const own = p.stocks[s.id] ?? { n: 0, cost: 0 };
        let text: string;
        if (buy) {
            const total = buyCost(price, n);
            if (own.cost + total > R.MAX_COST) return `每隻股票最多落 $${R.MAX_COST.toLocaleString("en-US")} 本`;
            if (p.money < total) return `要 $${total}（連手續費），你得 $${p.money}`;
            p.money -= total;
            p.stocks[s.id] = { n: own.n + n, cost: own.cost + total };
            text = `買入 ${s.name} ${n} 股 @ $${price}，共 $${total}`;
        } else {
            if (own.n < n) return `你淨係得 ${own.n} 股 ${s.name}`;
            const get = sellValue(price, n);
            const cost = Math.round((own.cost * n) / own.n);
            p.money += get;
            if (own.n === n) delete p.stocks[s.id]; else p.stocks[s.id] = { n: own.n - n, cost: own.cost - cost };
            text = `賣出 ${s.name} ${n} 股 @ $${price}，收 $${get}（${get >= cost ? "賺" : "蝕"} $${Math.abs(get - cost)}）`;
        }
        console.log(`📈 [Stock] ${p.name} ${text}`);
        this.list(p);
        return text;
    }

    // ==================== 入侵 ====================

    hackStart(p: Player): string {
        if (p.role === "police") return "警察唔可以入侵股票行";
        if (!this.has(p, LAPTOP)) return "要有手提電腦先入侵到";
        if (!this.has(p, MODEM)) return "仲欠電腦 Modem（電腦舖有得賣）";
        if (p.skills.computer.lv < 1) return "未學識電腦，去職業介紹所學";
        if (p.inCombatWith || p.inCombatWithEnemy) return "打緊交，冇手撳電腦";
        const wait = (lastHack.get(this.key(p)) ?? 0) + R.HACK_COOLDOWN_MS - Date.now();
        if (wait > 0) return `股票行啱啱加強咗防火牆，${Math.ceil(wait / 60_000)} 分鐘後再試`;
        const c = makeHack(p.skills.computer.lv);
        lastHack.set(this.key(p), Date.now());
        this.hacks.set(p.sessionId, { phase: "play", c, at: Date.now() });
        this.d.clientOf(p.sessionId)?.send("hackChallenge", c);
        return "";
    }

    hackAnswer(p: Player, hits: unknown): void {
        const h = this.hacks.get(p.sessionId);
        if (h?.phase !== "play") return;
        this.hacks.delete(p.sessionId);
        const r = checkHack(h.c, hits, Date.now() - h.at);
        const send = (m: object) => this.d.clientOf(p.sessionId)?.send("hackResult", m);
        if (!r.ok) {
            this.d.gain(p, "computer", R.HACK_EXP_LOSE);
            const caught = this.caught(p, r.misses);
            send({ ok: false, caught });
            if (caught) this.d.jail(p);
            return;
        }
        this.d.gain(p, "computer", R.HACK_EXP_WIN);
        // 俾多半秒網絡延遲
        this.hacks.set(p.sessionId, { phase: "choose", misses: r.misses, until: Date.now() + R.HACK_CHOOSE_MS + 600 });
        send({ ok: true, chooseMs: R.HACK_CHOOSE_MS });
    }

    hackChoose(p: Player, id: unknown, up: unknown): string {
        const h = this.hacks.get(p.sessionId);
        if (h?.phase !== "choose") return "";
        this.hacks.delete(p.sessionId);
        const s = stockDef(id);
        let text = "太慢，連線斷咗，股價冇變到";
        if (s && Date.now() <= h.until) {
            const [a, b] = R.HACK_MOVE;
            const k = a + Math.random() * (b - a);
            const from = market.price.get(s.id)!;
            const to = market.shock(s.id, up ? 1 + k : 1 - k);
            text = `入侵成功：${s.name} ${up ? "升" : "跌"}到 $${to}`;
            this.d.announce(`【財經】${s.name} 股價異動，${up ? "急升" : "急跌"} ${Math.abs((to / from - 1) * 100).toFixed(1)}%`);
            console.log(`💻 [Hack] ${p.name} 令 ${s.name} $${from} → $${to}`);
        }
        this.list(p);
        if (this.caught(p, h.misses)) { this.d.jail(p); return `${text}；不過俾網絡警察追蹤到，拉咗你`; }
        return text;
    }

    private caught(p: Player, misses: number): boolean {
        const c = process.env.HACK_CAUGHT ? Number(process.env.HACK_CAUGHT) : caughtChance(p.skills.computer.lv, misses);
        return Math.random() < c;
    }

    /** 測試用：清走冷卻 */
    resetCooldown(p: Player): void { lastHack.delete(this.key(p)); }

    onLeave(sid: string): void { this.hacks.delete(sid); }
}
