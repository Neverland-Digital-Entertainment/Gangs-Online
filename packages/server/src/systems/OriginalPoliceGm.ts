/**
 * 原裝警察細節同 GM 模式（Old_GDD/GamePlay.htm「警察」、「善惡值」、「GM模式」）
 *
 * 警察：
 * - 搜身：每日（香港時間）十次，3 米內；搜到違禁品（非警察配槍嘅鎗、子彈）即時沒收，對方收到訊息
 * - 警署（監獄入口）：警察可以放犯，放咗即刻降一級；任何人可以保釋，善惡值正數越高越平
 * GM（伺服器環境變數 GM_UIDS，逗號分隔 Firebase UID；client 改唔到）：
 *   /禁言 名 分鐘、/解禁 名、/加錢 名 金額、/減錢 名 金額、/加物品 名 物品ID或名、/減物品 名 物品名、
 *   /無敵、/瞬移 名、/踢 名、/鎖 名 小時、/解鎖 名
 * 鎖戶口寫入數據庫 accountLocks；禁言、無敵放記憶體。
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player } from "../rooms/schema/GameState";
import {
    POLICE_EXTRA_RULES as PX, POLICE_WEAPONS, POLICE_RANKS, bailPrice, originalItem, ORIGINAL_ITEMS, hkClock,
} from "@gangs-online/shared";
import { getFirestore } from "../services/FirebaseService";
import { nearFacility } from "./OriginalEconomy";
import { makeOriginalItemById } from "./OriginalItems";

const GM_UIDS = new Set(String(process.env.GM_UIDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const LOCKS_PATH = "accountLocks";

export interface PoliceGmDeps {
    players: MapSchema<Player>;
    clients: () => Client[];
    release: (p: Player) => void;                    // 出獄（傳送返出生點）
    teleport: (p: Player, x: number, z: number) => void;
    onItemRemoved: (p: Player, index: number) => void;
}

export class PoliceGmSystem {
    private frisks = new Map<string, { day: string; n: number }>();
    private muted = new Map<string, number>();       // uid → 禁言到幾時
    readonly invincible = new Set<string>();         // sessionId

    constructor(private d: PoliceGmDeps) {}

    private clientOf(p: Player): Client | undefined {
        return this.d.clients().find((c) => c.sessionId === p.sessionId);
    }

    private byName(name: string): Player | null {
        let hit: Player | null = null;
        this.d.players.forEach((p) => { if (p.name === name) hit = p; });
        return hit;
    }

    private isContraband(baseId: string): boolean {
        const def = originalItem(baseId);
        return !!def && PX.CONTRABAND_CATS.includes(def.cat) && !POLICE_WEAPONS.has(def.id);
    }

    // ==================== 搜身 ====================

    frisk(police: Player, targetSessionId: string): string {
        if (police.role !== "police") return "警察先可以搜身";
        const t = this.d.players.get(String(targetSessionId));
        if (!t || t === police) return "冇呢個人";
        if (Math.hypot(t.x - police.x, t.z - police.z) > PX.FRISK_RANGE) return `要行近啲（${PX.FRISK_RANGE} 米內）先搜得身`;
        const day = hkClock(Date.now()).day;
        const key = police.firebaseUid || police.sessionId;
        const rec = this.frisks.get(key);
        const used = rec && rec.day === day ? rec.n : 0;
        if (used >= PX.FRISK_PER_DAY) return `今日已經搜咗 ${PX.FRISK_PER_DAY} 次身`;
        this.frisks.set(key, { day, n: used + 1 });
        const taken: string[] = [];
        for (let i = t.inventory.length - 1; i >= 0; i--) {
            const it = t.inventory.at(i)!;
            if (!this.isContraband(it.baseId)) continue;
            taken.push(it.name);
            t.inventory.deleteAt(i);
            this.d.onItemRemoved(t, i);
        }
        const w = t.equipment.get("weapon");
        if (w && this.isContraband(w.baseId)) { taken.push(w.name); t.equipment.delete("weapon"); }
        this.clientOf(t)?.send("notification", taken.length
            ? `警察 ${police.name} 搜你身，沒收咗：${taken.join("、")}`
            : `警察 ${police.name} 搜咗你身，冇搜到違禁品`);
        return `搜身（今日第 ${used + 1}/${PX.FRISK_PER_DAY} 次）：${taken.length ? `沒收咗 ${taken.join("、")}` : "冇違禁品"}`;
    }

    // ==================== 警署：保釋、放犯 ====================

    prisonList(p: Player) {
        const now = Date.now();
        const out: { sessionId: string; name: string; minutesLeft: number; bail: number }[] = [];
        this.d.players.forEach((x) => {
            if (!x.inPrison) return;
            const left = Math.max(0, x.prisonReleaseTime - now);
            out.push({ sessionId: x.sessionId, name: x.name, minutesLeft: Math.ceil(left / 60_000), bail: bailPrice(left, p.moral) });
        });
        return { prisoners: out, isPolice: p.role === "police" };
    }

    bail(p: Player, prisonerSessionId: string): string {
        if (!nearFacility(p, "police")) return "要去警署先保釋得";
        const t = this.d.players.get(String(prisonerSessionId));
        if (!t || !t.inPrison) return "佢唔喺監獄";
        if (t === p) return "唔可以自己保釋自己";
        const price = bailPrice(t.prisonReleaseTime - Date.now(), p.moral);
        if (p.money < price) return `保釋金 $${price}，你得 $${p.money}`;
        p.money -= price;
        this.d.release(t);
        this.clientOf(t)?.send("notification", `${p.name} 俾咗 $${price} 保釋你出獄`);
        return `用 $${price} 保釋咗 ${t.name}`;
    }

    policeRelease(police: Player, prisonerSessionId: string): string {
        if (police.role !== "police") return "警察先可以放犯";
        if (!nearFacility(police, "police")) return "要去警署先放得犯";
        const t = this.d.players.get(String(prisonerSessionId));
        if (!t || !t.inPrison) return "佢唔喺監獄";
        this.d.release(t);
        police.rank = Math.max(0, police.rank - 1);
        this.clientOf(t)?.send("notification", `警察 ${police.name} 放咗你出獄`);
        return `放咗 ${t.name}，你被降職做${POLICE_RANKS[police.rank]}`;
    }

    // ==================== GM ====================

    isGM(p: Player): boolean {
        return !!p.firebaseUid && GM_UIDS.has(p.firebaseUid);
    }

    isMuted(p: Player): boolean {
        const until = this.muted.get(p.firebaseUid || p.sessionId) || 0;
        return until > Date.now();
    }

    /** 鎖咗戶口：回傳鎖到幾時（冇鎖 0） */
    async lockedUntil(uid: string): Promise<number> {
        const db = getFirestore();
        if (!db || !uid) return 0;
        try {
            const snap = await db.collection(LOCKS_PATH).doc(uid).get();
            const until = snap.exists ? Number(snap.data()?.until) || 0 : 0;
            return until > Date.now() ? until : 0;
        } catch { return 0; }
    }

    /** GM 指令；處理咗回傳 true */
    handleCommand(gm: Player, client: Client, raw: string): boolean {
        const m = /^\/(禁言|解禁|加錢|減錢|加物品|減物品|無敵|瞬移|踢|鎖|解鎖)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/.exec(String(raw ?? "").trim());
        if (!m) return false;
        const reply = (t: string) => client.send("notification", `[GM] ${t}`);
        if (!this.isGM(gm)) { reply("你唔係 GM"); return true; }
        const [, cmd, name, arg] = m;
        if (cmd === "無敵") {
            if (this.invincible.has(gm.sessionId)) { this.invincible.delete(gm.sessionId); reply("無敵狀態：關"); }
            else { this.invincible.add(gm.sessionId); gm.hp = gm.maxHp; reply("無敵狀態：開"); }
            return true;
        }
        if (cmd === "解鎖") {
            if (!name) { reply("用法：/解鎖 名"); return true; }
            void this.unlockByName(name).then(reply);
            return true;
        }
        const t = name ? this.byName(name) : null;
        if (!t) { reply(`搵唔到 ${name ?? ""}（要喺線）`); return true; }
        const num = Math.floor(Number(arg));
        switch (cmd) {
            case "禁言": {
                const mins = num > 0 ? num : 10;
                this.muted.set(t.firebaseUid || t.sessionId, Date.now() + mins * 60_000);
                this.clientOf(t)?.send("notification", `你被 GM 禁言 ${mins} 分鐘`);
                reply(`禁言咗 ${t.name} ${mins} 分鐘`);
                break;
            }
            case "解禁":
                this.muted.delete(t.firebaseUid || t.sessionId);
                reply(`解除咗 ${t.name} 嘅禁言`);
                break;
            case "加錢": case "減錢": {
                if (!(num > 0)) { reply(`用法：/${cmd} 名 金額`); break; }
                t.money = Math.max(0, t.money + (cmd === "加錢" ? num : -num));
                reply(`${t.name} 而家有 $${t.money}`);
                break;
            }
            case "加物品": {
                const key = String(arg ?? "").trim();
                const def = originalItem(key) ?? ORIGINAL_ITEMS.find((x) => x.name === key);
                const it = def ? makeOriginalItemById(def.id) : null;
                if (!it) { reply(`冇呢件物品：${key}`); break; }
                t.inventory.push(it);
                reply(`俾咗 ${t.name}：${it.name}`);
                break;
            }
            case "減物品": {
                const key = String(arg ?? "").trim();
                let idx = -1;
                t.inventory.forEach((it, i) => { if (idx < 0 && (it.name === key || it.baseId === key)) idx = i; });
                if (idx < 0) { reply(`${t.name} 冇 ${key}`); break; }
                const nm = t.inventory.at(idx)!.name;
                t.inventory.deleteAt(idx);
                this.d.onItemRemoved(t, idx);
                reply(`攞走咗 ${t.name} 嘅 ${nm}`);
                break;
            }
            case "瞬移":
                this.d.teleport(gm, t.x + 1, t.z);
                reply(`瞬移去咗 ${t.name} 身邊`);
                break;
            case "踢": {
                const c = this.clientOf(t);
                c?.send("notification", "你被 GM 踢出遊戲");
                c?.leave(4003);
                reply(`踢走咗 ${t.name}`);
                break;
            }
            case "鎖": {
                const hours = num > 0 ? num : 24;
                const db = getFirestore();
                if (t.firebaseUid && db) {
                    void db.collection(LOCKS_PATH).doc(t.firebaseUid).set({ until: Date.now() + hours * 3600_000, by: gm.name, name: t.name });
                }
                const c = this.clientOf(t);
                c?.send("notification", `你嘅戶口被 GM 鎖咗 ${hours} 小時`);
                c?.leave(4003);
                reply(`鎖咗 ${t.name} 嘅戶口 ${hours} 小時`);
                break;
            }
        }
        return true;
    }

    private async unlockByName(name: string): Promise<string> {
        const db = getFirestore();
        if (!db) return "冇數據庫";
        const snap = await db.collection(LOCKS_PATH).where("name", "==", name).get();
        let n = 0;
        const dels: Promise<any>[] = [];
        snap.forEach((doc: any) => { n++; dels.push(db.collection(LOCKS_PATH).doc(doc.id).delete()); });
        await Promise.all(dels);
        return n ? `解鎖咗 ${name}` : `${name} 冇被鎖`;
    }

    /** 每 tick：無敵嘅 GM 補滿血 */
    update(): void {
        this.invincible.forEach((sid) => {
            const p = this.d.players.get(sid);
            if (!p) { this.invincible.delete(sid); return; }
            if (p.hp < p.maxHp) p.hp = p.maxHp;
        });
    }
}
