/**
 * 原裝建立社團（Old_GDD/GamePlay.htm「建立社團」）
 *
 * - 等級 70、未有社團先可以「籌組」
 * - 24 小時內要有 20 位玩家支持；時間到先結算
 * - 成功：社團成立，支持者自動成為成員；每位成員（籌組人 + 支持者）扣 20% 總財產做社團流動資金
 * - 失敗：「因為支持人數不夠，所以你不能成功建立社團」
 * 環境變數（測試用）：SOCIETY_FOUND_MS、SOCIETY_FOUND_SUPPORTERS、SOCIETY_FOUND_LEVEL
 * 籌組狀態放喺記憶體，伺服器重開會冇（記錄喺問題清單）。
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player } from "../rooms/schema/GameState";
import { guildService } from "../services/GuildService";
import { societyService } from "../services/SocietyService";
import { SOCIETY_CONFIG } from "@gangs-online/shared";
import { becomeSocietyMember } from "./OriginalLaw";

export const FOUNDING_RULES = {
    MIN_LEVEL: Number(process.env.SOCIETY_FOUND_LEVEL) || SOCIETY_CONFIG.CREATE_MIN_LEVEL,
    SUPPORTERS: Number(process.env.SOCIETY_FOUND_SUPPORTERS) || SOCIETY_CONFIG.CREATE_SUPPORTERS,
    WINDOW_MS: Number(process.env.SOCIETY_FOUND_MS) || SOCIETY_CONFIG.CREATE_WINDOW_HOURS * 3600_000,
    ASSET_RATE: 0.2,
};

interface Pending { name: string; founderUid: string; founderName: string; supporters: Map<string, string>; deadline: number; }

export class SocietyFounding {
    private pending = new Map<string, Pending>(); // 社團名 → 籌組
    private settling = false;

    constructor(
        private players: MapSchema<Player>,
        private clients: () => Client[],
        private announce: (text: string) => void,
    ) {}

    list(): { name: string; founderName: string; supporters: number; needed: number; secondsLeft: number }[] {
        const now = Date.now();
        return [...this.pending.values()].map((p) => ({
            name: p.name, founderName: p.founderName, supporters: p.supporters.size,
            needed: FOUNDING_RULES.SUPPORTERS, secondsLeft: Math.max(0, Math.round((p.deadline - now) / 1000)),
        }));
    }

    start(p: Player, rawName: string): string | null {
        const name = String(rawName ?? "").trim();
        if (!p.firebaseUid) return "請先登入";
        if (!name || name.length > 12) return "社團名要 1 至 12 個字";
        if (p.guildId) return "你已經有社團";
        if (p.role === "police") return "警察唔可以組織社團";
        if (p.level < FOUNDING_RULES.MIN_LEVEL) return `要 Lv${FOUNDING_RULES.MIN_LEVEL} 先可以建立社團（你 Lv${p.level}）`;
        if (this.pending.has(name)) return "已經有人用緊呢個名籌組";
        for (const x of this.pending.values()) if (x.founderUid === p.firebaseUid) return `你已經喺度籌組「${x.name}」`;
        this.pending.set(name, { name, founderUid: p.firebaseUid, founderName: p.name, supporters: new Map(), deadline: Date.now() + FOUNDING_RULES.WINDOW_MS });
        const hours = FOUNDING_RULES.WINDOW_MS / 3600_000;
        this.announce(`📣 ${p.name} 籌組社團「${name}」：${hours >= 1 ? `${hours} 小時` : `${Math.round(FOUNDING_RULES.WINDOW_MS / 1000)} 秒`}內要有 ${FOUNDING_RULES.SUPPORTERS} 人支持（社團介面 → 支持）`);
        return null;
    }

    support(p: Player, rawName: string): string {
        const f = this.pending.get(String(rawName ?? "").trim());
        if (!f) return "冇呢個籌組緊嘅社團";
        if (!p.firebaseUid) return "請先登入";
        if (p.guildId) return "你已經有社團，唔可以支持";
        if (p.role === "police") return "警察唔可以加入社團";
        if (f.founderUid === p.firebaseUid) return "唔可以支持自己";
        f.supporters.set(p.firebaseUid, p.name);
        return `已支持「${f.name}」（${f.supporters.size}/${FOUNDING_RULES.SUPPORTERS}）`;
    }

    /** 每秒檢查有冇籌組到時間要結算 */
    async tick(now: number): Promise<void> {
        if (this.settling) return;
        const due = [...this.pending.values()].filter((p) => p.deadline <= now);
        if (!due.length) return;
        this.settling = true;
        try {
            for (const f of due) {
                this.pending.delete(f.name);
                await this.settle(f);
            }
        } finally {
            this.settling = false;
        }
    }

    private online(uid: string): { p: Player; c?: Client } | null {
        let hit: { p: Player; c?: Client } | null = null;
        this.players.forEach((p, sid) => {
            if (p.firebaseUid === uid) hit = { p, c: this.clients().find((c) => c.sessionId === sid) };
        });
        return hit;
    }

    private async settle(f: Pending): Promise<void> {
        const founder = this.online(f.founderUid);
        if (f.supporters.size < FOUNDING_RULES.SUPPORTERS) {
            founder?.c?.send("notification", `因為支持人數不夠（${f.supporters.size}/${FOUNDING_RULES.SUPPORTERS}），所以你不能成功建立社團「${f.name}」`);
            return;
        }
        const created = await guildService.createGuild(f.name, f.founderUid);
        if (!created.success || !created.guildId) {
            founder?.c?.send("notification", created.error || "建立社團失敗");
            return;
        }
        const guildId = created.guildId;
        let funds = 0;
        const members = [f.founderUid, ...f.supporters.keys()];
        for (const uid of members) {
            if (uid !== f.founderUid) {
                const r = await guildService.joinGuild(guildId, uid);
                if (!r.success) continue;
            }
            const on = this.online(uid);
            if (!on) continue; // 離線成員暫時唔扣（記錄喺問題清單）
            const total = on.p.money + on.p.bank;
            const cut = Math.floor(total * FOUNDING_RULES.ASSET_RATE);
            const fromCash = Math.min(on.p.money, cut);
            on.p.money -= fromCash;
            on.p.bank -= cut - fromCash;
            funds += cut;
            on.p.guildId = guildId;
            on.p.guildName = f.name;
            becomeSocietyMember(on.p);
            on.p.societyRole = uid === f.founderUid ? "龍頭" : "會員";
            on.c?.send("notification", `社團「${f.name}」成立！扣咗你 20% 總財產（$${cut}）做社團資金`);
            on.c?.send("guildUpdate", { guildId, guildName: f.name, role: on.p.societyRole });
        }
        if (funds > 0) await societyService.addFunds(guildId, funds);
        this.announce(`🎉 社團「${f.name}」正式成立（${members.length} 人），龍頭 ${f.founderName}`);
    }
}
