/**
 * 原裝賺錢玩法（MoneyMission.htm、Minigames.html）：搏擊會、速遞公司、大細、魚蝦蟹
 * 規則同數字見 shared/original/underworld.ts。
 *
 * - 搏擊會：櫃面報名繳 $500 → 車輪戰（對手喺擂台出現）；贏咗揀繼續（回滿血、獎金 +$500、對手再強啲）或者攞錢走；
 *   輸咗（被打低）所有獎金沒收，唔送醫院、唔跌嘢，血剩 1；行開擂台當棄權
 * - 速遞公司：六個工作揀一個，攞貨（背包「速遞貨物」）送到目的地先收錢；一次一個工作；警察唔可以打工
 * - 博彩會：大細（圍骰莊家通殺，1 賠 1）、魚蝦蟹（押中幾粒賠幾倍）
 * - 廟：求簽（每日一次，香油錢 $10；100 枝原裝籤）
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy, Item } from "../rooms/schema/GameState";
import {
    FIGHT_CLUB_RULES as FC, COURIER_RULES as CR, COURIER_DESTINATIONS, GAMBLE_RULES as GR,
    FACILITIES, GAME_CONSTANTS, TERRITORY_RULES, maxHpForLevel, streetToWorld, sicBoResult, fishPrawnCrabPayout,
    FORTUNE_LOTS, FORTUNE_RULES, FortuneLot, hkClock,
} from "@gangs-online/shared";
import { nearFacility } from "./OriginalEconomy";
import { enemyHitsPlayer, combatText } from "./OriginalCombat";

const at = (kind: string) => {
    const f = FACILITIES.find((x) => x.kind === kind)!;
    return { ...streetToWorld(f.u, f.v), u: f.u, v: f.v };
};
const ARENA = at("fightclub");
const OFFICE = at("courier");
const ARENA_LEAVE_RANGE = 30;

interface Bout { sessionId: string; round: number; prize: number; enemyId: string; state: "fighting" | "won"; }
interface CourierJob { dest: string; u: number; v: number; pay: number; }

export class JobsSystem {
    private bouts = new Map<string, Bout>();              // sessionId → 搏擊會
    private offers = new Map<string, CourierJob[]>();     // sessionId → 速遞公司六個工作
    private deliveries = new Map<string, CourierJob>();   // sessionId → 接咗嘅速遞
    private lastHit = new Map<string, number>();
    private fortunes = new Map<string, { day: string; n: number }>(); // uid → 今日求咗幾多次

    constructor(
        private players: MapSchema<Player>,
        private enemies: MapSchema<Enemy>,
        private send: (p: Player, type: string, msg: unknown) => void,
        private broadcast: (type: string, msg: unknown) => void,
    ) {}

    // ==================== 搏擊會 ====================

    private spawnOpponent(p: Player, b: Bout): void {
        const lv = Math.max(1, p.level + (b.round - 1) * FC.OPPONENT_LEVEL_STEP);
        const e = new Enemy();
        e.id = `fc_${p.sessionId}_${b.round}`;
        const pos = streetToWorld(ARENA.u + 3, ARENA.v);
        e.x = pos.x; e.z = pos.z;
        e.name = `搏擊會第 ${b.round} 場對手 Lv${lv}`;
        e.level = lv;
        e.maxHp = maxHpForLevel(lv);
        e.hp = e.maxHp;
        e.type = "enemy";
        e.npcType = "gangs";
        e.attack = 0;
        e.territoryId = "fightclub"; // EnemyManager 唔郁佢（AI 喺呢度）
        this.enemies.set(e.id, e);
        b.enemyId = e.id;
    }

    private endBout(sessionId: string): void {
        const b = this.bouts.get(sessionId);
        if (!b) return;
        this.enemies.delete(b.enemyId);
        this.players.forEach((x) => { if (x.inCombatWithEnemy === b.enemyId) x.inCombatWithEnemy = ""; });
        this.bouts.delete(sessionId);
    }

    fightClubJoin(p: Player): string {
        if (!nearFacility(p, "fightclub")) return "要去搏擊會櫃面先報得名";
        if (this.bouts.has(p.sessionId)) return "你已經喺擂台";
        if (p.hp <= 0 || p.inPrison) return "你而家報唔到名";
        if (p.money < FC.ENTRY_FEE) return `報名費 $${FC.ENTRY_FEE}，你得 $${p.money}`;
        p.money -= FC.ENTRY_FEE;
        p.hp = p.maxHp;
        const b: Bout = { sessionId: p.sessionId, round: 1, prize: FC.FIRST_PRIZE, enemyId: "", state: "fighting" };
        this.bouts.set(p.sessionId, b);
        this.spawnOpponent(p, b);
        return `報咗名（$${FC.ENTRY_FEE}），第 1 場開始！打贏有 $${b.prize}`;
    }

    fightClubContinue(p: Player, yes: boolean): string {
        const b = this.bouts.get(p.sessionId);
        if (!b || b.state !== "won") return "而家唔使揀";
        if (!yes) {
            p.money += b.prize;
            this.endBout(p.sessionId);
            return `攞咗 $${b.prize} 獎金走人`;
        }
        b.round += 1;
        b.prize += FC.PRIZE_STEP;
        b.state = "fighting";
        p.hp = p.maxHp;
        this.spawnOpponent(p, b);
        return `第 ${b.round} 場開始！打贏獎金升到 $${b.prize}（輸咗全部沒收）`;
    }

    /** 擂台上被打低：獎金沒收、唔送醫院；回傳 true = 搏擊會處理咗 */
    onDowned(p: Player): boolean {
        const b = this.bouts.get(p.sessionId);
        if (!b) return false;
        this.endBout(p.sessionId);
        p.hp = 1;
        p.inCombatWith = ""; p.inCombatWithEnemy = "";
        this.send(p, "notification", `第 ${b.round} 場輸咗，所有獎金沒收`);
        return true;
    }

    // ==================== 速遞公司 ====================

    courierList(p: Player) {
        if (!nearFacility(p, "courier")) return { error: "要去速遞公司先睇得工作", jobs: [], active: null };
        if (p.role === "police") return { error: "警察唔可以打工賺錢", jobs: [], active: null };
        const pool = [...COURIER_DESTINATIONS];
        const jobs: CourierJob[] = [];
        while (jobs.length < CR.JOBS && pool.length) {
            const d = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            const w = streetToWorld(d.u, d.v);
            const dist = Math.hypot(w.x - OFFICE.x, w.z - OFFICE.z);
            jobs.push({ dest: d.name, u: d.u, v: d.v, pay: Math.max(CR.MIN_PAY, Math.round(dist * CR.PAY_PER_METER)) });
        }
        this.offers.set(p.sessionId, jobs);
        const active = this.deliveries.get(p.sessionId);
        return { error: "", jobs: jobs.map((j) => ({ dest: j.dest, pay: j.pay })), active: active ? { dest: active.dest, pay: active.pay } : null };
    }

    courierAccept(p: Player, index: number): string {
        if (!nearFacility(p, "courier")) return "要喺速遞公司先接得工作";
        if (p.role === "police") return "警察唔可以打工賺錢";
        if (this.deliveries.has(p.sessionId)) return "你手上已經有一單，送完先接第二單";
        const job = this.offers.get(p.sessionId)?.[Math.floor(Number(index))];
        if (!job) return "冇呢個工作";
        const it = new Item();
        it.id = `parcel_${Date.now().toString(36)}`;
        it.baseId = CR.ITEM_BASE_ID;
        it.name = `速遞貨物（送去${job.dest}）`;
        it.type = "quest";
        it.value = 0;
        p.inventory.push(it);
        this.deliveries.set(p.sessionId, job);
        return `接咗工作：送貨去「${job.dest}」，送到收 $${job.pay}`;
    }

    courierCancel(p: Player): string {
        if (!this.deliveries.delete(p.sessionId)) return "你冇速遞工作";
        this.removeParcel(p);
        return "放棄咗速遞工作";
    }

    private removeParcel(p: Player): void {
        for (let i = p.inventory.length - 1; i >= 0; i--) if (p.inventory.at(i)!.baseId === CR.ITEM_BASE_ID) p.inventory.deleteAt(i);
    }

    // ==================== 博彩會：大細、魚蝦蟹 ====================

    private betOk(p: Player, amount: unknown): number | string {
        if (!nearFacility(p, "betting")) return "要去博彩會先賭得";
        const a = Math.floor(Number(amount));
        if (!(a >= GR.MIN_BET && a <= GR.MAX_BET)) return `注碼 $${GR.MIN_BET}–$${GR.MAX_BET}`;
        if (a > p.money) return `你得 $${p.money}`;
        return a;
    }

    private dice(sides: number): number[] {
        return Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * sides));
    }

    sicBo(p: Player, bet: string, amount: unknown): string {
        const a = this.betOk(p, amount);
        if (typeof a === "string") return a;
        if (bet !== "big" && bet !== "small") return "押大定押細？";
        const d = this.dice(6);
        const r = sicBoResult(d, bet);
        p.money += r.win ? a : -a;
        return `骰：${d.join(" ")}（${r.total} 點${r.triple ? "，圍骰莊家通殺" : r.total >= 11 ? "，大" : "，細"}）— ${r.win ? `贏 $${a}` : `輸 $${a}`}`;
    }

    fishPrawnCrab(p: Player, pick: number, amount: unknown): string {
        const a = this.betOk(p, amount);
        if (typeof a === "string") return a;
        const k = Math.floor(Number(pick));
        if (!(k >= 0 && k < GR.FISH_PRAWN_CRAB.length)) return "押邊樣？";
        const d = this.dice(6).map((x) => x - 1);
        const back = fishPrawnCrabPayout(d, k, a);
        p.money += back - a;
        return `開：${d.map((x) => GR.FISH_PRAWN_CRAB[x]).join(" ")}　押${GR.FISH_PRAWN_CRAB[k]} — ${back > 0 ? `贏 $${back - a}` : `輸 $${a}`}`;
    }

    // ==================== 廟：求簽 ====================

    drawFortune(p: Player): { text: string; lot: FortuneLot | null } {
        if (!nearFacility(p, "temple")) return { text: "要去廟先求得簽", lot: null };
        const day = hkClock(Date.now()).day;
        const key = p.firebaseUid || p.sessionId;
        const rec = this.fortunes.get(key);
        const used = rec && rec.day === day ? rec.n : 0;
        if (used >= FORTUNE_RULES.PER_DAY) return { text: "今日已經求過簽，聽日再嚟", lot: null };
        if (p.money < FORTUNE_RULES.PRICE) return { text: `香油錢 $${FORTUNE_RULES.PRICE}，你得 $${p.money}`, lot: null };
        p.money -= FORTUNE_RULES.PRICE;
        this.fortunes.set(key, { day, n: used + 1 });
        const lot = FORTUNE_LOTS[Math.floor(Math.random() * FORTUNE_LOTS.length)];
        return { text: `求得第${lot.name}籤（${lot.level}）`, lot };
    }

    // ==================== 每 tick ====================

    update(): void {
        const now = Date.now();
        // 搏擊會：對手追打、贏咗問繼續、行開當棄權
        for (const b of [...this.bouts.values()]) {
            const p = this.players.get(b.sessionId);
            if (!p) { this.endBout(b.sessionId); continue; }
            if (Math.hypot(p.x - ARENA.x, p.z - ARENA.z) > ARENA_LEAVE_RANGE) {
                this.endBout(b.sessionId);
                this.send(p, "notification", "你行開咗擂台，當棄權，獎金沒收");
                continue;
            }
            if (b.state !== "fighting") continue;
            const e = this.enemies.get(b.enemyId);
            if (!e || e.hp <= 0) {
                b.state = "won";
                this.send(p, "fightClubPrompt", { round: b.round, prize: b.prize, nextPrize: b.prize + FC.PRIZE_STEP });
                this.send(p, "notification", `第 ${b.round} 場贏咗！攞 $${b.prize} 走，定繼續博 $${b.prize + FC.PRIZE_STEP}？`);
                continue;
            }
            const d = Math.hypot(p.x - e.x, p.z - e.z);
            if (d > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                e.x += ((p.x - e.x) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.z += ((p.z - e.z) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.state = "chase";
            } else if (p.inCombatWithEnemy !== e.id && p.hp > 0 && now - (this.lastHit.get(e.id) || 0) >= TERRITORY_RULES.GUARD_ATTACK_INTERVAL_MS) {
                this.lastHit.set(e.id, now);
                e.state = "attack";
                const res = enemyHitsPlayer(e, p);
                p.hp = Math.max(0, p.hp - res.damage);
                this.broadcast("combatText", { targetId: p.sessionId, text: combatText(res), from: e.id });
            }
        }
        // 速遞：送到目的地就收錢
        this.deliveries.forEach((job, sid) => {
            const p = this.players.get(sid);
            if (!p) return;
            const w = streetToWorld(job.u, job.v);
            if (Math.hypot(p.x - w.x, p.z - w.z) > CR.ARRIVE_RANGE) return;
            this.deliveries.delete(sid);
            this.removeParcel(p);
            p.money += job.pay;
            this.send(p, "notification", `貨送到「${job.dest}」，收到 $${job.pay}`);
        });
    }

    onLeave(sessionId: string): void {
        this.endBout(sessionId);
        this.offers.delete(sessionId);
        this.deliveries.delete(sessionId);
    }
}
