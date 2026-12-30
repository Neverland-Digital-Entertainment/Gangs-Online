/**
 * 原裝社團戰（Old_GDD/GamePlay.htm「社團戰」、「發動社戰」、「取消社戰」）
 *
 * 流程（香港時間）：
 *   約戰（九點前，揸fit人或以上，要有勢力範圍）→ 守方成員投票 → 九點結算
 *   接戰：九點半問雙方成員參唔參戰，參戰就傳送去戰場；打低晒對方就贏；十點正未分勝負 = 打和，警察到場拉晒企喺度嘅人
 *   否戰：約戰方揀直接攻擊守方會所；守方冇會所就即時失去勢力範圍（會所做好之後改做攻會所）
 * 戰鬥中被打低：躺喺原地（唔送醫院、唔跌嘢），隊友可以急救；完場先送急症室
 *
 * 測試：SOCIETY_WAR_ANYTIME=1 → 任何時間都可以約戰，而且唔跟時鐘轉階段（用 testWarAdvance 逐步推）
 *       SOCIETY_WAR_GRACE_MS → 開打後幾耐先判一方冇人企 = 輸
 * 社戰狀態放喺記憶體（伺服器重開會冇），戰績寫入社團資料。
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player } from "../rooms/schema/GameState";
import { SOCIETY_WAR_RULES as W, WAR_BATTLEFIELDS, hkClock, streetToWorld } from "@gangs-online/shared";
import { societyService } from "../services/SocietyService";
import { TerritorySystem } from "./TerritorySystem";
import { ClubhouseSystem } from "./OriginalClubhouse";

type Side = "A" | "D";
type WarState = "voting" | "accepted" | "rejected" | "fighting" | "assault" | "done" | "cancelled";

interface War {
    id: string;
    day: string;
    attackerId: string; attackerName: string;
    defenderId: string; defenderName: string;
    territoryId: string; territoryName: string;
    battlefieldId: string;
    declaredBy: string;
    state: WarState;
    votes: Map<string, boolean>;               // 守方 uid → 接戰？
    participants: Map<string, { side: Side; downed: boolean }>; // uid
    declined: Set<string>;
    startedAt: number;
    result: string;
}

export interface WarDeps {
    players: MapSchema<Player>;
    clients: () => Client[];
    territory: TerritorySystem;
    clubhouse: ClubhouseSystem;
    announce: (text: string) => void;
    teleport: (p: Player, x: number, z: number) => void;
    sendToHospital: (p: Player) => void;
    sendToPrison: (p: Player, ms: number) => void;
}

const ANYTIME = process.env.SOCIETY_WAR_ANYTIME === "1";
const GRACE_MS = Number(process.env.SOCIETY_WAR_GRACE_MS) || W.WIN_GRACE_MS;
const STATE_NAMES: Record<WarState, string> = {
    voting: "守方投票中（九點結算）", accepted: "已接戰（九點半開打）", rejected: "守方否戰（約戰方決定攻唔攻會所）",
    fighting: "開打中（十點完場）", assault: "攻打會所中（十點前殺晒會所守衛）", done: "已完場", cancelled: "已取消",
};

export class SocietyWarSystem {
    private wars = new Map<string, War>();

    constructor(private d: WarDeps) {}

    // ==================== 小工具 ====================

    private clientOf(p: Player): Client | undefined {
        return this.d.clients().find((c) => c.sessionId === p.sessionId);
    }

    private onlineByUid(uid: string): Player | null {
        let hit: Player | null = null;
        this.d.players.forEach((p) => { if (p.firebaseUid === uid) hit = p; });
        return hit;
    }

    private members(guildId: string): Player[] {
        const out: Player[] = [];
        this.d.players.forEach((p) => { if (guildId && p.guildId === guildId) out.push(p); });
        return out;
    }

    private tell(guildId: string, text: string, type = "notification"): void {
        this.members(guildId).forEach((p) => this.clientOf(p)?.send(type, text));
    }

    private sideOf(war: War, p: Player): Side | null {
        if (p.guildId === war.attackerId) return "A";
        if (p.guildId === war.defenderId) return "D";
        return null;
    }

    private battlefield(war: War) {
        return WAR_BATTLEFIELDS.find((b) => b.id === war.battlefieldId) ?? WAR_BATTLEFIELDS[0];
    }

    private activeWarOf(guildId: string): War | null {
        for (const w of this.wars.values()) {
            if ((w.attackerId === guildId || w.defenderId === guildId) && w.state !== "done" && w.state !== "cancelled") return w;
        }
        return null;
    }

    /** 某玩家而家喺社戰戰場打緊（俾其他系統查） */
    fightingWarOf(p: Player): War | null {
        if (!p.firebaseUid) return null;
        for (const w of this.wars.values()) if (w.state === "fighting" && w.participants.has(p.firebaseUid)) return w;
        return null;
    }

    private async hasWarPermission(p: Player): Promise<boolean> {
        if (!p.guildId || !p.firebaseUid) return false;
        const doc = await societyService.getSocietyDoc(p.guildId);
        return !!doc && societyService.checkPermission(doc, p.firebaseUid, "declare_war");
    }

    // ==================== 查詢 ====================

    async list(p: Player) {
        const mine = [...this.wars.values()].filter((w) => p.guildId && (w.attackerId === p.guildId || w.defenderId === p.guildId))
            .filter((w) => w.day === hkClock(Date.now()).day || (w.state !== "done" && w.state !== "cancelled"));
        const targets = p.guildId
            ? this.d.territory.getStatusList().filter((t) => t.ownerGuildId && t.ownerGuildId !== p.guildId)
                .map((t) => ({ territoryId: t.id, name: t.name, ownerName: t.ownerGuildName }))
            : [];
        return {
            canDeclare: await this.hasWarPermission(p),
            hasTerritory: this.d.territory.territoriesOf(p.guildId).length > 0,
            targets,
            battlefields: WAR_BATTLEFIELDS.map((b) => ({ id: b.id, name: b.name })),
            wars: mine.map((w) => {
                const yes = [...w.votes.values()].filter(Boolean).length;
                const standing = (s: Side) => [...w.participants.values()].filter((x) => x.side === s && !x.downed).length;
                return {
                    id: w.id, attackerName: w.attackerName, defenderName: w.defenderName, territoryName: w.territoryName,
                    battlefield: this.battlefield(w).name, state: w.state, stateName: STATE_NAMES[w.state],
                    mySide: this.sideOf(w, p), myVote: p.firebaseUid && w.votes.has(p.firebaseUid) ? w.votes.get(p.firebaseUid) : null,
                    votesYes: yes, votesNo: w.votes.size - yes,
                    attackersStanding: standing("A"), defendersStanding: standing("D"),
                    joined: !!(p.firebaseUid && w.participants.has(p.firebaseUid)),
                    result: w.result,
                    downedAllies: w.state === "fighting" && p.firebaseUid && w.participants.has(p.firebaseUid)
                        ? [...w.participants.entries()]
                            .filter(([uid, x]) => x.downed && x.side === w.participants.get(p.firebaseUid)!.side && uid !== p.firebaseUid)
                            .map(([uid]) => this.onlineByUid(uid)).filter((x): x is Player => !!x)
                            .map((x) => ({ sessionId: x.sessionId, name: x.name, dist: Math.round(Math.hypot(x.x - p.x, x.z - p.z)) }))
                        : [],
                };
            }),
        };
    }

    // ==================== 約戰 / 取消 / 投票 / 否戰後決定 ====================

    async declare(p: Player, territoryId: string, battlefieldId: string): Promise<string> {
        if (!p.guildId) return "你未有社團";
        if (!(await this.hasWarPermission(p))) return "要揸fit人或以上先可以發動社戰";
        if (this.d.territory.territoriesOf(p.guildId).length === 0) return "冇勢力範圍唔可以挑戰別社團";
        const t = this.d.territory.getTerritory(String(territoryId));
        if (!t || !t.ownerGuildId || t.ownerGuildId === p.guildId) return "要揀別社團嘅勢力範圍";
        if (!WAR_BATTLEFIELDS.some((b) => b.id === battlefieldId)) return "冇呢個戰鬥地點";
        const { day, minutes } = hkClock(Date.now());
        if (!ANYTIME && minutes >= W.VOTE_CLOSE_MIN) return "今晚嘅約戰已經截咗（要晚上九點前約戰）";
        if (this.activeWarOf(p.guildId)) return "你哋社團今晚已經有社戰";
        if (this.activeWarOf(t.ownerGuildId)) return `「${t.ownerGuildName}」今晚已經有社戰`;
        const war: War = {
            id: `war${Date.now().toString(36)}`, day,
            attackerId: p.guildId, attackerName: p.guildName,
            defenderId: t.ownerGuildId, defenderName: t.ownerGuildName,
            territoryId: t.id, territoryName: t.name, battlefieldId,
            declaredBy: p.firebaseUid, state: "voting",
            votes: new Map(), participants: new Map(), declined: new Set(), startedAt: 0, result: "",
        };
        this.wars.set(war.id, war);
        this.tell(war.defenderId, `⚔️「${war.attackerName}」約定「${war.defenderName}」在今夜進行社團戰以爭奪「${war.territoryName}」，請喺社團介面投票決定接戰與否`);
        this.tell(war.attackerId, `⚔️ 已向「${war.defenderName}」約戰，爭奪「${war.territoryName}」（戰鬥地點：${this.battlefield(war).name}）`);
        return "約戰成功";
    }

    async cancel(p: Player, warId: string): Promise<string> {
        const w = this.wars.get(String(warId));
        if (!w || w.attackerId !== p.guildId) return "冇呢場你哋發動嘅社戰";
        if (!(await this.hasWarPermission(p))) return "要揸fit人或以上先可以取消社戰";
        if (w.state === "fighting" || w.state === "assault" || w.state === "done" || w.state === "cancelled") return "呢場社戰已經開打或者完咗，取消唔到";
        w.state = "cancelled";
        this.tell(w.attackerId, `「${w.attackerName}」跟「${w.defenderName}」的社團戰將會取消。`);
        this.tell(w.defenderId, `「${w.attackerName}」跟「${w.defenderName}」的社團戰將會取消。`);
        return "已取消社戰";
    }

    vote(p: Player, warId: string, accept: boolean): string {
        const w = this.wars.get(String(warId));
        if (!w || w.defenderId !== p.guildId || !p.firebaseUid) return "冇呢場要你投票嘅社戰";
        if (w.state !== "voting") return "投票已經結束";
        w.votes.set(p.firebaseUid, !!accept);
        const yes = [...w.votes.values()].filter(Boolean).length;
        return `已投${accept ? "接戰" : "否戰"}（接戰 ${yes}：否戰 ${w.votes.size - yes}）`;
    }

    /** 守方否戰後，約戰方決定直接攻擊會所（yes）定取消（no） */
    async assault(p: Player, warId: string, yes: boolean): Promise<string> {
        const w = this.wars.get(String(warId));
        if (!w || w.attackerId !== p.guildId) return "冇呢場你哋發動嘅社戰";
        if (w.state !== "rejected") return "而家唔使決定";
        if (!(await this.hasWarPermission(p))) return "要揸fit人或以上先可以決定";
        if (!yes) {
            w.state = "cancelled";
            this.tell(w.attackerId, `「${w.attackerName}」跟「${w.defenderName}」的社團戰將會取消。`);
            this.tell(w.defenderId, `「${w.attackerName}」跟「${w.defenderName}」的社團戰將會取消。`);
            return "已取消社戰";
        }
        // 守方有會所：十點前殺晒會所守衛就贏
        if (await this.d.clubhouse.hasClubhouse(w.defenderId)) {
            const n = await this.d.clubhouse.startAssault(w.id, w.defenderId, w.defenderName, w.attackerId);
            if (n > 0) {
                w.state = "assault";
                w.startedAt = Date.now();
                const msg = `「${w.attackerName}」開始攻打「${w.defenderName}」嘅會所（會所大廈門口 ${n} 個守衛），十點前殺晒就攞到「${w.territoryName}」同會所入面所有物品`;
                this.tell(w.attackerId, msg);
                this.tell(w.defenderId, msg);
                return "開始攻打會所";
            }
        }
        // 守方冇會所總部 → 即時失去勢力範圍（原裝「如沒有會所總部便會即時失去勢力範圍」）
        const t = this.d.territory.getTerritory(w.territoryId);
        if (t && t.ownerGuildId === w.defenderId) this.d.territory.transferTerritory(t, w.attackerId, w.attackerName);
        await this.finish(w, "A", `「${w.defenderName}」冇會所總部，即時失去「${w.territoryName}」`);
        return "攻擊成功";
    }

    // ==================== 參戰 / 急救 ====================

    join(p: Player, warId: string, yes: boolean): string {
        const w = this.wars.get(String(warId));
        if (!w || w.state !== "fighting") return "冇進行緊嘅社戰";
        const side = this.sideOf(w, p);
        if (!side || !p.firebaseUid) return "你唔係呢場社戰嘅社團成員";
        if (w.participants.has(p.firebaseUid)) return "你已經參戰";
        if (w.declined.has(p.firebaseUid)) return "你今晚已經揀咗唔參戰";
        if (!yes) { w.declined.add(p.firebaseUid); return "你冇參戰，今晚唔可以再參與社團戰"; }
        if (p.hp <= 0 || p.inPrison) return "你而家參唔到戰";
        w.participants.set(p.firebaseUid, { side, downed: false });
        const b = this.battlefield(w);
        const off = side === "A" ? -W.SIDE_OFFSET : W.SIDE_OFFSET;
        const pos = streetToWorld(b.u + off, b.v + (Math.random() - 0.5) * 3);
        p.inCombatWith = ""; p.inCombatWithEnemy = "";
        this.d.teleport(p, pos.x, pos.z);
        return `已經去咗戰場「${b.name}」！十點前打低晒對方就贏`;
    }

    /** 救唔救得到；唔得就回傳原因 */
    canRevive(p: Player, targetSessionId: string): string | null {
        const w = this.fightingWarOf(p);
        if (!w || p.hp <= 0) return "你唔喺社戰戰場";
        const me = w.participants.get(p.firebaseUid)!;
        const target = this.d.players.get(String(targetSessionId));
        const tp = target?.firebaseUid ? w.participants.get(target.firebaseUid) : undefined;
        if (!target || !tp || tp.side !== me.side) return "只可以急救自己一方嘅參戰成員";
        if (!tp.downed) return "對方未被打低";
        if (Math.hypot(target.x - p.x, target.z - p.z) > W.REVIVE_RANGE) return `要行近啲（${W.REVIVE_RANGE} 米內）先可以急救`;
        return null;
    }

    revive(p: Player, targetSessionId: string): string {
        const err = this.canRevive(p, targetSessionId);
        if (err) return err;
        const target = this.d.players.get(String(targetSessionId))!;
        const tp = this.fightingWarOf(p)!.participants.get(target.firebaseUid)!;
        tp.downed = false;
        target.hp = Math.max(1, Math.round(target.maxHp * W.REVIVE_HP_RATIO));
        this.clientOf(target)?.send("notification", `${p.name} 幫你急救，你可以繼續戰鬥`);
        return `救返 ${target.name}`;
    }

    /**
     * 參戰中被打低：躺喺原地，唔送醫院（GameRoom 死亡處理先問呢度）
     * @returns true = 社戰處理咗
     */
    onDowned(p: Player): boolean {
        const w = this.fightingWarOf(p);
        if (!w) return false;
        const part = w.participants.get(p.firebaseUid)!;
        p.hp = 0;
        p.inCombatWith = ""; p.inCombatWithEnemy = "";
        if (!part.downed) {
            part.downed = true;
            this.clientOf(p)?.send("notification", "你喺社戰被打低，躺喺原地等隊友急救（完場先送急症室）");
        }
        return true;
    }

    /** 九點半至十點先上線：問佢參唔參戰 */
    onJoin(p: Player, c: Client): void {
        for (const w of this.wars.values()) {
            if (w.state === "fighting" && this.sideOf(w, p) && !w.participants.has(p.firebaseUid) && !w.declined.has(p.firebaseUid)) {
                c.send("warPrompt", { warId: w.id, text: "現在正進行社團戰，要參戰嗎？" });
            }
        }
    }

    onLeave(p: Player): void {
        if (!p.firebaseUid) return;
        for (const w of this.wars.values()) {
            const part = w.participants.get(p.firebaseUid);
            if (w.state === "fighting" && part) part.downed = true; // 離線當敗陣
        }
    }

    // ==================== 階段轉換 ====================

    private settleVotes(w: War): void {
        const yes = [...w.votes.values()].filter(Boolean).length;
        const no = w.votes.size - yes;
        if (yes >= no) { // 打和（包括冇人投）當接戰（記錄喺問題清單）
            w.state = "accepted";
            const msg = `「${w.attackerName}」跟「${w.defenderName}」的社團戰將於九時半開始。（戰鬥地點：${this.battlefield(w).name}）`;
            this.tell(w.attackerId, msg);
            this.tell(w.defenderId, msg);
        } else {
            w.state = "rejected";
            this.tell(w.attackerId, `「${w.defenderName}」拒絕社團戰，要直接攻擊「${w.defenderName}」的會所總部嗎？（社團介面 → 社戰）`);
            this.tell(w.defenderId, `你哋社團投票否戰（接戰 ${yes}：否戰 ${no}）`);
        }
    }

    private startBattle(w: War): void {
        w.state = "fighting";
        w.startedAt = Date.now();
        [...this.members(w.attackerId), ...this.members(w.defenderId)].forEach((p) => {
            this.clientOf(p)?.send("warPrompt", { warId: w.id, text: "社團戰現在開始，要參戰嗎？" });
        });
        this.d.announce(`⚔️ 社團戰開始：「${w.attackerName}」對「${w.defenderName}」，爭奪「${w.territoryName}」`);
    }

    private checkVictory(w: War, now: number): void {
        const parts = [...w.participants.values()];
        const has = (s: Side) => parts.some((x) => x.side === s);
        const standing = (s: Side) => parts.filter((x) => x.side === s && !x.downed).length;
        const a = standing("A"), d = standing("D");
        const afterGrace = now - w.startedAt >= GRACE_MS;
        if (a > 0 && d === 0 && (has("D") || afterGrace)) void this.finishBattle(w, "A");
        else if (d > 0 && a === 0 && (has("A") || afterGrace)) void this.finishBattle(w, "D");
    }

    private async finishBattle(w: War, winner: Side | null): Promise<void> {
        if (w.state !== "fighting") return;
        w.state = "done";
        let text: string;
        if (winner === "A") {
            const t = this.d.territory.getTerritory(w.territoryId);
            if (t && t.ownerGuildId === w.defenderId) this.d.territory.transferTerritory(t, w.attackerId, w.attackerName);
            text = `「${w.attackerName}」贏咗社團戰，得到「${w.territoryName}」`;
        } else if (winner === "D") {
            const pool = this.d.territory.territoriesOf(w.attackerId);
            const t = pool[Math.floor(Math.random() * pool.length)];
            if (t) this.d.territory.transferTerritory(t, w.defenderId, w.defenderName);
            text = `「${w.defenderName}」守住咗，${t ? `仲得到「${w.attackerName}」嘅「${t.name}」` : "不過約戰方已經冇勢力範圍"}`;
        } else {
            // 十點正雙方仲有人：警察到場，未敗陣嘅全部坐監 5 分鐘
            w.participants.forEach((part, uid) => {
                const p = this.onlineByUid(uid);
                if (!p || part.downed || p.hp <= 0) return;
                this.d.sendToPrison(p, W.POLICE_PRISON_MS);
                this.clientOf(p)?.send("notification", "社團戰打到十點都未分勝負，警察到場，你被送進監獄 5 分鐘");
            });
            text = `「${w.attackerName}」同「${w.defenderName}」打和，警察到場拉人`;
        }
        // 戰敗躺喺地上嘅人完場先送急症室
        w.participants.forEach((part, uid) => {
            const p = this.onlineByUid(uid);
            if (p && (part.downed || p.hp <= 0) && !p.inPrison) this.d.sendToHospital(p);
        });
        await this.finish(w, winner, text);
    }

    /** 攻會所完：約戰方殺晒守衛 → 攞約戰地盤同守方會所倉庫；否則守方守住 */
    private async finishAssault(w: War, winner: Side): Promise<void> {
        if (w.state !== "assault") return;
        w.state = "done";
        this.d.clubhouse.endAssault(w.id);
        let text: string;
        if (winner === "A") {
            const t = this.d.territory.getTerritory(w.territoryId);
            if (t && t.ownerGuildId === w.defenderId) this.d.territory.transferTerritory(t, w.attackerId, w.attackerName);
            const moved = await societyService.moveWarehouse(w.defenderId, w.attackerId);
            text = `「${w.attackerName}」攻陷「${w.defenderName}」會所，得到「${w.territoryName}」同會所 ${moved} 件物品`;
        } else {
            text = `「${w.defenderName}」守住咗會所`;
        }
        await this.finish(w, winner, text);
    }

    private async finish(w: War, winner: Side | null, text: string): Promise<void> {
        w.state = "done";
        w.result = text;
        await societyService.addWarRecord(w.attackerId, winner === "A" ? "win" : winner === "D" ? "lose" : "draw");
        await societyService.addWarRecord(w.defenderId, winner === "D" ? "win" : winner === "A" ? "lose" : "draw");
        this.d.announce(`⚔️ 社團戰結果：${text}`);
    }

    /** 每秒：跟香港時間轉階段；戰鬥中檢查勝負 */
    tick(now: number): void {
        const { day, minutes } = hkClock(now);
        for (const w of this.wars.values()) {
            if (w.state === "fighting") this.checkVictory(w, now);
            if (w.state === "assault" && this.d.clubhouse.assaultCleared(w.id)) void this.finishAssault(w, "A");
            if (ANYTIME) continue; // 測試模式：用 testWarAdvance 推
            if (w.state === "assault" && (w.day < day || minutes >= W.END_MIN)) void this.finishAssault(w, "D");
            const past = w.day < day;
            if (w.state === "voting" && (past || minutes >= W.VOTE_CLOSE_MIN)) this.settleVotes(w);
            if (w.state === "rejected" && (past || minutes >= W.START_MIN)) {
                w.state = "cancelled";
                this.tell(w.attackerId, `冇人決定攻唔攻會所，「${w.attackerName}」跟「${w.defenderName}」的社團戰將會取消。`);
            }
            if (w.state === "accepted" && (past || minutes >= W.END_MIN)) { w.state = "cancelled"; continue; }
            if (w.state === "accepted" && minutes >= W.START_MIN) this.startBattle(w);
            if (w.state === "fighting" && (past || minutes >= W.END_MIN)) void this.finishBattle(w, null);
        }
        // 清走舊日子已完嘅社戰
        for (const [id, w] of this.wars) if (w.day < day && (w.state === "done" || w.state === "cancelled")) this.wars.delete(id);
    }

    /** 測試用：所有社戰推去下一個階段（投票結算 → 開打 → 完場） */
    testAdvance(): void {
        for (const w of this.wars.values()) {
            if (w.state === "voting") this.settleVotes(w);
            else if (w.state === "accepted") this.startBattle(w);
            else if (w.state === "fighting") void this.finishBattle(w, null);
            else if (w.state === "assault") void this.finishAssault(w, "D");
        }
    }
}
