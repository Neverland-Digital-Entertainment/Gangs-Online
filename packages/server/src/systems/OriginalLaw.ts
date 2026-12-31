/**
 * 原裝法律：善惡值、通緝、賞金、警察出動（伺服器端）
 *
 * - 殺無辜玩家（唔係自衛）→ 善惡值 −5、通緝；殺市民 NPC −5、通緝；殺警察 −50、通緝，1% 跌警棍／警鎗
 * - 市民打低通緝犯 → 賞金
 * - 通緝或善惡值 ≤ −1000 → 附近冇警察就派警察追捕（同級，HP 用原裝等級表）；冇目標 30 秒就收隊
 * 通緝用 Player.evilValue > 0 表示（client 紅名沿用），善惡值係 Player.moral。
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy } from "../rooms/schema/GameState";
import {
    MORAL_RULES, clampMoral, policeWillChase, maxHpForLevel, streetToWorld,
    PROFESSION_RULES, POLICE_RANKS,
} from "@gangs-online/shared";

export const isWanted = (p: Player) => p.evilValue > 0;

/** 原裝：加入玩家社團就係古惑仔（預設社團身份由玩家社團取代）；警察唔可以組織或者加入社團 */
export function becomeSocietyMember(p: Player): void {
    if (p.role !== "triad") { p.role = "triad"; p.rank = 0; }
    p.society = "";
}

/** 原裝：離開、被徹銷、社團解散 →「玩家會變回普通市民」 */
export function leaveSocietyToCitizen(p: Player): void {
    if (p.role === "triad" && !p.society) { p.role = "citizen"; p.rank = 0; }
}

export function markWanted(p: Player): void {
    if (p.evilValue <= 0) p.evilValue = 1;
}

/** 玩家殺玩家；selfDefense = 死者先出手打兇手。回傳俾兇手嘅通知 */
export function onPlayerKill(killer: Player, victim: Player, selfDefense: boolean): string | null {
    if (isWanted(victim)) {
        if (killer.role === "police") {
            // 原裝：警察捉到一定數量通緝犯可以升級（原裝要考試；暫定每 10 個升一級）
            killer.arrests += 1;
            const want = Math.min(POLICE_RANKS.length - 4, Math.floor(killer.arrests / PROFESSION_RULES.POLICE_ARRESTS_PER_RANK));
            let msg = `你拘捕咗通緝犯 ${victim.name}（累計 ${killer.arrests} 個）`;
            if (want > killer.rank) {
                killer.rank = want;
                msg += `，升做${POLICE_RANKS[killer.rank]}`;
            }
            return msg;
        }
        if (killer.role === "citizen" || !killer.role) {
            const bounty = MORAL_RULES.BOUNTY_PER_LEVEL * Math.max(1, victim.level);
            killer.money += bounty;
            return `你打低咗通緝犯 ${victim.name}，攞到獎金 $${bounty}`;
        }
        return null;
    }
    if (selfDefense) return `自衛：${victim.name} 先打你，唔使負責`;
    // 原裝：古惑仔殺古惑仔唔會紅名（只係殺非古惑仔先紅名）
    if (killer.role === "triad" && victim.role === "triad") return null;
    killer.moral = clampMoral(killer.moral - MORAL_RULES.KILL_PENALTY);
    markWanted(killer);
    return `你殺咗無辜嘅 ${victim.name}！善惡值 −${MORAL_RULES.KILL_PENALTY}（${killer.moral}），被通緝`;
}

/** 玩家殺 NPC；回傳通知同埋要跌落地嘅物品 */
export function onNpcKill(killer: Player, npc: Enemy): { message: string | null; dropBaseId: string | null } {
    if (npc.npcType === "citizen") {
        killer.moral = clampMoral(killer.moral - MORAL_RULES.KILL_PENALTY);
        markWanted(killer);
        return { message: `你殺咗市民！善惡值 −${MORAL_RULES.KILL_PENALTY}（${killer.moral}），被通緝`, dropBaseId: null };
    }
    if (npc.npcType === "police") {
        killer.moral = clampMoral(killer.moral - MORAL_RULES.KILL_POLICE_PENALTY);
        markWanted(killer);
        const drop = Math.random() < MORAL_RULES.POLICE_DROP_CHANCE ? (Math.random() < 0.5 ? "tb_60008" : "tb_70010") : null;
        return { message: `你殺咗警察！善惡值 −${MORAL_RULES.KILL_POLICE_PENALTY}（${killer.moral}），被通緝`, dropBaseId: drop };
    }
    return { message: null, dropBaseId: null };
}

/** 警察出動：同一個目標身邊最多 POLICE_PER_CHASE 個警察 */
export class PoliceDispatch {
    private seq = 0;
    /** 警察 id → 追緊邊個玩家（sessionId）、幾時開始冇目標 */
    private assigned = new Map<string, { target: string; idleSince: number }>();

    constructor(private npcs: MapSchema<Enemy>, private players: MapSchema<Player>) {}

    /** 每秒行一次 */
    tick(now: number): void {
        // 派警察
        this.players.forEach((p, sid) => {
            if (p.hp <= 0 || p.inPrison || p.home || !policeWillChase(p.moral, isWanted(p))) return;
            let count = 0;
            this.assigned.forEach((a) => { if (a.target === sid) count++; });
            for (let i = count; i < MORAL_RULES.POLICE_PER_CHASE; i++) this.spawnNear(p, sid, i);
        });
        // 收隊：目標唔再被追捕（出獄、下線、清咗通緝）30 秒
        this.assigned.forEach((a, id) => {
            const p = this.players.get(a.target);
            const active = p && p.hp > 0 && !p.inPrison && !p.home && policeWillChase(p.moral, isWanted(p));
            if (active) { a.idleSince = 0; return; }
            if (!a.idleSince) a.idleSince = now;
            if (now - a.idleSince > 30_000 || !this.npcs.has(id)) {
                this.npcs.delete(id);
                this.assigned.delete(id);
            }
        });
    }

    /** 呢個警察專責追邊個（冇就 null，由一般掃描決定） */
    targetOf(policeId: string): string | null {
        return this.assigned.get(policeId)?.target ?? null;
    }

    private spawnNear(p: Player, sid: string, i: number): void {
        // 喺玩家沿街道方向前後 18 米出現（伺服器冇碰撞資料，沿街最穩陣）
        const o = streetToWorld(0, 0);
        const n = streetToWorld(0, 1);
        const dirX = n.x - o.x, dirZ = n.z - o.z;
        const side = i % 2 === 0 ? 1 : -1;
        const police = new Enemy();
        police.id = `npc_police_dispatch_${++this.seq}`;
        police.x = p.x + dirX * 18 * side;
        police.z = p.z + dirZ * 18 * side;
        police.name = "警察";
        police.type = "npc";
        police.npcType = "police";
        police.state = "chase";
        police.level = Math.max(1, p.level);   // 原裝：玩家等級越高，警察越強
        police.maxHp = maxHpForLevel(police.level);
        police.hp = police.maxHp;
        this.npcs.set(police.id, police);
        this.assigned.set(police.id, { target: sid, idleSince: 0 });
        console.log(`🚓 [Police] 派警察 ${police.id}（Lv${police.level}）追捕 ${p.name}`);
    }
}

