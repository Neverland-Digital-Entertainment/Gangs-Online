/**
 * Society Service (Phase 21: 社團系統擴展)
 *
 * 在現有 Phase 13 幫會系統（guilds collection）之上擴展：
 * - 三合會職級（話事人/坐館/紅棍/白紙扇/草鞋/四九仔），兼容舊職級（龍頭→話事人、成員→四九仔）
 * - 權限矩陣（SOCIETY_PERMISSION_MATRIX，權限依職能分離）
 * - 社團資金 / 倉庫 / 貢獻度 / 社團商店（貢獻度兌換）
 * - 社團等級（貢獻累計經驗值升級，提升成員上限與可招聘守衛等級）
 *
 * 資料儲存：沿用 guilds collection，新增 society 擴展欄位（ISocietyExtension）
 */
import { getFirestore, getFieldValue, isFirebaseInitialized } from "./FirebaseService";
import {
    ISocietyExtension,
    ISocietyWarehouseItem,
    SocietyRole,
    SocietyPermission,
    hasSocietyPermission,
    normalizeSocietyRole,
    SOCIETY_ROLE_LIMITS,
    societyRankIndex,
    SOCIETY_CONFIG,
    SOCIETY_SHOP_ITEMS,
    IGuildDataStored,
    GuardKind,
    guardPrice,
    GUARD_TIERS,
    CLUBHOUSE_RULES,
} from "@gangs-online/shared";

/** 原裝守衛庫入面嘅守衛（招聘咗、未分佈落地盤） */
export interface PoolGuard { id: string; tier: number; kind: GuardKind; }

/** 原裝社團會所（存喺 society.clubhouse） */
export interface ClubhouseData { rentedUntil: number; password: string; guards: (PoolGuard & { isDefault?: boolean })[]; }

const GUILDS_PATH = "guilds";

type Result<T = {}> = ({ success: true } & T) | { success: false; error: string };

/** guild 文件 + society 擴展欄位 */
export interface ISocietyDoc extends IGuildDataStored {
    society?: ISocietyExtension;
}

const DEFAULT_EXTENSION: ISocietyExtension = {
    level: 1,
    exp: 0,
    funds: 0,
    warehouse: [],
    contributions: {},
    totalContributions: {},
};

export class SocietyService {

    private db() {
        if (!isFirebaseInitialized()) return null;
        return getFirestore();
    }

    /** 讀取社團文件（含擴展欄位，未初始化時補預設值） */
    async getSocietyDoc(guildId: string): Promise<ISocietyDoc | null> {
        const db = this.db();
        if (!db) return null;
        const doc = await db.collection(GUILDS_PATH).doc(guildId).get();
        if (!doc.exists) return null;
        const data = doc.data() as ISocietyDoc;
        if (!data.society) {
            data.society = JSON.parse(JSON.stringify(DEFAULT_EXTENSION));
        }
        return data;
    }

    private async saveExtension(guildId: string, society: ISocietyExtension): Promise<void> {
        const db = this.db();
        if (!db) throw new Error("Firebase 未初始化");
        await db.collection(GUILDS_PATH).doc(guildId).set({ society }, { merge: true });
    }

    /**
     * 在 Firestore transaction 中讀取-修改-寫回社團擴展資料，
     * 避免併發操作（如捐獻 vs 招聘守衛扣款）互相覆蓋造成資料遺失。
     * mutator 必須是同步函數：回傳 { write: 是否寫回, result: 回傳值 }
     */
    private async mutateSociety<T>(
        guildId: string,
        mutator: (doc: ISocietyDoc) => { write: boolean; result: T }
    ): Promise<T | null> {
        const db = this.db();
        if (!db) return null;
        return db.runTransaction(async (txn: any) => {
            const ref = db.collection(GUILDS_PATH).doc(guildId);
            const snap = await txn.get(ref);
            if (!snap.exists) return null;
            const doc = snap.data() as ISocietyDoc;
            if (!doc.society) doc.society = JSON.parse(JSON.stringify(DEFAULT_EXTENSION));
            const { write, result } = mutator(doc);
            // 用 update 成個 society 欄位換走：set(merge) 係深層合併，mutator 入面 delete 咗嘅欄位（例如停租後嘅 clubhouse、
            // 篡位完嘅 coup）會刪唔走
            if (write) txn.update(ref, { society: doc.society });
            return result;
        });
    }

    /** 取得成員職級（兼容舊資料：龍頭→話事人、成員→四九仔） */
    getMemberRole(doc: ISocietyDoc, userId: string): SocietyRole | null {
        const member = doc.members?.[userId];
        if (!member) return null;
        return normalizeSocietyRole(member.role);
    }

    /** 權限檢查 */
    checkPermission(doc: ISocietyDoc, userId: string, permission: SocietyPermission): boolean {
        const role = this.getMemberRole(doc, userId);
        if (!role) return false;
        return hasSocietyPermission(role, permission);
    }

    // ==================== 職級任免 ====================

    /**
     * 原裝職位分配：要金牌打手或以上；只可以分配比自己低職級嘅成員，
     * 而且分配嘅職位唔可以高過或者等於自己（原裝「分配的職位不能超過，也不能同等於負責分配的揸fit人」）
     */
    async appointRole(guildId: string, actorId: string, targetId: string, newRole: SocietyRole): Promise<Result> {
        const doc = await this.getSocietyDoc(guildId);
        if (!doc) return { success: false, error: "社團不存在" };
        const actorRole = this.getMemberRole(doc, actorId);
        const targetRole = this.getMemberRole(doc, targetId);
        if (!actorRole || !targetRole) return { success: false, error: "操作者或目標不在社團中" };
        if (actorId === targetId) return { success: false, error: "唔可以分配自己" };
        newRole = normalizeSocietyRole(newRole);
        if (!hasSocietyPermission(actorRole, 'appoint_mid')) return { success: false, error: "要金牌打手或以上先可以分配職位" };
        const a = societyRankIndex(actorRole);
        if (societyRankIndex(targetRole) >= a) return { success: false, error: "只可以分配比你低職級嘅成員" };
        if (societyRankIndex(newRole) >= a) return { success: false, error: "分配嘅職位唔可以高過或者等於你自己" };

        const limit = SOCIETY_ROLE_LIMITS[newRole];
        if (limit > 0) {
            const count = Object.entries(doc.members)
                .filter(([uid, m]) => uid !== targetId && normalizeSocietyRole(m.role) === newRole).length;
            if (count >= limit) return { success: false, error: `「${newRole}」已經滿額（上限 ${limit} 人）` };
        }
        const db = this.db();
        if (!db) return { success: false, error: "Firebase 未初始化" };
        await db.collection(GUILDS_PATH).doc(guildId).update({ [`members.${targetId}.role`]: newRole });
        console.log(`[Society] ${actorId} 將 ${targetId} 分配做 ${newRole}（社團 ${doc.name}）`);
        return { success: true };
    }

    /** 原裝職銜讓位：三索或以上，同比自己低職級嘅成員互換職位（龍頭讓位會連 leaderId 一齊轉） */
    async yieldRank(guildId: string, actorId: string, targetId: string): Promise<Result<{ actorRole: SocietyRole; targetRole: SocietyRole }>> {
        const doc = await this.getSocietyDoc(guildId);
        if (!doc) return { success: false, error: "社團不存在" };
        const actorRole = this.getMemberRole(doc, actorId);
        const targetRole = this.getMemberRole(doc, targetId);
        if (!actorRole || !targetRole || actorId === targetId) return { success: false, error: "對方唔喺社團入面" };
        if (!hasSocietyPermission(actorRole, 'yield')) return { success: false, error: "要三索或以上先可以讓位" };
        if (societyRankIndex(targetRole) >= societyRankIndex(actorRole)) return { success: false, error: "只可以讓位俾比你低職級嘅成員" };
        const db = this.db();
        if (!db) return { success: false, error: "Firebase 未初始化" };
        const upd: Record<string, unknown> = {
            [`members.${actorId}.role`]: targetRole,
            [`members.${targetId}.role`]: actorRole,
        };
        if (actorRole === '龍頭') upd.leaderId = targetId;
        await db.collection(GUILDS_PATH).doc(guildId).update(upd);
        return { success: true, actorRole: targetRole, targetRole: actorRole };
    }

    /** 原裝徹銷成員：草頭或以上，只可以徹銷比自己低職級嘅成員 */
    async kickMember(guildId: string, actorId: string, targetId: string): Promise<Result> {
        const doc = await this.getSocietyDoc(guildId);
        if (!doc) return { success: false, error: "社團不存在" };
        const actorRole = this.getMemberRole(doc, actorId);
        const targetRole = this.getMemberRole(doc, targetId);
        if (!actorRole || !targetRole || actorId === targetId) return { success: false, error: "對方唔喺社團入面" };
        if (!hasSocietyPermission(actorRole, 'kick')) return { success: false, error: "要草頭或以上先可以徹銷成員" };
        if (societyRankIndex(targetRole) >= societyRankIndex(actorRole)) return { success: false, error: "只可以徹銷比你低職級嘅成員" };
        const db = this.db();
        if (!db) return { success: false, error: "Firebase 未初始化" };
        await db.collection(GUILDS_PATH).doc(guildId).update({ [`members.${targetId}`]: getFieldValue().delete() });
        return { success: true };
    }

    /**
     * 原裝社團重組（篡位）：管數人發起，社團過半數（人數/2 + 1）支持就成功——
     * 發起人變龍頭，原本嘅龍頭被踢出社團（「變為一個無組織無手下之玩家」）。投票 24 小時有效（暫定）。
     * 回傳 done = true 代表篡位成功
     */
    async supportCoup(guildId: string, userId: string, start: boolean): Promise<Result<{ supporters: number; needed: number; done: boolean; oldLeaderId?: string; initiatorId?: string }>> {
        const result = await this.mutateSociety<Result<{ supporters: number; needed: number; done: boolean; oldLeaderId?: string; initiatorId?: string }>>(guildId, (doc) => {
            const role = this.getMemberRole(doc, userId);
            if (!role) return { write: false, result: { success: false, error: "你唔喺呢個社團" } };
            const s = doc.society! as any;
            const now = Date.now();
            if (start) {
                if (!hasSocietyPermission(role, 'coup')) return { write: false, result: { success: false, error: "只有管數人先可以發起社團重組" } };
                if (s.coup && s.coup.expires > now) return { write: false, result: { success: false, error: "已經有社團重組進行緊" } };
                s.coup = { initiatorId: userId, supporters: [userId], expires: now + 24 * 3600_000 };
            } else {
                if (!s.coup || s.coup.expires <= now) return { write: false, result: { success: false, error: "冇社團重組進行緊" } };
                if (!s.coup.supporters.includes(userId)) s.coup.supporters.push(userId);
            }
            const members = Object.keys(doc.members);
            const needed = Math.floor(members.length / 2) + 1;
            const supporters = s.coup.supporters.filter((u: string) => members.includes(u)).length;
            if (supporters >= needed) {
                const oldLeaderId = (doc as any).leaderId as string;
                const initiatorId = s.coup.initiatorId as string;
                delete s.coup;
                return { write: true, result: { success: true, supporters, needed, done: true, oldLeaderId, initiatorId } };
            }
            return { write: true, result: { success: true, supporters, needed, done: false } };
        });
        const r = result ?? { success: false, error: "社團不存在" };
        if (r.success && r.done && r.oldLeaderId && r.initiatorId) {
            const db = this.db();
            await db?.collection(GUILDS_PATH).doc(guildId).update({
                leaderId: r.initiatorId,
                [`members.${r.initiatorId}.role`]: '龍頭',
                [`members.${r.oldLeaderId}`]: getFieldValue().delete(),
            });
        }
        return r;
    }

    /** 原裝攞錢：管數人、龍頭由社團資金提錢 */
    async takeMoney(guildId: string, userId: string, amount: number): Promise<Result<{ taken: number; remaining: number }>> {
        const n = Math.floor(amount);
        if (!(n > 0)) return { success: false, error: "金額要大過 0" };
        const result = await this.mutateSociety<Result<{ taken: number; remaining: number }>>(guildId, (doc) => {
            const role = this.getMemberRole(doc, userId);
            if (!role || !hasSocietyPermission(role, 'manage_money')) return { write: false, result: { success: false, error: "只有管數人、龍頭先可以攞錢" } };
            const s = doc.society!;
            if (s.funds < n) return { write: false, result: { success: false, error: `社團資金得 $${s.funds}` } };
            s.funds -= n;
            return { write: true, result: { success: true, taken: n, remaining: s.funds } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    // ==================== 貢獻度 ====================

    /**
     * 捐獻金幣換取貢獻度（呼叫端負責先驗證並扣除玩家金幣）
     * 比例：SOCIETY_CONFIG.GOLD_PER_CONTRIBUTION 金 = 1 貢獻，無上限
     * 同時計入社團經驗（可升級）
     */
    async donate(guildId: string, userId: string, goldAmount: number): Promise<Result<{ gained: number; total: number; societyLevel: number; leveledUp: boolean }>> {
        const gained = Math.floor(goldAmount / SOCIETY_CONFIG.GOLD_PER_CONTRIBUTION);
        if (gained <= 0) return { success: false, error: `至少需捐獻 $${SOCIETY_CONFIG.GOLD_PER_CONTRIBUTION}（100金 = 1貢獻）` };

        const result = await this.mutateSociety<Result<{ gained: number; total: number; societyLevel: number; leveledUp: boolean }>>(guildId, (doc) => {
            if (!doc.members?.[userId]) return { write: false, result: { success: false, error: "你不在此社團中" } };
            const s = doc.society!;
            s.contributions[userId] = (s.contributions[userId] || 0) + gained;
            s.totalContributions[userId] = (s.totalContributions[userId] || 0) + gained;
            s.funds += goldAmount; // 捐獻的金幣進入社團資金
            const leveledUp = this.addExp(s, gained);
            return { write: true, result: { success: true, gained, total: s.contributions[userId], societyLevel: s.level, leveledUp } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 增加社團經驗並處理升級，回傳是否升級 */
    private addExp(s: ISocietyExtension, exp: number): boolean {
        s.exp += exp;
        let leveledUp = false;
        while (
            s.level < SOCIETY_CONFIG.MAX_SOCIETY_LEVEL &&
            s.exp >= SOCIETY_CONFIG.LEVEL_EXP_THRESHOLDS[s.level - 1]
        ) {
            s.level += 1;
            leveledUp = true;
        }
        return leveledUp;
    }

    /** 佔領地盤計入社團經驗（TerritorySystem 定時調用） */
    async addTerritoryExp(guildId: string, exp: number): Promise<void> {
        await this.mutateSociety(guildId, (doc) => {
            this.addExp(doc.society!, exp);
            return { write: true, result: true };
        });
    }

    /** 目前社團等級的成員上限 */
    getMemberCap(society: ISocietyExtension): number {
        return SOCIETY_CONFIG.MEMBER_CAPS[Math.min(society.level, SOCIETY_CONFIG.MEMBER_CAPS.length) - 1];
    }

    // ==================== 社團資金 ====================

    /** 動用社團資金（招聘守衛等），需 manage_money 或 deploy_guards 權限由呼叫端判斷 */
    async spendFunds(guildId: string, amount: number): Promise<Result<{ remaining: number }>> {
        const result = await this.mutateSociety<Result<{ remaining: number }>>(guildId, (doc) => {
            const s = doc.society!;
            if (s.funds < amount) {
                return { write: false, result: { success: false, error: `社團資金不足（需要 $${amount}，現有 $${s.funds}）` } };
            }
            s.funds -= amount;
            return { write: true, result: { success: true, remaining: s.funds } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 存入社團資金（守衛練功產出歸公等） */
    async addFunds(guildId: string, amount: number): Promise<void> {
        await this.mutateSociety(guildId, (doc) => {
            doc.society!.funds += amount;
            return { write: true, result: true };
        });
    }

    // ==================== 原裝社團戰戰績 ====================

    getWarRecord(doc: ISocietyDoc | null): { win: number; lose: number; draw: number } {
        const r = (doc?.society as any)?.warRecord;
        return { win: r?.win || 0, lose: r?.lose || 0, draw: r?.draw || 0 };
    }

    async addWarRecord(guildId: string, outcome: "win" | "lose" | "draw"): Promise<void> {
        await this.mutateSociety(guildId, (doc) => {
            const s = doc.society! as any;
            const r = s.warRecord || { win: 0, lose: 0, draw: 0 };
            r[outcome] = (r[outcome] || 0) + 1;
            s.warRecord = r;
            return { write: true, result: true };
        });
    }

    // ==================== 原裝守衛庫（招聘守衛 → 存喺社團 → 守衛分佈） ====================

    getGuardPool(doc: ISocietyDoc | null): PoolGuard[] {
        return ((doc?.society as any)?.guardPool as PoolGuard[]) || [];
    }

    /** 原裝招聘守衛：揸fit人或以上，用社團資金，招聘咗存喺社團守衛庫 */
    async hireGuardToPool(guildId: string, userId: string, tier: number, kind: GuardKind): Promise<Result<{ guard: PoolGuard; price: number; remaining: number }>> {
        const t = Math.floor(tier);
        if (!(t >= 1 && t <= GUARD_TIERS.length)) return { success: false, error: "冇呢個守衛等級" };
        if (kind !== "passive" && kind !== "active") return { success: false, error: "守衛要揀被動型或者主動型" };
        const price = guardPrice(t, kind);
        const result = await this.mutateSociety<Result<{ guard: PoolGuard; price: number; remaining: number }>>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以招聘守衛" } };
            const s = doc.society! as any;
            // 原裝「在擁有社團會所的情況下，社團頭三級成員可聘請更多NPC作守衞」
            if (!(s.clubhouse?.rentedUntil > Date.now())) return { write: false, result: { success: false, error: "要有社團會所先可以招聘守衛（會所大廈租用）" } };
            if (s.funds < price) return { write: false, result: { success: false, error: `社團資金唔夠（要 $${price}，得 $${s.funds}）` } };
            s.funds -= price;
            const guard: PoolGuard = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, tier: t, kind };
            s.guardPool = [...(s.guardPool || []), guard];
            return { write: true, result: { success: true, guard, price, remaining: s.funds } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 原裝守衛分佈：由守衛庫攞一個守衛出嚟（揸fit人或以上） */
    async takeGuardFromPool(guildId: string, userId: string, guardId: string): Promise<Result<{ guard: PoolGuard }>> {
        const result = await this.mutateSociety<Result<{ guard: PoolGuard }>>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以分佈守衛" } };
            const s = doc.society! as any;
            const pool: PoolGuard[] = s.guardPool || [];
            const guard = pool.find((g) => g.id === guardId);
            if (!guard) return { write: false, result: { success: false, error: "守衛庫冇呢個守衛" } };
            s.guardPool = pool.filter((g) => g.id !== guardId);
            return { write: true, result: { success: true, guard } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 守衛撤走／地盤易手：守衛返去社團守衛庫 */
    async returnGuardsToPool(guildId: string, guards: PoolGuard[]): Promise<void> {
        if (!guards.length) return;
        await this.mutateSociety(guildId, (doc) => {
            const s = doc.society! as any;
            s.guardPool = [...(s.guardPool || []), ...guards];
            return { write: true, result: true };
        });
    }

    // ==================== 原裝社團會所 ====================

    /** 會所資料；過咗租期就試自動續租（社團資金唔夠就收返，非預設守衛返守衛庫） */
    async ensureClubhouse(guildId: string): Promise<ClubhouseData | null> {
        const r = await this.mutateSociety<ClubhouseData | null>(guildId, (doc) => {
            const s = doc.society! as any;
            const c: ClubhouseData | undefined = s.clubhouse;
            if (!c) return { write: false, result: null };
            const now = Date.now();
            if (c.rentedUntil > now) return { write: false, result: c };
            while (c.rentedUntil <= now && s.funds >= CLUBHOUSE_RULES.RENT_PER_WEEK) {
                s.funds -= CLUBHOUSE_RULES.RENT_PER_WEEK;
                c.rentedUntil += CLUBHOUSE_RULES.RENT_DAYS * 86400_000;
            }
            if (c.rentedUntil > now) return { write: true, result: c };
            s.guardPool = [...(s.guardPool || []), ...c.guards.filter((g) => !g.isDefault).map(({ id, tier, kind }) => ({ id, tier, kind }))];
            delete s.clubhouse;
            return { write: true, result: null };
        });
        return r ?? null;
    }

    /** 租用會所：揸fit人或以上（同守衛權限）；用社團資金；送預設守衛 */
    async rentClubhouse(guildId: string, userId: string, password: string): Promise<Result<{ rentedUntil: number; remaining: number }>> {
        const pw = String(password ?? "");
        if (pw.length < CLUBHOUSE_RULES.PASSWORD_MIN || pw.length > CLUBHOUSE_RULES.PASSWORD_MAX) {
            return { success: false, error: `密碼要 ${CLUBHOUSE_RULES.PASSWORD_MIN} 至 ${CLUBHOUSE_RULES.PASSWORD_MAX} 個字` };
        }
        const result = await this.mutateSociety<Result<{ rentedUntil: number; remaining: number }>>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以租用會所" } };
            const s = doc.society! as any;
            if (s.clubhouse?.rentedUntil > Date.now()) return { write: false, result: { success: false, error: "你哋社團已經有會所" } };
            if (s.funds < CLUBHOUSE_RULES.RENT_PER_WEEK) return { write: false, result: { success: false, error: `社團資金唔夠（租金 $${CLUBHOUSE_RULES.RENT_PER_WEEK}／${CLUBHOUSE_RULES.RENT_DAYS} 日，得 $${s.funds}）` } };
            s.funds -= CLUBHOUSE_RULES.RENT_PER_WEEK;
            const now = Date.now();
            const guards = Array.from({ length: CLUBHOUSE_RULES.DEFAULT_GUARDS }, (_, i) => ({
                id: `chd${now.toString(36)}${i}`, tier: CLUBHOUSE_RULES.DEFAULT_GUARD_TIER, kind: "passive" as GuardKind, isDefault: true,
            }));
            s.clubhouse = { rentedUntil: now + CLUBHOUSE_RULES.RENT_DAYS * 86400_000, password: pw, guards } as ClubhouseData;
            return { write: true, result: { success: true, rentedUntil: s.clubhouse.rentedUntil, remaining: s.funds } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    async setClubhousePassword(guildId: string, userId: string, password: string): Promise<Result> {
        const pw = String(password ?? "");
        if (pw.length < CLUBHOUSE_RULES.PASSWORD_MIN || pw.length > CLUBHOUSE_RULES.PASSWORD_MAX) {
            return { success: false, error: `密碼要 ${CLUBHOUSE_RULES.PASSWORD_MIN} 至 ${CLUBHOUSE_RULES.PASSWORD_MAX} 個字` };
        }
        const result = await this.mutateSociety<Result>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以改密碼" } };
            const s = doc.society! as any;
            if (!s.clubhouse) return { write: false, result: { success: false, error: "你哋社團冇會所" } };
            s.clubhouse.password = pw;
            return { write: true, result: { success: true } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 停止租用：非預設守衛返守衛庫；倉庫物品保留（下次租返照用） */
    async stopClubhouse(guildId: string, userId: string): Promise<Result> {
        const result = await this.mutateSociety<Result>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以停止租用" } };
            const s = doc.society! as any;
            const c: ClubhouseData | undefined = s.clubhouse;
            if (!c) return { write: false, result: { success: false, error: "你哋社團冇會所" } };
            s.guardPool = [...(s.guardPool || []), ...c.guards.filter((g) => !g.isDefault).map(({ id, tier, kind }) => ({ id, tier, kind }))];
            delete s.clubhouse;
            return { write: true, result: { success: true } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 會所守衛：由守衛庫擺入會所（最多 MAX_GUARDS 個，包括預設） */
    async clubhouseDeployGuard(guildId: string, userId: string, guardId: string): Promise<Result> {
        const result = await this.mutateSociety<Result>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以分佈守衛" } };
            const s = doc.society! as any;
            const c: ClubhouseData | undefined = s.clubhouse;
            if (!c || !(c.rentedUntil > Date.now())) return { write: false, result: { success: false, error: "你哋社團冇會所" } };
            if (c.guards.length >= CLUBHOUSE_RULES.MAX_GUARDS) return { write: false, result: { success: false, error: "會所已有足夠的守衛" } };
            const pool: PoolGuard[] = s.guardPool || [];
            const g = pool.find((x) => x.id === guardId);
            if (!g) return { write: false, result: { success: false, error: "守衛庫冇呢個守衛" } };
            s.guardPool = pool.filter((x) => x.id !== guardId);
            c.guards.push({ ...g });
            return { write: true, result: { success: true } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    async clubhouseRecallGuard(guildId: string, userId: string, guardId: string): Promise<Result> {
        const result = await this.mutateSociety<Result>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'deploy_guards')) return { write: false, result: { success: false, error: "要揸fit人或以上先可以分佈守衛" } };
            const s = doc.society! as any;
            const c: ClubhouseData | undefined = s.clubhouse;
            const g = c?.guards.find((x) => x.id === guardId);
            if (!c || !g) return { write: false, result: { success: false, error: "會所冇呢個守衛" } };
            if (g.isDefault) return { write: false, result: { success: false, error: "會所送嘅守衛撤唔走" } };
            c.guards = c.guards.filter((x) => x.id !== guardId);
            s.guardPool = [...(s.guardPool || []), { id: g.id, tier: g.tier, kind: g.kind }];
            return { write: true, result: { success: true } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 攻會所成功：守方會所倉庫所有物品搬去約戰方倉庫（約戰方倉庫滿咗就冇咗） */
    async moveWarehouse(fromGuildId: string, toGuildId: string): Promise<number> {
        const items = await this.mutateSociety<ISocietyWarehouseItem[]>(fromGuildId, (doc) => {
            const s = doc.society!;
            const all = s.warehouse || [];
            s.warehouse = [];
            return { write: all.length > 0, result: all };
        }) ?? [];
        if (!items.length) return 0;
        const moved = await this.mutateSociety<number>(toGuildId, (doc) => {
            const s = doc.society!;
            const room = Math.max(0, SOCIETY_CONFIG.WAREHOUSE_CAPACITY - (s.warehouse || []).length);
            s.warehouse = [...(s.warehouse || []), ...items.slice(0, room)];
            return { write: true, result: Math.min(room, items.length) };
        });
        return moved ?? 0;
    }

    // ==================== 社團倉庫 ====================

    /** 存入物品（任何成員可存） */
    async warehouseDeposit(guildId: string, userId: string, item: ISocietyWarehouseItem): Promise<Result> {
        const result = await this.mutateSociety<Result>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'warehouse_deposit')) {
                return { write: false, result: { success: false, error: "你沒有存入倉庫的權限" } };
            }
            if (doc.society!.warehouse.length >= SOCIETY_CONFIG.WAREHOUSE_CAPACITY) {
                return { write: false, result: { success: false, error: "社團倉庫已滿" } };
            }
            doc.society!.warehouse.push(item);
            return { write: true, result: { success: true } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    /** 取出物品（需 warehouse_withdraw 權限：話事人/坐館/白紙扇） */
    async warehouseWithdraw(guildId: string, userId: string, warehouseIndex: number): Promise<Result<{ item: ISocietyWarehouseItem }>> {
        const result = await this.mutateSociety<Result<{ item: ISocietyWarehouseItem }>>(guildId, (doc) => {
            if (!this.checkPermission(doc, userId, 'warehouse_withdraw')) {
                return { write: false, result: { success: false, error: "你沒有取出倉庫物品的權限（僅話事人/坐館/白紙扇）" } };
            }
            if (warehouseIndex < 0 || warehouseIndex >= doc.society!.warehouse.length) {
                return { write: false, result: { success: false, error: "找不到該倉庫物品" } };
            }
            const [item] = doc.society!.warehouse.splice(warehouseIndex, 1);
            return { write: true, result: { success: true, item } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    // ==================== 社團商店 ====================

    /**
     * 貢獻度兌換社團商店商品
     * 回傳兌換到的商品定義（呼叫端負責放入玩家背包）
     */
    async shopBuy(guildId: string, userId: string, itemId: string): Promise<Result<{ item: typeof SOCIETY_SHOP_ITEMS[number]; remaining: number }>> {
        const shopItem = SOCIETY_SHOP_ITEMS.find((i) => i.itemId === itemId);
        if (!shopItem) return { success: false, error: "社團商店沒有此商品" };

        const result = await this.mutateSociety<Result<{ item: typeof SOCIETY_SHOP_ITEMS[number]; remaining: number }>>(guildId, (doc) => {
            const s = doc.society!;
            if (!this.checkPermission(doc, userId, 'shop_buy')) {
                return { write: false, result: { success: false, error: "你沒有使用社團商店的權限" } };
            }
            if (s.level < shopItem.minSocietyLevel) {
                return { write: false, result: { success: false, error: `需要社團等級 Lv${shopItem.minSocietyLevel}` } };
            }
            const balance = s.contributions[userId] || 0;
            if (balance < shopItem.contributionPrice) {
                return { write: false, result: { success: false, error: `貢獻度不足（需要 ${shopItem.contributionPrice}，現有 ${balance}）` } };
            }
            s.contributions[userId] = balance - shopItem.contributionPrice;
            return { write: true, result: { success: true, item: shopItem, remaining: s.contributions[userId] } };
        });
        return result ?? { success: false, error: "社團不存在" };
    }

    // ==================== 解散 ====================

    /** 解散社團（僅話事人） */
    async disband(guildId: string, actorId: string): Promise<Result<{ name: string }>> {
        const doc = await this.getSocietyDoc(guildId);
        if (!doc) return { success: false, error: "社團不存在" };
        if (!this.checkPermission(doc, actorId, 'disband')) return { success: false, error: "只有話事人可以解散社團" };

        const db = this.db();
        if (!db) return { success: false, error: "Firebase 未初始化" };
        await db.collection(GUILDS_PATH).doc(guildId).delete();
        console.log(`[Society] 社團已解散: ${doc.name}`);
        return { success: true, name: doc.name };
    }
}

export const societyService = new SocietyService();
