/**
 * 原裝社團會所（Old_GDD/GamePlay.htm「會所」、「社團戰 — 守方否戰」）
 *
 * - 會所大廈門口（FACILITIES clubhouse_tower）按 E：租用會所、進入會所（要密碼）、更改密碼、停止租用
 * - 「入咗會所」先可以用社團倉庫（存／攞物品）同擺會所守衛；行開大廈門口就當離開
 * - 攻會所（社戰守方否戰、約戰方揀攻）：守方會所守衛喺大廈門口出現，追打約戰方成員；
 *   十點前殺晒 → 約戰方得到約戰地盤同守方會所倉庫所有物品
 * 會所資料存喺社團資料（SocietyService），入咗會所嘅狀態放喺記憶體。
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy } from "../rooms/schema/GameState";
import {
    CLUBHOUSE_RULES as C, FACILITIES, ECONOMY_RULES, GAME_CONSTANTS, TERRITORY_RULES, GUARD_KIND_NAMES,
    guardTier, maxHpForLevel, streetToWorld,
} from "@gangs-online/shared";
import { societyService } from "../services/SocietyService";
import { enemyHitsPlayer, combatText } from "./OriginalCombat";

/** 入咗會所嘅玩家 sessionId（社團倉庫要喺會所入面先用得） */
export const clubhouseInside = new Set<string>();

const TOWER = (() => {
    const f = FACILITIES.find((x) => x.kind === "clubhouse")!;
    return { ...streetToWorld(f.u, f.v), u: f.u, v: f.v };
})();

interface Assault { warId: string; defenderId: string; attackerId: string; enemyIds: string[]; }

export class ClubhouseSystem {
    private assaults = new Map<string, Assault>(); // warId → 攻會所
    private lastAttackAt = new Map<string, number>();

    constructor(
        private players: MapSchema<Player>,
        private enemies: MapSchema<Enemy>,
        private broadcast: (type: string, msg: unknown) => void,
    ) {}

    private nearTower(p: Player): boolean {
        return Math.hypot(p.x - TOWER.x, p.z - TOWER.z) <= ECONOMY_RULES.INTERACT_RANGE;
    }

    /** 會所介面資料 */
    async info(p: Player) {
        const base = { near: this.nearTower(p), hasSociety: !!p.guildId, rentPerWeek: C.RENT_PER_WEEK, rentDays: C.RENT_DAYS, maxGuards: C.MAX_GUARDS };
        if (!p.guildId || !p.firebaseUid) return { ...base, rented: false, inside: false, canManage: false };
        const club = await societyService.ensureClubhouse(p.guildId);
        const doc = await societyService.getSocietyDoc(p.guildId);
        const canManage = !!doc && societyService.checkPermission(doc, p.firebaseUid, "deploy_guards");
        if (!club) clubhouseInside.delete(p.sessionId);
        const inside = clubhouseInside.has(p.sessionId);
        return {
            ...base,
            rented: !!club,
            rentedUntil: club?.rentedUntil ?? 0,
            canManage,
            inside,
            funds: doc?.society?.funds ?? 0,
            guards: inside && club ? club.guards.map((g) => ({ id: g.id, level: guardTier(g.tier).level, kind: g.kind, isDefault: !!g.isDefault })) : [],
            pool: inside && canManage ? societyService.getGuardPool(doc).map((g) => ({ id: g.id, level: guardTier(g.tier).level, kind: g.kind })) : [],
            warehouse: inside ? (doc?.society?.warehouse || []) : [],
        };
    }

    async rent(p: Player, password: string): Promise<string> {
        if (!this.nearTower(p)) return "要喺會所大廈先可以租會所";
        if (!p.guildId) return "你未有社團";
        const r = await societyService.rentClubhouse(p.guildId, p.firebaseUid, password);
        if (!r.success) return r.error;
        clubhouseInside.add(p.sessionId);
        return `租咗會所（$${C.RENT_PER_WEEK}／${C.RENT_DAYS} 日，社團資金剩 $${r.remaining}；到期自動續租）`;
    }

    async enter(p: Player, password: string): Promise<string> {
        if (!this.nearTower(p)) return "要喺會所大廈先可以入會所";
        if (!p.guildId) return "你未有社團";
        const club = await societyService.ensureClubhouse(p.guildId);
        if (!club) return "你哋社團未租會所";
        if (String(password ?? "") !== club.password) return "密碼唔啱";
        clubhouseInside.add(p.sessionId);
        return "入咗會所";
    }

    leave(p: Player): void {
        clubhouseInside.delete(p.sessionId);
    }

    async setPassword(p: Player, password: string): Promise<string> {
        if (!p.guildId) return "你未有社團";
        if (!clubhouseInside.has(p.sessionId)) return "要入咗會所先可以改密碼";
        const r = await societyService.setClubhousePassword(p.guildId, p.firebaseUid, password);
        return r.success ? "改咗會所密碼" : r.error;
    }

    async stop(p: Player): Promise<string> {
        if (!p.guildId) return "你未有社團";
        if (!clubhouseInside.has(p.sessionId)) return "要入咗會所先可以停止租用";
        const r = await societyService.stopClubhouse(p.guildId, p.firebaseUid);
        if (!r.success) return r.error;
        this.players.forEach((x) => { if (x.guildId === p.guildId) clubhouseInside.delete(x.sessionId); });
        return "已經停止租用會所（倉庫物品保留，下次租返照用）";
    }

    async deployGuard(p: Player, guardId: string): Promise<string> {
        if (!p.guildId || !clubhouseInside.has(p.sessionId)) return "要入咗會所先可以擺守衛";
        const r = await societyService.clubhouseDeployGuard(p.guildId, p.firebaseUid, String(guardId));
        return r.success ? "守衛擺咗入會所" : r.error;
    }

    async recallGuard(p: Player, guardId: string): Promise<string> {
        if (!p.guildId || !clubhouseInside.has(p.sessionId)) return "要入咗會所先可以撤守衛";
        const r = await societyService.clubhouseRecallGuard(p.guildId, p.firebaseUid, String(guardId));
        return r.success ? "撤走咗守衛，返咗守衛庫" : r.error;
    }

    // ==================== 攻會所（社戰否戰） ====================

    /** 守方有冇會所（會自動續租） */
    async hasClubhouse(guildId: string): Promise<boolean> {
        return !!(await societyService.ensureClubhouse(guildId));
    }

    /** 開始攻會所：守方會所守衛喺大廈門口出現；回傳守衛數目 */
    async startAssault(warId: string, defenderId: string, defenderName: string, attackerId: string): Promise<number> {
        const club = await societyService.ensureClubhouse(defenderId);
        if (!club) return 0;
        const ids: string[] = [];
        club.guards.forEach((g, i) => {
            const lv = guardTier(g.tier).level;
            const e = new Enemy();
            e.id = `chguard_${warId}_${i}`;
            // 守衛企喺大廈門口嘅街面（u 向西 2–8 米，即係彌敦道行人路同馬路）
            const pos = streetToWorld(TOWER.u - 2 - (i % 3) * 3, TOWER.v - 3 + Math.floor(i / 3) * 6);
            e.x = pos.x; e.z = pos.z;
            e.name = `${defenderName}會所${GUARD_KIND_NAMES[g.kind]}守衛 Lv${lv}`;
            e.level = lv;
            e.maxHp = maxHpForLevel(lv);
            e.hp = e.maxHp;
            e.type = "enemy";
            e.npcType = "gangs";
            e.attack = 0;
            e.territoryId = "clubhouse"; // 等 EnemyManager 唔郁佢（AI 喺呢度）
            e.ownerGuildId = defenderId;
            e.ownerGuildName = defenderName;
            this.enemies.set(e.id, e);
            ids.push(e.id);
        });
        this.assaults.set(warId, { warId, defenderId, attackerId, enemyIds: ids });
        return ids.length;
    }

    /** 會所守衛清晒未？ */
    assaultCleared(warId: string): boolean {
        const a = this.assaults.get(warId);
        return !!a && a.enemyIds.every((id) => !this.enemies.has(id));
    }

    endAssault(warId: string): void {
        const a = this.assaults.get(warId);
        if (!a) return;
        a.enemyIds.forEach((id) => {
            this.enemies.delete(id);
            this.players.forEach((p) => { if (p.inCombatWithEnemy === id) p.inCombatWithEnemy = ""; });
        });
        this.assaults.delete(warId);
    }

    /** 每 tick：行開大廈就離開會所；攻會所守衛追打約戰方 */
    update(): void {
        const now = Date.now();
        this.players.forEach((p) => {
            if (clubhouseInside.has(p.sessionId) && (!this.nearTower(p) || !p.guildId)) clubhouseInside.delete(p.sessionId);
        });
        this.assaults.forEach((a) => {
            a.enemyIds.forEach((id) => {
                const e = this.enemies.get(id);
                if (!e || e.hp <= 0) return;
                let target: Player | null = null;
                let best = Infinity;
                this.players.forEach((p) => {
                    if (p.guildId !== a.attackerId || p.hp <= 0 || p.inPrison || p.driving || p.riding) return;
                    if (Math.hypot(p.x - TOWER.x, p.z - TOWER.z) > C.ASSAULT_RADIUS) return;
                    const d = Math.hypot(p.x - e.x, p.z - e.z);
                    if (d < best) { best = d; target = p; }
                });
                if (!target) { e.state = "idle"; return; }
                const tp = target as Player;
                if (best > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                    e.x += ((tp.x - e.x) / best) * GAME_CONSTANTS.ENEMY_SPEED;
                    e.z += ((tp.z - e.z) / best) * GAME_CONSTANTS.ENEMY_SPEED;
                    e.state = "chase";
                    return;
                }
                e.state = "attack";
                if (tp.inCombatWithEnemy === e.id) return; // 自動戰鬥會還手
                if (now - (this.lastAttackAt.get(e.id) || 0) < TERRITORY_RULES.GUARD_ATTACK_INTERVAL_MS) return;
                this.lastAttackAt.set(e.id, now);
                const res = enemyHitsPlayer(e, tp);
                tp.hp = Math.max(0, tp.hp - res.damage);
                this.broadcast("combatText", { targetId: tp.sessionId, text: combatText(res), from: e.id });
            });
        });
    }

    onLeave(sessionId: string): void {
        clubhouseInside.delete(sessionId);
    }
}
