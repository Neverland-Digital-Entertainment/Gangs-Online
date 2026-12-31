/**
 * 原裝特技同神打（伺服器端；規則見 shared/original/moves.ts、spirit.ts、dojo.ts）
 *
 * - 特技：去武館搵師傅學；打緊人、特技棒儲滿、揸啱武器先出得；一招幾下，逐下打
 * - 神打：用香燭、符水，加神像請神上身；成敗都會用咗香燭同符水
 * - 武館弟子：企喺武館附近俾人練功，五分鐘重生
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Enemy, Player } from "../rooms/schema/GameState";
import {
    MOVE_RULES as M, MoveDef, moveDef, canUseMove, specialBarMs, movePower, QUEST_MOVES, normaliseMoves, weaponSkillOf,
    SPIRIT_RULES as SP, INCENSE, TALISMAN, SpiritDef, spiritDef, spiritChance, SkillId, originalItem,
    DOJO_DISCIPLES, DOJO_RULES, FACILITIES, ECONOMY_RULES, streetToWorld, maxHpForLevel, attackRangeOf, isRanged, loadedAmmo,
} from "@gangs-online/shared";
import { activeWeaponId } from "./OriginalCombat";

/** 出緊招嘅目標：玩家或者敵人 */
export type Foe = { kind: "player"; p: Player } | { kind: "enemy"; e: Enemy };
const bodyOf = (f: Foe): { x: number; z: number; hp: number } => (f.kind === "player" ? f.p : f.e);
const idOf = (f: Foe): string => (f.kind === "player" ? f.p.sessionId : f.e.id);

interface Deps {
    players: { get(sid: string): Player | undefined; forEach(cb: (p: Player, sid: string) => void): void };
    enemies: MapSchema<Enemy>;
    clientOf: (sid: string) => Client | undefined;
    broadcast: (type: string, msg: unknown) => void;
    delay: (fn: () => void, ms: number) => void;
    gain: (p: Player, id: SkillId, n: number) => void;
    /** 打特技其中一下（傷害、死亡結算喺 GameRoom） */
    strike: (p: Player, f: Foe, power: number, strikes: number) => void;
    /** 用一發子彈 */
    fire: (p: Player, targetId: string) => void;
    /** 群攻可以連帶打埋嘅人（唔會掃到市民、警察、路人） */
    foes: (p: Player) => Foe[];
}

/** 判射程留少少位（同自動戰鬥一樣） */
const GRACE = 0.5;

export class SpecialsSystem {
    private bars = new Map<string, { fullAt: number; total: number }>();   // 特技棒幾時滿
    private busy = new Map<string, number>();                              // 出緊招／請緊神，到幾時
    private casting = new Set<string>();
    private spiritUntil = new Map<string, number>();

    constructor(private d: Deps) {}

    private note(p: Player, text: string): void { this.d.clientOf(p.sessionId)?.send("notification", text); }

    // ==================== 狀態 ====================

    private barOf(p: Player): { fullAt: number; total: number } {
        let b = this.bars.get(p.sessionId);
        if (!b) { b = this.refill(p); }
        return b;
    }

    private refill(p: Player): { fullAt: number; total: number } {
        const total = specialBarMs(p.level, p.sta);
        const b = { fullAt: Date.now() + total, total };
        this.bars.set(p.sessionId, b);
        return b;
    }

    /** 出緊招：自動戰鬥唔好再打普通攻擊 */
    isBusy(p: Player): boolean { return (this.busy.get(p.sessionId) ?? 0) > Date.now(); }

    /** 識邊啲特技（武館學 + 任務學） */
    known(p: Player): number[] {
        const done = new Set(p.origQuestsDone.split(","));
        return [...new Set([...p.moves.learned, ...Object.entries(QUEST_MOVES).filter(([mark]) => done.has(mark)).map(([, id]) => id)])];
    }

    send(p: Player): void {
        const b = this.barOf(p);
        const until = this.spiritUntil.get(p.sessionId) ?? 0;
        this.d.clientOf(p.sessionId)?.send("specials", {
            learned: this.known(p), slots: p.moves.slots,
            barLeft: Math.max(0, b.fullAt - Date.now()), barTotal: b.total,
            spirit: p.spirit, spiritLeft: p.spirit ? Math.max(0, until - Date.now()) : 0,
        });
    }

    // ==================== 學特技、快捷鍵 ====================

    learn(p: Player, id: unknown): string {
        const def = moveDef(id);
        if (!def) return "冇呢招";
        if (!def.master) return `${def.name} 冇師傅教，要自己搵機緣`;
        const near = FACILITIES.some((f) => {
            if (f.kind !== "dojo" || f.master !== def.master) return false;
            const w = streetToWorld(f.u, f.v);
            return Math.hypot(p.x - w.x, p.z - w.z) <= ECONOMY_RULES.INTERACT_RANGE;
        });
        if (!near) return `要搵返教呢招嘅師傅先學得`;
        if (this.known(p).includes(def.id)) return `你已經識「${def.name}」`;
        if (p.level < def.lv) return `「${def.name}」要 Lv${def.lv} 先學得（你 Lv${p.level}）`;
        if (p.money < def.price) return `學費 $${def.price}，你得 $${p.money}`;
        p.money -= def.price;
        p.moves.learned.push(def.id);
        const free = p.moves.slots.indexOf(0);
        if (free >= 0) p.moves.slots[free] = def.id;
        this.send(p);
        console.log(`🥋 [Move] ${p.name} 學識 ${def.name}`);
        return `學識咗「${def.name}」！${free >= 0 ? `已經擺咗喺快捷鍵 ${(free + 1) % 10}` : "快捷鍵滿咗，去技能頁自己換"}`;
    }

    /** 設定快捷鍵；id = 0 清空；嗰招喺第二格就搬過嚟 */
    setSlot(p: Player, slot: unknown, id: unknown): void {
        const i = Math.floor(Number(slot));
        const mv = Math.floor(Number(id)) || 0;
        if (!(i >= 0 && i < M.SLOTS) || (mv && !this.known(p).includes(mv))) return;
        const slots = p.moves.slots;
        const old = mv ? slots.indexOf(mv) : -1;
        if (old >= 0) slots[old] = slots[i];
        slots[i] = mv;
        this.send(p);
    }

    // ==================== 出招 ====================

    use(p: Player, id: unknown): string {
        const def = moveDef(id);
        if (!def || !this.known(p).includes(def.id)) return "你未學識呢招";
        if (p.level < def.lv) return `「${def.name}」要 Lv${def.lv} 先用得`;
        const weapon = activeWeaponId(p);
        if (!canUseMove(def.id, weapon)) {
            const worn = p.equipment.get("weapon")?.baseId;
            if (isRanged(worn) && !loadedAmmo(p)) return "冇子彈，出唔到呢招";
            return `${weapon ? `揸住${originalItem(weapon)?.name ?? "呢把武器"}` : "赤手空拳"}用唔到「${def.name}」`;
        }
        if (this.isBusy(p)) return "";
        const left = this.barOf(p).fullAt - Date.now();
        if (left > 0) return `特技棒未滿，仲要 ${Math.ceil(left / 1000)} 秒`;
        const target = this.targetOf(p);
        if (!target) return "要打緊人先出得特技";
        if (!this.inRange(p, target)) return "太遠，行近啲先";

        this.refill(p);
        const gap = M.STRIKE_GAP_MS;
        this.busy.set(p.sessionId, Date.now() + M.WINDUP_MS + def.steps.length * gap);
        this.d.broadcast("special", { from: p.sessionId, to: idOf(target), id: def.id });
        this.send(p);
        console.log(`💥 [Move] ${p.name} 出「${def.name}」`);
        const power = movePower(def, p.skills[weaponSkillOf(weapon)].lv);
        for (let i = 0; i < def.steps.length; i++) this.d.delay(() => this.hit(p.sessionId, def, target, power, weapon), M.WINDUP_MS + i * gap);
        return "";
    }

    private targetOf(p: Player): Foe | null {
        const foe = p.inCombatWith ? this.d.players.get(p.inCombatWith) : undefined;
        if (foe && foe.hp > 0) return { kind: "player", p: foe };
        const e = p.inCombatWithEnemy ? this.d.enemies.get(p.inCombatWithEnemy) : undefined;
        return e && e.hp > 0 ? { kind: "enemy", e } : null;
    }

    private inRange(p: Player, f: Foe): boolean {
        const b = bodyOf(f);
        return Math.hypot(p.x - b.x, p.z - b.z) <= attackRangeOf(p) + GRACE;
    }

    private alive(f: Foe): boolean {
        if (f.kind === "enemy") return f.e.hp > 0 && this.d.enemies.get(f.e.id) === f.e;
        return f.p.hp > 0 && !f.p.inPrison && this.d.players.get(f.p.sessionId) === f.p;
    }

    /** 其中一下：打主目標，群攻就掃埋身邊／前面嘅敵人 */
    private hit(sid: string, def: MoveDef, main: Foe, power: number, weapon: string | undefined): void {
        const p = this.d.players.get(sid);
        if (!p || p.hp <= 0 || p.inPrison || p.driving || p.riding) return;
        if (activeWeaponId(p) !== weapon) return;                 // 中途換咗武器、打晒子彈
        const mainOk = this.alive(main) && this.inRange(p, main);
        const targets: Foe[] = mainOk ? [main] : [];
        if (def.area) {
            const m = bodyOf(main);
            const face = Math.atan2(m.x - p.x, m.z - p.z);
            const reach = def.area === "around" ? M.AROUND_RANGE : attackRangeOf(p) + GRACE;
            const near = this.d.foes(p)
                .filter((f) => idOf(f) !== idOf(main) && this.alive(f))
                .map((f) => ({ f, dx: bodyOf(f).x - p.x, dz: bodyOf(f).z - p.z }))
                .filter(({ dx, dz }) => Math.hypot(dx, dz) <= reach)
                .filter(({ dx, dz }) => {
                    if (def.area === "around") return true;
                    const a = Math.atan2(dx, dz) - face;
                    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= (M.CONE_DEG / 2) * (Math.PI / 180);
                })
                .sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
            targets.push(...near.map((n) => n.f));
        }
        if (!targets.length) return;
        for (const f of targets.slice(0, M.AREA_MAX_TARGETS)) if (this.alive(f)) this.d.strike(p, f, power, def.steps.length);
        this.d.fire(p, idOf(targets[0]));
    }

    // ==================== 神打 ====================

    pray(p: Player, id: unknown, onRemoved: (i: number) => void): string {
        const s = spiritDef(id);
        if (!s) return "請邊位？";
        if (this.casting.has(p.sessionId) || this.isBusy(p)) return "";
        if (p.spirit === s.id) return `${s.name}已經上咗身`;
        const find = (baseId: string) => { let at = -1; p.inventory.forEach((it, i) => { if (at < 0 && it?.baseId === baseId) at = i; }); return at; };
        const lack = [INCENSE, TALISMAN, s.statue].filter((b) => find(b) < 0).map((b) => originalItem(b)!.name);
        if (lack.length) return `仲欠${lack.join("、")}（去廟搵廟祝買）`;
        for (const b of [INCENSE, TALISMAN]) { const i = find(b); p.inventory.deleteAt(i); onRemoved(i); }
        this.casting.add(p.sessionId);
        this.busy.set(p.sessionId, Date.now() + SP.CAST_MS);
        this.d.broadcast("special", { from: p.sessionId, to: "", id: 315 });
        this.d.delay(() => this.possess(p.sessionId, s), SP.CAST_MS);
        return `請${s.name}上身……`;
    }

    private possess(sid: string, s: SpiritDef): void {
        this.casting.delete(sid);
        const p = this.d.players.get(sid);
        if (!p || p.hp <= 0) return;
        const ok = Math.random() < (process.env.SPIRIT_CHANCE ? Number(process.env.SPIRIT_CHANCE) : spiritChance(p.skills.spirit.lv));
        this.d.gain(p, "spirit", SP.EXP);
        if (!ok) { this.note(p, `請唔到${s.name}，香燭同符水冇咗`); return; }
        p.spirit = s.id;
        this.spiritUntil.set(sid, Date.now() + SP.DURATION_MS);
        this.send(p);
        this.note(p, `${s.name}上身！（${SP.DURATION_MS / 60_000} 分鐘）`);
        console.log(`🙏 [Spirit] ${p.name} 請到 ${s.name}`);
    }

    /** 時間到、俾人打低：神靈走咗 */
    endSpirit(p: Player): void {
        if (!p.spirit) return;
        const name = spiritDef(p.spirit)?.name ?? "神靈";
        p.spirit = "";
        this.spiritUntil.delete(p.sessionId);
        this.send(p);
        this.note(p, `${name}走咗`);
    }

    // ==================== 武館弟子 ====================

    spawnDisciples(): void { for (const d of DOJO_DISCIPLES) this.spawnDisciple(d.id); }

    private spawnDisciple(id: string): void {
        const d = DOJO_DISCIPLES.find((x) => x.id === id);
        if (!d || this.d.enemies.has(id)) return;
        const w = streetToWorld(d.u, d.v);
        const e = new Enemy();
        e.id = id; e.x = w.x; e.z = w.z;
        e.name = "武館弟子";
        e.level = d.lv;
        e.maxHp = maxHpForLevel(d.lv);
        e.hp = e.maxHp;
        e.type = "enemy";
        e.npcType = "gangs";
        e.attack = 0;
        e.territoryId = "dojo";   // EnemyManager 唔郁佢：企定定等人嚟練功，打佢先還手
        this.d.enemies.set(id, e);
    }

    isDisciple(id: string): boolean { return DOJO_DISCIPLES.some((d) => d.id === id); }

    onDiscipleKilled(id: string): void { this.d.delay(() => this.spawnDisciple(id), DOJO_RULES.RESPAWN_MS); }

    // ==================== 每秒 ====================

    tick(): void {
        const now = Date.now();
        this.d.players.forEach((p, sid) => {
            if (p.spirit && (p.hp <= 0 || (this.spiritUntil.get(sid) ?? 0) <= now)) this.endSpirit(p);
        });
        // 冇人打嘅弟子行返自己個位，回返血
        for (const d of DOJO_DISCIPLES) {
            const e = this.d.enemies.get(d.id);
            if (!e || e.hp <= 0) continue;
            let fought = false;
            this.d.players.forEach((p) => { if (p.inCombatWithEnemy === d.id) fought = true; });
            if (fought) continue;
            const w = streetToWorld(d.u, d.v);
            if (e.x !== w.x || e.z !== w.z) { e.x = w.x; e.z = w.z; }
            if (e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + Math.ceil(e.maxHp / 10));
            if (e.state !== "idle") e.state = "idle";
        }
    }

    onLeave(sid: string): void {
        this.bars.delete(sid); this.busy.delete(sid); this.casting.delete(sid); this.spiritUntil.delete(sid);
    }

    /** 測試用：即刻學晒／儲滿 */
    testSet(p: Player, i: { learn?: number[]; full?: boolean } | undefined): void {
        if (Array.isArray(i?.learn)) p.moves = normaliseMoves({ learned: i.learn, slots: i.learn });
        if (i?.full) this.barOf(p).fullAt = 0;
        this.send(p);
    }
}
