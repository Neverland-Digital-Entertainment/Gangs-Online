/**
 * 原裝街頭玩法（伺服器端）：新手禮物、追殺令、收保護費、六合彩
 * 規則同數字見 shared/original/underworld.ts。
 *
 * - 追殺令：古惑仔喺 NPC 身邊發（扣酬金做按金）或者接；接咗嘅人殺到目標 → 攞酬金、唔會通緝。
 *   一日冇人殺到就退返酬金俾發令人（離線就等佢上線先退）。寫入數據庫 bountyOrders。
 * - 收保護費：喺舖頭 NPC 身邊收，$10–$10,000，每 $10 扣 1 點善惡值；同一間舖一個鐘收一次。警察唔收得。
 * - 六合彩：博彩會買彩票（背包物品），每日香港時間晚上七點攪珠（數據庫 mark6Draws），攞彩票返博彩會對獎。
 *   測試：testMark6Draw 即刻攪今期。
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy, Item } from "../rooms/schema/GameState";
import {
    STARTER_KIT, BOUNTY_RULES as BR, PROTECTION_RULES as PR, MARK6_RULES as M6,
    mark6Prize, mark6DrawIdFor, clampMoral, hkClock,
} from "@gangs-online/shared";
import { getFirestore } from "../services/FirebaseService";
import { makeOriginalItemById } from "./OriginalItems";
import { nearFacility } from "./OriginalEconomy";

/** 新手禮物：一件隨機武器 + 錢 */
export function giveStarterKit(p: Player): string {
    p.money += STARTER_KIT.MONEY;
    const id = STARTER_KIT.WEAPONS[Math.floor(Math.random() * STARTER_KIT.WEAPONS.length)];
    const w = makeOriginalItemById(id);
    if (w) p.inventory.push(w);
    return w?.name ?? "";
}

interface BountyOrder {
    id: string; issuerUid: string; issuerName: string; targetUid: string; targetName: string;
    reward: number; createdAt: number; takers: string[]; expired?: boolean;
}
interface Mark6Draw { drawId: string; numbers: number[]; special: number; drawnAt: number; }

const BOUNTY_PATH = "bountyOrders";
const MARK6_PATH = "mark6Draws";
const pad2 = (n: number) => String(n).padStart(2, "0");

export class UnderworldSystem {
    private bounties = new Map<string, BountyOrder>();
    private draws = new Map<string, Mark6Draw>();
    private protectionAt = new Map<string, number>(); // `${uid}|${npcId}` → 上次收
    private drawing = false;

    constructor(
        private players: MapSchema<Player>,
        private enemies: MapSchema<Enemy>,
        private announce: (text: string) => void,
    ) {}

    async load(): Promise<void> {
        const db = getFirestore();
        if (!db) return;
        try {
            (await db.collection(BOUNTY_PATH).get()).forEach((d: any) => this.bounties.set(d.id, { ...d.data(), id: d.id }));
            (await db.collection(MARK6_PATH).get()).forEach((d: any) => this.draws.set(d.id, { ...d.data(), drawId: d.id }));
            console.log(`[Underworld] 追殺令 ${this.bounties.size} 張、六合彩 ${this.draws.size} 期`);
        } catch (e) {
            console.error("[Underworld] 載入失敗:", e);
        }
    }

    private save(path: string, id: string, data: object | null): void {
        const db = getFirestore();
        if (!db) return;
        const ref = db.collection(path).doc(id);
        (data ? ref.set(JSON.parse(JSON.stringify(data))) : ref.delete()).catch((e: any) => console.error(`[Underworld] 寫入 ${path}/${id} 失敗:`, e));
    }

    private onlineByUid(uid: string): Player | null {
        let hit: Player | null = null;
        this.players.forEach((p) => { if (p.firebaseUid === uid) hit = p; });
        return hit;
    }

    /** 身邊（BR.NPC_RANGE 米內）嘅 NPC（市民、舖頭、任務；唔計警察） */
    private nearNpc(p: Player, range: number, types = ["citizen", "shop", "quest"]): Enemy | null {
        let best: Enemy | null = null;
        let bd = Infinity;
        this.enemies.forEach((e) => {
            if (e.type !== "npc" || !types.includes(e.npcType)) return;
            const d = Math.hypot(e.x - p.x, e.z - p.z);
            if (d <= range && d < bd) { bd = d; best = e; }
        });
        return best;
    }

    // ==================== 追殺令 ====================

    issueBounty(p: Player, targetName: string, reward: number): string {
        if (p.role !== "triad") return "古惑仔先可以發追殺令";
        if (!this.nearNpc(p, BR.NPC_RANGE)) return "要去 NPC 身邊先可以發追殺令";
        const r = Math.floor(Number(reward));
        if (!(r >= BR.MIN_REWARD)) return `酬金最少 $${BR.MIN_REWARD}`;
        if (r > p.money) return `你得 $${p.money} 現金`;
        let target: Player | null = null;
        this.players.forEach((x) => { if (x.name === String(targetName ?? "").trim()) target = x; });
        const t = target as Player | null;
        if (!t || !t.firebaseUid) return "搵唔到呢個玩家（要喺線）";
        if (t.firebaseUid === p.firebaseUid) return "唔可以追殺自己";
        p.money -= r;
        const o: BountyOrder = {
            id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            issuerUid: p.firebaseUid, issuerName: p.name, targetUid: t.firebaseUid, targetName: t.name,
            reward: r, createdAt: Date.now(), takers: [],
        };
        this.bounties.set(o.id, o);
        this.save(BOUNTY_PATH, o.id, o);
        return `發咗追殺令：${t.name}，酬金 $${r}（${Math.round(BR.EXPIRE_MS / 3600_000)} 小時冇人殺到就退返俾你）`;
    }

    listBounties(p: Player) {
        return [...this.bounties.values()].filter((o) => !o.expired).map((o) => ({
            id: o.id, targetName: o.targetName, reward: o.reward, issuerName: o.issuerName,
            taken: !!p.firebaseUid && o.takers.includes(p.firebaseUid),
            mine: o.issuerUid === p.firebaseUid, onMe: o.targetUid === p.firebaseUid,
        }));
    }

    takeBounty(p: Player, id: string): string {
        if (p.role !== "triad") return "古惑仔先可以執行追殺任務";
        if (!this.nearNpc(p, BR.NPC_RANGE)) return "要去 NPC 身邊先可以接追殺任務";
        const o = this.bounties.get(String(id));
        if (!o || o.expired) return "冇呢張追殺令";
        if (o.issuerUid === p.firebaseUid) return "唔可以接自己發嘅追殺令";
        if (o.targetUid === p.firebaseUid) return "唔可以接追殺自己嘅任務";
        if (!o.takers.includes(p.firebaseUid)) o.takers.push(p.firebaseUid);
        this.save(BOUNTY_PATH, o.id, o);
        return `接咗追殺任務：殺 ${o.targetName}，酬金 $${o.reward}（殺佢唔會被通緝）`;
    }

    /** 玩家殺玩家：兇手有接追殺目標嘅任務 → 攞酬金（呢個殺人唔算犯法）；回傳酬金，冇就 0 */
    bountyKill(killer: Player, victim: Player): number {
        if (!killer.firebaseUid || !victim.firebaseUid) return 0;
        let total = 0;
        for (const o of [...this.bounties.values()]) {
            if (o.expired || o.targetUid !== victim.firebaseUid || !o.takers.includes(killer.firebaseUid)) continue;
            total += o.reward;
            this.bounties.delete(o.id);
            this.save(BOUNTY_PATH, o.id, null);
            const issuer = this.onlineByUid(o.issuerUid);
            if (issuer) this.notify(issuer, `你對 ${o.targetName} 嘅追殺令已經由 ${killer.name} 完成`);
        }
        if (total > 0) killer.money += total;
        return total;
    }

    private notify: (p: Player, text: string) => void = () => {};
    setNotifier(fn: (p: Player, text: string) => void): void { this.notify = fn; }

    /** 過期退錢（發令人喺線先退，唔喺線就等上線） */
    private expireBounties(now: number): void {
        for (const o of [...this.bounties.values()]) {
            if (!o.expired && now - o.createdAt >= BR.EXPIRE_MS) { o.expired = true; this.save(BOUNTY_PATH, o.id, o); }
            if (!o.expired) continue;
            const issuer = this.onlineByUid(o.issuerUid);
            if (!issuer) continue;
            issuer.money += o.reward;
            this.bounties.delete(o.id);
            this.save(BOUNTY_PATH, o.id, null);
            this.notify(issuer, `追殺 ${o.targetName} 嘅追殺令過咗期，退返 $${o.reward} 俾你`);
        }
    }

    // ==================== 收保護費 ====================

    collectProtection(p: Player, npcId: string, amount: number): string {
        if (p.role === "police") return "警察唔可以收保護費";
        const npc = this.enemies.get(String(npcId));
        if (!npc || npc.type !== "npc" || npc.npcType !== "shop") return "要對住舖頭嘅人先收得保護費";
        if (Math.hypot(npc.x - p.x, npc.z - p.z) > PR.NPC_RANGE) return "行近啲先收得";
        const amt = Math.floor(Math.min(PR.MAX, Math.max(0, Number(amount) || 0)) / PR.UNIT) * PR.UNIT;
        if (amt < PR.MIN) return `最少收 $${PR.MIN}`;
        const key = `${p.firebaseUid || p.sessionId}|${npc.id}`;
        const last = this.protectionAt.get(key) || 0;
        const wait = last + PR.COOLDOWN_MS - Date.now();
        if (wait > 0) return `呢間舖啱啱俾咗，${Math.ceil(wait / 60000)} 分鐘後再嚟`;
        this.protectionAt.set(key, Date.now());
        const minus = amt / PR.UNIT;
        p.money += amt;
        p.moral = clampMoral(p.moral - minus);
        return `收咗 ${npc.name} $${amt} 保護費，善惡值 −${minus}（${p.moral}）`;
    }

    // ==================== 六合彩 ====================

    mark6Info() {
        const recent = [...this.draws.values()].sort((a, b) => (a.drawId < b.drawId ? 1 : -1)).slice(0, 3);
        return { price: M6.PRICE, nextDrawId: mark6DrawIdFor(Date.now()), results: recent.map((d) => ({ drawId: d.drawId, numbers: d.numbers, special: d.special })) };
    }

    buyMark6(p: Player, numbers: unknown, quickPick: boolean): string {
        if (!nearFacility(p, "betting")) return "要去博彩會先買得六合彩";
        let nums: number[];
        if (quickPick) {
            const pool = Array.from({ length: M6.MAX_NUMBER }, (_, i) => i + 1);
            nums = [];
            while (nums.length < M6.PICK) nums.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        } else {
            nums = Array.isArray(numbers) ? numbers.map((n) => Math.floor(Number(n))) : [];
        }
        nums = [...new Set(nums)].filter((n) => n >= 1 && n <= M6.MAX_NUMBER).sort((a, b) => a - b);
        if (nums.length !== M6.PICK) return `要揀 ${M6.PICK} 個唔同嘅號碼（1–${M6.MAX_NUMBER}）`;
        if (p.money < M6.PRICE) return `一注 $${M6.PRICE}，你得 $${p.money}`;
        const drawId = mark6DrawIdFor(Date.now());
        if (this.draws.has(drawId)) return "今期已經攪咗珠";
        p.money -= M6.PRICE;
        const item = new Item();
        item.id = `m6_${drawId}_${nums.join("-")}_${Math.random().toString(36).slice(2, 6)}`;
        item.baseId = M6.TICKET_BASE_ID;
        item.name = `六合彩 ${drawId}：${nums.map(pad2).join(" ")}`;
        item.type = "quest";
        item.value = 0;
        p.inventory.push(item);
        return `買咗六合彩（${drawId} 期）：${nums.map(pad2).join(" ")}`;
    }

    async claimMark6(p: Player, index: number): Promise<string> {
        if (!nearFacility(p, "betting")) return "要攞彩票返博彩會先對到獎";
        const it = p.inventory.at(Math.floor(Number(index)));
        if (!it || it.baseId !== M6.TICKET_BASE_ID) return "呢件唔係六合彩彩票";
        const [, drawId, numStr] = it.id.split("_");
        let d = this.draws.get(drawId);
        if (!d && drawId < mark6DrawIdFor(Date.now())) d = await this.draw(drawId); // 嗰日伺服器冇開：而家補攪
        if (!d) return `${drawId} 期未攪珠（晚上七點攪）`;
        const picked = numStr.split("-").map(Number);
        const win = mark6Prize(picked, d.numbers, d.special);
        p.inventory.deleteAt(Math.floor(Number(index)));
        if (!win) return `${drawId} 期冇中獎（攪珠結果 ${d.numbers.map(pad2).join(" ")} 特別號碼 ${pad2(d.special)}），彩票收返`;
        p.money += win.prize;
        if (win.prize >= 9_600) this.announce(`🎉 ${p.name} 中咗六合彩${win.name}，獎金 $${win.prize}！`);
        return `恭喜！${drawId} 期${win.name}，獎金 $${win.prize}`;
    }

    /** 攪珠：6 個號碼 + 1 個特別號碼 */
    private async draw(drawId: string): Promise<Mark6Draw> {
        const pool = Array.from({ length: M6.MAX_NUMBER }, (_, i) => i + 1);
        const take = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        const numbers = Array.from({ length: M6.PICK }, take).sort((a, b) => a - b);
        const d: Mark6Draw = { drawId, numbers, special: take(), drawnAt: Date.now() };
        this.draws.set(drawId, d);
        this.save(MARK6_PATH, drawId, d);
        this.announce(`🎱 六合彩 ${drawId} 期攪珠結果：${numbers.map(pad2).join(" ")}　特別號碼 ${pad2(d.special)}（去博彩會對獎）`);
        return d;
    }

    /** 測試用：即刻攪今期 */
    async testDraw(): Promise<void> {
        const id = mark6DrawIdFor(Date.now());
        if (!this.draws.has(id)) await this.draw(id);
    }

    // ==================== 每秒 ====================

    tick(now: number): void {
        this.expireBounties(now);
        const { day, minutes } = hkClock(now);
        if (!this.drawing && minutes >= M6.DRAW_HOUR * 60 && !this.draws.has(day)) {
            this.drawing = true;
            void this.draw(day).finally(() => { this.drawing = false; });
        }
    }

    /** 玩家上線：有過期追殺令就退錢 */
    onJoin(_p: Player): void {
        this.expireBounties(Date.now());
    }

    /** NPC 選單用：身邊有冇 NPC（俾 client 唔使自己計都得） */
    npcNear(p: Player): Enemy | null {
        return this.nearNpc(p, BR.NPC_RANGE);
    }
}
