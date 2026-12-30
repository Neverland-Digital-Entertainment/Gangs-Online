/**
 * 原裝十二項技能、道具合成、學技能小遊戲（伺服器端；規則見 shared/original/skills.ts、crafted.ts、training.ts）
 *
 * - 武器技能：打中一下加經驗；攻擊力加成喺 OriginalCombat.playerStats 計
 * - 合成：要有技能、工具（背包或者裝備住）同材料；無論成敗材料都會用咗（暫定），失敗得到嘅經驗較多
 * - 小遊戲：喺職業介紹所玩，題目同核對都喺伺服器
 * - 急救：要企定一段時間，等級越高越快
 */
import { Client } from "colyseus";
import { Player } from "../rooms/schema/GameState";
import {
    SKILL_RULES as R, FAVOURED_SKILLS, CRAFT_RULES as C, SkillId, skillDef, addSkillExp, weaponSkillOf, reviveMs,
    craftRecipe, craftChance, originalItem, weightOf,
    TrainSkill, Challenge, trainDef, makeChallenge, checkAnswer,
} from "@gangs-online/shared";
import { nearFacility } from "./OriginalEconomy";
import { activeWeaponId } from "./OriginalCombat";
import { carriedWeight, makeOriginalItemById, weightLimit } from "./OriginalItems";

interface Session { skill: TrainSkill; stage: number; challenge: Challenge; at: number }

export class SkillsSystem {
    private dirty = new Set<string>();                    // 技能有變、未傳俾 client
    private lastCraft = new Map<string, number>();
    private sessions = new Map<string, Session>();        // 玩緊小遊戲
    private reviving = new Map<string, { target: string; x: number; z: number; id: number }>();
    private seq = 0;

    constructor(private d: {
        players: { get(sid: string): Player | undefined; forEach(cb: (p: Player, sid: string) => void): void };
        clientOf: (sid: string) => Client | undefined;
        delay: (fn: () => void, ms: number) => void;
    }) {}

    private note(p: Player, text: string): void { this.d.clientOf(p.sessionId)?.send("notification", text); }

    send(p: Player): void {
        this.dirty.delete(p.sessionId);
        this.d.clientOf(p.sessionId)?.send("skills", { skills: p.skills, pill: p.pill, poison: p.poison });
    }

    /** 加技能經驗；升級會通知 */
    gain(p: Player, id: SkillId, amount: number): void {
        const lv = addSkillExp(p.skills, id, amount, p.role);
        this.dirty.add(p.sessionId);
        if (lv !== null) this.note(p, `${skillDef(id)!.name} 升到 Lv${lv}！`);
    }

    /** 打中一下：練緊手上武器嗰項技能（要喺用子彈之前叫，最後一發都算鎗） */
    onHit(p: Player): void {
        this.gain(p, weaponSkillOf(activeWeaponId(p)), R.HIT_EXP);
    }

    // ==================== 合成 ====================

    craft(p: Player, input: any, onRemoved: (i: number) => void): string {
        const r = craftRecipe(input?.no);
        if (!r) return "冇呢張配方";
        if (p.inCombatWith || p.inCombatWithEnemy) return "打緊交，冇手整嘢";
        const def = originalItem(r.result)!;
        const skill = skillDef(r.skill)!;
        const lv = p.skills[r.skill].lv;
        if (lv < 1) return `未學識${skill.name}，去職業介紹所學`;
        if (lv < r.skillMin) return `${def.name} 要${skill.name} Lv${r.skillMin}（你 Lv${lv}）`;
        const missing = r.tools.filter((t) => !this.has(p, t)).map((t) => originalItem(t)!.name);
        if (missing.length) return `仲欠工具：${missing.join("、")}`;
        const now = Date.now();
        if (now - (this.lastCraft.get(p.sessionId) ?? 0) < C.COOLDOWN_MS) return "慢慢嚟";
        this.lastCraft.set(p.sessionId, now);

        const want = Math.min(C.MAX_BATCH, Math.max(1, Math.floor(Number(input?.qty)) || 1));
        let ok = 0, bad = 0, stop = "";
        for (let i = 0; i < want; i++) {
            const picked = this.pickMaterials(p, r.mats);
            if (typeof picked === "string") { stop = picked; break; }
            const after = carriedWeight(p) - r.mats.reduce((s, m) => s + weightOf(m.id) * m.n, 0) + weightOf(r.result);
            if (after > weightLimit(p)) { stop = "整好會超重，擺低啲嘢先"; break; }
            for (const idx of picked.sort((a, b) => b - a)) { p.inventory.deleteAt(idx); onRemoved(idx); }
            const success = Math.random() < craftChance(r, p.skills[r.skill].lv);
            // 超出配方嘅技能等級範圍就學唔到嘢（暫定）
            if (p.skills[r.skill].lv <= r.skillMax) this.gain(p, r.skill, success ? R.CRAFT_SUCCESS_EXP : R.CRAFT_FAIL_EXP);
            if (success) { ok++; p.inventory.push(makeOriginalItemById(r.result)!); } else bad++;
        }
        if (!ok && !bad) return stop;
        console.log(`🔨 [Craft] ${p.name} 整 ${def.name}：成功 ${ok}、失敗 ${bad}`);
        this.send(p);
        const result = [ok ? `整好 ${def.name}${ok > 1 ? ` ×${ok}` : ""}` : "", bad ? `失敗 ${bad} 次，材料冇晒` : ""].filter(Boolean).join("；");
        return stop ? `${result}（${stop}）` : result;
    }

    private has(p: Player, baseId: string): boolean {
        let found = false;
        p.inventory.forEach((it) => { if (it?.baseId === baseId) found = true; });
        p.equipment.forEach((it) => { if (it?.baseId === baseId) found = true; });
        return found;
    }

    /** 由背包揀夠材料；回傳 index，唔夠就回傳欠啲咩 */
    private pickMaterials(p: Player, mats: { id: string; n: number }[]): number[] | string {
        const out: number[] = [];
        const lack: string[] = [];
        for (const m of mats) {
            const idx: number[] = [];
            p.inventory.forEach((it, i) => { if (it?.baseId === m.id && idx.length < m.n) idx.push(i); });
            if (idx.length < m.n) lack.push(`${originalItem(m.id)!.name} ${idx.length}/${m.n}`);
            out.push(...idx);
        }
        return lack.length ? `材料唔夠：${lack.join("、")}` : out;
    }

    // ==================== 學技能小遊戲 ====================

    trainStart(p: Player, skill: unknown): void {
        const t = trainDef(skill);
        if (!t) return;
        if (!nearFacility(p, "training")) { this.note(p, "要喺職業介紹所先學得"); return; }
        this.issue(p, t.id, t.from);
    }

    private issue(p: Player, skill: TrainSkill, stage: number): void {
        const challenge = makeChallenge(skill, stage);
        this.sessions.set(p.sessionId, { skill, stage, challenge, at: Date.now() });
        this.d.clientOf(p.sessionId)?.send("trainChallenge", { skill, learned: p.skills[skill].lv > 0, learnAt: trainDef(skill)!.learnAt, challenge });
    }

    trainAnswer(p: Player, answer: unknown): void {
        const s = this.sessions.get(p.sessionId);
        if (!s) return;
        this.sessions.delete(p.sessionId);
        const name = skillDef(s.skill)!.name;
        const reply = (m: { ok: boolean; done: boolean; text: string }) => this.d.clientOf(p.sessionId)?.send("trainResult", m);
        if (!nearFacility(p, "training")) return reply({ ok: false, done: true, text: "行開咗，考核取消" });
        if (!checkAnswer(s.challenge, answer, Date.now() - s.at)) return reply({ ok: false, done: true, text: "失敗，再嚟過" });
        const learned = p.skills[s.skill].lv > 0;
        if (learned) {
            this.gain(p, s.skill, s.stage); // 原裝：完成一級得到同等級數一樣嘅技能經驗
            this.send(p);
        } else if (s.stage >= trainDef(s.skill)!.learnAt) {
            p.skills[s.skill] = { lv: 1, exp: 0 };
            this.send(p);
            this.note(p, `學識咗${name}！`);
            console.log(`🎓 [Skill] ${p.name} 學識 ${name}`);
            return reply({ ok: true, done: true, text: `學識咗${name}！` });
        }
        reply({ ok: true, done: false, text: learned ? `過關，${name}經驗 +${s.stage}${FAVOURED_SKILLS[p.role || "citizen"]?.includes(s.skill) ? `（擅長 ×${R.FAVOUR_RATE}）` : ""}` : "過關，下一關" });
        this.issue(p, s.skill, s.stage + 1);
    }

    trainQuit(p: Player): void { this.sessions.delete(p.sessionId); }

    // ==================== 急救 ====================

    /** 開始急救：企定 reviveMs 之後先救醒；check 回傳唔得嘅原因 */
    revive(p: Player, targetSid: string, check: () => string | null, finish: () => string): string {
        const err = check();
        if (err) return err;
        const cur = this.reviving.get(p.sessionId);
        if (cur?.target === targetSid) return "急救緊，唔好郁";
        const id = ++this.seq;
        const ms = reviveMs(p.skills.firstaid.lv);
        this.reviving.set(p.sessionId, { target: targetSid, x: p.x, z: p.z, id });
        this.d.delay(() => {
            const job = this.reviving.get(p.sessionId);
            if (job?.id !== id) return;
            this.reviving.delete(p.sessionId);
            const why = Math.hypot(p.x - job.x, p.z - job.z) > 0.5 ? "你行開咗" : check();
            if (why) { this.note(p, `急救失敗：${why}`); return; }
            this.note(p, finish());
            this.gain(p, "firstaid", R.REVIVE_EXP);
        }, ms);
        return `急救緊，企定 ${(ms / 1000).toFixed(1)} 秒`;
    }

    // ==================== 每秒 ====================

    tick(): void {
        const now = Date.now();
        this.d.players.forEach((p, sid) => {
            if (this.dirty.has(sid)) this.send(p);
            if (!p.poison) return;
            if (p.poison.until <= now || p.hp <= 0) { p.poison = null; return; }
            p.hp = Math.max(1, Math.floor(p.hp * (1 - p.poison.pct / 100))); // 扣而家 HP 嘅 %，唔會毒死
        });
    }

    onLeave(sid: string): void {
        this.dirty.delete(sid); this.lastCraft.delete(sid); this.sessions.delete(sid); this.reviving.delete(sid);
    }
}

