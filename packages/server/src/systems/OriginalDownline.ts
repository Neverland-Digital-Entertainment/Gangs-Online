/**
 * 原裝傳銷系統（手下／上下線）—— 規則見 shared/original/downline.ts
 *
 * - 徵召：行近一個未有上線嘅玩家 → 邀請 → 對方答應就做你第一代手下（之後唔轉得上線；唔可以徵召自己嘅上線，避免打圈）
 * - 手下打鬥（殺 NPC／玩家／守衛）攞經驗 → 上面最多 8 代按 7/6/6/6/5/5/3/1% 累積「手下經驗」
 * - 喺會所秘書處（會所大廈大堂）攞手下經驗
 * 上線關係同手下經驗存喺玩家資料（players/<uid>.uplineUid、downlineExp、downlineCount）；
 * 上線唔喺線就先記住，每 30 秒用 increment 寫入數據庫。
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player } from "../rooms/schema/GameState";
import { DOWNLINE_RULES as D } from "@gangs-online/shared";
import { getFirestore, getFieldValue } from "../services/FirebaseService";
import { nearFacility } from "./OriginalEconomy";
import { gainExp } from "./OriginalCombat";
import { savePlayer } from "../data/persistence";

const MAX_CHAIN = 50; // 查打圈用（分成只計 8 代）

export class DownlineSystem {
    private uplineOf = new Map<string, string>();               // uid → 上線 uid（"" = 冇）
    private invites = new Map<string, { fromSid: string; until: number }>(); // 被邀請者 sessionId → 邀請
    private pendingExp = new Map<string, number>();             // 唔喺線嘅上線：未寫入嘅手下經驗
    private pendingCount = new Map<string, number>();           // 唔喺線嘅上線：未寫入嘅手下數目

    constructor(private players: MapSchema<Player>, private clients: () => Client[]) {}

    private clientOf(p: Player): Client | undefined {
        return this.clients().find((c) => c.sessionId === p.sessionId);
    }

    private online(uid: string): Player | null {
        let hit: Player | null = null;
        this.players.forEach((p) => { if (p.firebaseUid === uid) hit = p; });
        return hit;
    }

    /** 讀某人嘅上線（快取；唔喺線就讀數據庫） */
    private async upline(uid: string): Promise<string> {
        if (this.uplineOf.has(uid)) return this.uplineOf.get(uid)!;
        const on = this.online(uid);
        let up = on ? on.uplineUid : "";
        if (!on) {
            const db = getFirestore();
            try { up = db ? String((await db.collection("players").doc(uid).get()).data()?.uplineUid ?? "") : ""; } catch { up = ""; }
        }
        this.uplineOf.set(uid, up);
        return up;
    }

    /** 上線鏈（第一代上線先） */
    private async chain(uid: string, max = D.SHARES.length): Promise<string[]> {
        const out: string[] = [];
        let cur = uid;
        while (out.length < max) {
            const up = await this.upline(cur);
            if (!up || out.includes(up) || up === uid) break;
            out.push(up);
            cur = up;
        }
        return out;
    }

    /** 上線（預先讀定條鏈，等打鬥時唔使等數據庫） */
    onJoin(p: Player): void {
        if (!p.firebaseUid) return;
        this.uplineOf.set(p.firebaseUid, p.uplineUid || "");
        void this.chain(p.firebaseUid);
    }

    // ==================== 徵召 ====================

    invite(from: Player, targetSessionId: string): string {
        const t = this.players.get(String(targetSessionId));
        if (!t || t === from || !t.firebaseUid || !from.firebaseUid) return "冇呢個人";
        if (Math.hypot(t.x - from.x, t.z - from.z) > D.RECRUIT_RANGE) return `要行近啲（${D.RECRUIT_RANGE} 米內）先徵召得`;
        if (t.uplineUid) return `${t.name} 已經有上線`;
        this.invites.set(t.sessionId, { fromSid: from.sessionId, until: Date.now() + D.INVITE_EXPIRE_MS });
        this.clientOf(t)?.send("downlineInvite", { fromId: from.sessionId, fromName: from.name });
        return `邀請咗 ${t.name} 做你手下`;
    }

    async respond(t: Player, fromSessionId: string, accept: boolean): Promise<string> {
        const inv = this.invites.get(t.sessionId);
        this.invites.delete(t.sessionId);
        if (!inv || inv.fromSid !== fromSessionId || inv.until < Date.now()) return "邀請已經過咗期";
        const from = this.players.get(inv.fromSid);
        if (!from) return "對方已經離開";
        if (!accept) {
            this.clientOf(from)?.send("notification", `${t.name} 唔肯做你手下`);
            return "拒絕咗";
        }
        if (t.uplineUid) return "你已經有上線";
        const fromChain = await this.chain(from.firebaseUid, MAX_CHAIN);
        if (fromChain.includes(t.firebaseUid)) return `${from.name} 係你嘅手下，唔可以做佢手下`;
        t.uplineUid = from.firebaseUid;
        this.uplineOf.set(t.firebaseUid, from.firebaseUid);
        savePlayer(t, t.firebaseUid);
        // 上面每一代嘅手下數目 +1
        for (const uid of [from.firebaseUid, ...fromChain]) this.addCount(uid, 1);
        this.clientOf(from)?.send("notification", `${t.name} 做咗你嘅手下（第一代）`);
        return `你而家係 ${from.name} 嘅手下`;
    }

    private addCount(uid: string, n: number): void {
        const on = this.online(uid);
        if (on) on.downlineCount += n;
        else this.pendingCount.set(uid, (this.pendingCount.get(uid) || 0) + n);
    }

    // ==================== 經驗分成 ====================

    /** 手下打鬥攞經驗：上面 8 代分成（鏈未讀好就今次唔計，背後讀定） */
    onFightExp(p: Player, amount: number): void {
        if (!p.firebaseUid || amount <= 0) return;
        const ups: string[] = [];
        let cur = p.firebaseUid;
        for (let i = 0; i < D.SHARES.length; i++) {
            if (!this.uplineOf.has(cur)) { void this.chain(p.firebaseUid); break; }
            const up = this.uplineOf.get(cur)!;
            if (!up || ups.includes(up) || up === p.firebaseUid) break;
            ups.push(up);
            cur = up;
        }
        ups.forEach((uid, i) => {
            const share = Math.floor(amount * D.SHARES[i]);
            if (share <= 0) return;
            const on = this.online(uid);
            if (on) on.downlineExp += share;
            else this.pendingExp.set(uid, (this.pendingExp.get(uid) || 0) + share);
        });
    }

    /** 會所秘書處：攞手下經驗 */
    collect(p: Player): string {
        if (!nearFacility(p, "clubhouse")) return "要去會所大廈秘書處先攞得手下經驗";
        const n = Math.floor(p.downlineExp);
        if (n <= 0) return "暫時冇手下經驗";
        p.downlineExp = 0;
        const lv = gainExp(p, n);
        return `喺秘書處攞咗 ${n} 手下經驗${lv ? `，升到 Lv${lv}` : ""}`;
    }

    /** 每 30 秒：唔喺線嘅上線，將累積嘅手下經驗同手下數目寫入數據庫 */
    async flush(): Promise<void> {
        const db = getFirestore();
        if (!db) return;
        const uids = new Set([...this.pendingExp.keys(), ...this.pendingCount.keys()]);
        for (const uid of uids) {
            const exp = this.pendingExp.get(uid) || 0;
            const cnt = this.pendingCount.get(uid) || 0;
            this.pendingExp.delete(uid);
            this.pendingCount.delete(uid);
            const on = this.online(uid);
            if (on) { on.downlineExp += exp; on.downlineCount += cnt; continue; }
            try {
                const inc = getFieldValue().increment;
                await db.collection("players").doc(uid).set({ downlineExp: inc(exp), downlineCount: inc(cnt) }, { merge: true });
            } catch (e) {
                console.error("[Downline] 寫入失敗:", e);
            }
        }
    }
}
