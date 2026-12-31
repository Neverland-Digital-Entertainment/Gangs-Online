/**
 * 勢力範圍（地盤）同守衛 —— 原裝規則（Old_GDD/GamePlay.htm「遊戲目的、勢力範圍、守衞」、「招聘守衛」、「守衛分佈」）
 *
 * - 地盤由數據庫 territories 讀入；數據庫冇地盤就用預設地盤（DEFAULT_TERRITORY_BOXES，彌敦道一帶）
 * - 無主地盤：有幾個強勁嘅中立守衛；打晒佢哋嘅玩家如果有社團，社團就得到地盤
 * - 社團佔咗之後送一個預設守衛（被動型）；揸fit人或以上可以再招聘（存入社團守衛庫），再「守衛分佈」落地盤，最多 10 個
 * - 被動型守衛：玩家打佢先還手（由自動戰鬥反擊）；主動型：唔係自己社團嘅玩家入咗範圍就追打
 * - 已佔地盤平時打低守衛唔會換旗（守衛 10 分鐘後重生）；換旗只可以靠社戰（transferTerritory）
 * - 自己社團嘅守衛唔打得
 * - 守衛用原裝戰鬥公式（標準角色 + 守衛等級）
 * - 地盤歸屬同守衛配置寫返數據庫（伺服器重開唔會冇）
 */
import { Room, Client } from "colyseus";
import { GameState, Player, Enemy } from "../rooms/schema/GameState";
import {
    ITerritory,
    ITerritoryGuard,
    ITerritoryStatus,
    ITerritoryVertex,
    GAME_CONSTANTS,
    GUARD_KIND_NAMES,
    GuardKind,
    TERRITORY_RULES as R,
    DEFAULT_TERRITORY_BOXES,
    territoryBoxCorners,
    guardTier,
    maxHpForLevel,
    streetToWorld,
} from "@gangs-online/shared";
import { getFirestore } from "../services/FirebaseService";
import { societyService, PoolGuard } from "../services/SocietyService";
import { enemyHitsPlayer, combatText, expForKill } from "./OriginalCombat";

const TERRITORIES_PATH = "territories";

export class TerritorySystem {
    private room!: Room<GameState>;
    private territories: Map<string, ITerritory> = new Map();
    private contributionTimer: any = null;
    private lastAttackAt = new Map<string, number>(); // 守衛 enemyId → 上次出手時間

    async initialize(room: Room<GameState>): Promise<void> {
        this.room = room;
        const db = getFirestore();
        if (!db) {
            console.warn("[Territory] Firebase 未初始化，地盤系統停用");
            return;
        }

        try {
            const snapshot = await db.collection(TERRITORIES_PATH).get();
            snapshot.forEach((doc: any) => {
                const t = doc.data() as ITerritory;
                t.id = doc.id;
                t.guards = t.guards || [];
                this.territories.set(t.id, t);
            });
            if (this.territories.size === 0) this.seedDefaults();
            console.log(`[Territory] 已載入 ${this.territories.size} 塊地盤`);

            const now = Date.now();
            this.territories.forEach((t) => {
                this.migrateGuards(t, now);
                t.guards.forEach((g) => { if (g.alive) this.spawnGuardEnemy(t, g); });
            });

            // 佔地計入社團貢獻（每小時；Phase 21 社團等級沿用）
            this.contributionTimer = this.room.clock.setInterval(() => {
                this.territories.forEach((t) => {
                    if (t.ownerGuildId) {
                        societyService.addTerritoryExp(t.ownerGuildId, 10)
                            .catch((e) => console.error("[Territory] 佔地貢獻寫入失敗:", e));
                    }
                });
            }, 60 * 60 * 1000);
        } catch (e) {
            console.error("[Territory] 載入地盤失敗:", e);
        }
    }

    /** 數據庫冇地盤：用預設地盤（全部無主，有中立守衛） */
    private seedDefaults(): void {
        const now = Date.now();
        for (const b of DEFAULT_TERRITORY_BOXES) {
            const t: ITerritory = {
                id: b.id,
                name: b.name,
                vertices: territoryBoxCorners(b).map(([u, v]) => { const p = streetToWorld(u, v); return { x: p.x, z: p.z }; }),
                maxGuardSlots: R.MAX_GUARDS,
                ownerGuildId: "",
                ownerGuildName: "",
                protectionUntil: 0,
                guards: [],
                capturedAt: 0,
                createdAt: now,
                updatedAt: now,
            };
            this.territories.set(t.id, t);
        }
        console.log(`[Territory] 數據庫冇地盤，用咗 ${DEFAULT_TERRITORY_BOXES.length} 塊預設地盤`);
    }

    /** 舊 Phase 21 守衛轉做原裝守衛；無主地盤補中立守衛；有主冇守衛補預設守衛 */
    private migrateGuards(t: ITerritory, now: number): void {
        let changed = false;
        t.guards.forEach((g) => {
            if (g.tier === undefined) {
                const tier = guardTier(Math.ceil((g.level || 1) / 2));
                g.tier = tier.tier;
                g.level = tier.level;
                g.kind = "passive";
                g.id = g.id || `old${t.id}${g.slot}`;
                g.maxHp = maxHpForLevel(g.level);
                g.hp = g.alive ? g.maxHp : 0;
                changed = true;
            }
            if (!g.alive && !(g.respawnAt > 0)) { g.respawnAt = now + R.GUARD_RESPAWN_MS; changed = true; }
        });
        if (!t.ownerGuildId && t.guards.length === 0) { t.guards = this.neutralGuards(); changed = true; }
        if (t.ownerGuildId && t.guards.length === 0) { t.guards = [this.defaultGuard()]; changed = true; }
        t.maxGuardSlots = R.MAX_GUARDS;
        t.protectionUntil = 0; // 原裝冇保護期（換旗只可以靠社戰）
        if (changed) this.persist(t);
    }

    private makeGuard(slot: number, level: number, tier: number, kind: GuardKind, extra: Partial<ITerritoryGuard> = {}): ITerritoryGuard {
        const maxHp = maxHpForLevel(level);
        return { slot, level, tier, kind, alive: true, hp: maxHp, maxHp, respawnAt: 0, id: `g${Date.now().toString(36)}${slot}${Math.random().toString(36).slice(2, 5)}`, ...extra };
    }

    private neutralGuards(): ITerritoryGuard[] {
        return Array.from({ length: R.NEUTRAL_GUARDS }, (_, i) => this.makeGuard(i, R.NEUTRAL_GUARD_LEVEL, 0, "passive", { neutral: true }));
    }

    private defaultGuard(): ITerritoryGuard {
        const tier = guardTier(R.DEFAULT_GUARD_TIER);
        return this.makeGuard(0, tier.level, tier.tier, "passive", { isDefault: true });
    }

    // ==================== 幾何工具 ====================

    /** 射線法判斷點是否在多邊形內 */
    static pointInPolygon(x: number, z: number, vertices: ITerritoryVertex[]): boolean {
        let inside = false;
        for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
            const xi = vertices[i].x, zi = vertices[i].z;
            const xj = vertices[j].x, zj = vertices[j].z;
            if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
                inside = !inside;
            }
        }
        return inside;
    }

    centroid(vertices: ITerritoryVertex[]): ITerritoryVertex {
        const n = vertices.length;
        return {
            x: vertices.reduce((s, v) => s + v.x, 0) / n,
            z: vertices.reduce((s, v) => s + v.z, 0) / n,
        };
    }

    /** 玩家所在的地盤（無則 null） */
    getTerritoryAt(x: number, z: number): ITerritory | null {
        for (const t of this.territories.values()) {
            if (t.vertices?.length >= 3 && TerritorySystem.pointInPolygon(x, z, t.vertices)) return t;
        }
        return null;
    }

    /** 某社團佔咗嘅地盤 */
    territoriesOf(guildId: string): ITerritory[] {
        if (!guildId) return [];
        return [...this.territories.values()].filter((t) => t.ownerGuildId === guildId);
    }

    // ==================== 守衛生成 / AI ====================

    private guardEnemyId(territoryId: string, slot: number): string {
        return `guard_${territoryId}_${slot}`;
    }

    isGuard(enemyId: string): boolean {
        return enemyId.startsWith("guard_");
    }

    private parseGuardId(enemyId: string): { territory: ITerritory; guard: ITerritoryGuard } | null {
        if (!this.isGuard(enemyId)) return null;
        const parts = enemyId.split("_");
        const slot = parseInt(parts[parts.length - 1], 10);
        const territoryId = parts.slice(1, -1).join("_");
        const territory = this.territories.get(territoryId);
        if (!territory) return null;
        const guard = territory.guards.find((g) => g.slot === slot);
        if (!guard) return null;
        return { territory, guard };
    }

    private postOf(t: ITerritory, slot: number): { x: number; z: number } {
        const c = this.centroid(t.vertices);
        const angle = (slot / R.MAX_GUARDS) * Math.PI * 2;
        return { x: c.x + Math.cos(angle) * R.GUARD_POST_RADIUS, z: c.z + Math.sin(angle) * R.GUARD_POST_RADIUS };
    }

    private guardName(t: ITerritory, g: ITerritoryGuard): string {
        if (g.neutral) return `${t.name}地頭蟲 Lv${g.level}`;
        return `${t.ownerGuildName}${GUARD_KIND_NAMES[g.kind || "passive"]}守衛 Lv${g.level}`;
    }

    private spawnGuardEnemy(t: ITerritory, g: ITerritoryGuard): void {
        const post = this.postOf(t, g.slot);
        const enemy = new Enemy();
        enemy.id = this.guardEnemyId(t.id, g.slot);
        enemy.x = post.x;
        enemy.z = post.z;
        enemy.name = this.guardName(t, g);
        enemy.level = g.level;
        enemy.hp = g.hp;
        enemy.maxHp = g.maxHp;
        enemy.type = "enemy";
        enemy.npcType = "gangs";
        enemy.attack = 0; // 原裝公式計傷害（OriginalCombat）
        enemy.territoryId = t.id;
        enemy.guardLevel = g.tier || 0;
        enemy.ownerGuildId = t.ownerGuildId;
        enemy.ownerGuildName = t.ownerGuildName;
        this.room.state.enemies.set(enemy.id, enemy);
    }

    private removeGuardEnemy(t: ITerritory, g: ITerritoryGuard): void {
        const id = this.guardEnemyId(t.id, g.slot);
        this.room.state.enemies.delete(id);
        this.room.state.players.forEach((p) => { if (p.inCombatWithEnemy === id) p.inCombatWithEnemy = ""; });
    }

    /**
     * 守衛 AI（每 tick 由 GameRoom 調用）：
     * 主動型追打地盤範圍入面唔係自己社團嘅玩家；被動型守崗（玩家打佢，自動戰鬥會還手）；重生
     */
    update(): void {
        const now = Date.now();
        this.territories.forEach((t) => {
            t.guards.forEach((g) => {
                if (!g.alive) {
                    if (g.respawnAt > 0 && now >= g.respawnAt) {
                        g.alive = true;
                        g.hp = g.maxHp;
                        g.respawnAt = 0;
                        this.spawnGuardEnemy(t, g);
                    }
                    return;
                }
                const enemy = this.room.state.enemies.get(this.guardEnemyId(t.id, g.slot));
                if (!enemy) return;
                g.hp = enemy.hp; // 同步血量（寫數據庫時用）

                let target: Player | null = null;
                let minDist = Infinity;
                if (g.kind === "active" && t.ownerGuildId) {
                    this.room.state.players.forEach((p) => {
                        if (p.hp <= 0 || p.inPrison || p.driving || p.riding) return;
                        if (p.guildId === t.ownerGuildId) return; // 唔打自己社團
                        if (!TerritorySystem.pointInPolygon(p.x, p.z, t.vertices)) return;
                        const d = Math.hypot(p.x - enemy.x, p.z - enemy.z);
                        if (d < minDist) { minDist = d; target = p; }
                    });
                }

                if (target) {
                    const tp = target as Player;
                    if (minDist > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                        const nx = enemy.x + ((tp.x - enemy.x) / minDist) * GAME_CONSTANTS.ENEMY_SPEED;
                        const nz = enemy.z + ((tp.z - enemy.z) / minDist) * GAME_CONSTANTS.ENEMY_SPEED;
                        if (TerritorySystem.pointInPolygon(nx, nz, t.vertices)) { enemy.x = nx; enemy.z = nz; }
                        enemy.state = "chase";
                    } else {
                        enemy.state = "attack";
                        // 玩家正同呢個守衛自動戰鬥：反擊由自動戰鬥處理，唔好打兩次
                        if (tp.inCombatWithEnemy === enemy.id) return;
                        if (now - (this.lastAttackAt.get(enemy.id) || 0) < R.GUARD_ATTACK_INTERVAL_MS) return;
                        this.lastAttackAt.set(enemy.id, now);
                        const res = enemyHitsPlayer(enemy, tp);
                        tp.hp = Math.max(0, tp.hp - res.damage);
                        this.room.broadcast("combatText", { targetId: tp.sessionId, text: combatText(res), from: enemy.id });
                    }
                    return;
                }

                // 守崗（追擊中嘅玩家走咗或者被動型）
                const post = this.postOf(t, g.slot);
                const d = Math.hypot(post.x - enemy.x, post.z - enemy.z);
                let fighting = false;
                this.room.state.players.forEach((p) => { if (p.inCombatWithEnemy === enemy.id) fighting = true; });
                if (d > 0.5 && !fighting) {
                    enemy.x += ((post.x - enemy.x) / d) * Math.min(d, GAME_CONSTANTS.ENEMY_SPEED);
                    enemy.z += ((post.z - enemy.z) / d) * Math.min(d, GAME_CONSTANTS.ENEMY_SPEED);
                    enemy.state = "chase";
                } else if (!fighting) {
                    enemy.state = "idle";
                }
            });
        });
    }

    // ==================== 攻擊 / 擊殺規則 ====================

    /** 攻擊守衛前檢查：null = 可以打 */
    canAttackGuard(player: Player, enemyId: string): string | null {
        const parsed = this.parseGuardId(enemyId);
        if (!parsed) return "守衛資料異常";
        if (parsed.territory.ownerGuildId && player.guildId === parsed.territory.ownerGuildId) return "唔可以打自己社團嘅守衛";
        return null;
    }

    onGuardKilled(client: Client, killer: Player): { xp: number; messages: string[] } {
        return this.handleGuardKilled(client, killer, killer.inCombatWithEnemy || "");
    }

    /** 守衛被打低：經驗照原裝計；無主地盤打晒守衛就佔地盤；有主地盤守衛 10 分鐘後重生 */
    handleGuardKilled(_client: Client, killer: Player, enemyId: string): { xp: number; messages: string[] } {
        const parsed = this.parseGuardId(enemyId);
        if (!parsed) return { xp: 0, messages: [] };
        const { territory: t, guard: g } = parsed;
        const messages: string[] = [];

        this.removeGuardEnemy(t, g);
        g.alive = false;
        g.hp = 0;
        g.respawnAt = Date.now() + R.GUARD_RESPAWN_MS;
        const xp = expForKill(killer, g.level, false);

        if (!t.ownerGuildId) {
            const left = t.guards.filter((x) => x.alive).length;
            if (left > 0) {
                messages.push(`${t.name} 仲有 ${left} 個守衛`);
            } else if (killer.guildId) {
                this.transferTerritory(t, killer.guildId, killer.guildName);
                messages.push(`⚑ 你哋社團「${killer.guildName}」佔領咗「${t.name}」！`);
                this.room.broadcast("chat", { sessionId: "SYSTEM", text: `⚑ 社團「${killer.guildName}」佔領咗勢力範圍「${t.name}」！` });
            } else {
                messages.push(`${t.name} 嘅守衛清晒，不過你冇社團，佔唔到呢個勢力範圍`);
            }
        } else {
            messages.push(`打低咗「${t.ownerGuildName}」嘅守衛（${Math.round(R.GUARD_RESPAWN_MS / 60000)} 分鐘後重生；要搶地盤就要發動社戰）`);
        }

        this.persist(t);
        return { xp, messages };
    }

    /**
     * 地盤易手（佔無主地盤、社戰結果）：舊社團招聘嘅守衛返去佢哋守衛庫，新社團得到一個預設守衛；
     * guildId 空白 = 變返無主（中立守衛）
     */
    transferTerritory(t: ITerritory, guildId: string, guildName: string): void {
        const oldOwner = t.ownerGuildId;
        t.guards.forEach((g) => this.removeGuardEnemy(t, g));
        if (oldOwner) {
            const back: PoolGuard[] = t.guards
                .filter((g) => !g.neutral && !g.isDefault && g.tier)
                .map((g) => ({ id: g.id || `g${Date.now().toString(36)}${g.slot}`, tier: g.tier!, kind: g.kind || "passive" }));
            societyService.returnGuardsToPool(oldOwner, back).catch((e) => console.error("[Territory] 守衛返守衛庫失敗:", e));
        }
        t.ownerGuildId = guildId;
        t.ownerGuildName = guildId ? guildName : "";
        t.capturedAt = Date.now();
        t.protectionUntil = 0;
        t.guards = guildId ? [this.defaultGuard()] : this.neutralGuards();
        t.guards.forEach((g) => this.spawnGuardEnemy(t, g));
        this.persist(t);
    }

    // ==================== 招聘守衛 / 守衛分佈 ====================

    /** 原裝招聘守衛：社團要有勢力範圍；揸fit人或以上；用社團資金；招聘咗存入社團守衛庫 */
    async hireGuard(client: Client, player: Player, tier: number, kind: GuardKind): Promise<void> {
        if (!player.guildId || !player.firebaseUid) { client.send("notification", "你未有社團"); return; }
        if (this.territoriesOf(player.guildId).length === 0) { client.send("notification", "社團要有勢力範圍先可以招聘守衛"); return; }
        const r = await societyService.hireGuardToPool(player.guildId, player.firebaseUid, tier, kind);
        if (!r.success) { client.send("notification", r.error); return; }
        const tt = guardTier(r.guard.tier);
        client.send("notification", `招聘咗 ${GUARD_KIND_NAMES[r.guard.kind]}守衛 Lv${tt.level}（$${r.price}，社團資金剩 $${r.remaining}）。要用「守衛分佈」擺落地盤`);
    }

    /** 原裝守衛分佈：由守衛庫揀一個守衛擺落自己社團嘅地盤 */
    async deployGuard(client: Client, player: Player, territoryId: string, guardId: string): Promise<void> {
        const t = this.territories.get(territoryId);
        if (!t) { client.send("notification", "冇呢個勢力範圍"); return; }
        if (!player.guildId || t.ownerGuildId !== player.guildId) { client.send("notification", "只可以分佈去自己社團嘅勢力範圍"); return; }
        if (t.guards.length >= R.MAX_GUARDS) { client.send("notification", "這個勢力範圍已有足夠的守衛"); return; }
        const r = await societyService.takeGuardFromPool(player.guildId, player.firebaseUid, guardId);
        if (!r.success) { client.send("notification", r.error); return; }
        if (t.ownerGuildId !== player.guildId || t.guards.length >= R.MAX_GUARDS) {
            await societyService.returnGuardsToPool(player.guildId, [r.guard]);
            client.send("notification", "分佈唔到，守衛返咗守衛庫");
            return;
        }
        const used = new Set(t.guards.map((g) => g.slot));
        let slot = 0;
        while (used.has(slot)) slot++;
        const tt = guardTier(r.guard.tier);
        const g = this.makeGuard(slot, tt.level, tt.tier, r.guard.kind, { id: r.guard.id });
        t.guards.push(g);
        this.spawnGuardEnemy(t, g);
        this.persist(t);
        client.send("notification", `${GUARD_KIND_NAMES[r.guard.kind]}守衛 Lv${g.level} 已經擺咗喺「${t.name}」`);
    }

    /** 撤走守衛：返去社團守衛庫（預設守衛唔撤得） */
    async recallGuard(client: Client, player: Player, territoryId: string, slot: number): Promise<void> {
        const t = this.territories.get(territoryId);
        if (!t) { client.send("notification", "冇呢個勢力範圍"); return; }
        if (!player.guildId || t.ownerGuildId !== player.guildId) { client.send("notification", "只可以撤走自己社團嘅守衛"); return; }
        const doc = await societyService.getSocietyDoc(player.guildId);
        if (!doc || !societyService.checkPermission(doc, player.firebaseUid, 'deploy_guards')) {
            client.send("notification", "要揸fit人或以上先可以分佈守衛"); return;
        }
        const g = t.guards.find((x) => x.slot === slot);
        if (!g) { client.send("notification", "冇呢個守衛"); return; }
        if (g.isDefault) { client.send("notification", "預設守衛撤唔走"); return; }
        this.removeGuardEnemy(t, g);
        t.guards = t.guards.filter((x) => x !== g);
        await societyService.returnGuardsToPool(player.guildId, [{ id: g.id || `g${Date.now().toString(36)}${g.slot}`, tier: g.tier || 1, kind: g.kind || "passive" }]);
        this.persist(t);
        client.send("notification", "撤走咗守衛，返咗社團守衛庫");
    }

    // ==================== 查詢 / 持久化 ====================

    getStatusList(): ITerritoryStatus[] {
        const now = Date.now();
        return Array.from(this.territories.values()).map((t) => ({
            id: t.id,
            name: t.name,
            ownerGuildId: t.ownerGuildId,
            ownerGuildName: t.ownerGuildName,
            protectionUntil: 0,
            guardCount: t.guards.filter((g) => g.alive).length,
            hiredGuardCount: t.guards.length,
            maxGuardSlots: R.MAX_GUARDS,
            guards: t.guards.map((g) => ({
                slot: g.slot, level: g.level, tier: g.tier || 0, kind: g.kind || "passive", alive: g.alive,
                respawnInSec: g.alive ? 0 : Math.max(0, Math.round((g.respawnAt - now) / 1000)),
                neutral: !!g.neutral, isDefault: !!g.isDefault,
            })),
        }));
    }

    getTerritory(id: string): ITerritory | undefined {
        return this.territories.get(id);
    }

    private persist(t: ITerritory): void {
        const db = getFirestore();
        if (!db) return;
        t.updatedAt = Date.now();
        db.collection(TERRITORIES_PATH).doc(t.id).set({
            name: t.name,
            vertices: t.vertices,
            maxGuardSlots: R.MAX_GUARDS,
            ownerGuildId: t.ownerGuildId,
            ownerGuildName: t.ownerGuildName,
            protectionUntil: 0,
            guards: JSON.parse(JSON.stringify(t.guards)), // 去走 undefined（Firestore 唔收）
            capturedAt: t.capturedAt || 0,
            createdAt: t.createdAt || t.updatedAt,
            updatedAt: t.updatedAt,
        }, { merge: true }).catch((e: any) => console.error(`[Territory] 持久化 ${t.id} 失敗:`, e));
    }

    dispose(): void {
        if (this.contributionTimer) this.contributionTimer.clear();
    }
}
