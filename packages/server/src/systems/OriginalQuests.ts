/**
 * 原裝任務引擎（shared/original/quests.ts 嘅步驟）
 *
 * - 任務 NPC（quest_npc_orig_<key>）開服就企喺固定位；撳佢：做緊任務要搵佢就講對白，唔係就睇有冇任務接，冇就講 idle
 * - 對白、選擇、接任務、追蹤 HUD 沿用 Dashboard 藍圖任務嘅 client UI（bpQuest* 訊息）
 * - 打鬥：行到地點先出敵人（淨係任務主人見到佢郁，但係邊個打低都計）；行開太遠或者死咗敵人收返，再嚟過，已經打低嘅照計
 * - 進度存喺 Player.origQuestJson（而家做緊邊個任務、第幾步）同 origQuestsDone（做完嘅任務）
 * - 一次做一個原裝任務（同 Dashboard 任務、舊任務分開計）
 * - talk 有 need／money：帶齊先講到，講完嗰刻先交出（中途斷線唔會白蝕）
 * - 「通風報訊」：發任務嘅係街上行嚟行去嘅人（$from），傳話對象（$to）隨機；有人幫佢傳緊話佢會企定
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy } from "../rooms/schema/GameState";
import {
    ALL_ORIGINAL_QUESTS, ALL_QUEST_NPCS, QUEST_SPOTS, QUEST_RULES as QR, OriginalQuestDef, QuestLine, QuestStep, QuestNpcDef,
    GAME_CONSTANTS, TERRITORY_RULES, TRIAD_RANKS, fillNames, nameOf, maxHpForLevel, streetToWorld,
    CIVIL_QUEST_NPCS, MESSENGER_ID_PREFIX, MESSENGER_QUEST_ID, MESSENGER_TEXTS, originalItem,
} from "@gangs-online/shared";
import { enemyHitsPlayer, combatText, gainExp } from "./OriginalCombat";
import { makeOriginalItemById } from "./OriginalItems";

type Phase = "dialog" | "choice" | "talk" | "goto" | "fightWait" | "fight" | "wait";
type Then = "advance" | "spawn" | "jump" | "fail";

interface Run {
    qid: string;
    pc: number;
    phase: Phase;
    lines: QuestLine[];
    li: number;
    then: Then;
    jumpTo: string;
    foes: string[];          // 而家喺場嘅敵人 id
    queue: { name: string; level: number }[]; // 未出場
    killed: number;
    total: number;
    waitUntil: number;
    hidden: string;          // fight.asNpc 收埋咗嘅 NPC key
    vars: { from: string; to: string; msg: string }; // 通風報訊：邊個搵你、傳俾邊個、咩口信
    needKey: string;         // 上次顯示嘅「帶齊未」狀態
    rew: { exp: number; money: number; items: { itemId: string; itemName: string; quantity: number }[] };
}

type TalkStep = Extract<QuestStep, { do: "talk" }>;
interface NpcRef { id: string; name: string; x: number; z: number; where: string }

const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const NPC_PREFIX = "quest_npc_orig_";
const FOE_PREFIX = "oq_";

export class OriginalQuestSystem {
    private quests = new Map<string, OriginalQuestDef>(ALL_ORIGINAL_QUESTS.map((q) => [q.id, q]));
    private npcs = new Map<string, QuestNpcDef>(ALL_QUEST_NPCS.map((n) => [n.key, n]));
    private runs = new Map<string, Run>();           // sessionId → 做緊嘅任務
    private lastHit = new Map<string, number>();
    private foeSeq = 0;
    private msgFrom = new Map<string, string>();     // sessionId → 啱啱搵佢傳話嗰個街上嘅人
    private hiddenCount = new Map<string, number>(); // NPC key → 幾多個玩家打緊佢（變咗敵人）
    private offerIdx = new Map<string, number>();    // `${sessionId}:${npc}` → 下次俾第幾個任務

    constructor(
        private players: MapSchema<Player>,
        private enemies: MapSchema<Enemy>,
        private send: (p: Player, type: string, msg: unknown) => void,
        private broadcast: (type: string, msg: unknown) => void,
        /** removed：背包第幾件俾任務攞走咗；hold：街上個人要企定等（true）／可以繼續行（false）；pause：企定一陣 */
        private hooks: { removed?: (p: Player, index: number) => void; hold?: (npcId: string, on: boolean) => void; pause?: (npcId: string, ms: number) => void } = {},
    ) {}

    // ==================== NPC ====================

    spawnNpcs(): void {
        for (const n of ALL_QUEST_NPCS) this.placeNpc(n);
        console.log(`✅ [原裝任務] ${ALL_QUEST_NPCS.length} 個任務 NPC、${this.quests.size} 個任務`);
    }

    private placeNpc(n: QuestNpcDef): void {
        const s = QUEST_SPOTS[n.spot];
        if (!s) { console.warn(`[原裝任務] NPC ${n.key} 個位 ${n.spot} 唔存在`); return; }
        const w = streetToWorld(s.u, s.v);
        const e = new Enemy();
        e.id = NPC_PREFIX + n.key;
        e.x = w.x; e.z = w.z;
        e.name = fillNames(n.name);
        e.type = "npc";
        e.npcType = "quest";
        e.state = "idle";
        e.hp = 9999; e.maxHp = 9999; e.attack = 0;
        this.enemies.set(e.id, e);
    }

    /** fight.asNpc：NPC 變咗敵人，暫時收埋 */
    private hideNpc(run: Run, key: string): void {
        if (run.hidden) return;
        run.hidden = key;
        const c = (this.hiddenCount.get(key) ?? 0) + 1;
        this.hiddenCount.set(key, c);
        if (c === 1) this.enemies.delete(NPC_PREFIX + key);
    }

    private unhideNpc(run: Run): void {
        const key = run.hidden;
        if (!key) return;
        run.hidden = "";
        const c = (this.hiddenCount.get(key) ?? 1) - 1;
        this.hiddenCount.set(key, Math.max(0, c));
        const n = this.npcs.get(key);
        if (c <= 0 && n) this.placeNpc(n);
    }

    isQuestNpc(id: string): boolean { return id.startsWith(NPC_PREFIX) || id.startsWith(MESSENGER_ID_PREFIX); }
    isQuest(id: string): boolean { return this.quests.has(id); }
    has(p: Player): boolean { return this.runs.has(p.sessionId); }
    inDialog(p: Player): boolean { const r = this.runs.get(p.sessionId); return !!r && r.phase === "dialog"; }
    inChoice(p: Player): boolean { const r = this.runs.get(p.sessionId); return !!r && r.phase === "choice"; }

    private done(p: Player): Set<string> {
        return new Set((p.origQuestsDone || "").split(",").filter(Boolean));
    }

    /** 呢個玩家撳呢個 NPC 可以接嘅所有任務；冇就回傳原因（淨係等級、錢唔夠先講） */
    private availableAll(p: Player, giver: string): { quests: OriginalQuestDef[]; reason: string } {
        const done = this.done(p);
        let reason = "";
        const out: OriginalQuestDef[] = [];
        for (const q of this.quests.values()) {
            if (q.giver !== giver || done.has(q.id)) continue;
            const r = q.req;
            if (r.role && r.role !== (p.role || "citizen")) continue;
            if (r.notRole && r.notRole === (p.role || "citizen")) continue;
            if (r.notDone?.some((d) => done.has(d))) continue;
            if (r.item && !this.count(p, r.item)) continue;
            if (r.society && p.society !== nameOf(r.society)) continue;
            if (r.rank !== undefined && p.rank !== r.rank) continue;
            if (r.done && !r.done.every((d) => done.has(d))) continue;
            if (r.minLevel && p.level < r.minLevel) { reason = `有嘢想搵你做，不過你要 Lv${r.minLevel} 先得`; continue; }
            if (r.minMoney && p.money < r.minMoney) { reason = `有嘢想搵你做，不過你身上要有 $${r.minMoney}`; continue; }
            out.push(q);
        }
        return { quests: out, reason };
    }

    /** 可以接嘅第一個任務（接任務時核對用） */
    private available(p: Player, giver: string): { quest: OriginalQuestDef | null; reason: string } {
        const { quests, reason } = this.availableAll(p, giver);
        return { quest: quests[0] ?? null, reason };
    }

    /** 撳任務 NPC；回傳 true = 呢度處理咗 */
    interact(p: Player, npcId: string): boolean {
        if (!this.isQuestNpc(npcId)) return false;
        if (p.hp <= 0) return true;
        if (npcId.startsWith(MESSENGER_ID_PREFIX)) { this.interactMessenger(p, npcId); return true; }
        const key = npcId.slice(NPC_PREFIX.length);
        const npc = this.npcs.get(key);
        if (!npc) return true;
        const run = this.runs.get(p.sessionId);
        if (run) {
            const st = this.step(run);
            if (run.phase === "talk" && st?.do === "talk" && this.npcRef(run, st.npc)?.id === npcId) {
                if (this.ready(p, st)) this.startDialog(p, run, st.lines, "advance");
                else this.say(p, npc, st.missing ?? `仲未齊：${this.needText(p, st)}`);
                return true;
            }
            if (run.phase === "dialog" || run.phase === "choice") { this.resend(p, run); return true; }
        }
        if (!run) {
            // 有幾個任務就每撳一次輪住俾一個（拒絕咗再撳就見到下一個）
            const { quests, reason } = this.availableAll(p, key);
            if (quests.length) {
                const k = `${p.sessionId}:${key}`;
                const i = (this.offerIdx.get(k) ?? 0) % quests.length;
                this.offerIdx.set(k, i + 1);
                const quest = quests[i];
                const more = quests.length > 1 ? `（仲有 ${quests.length - 1} 個任務，拒絕咗再撳佢就見到）` : "";
                this.send(p, "bpQuestAvailable", { blueprintId: quest.id, questName: fillNames(quest.name) + more });
                return true;
            }
            if (reason) { this.say(p, npc, reason); return true; }
        }
        const idle = npc.idle?.length ? npc.idle[Math.floor(Math.random() * npc.idle.length)] : "……";
        this.say(p, npc, idle);
        return true;
    }

    /** 撳街上「有口信」嘅人：做緊佢件事就繼續，冇任務就問你肯唔肯傳話 */
    private interactMessenger(p: Player, npcId: string): void {
        const run = this.runs.get(p.sessionId);
        if (run) {
            const st = this.step(run);
            if (run.phase === "talk" && st?.do === "talk" && this.npcRef(run, st.npc)?.id === npcId) this.startDialog(p, run, st.lines, "advance");
            else if (run.phase === "dialog" || run.phase === "choice") this.resend(p, run);
            else this.send(p, "notification", "你手頭上仲有任務，做完先再幫人傳話啦");
            return;
        }
        this.msgFrom.set(p.sessionId, npcId);
        this.hooks.pause?.(npcId, 20_000);
        this.send(p, "bpQuestAvailable", { blueprintId: MESSENGER_QUEST_ID, questName: fillNames(this.quests.get(MESSENGER_QUEST_ID)!.name) });
    }

    /** 揀個離得遠啲嘅人做傳話對象 */
    private pickReceiver(p: Player): string {
        const far = CIVIL_QUEST_NPCS.filter((n) => {
            const w = this.spotWorld(n.spot);
            return !!w && Math.hypot(w.x - p.x, w.z - p.z) > 60;
        });
        const list = far.length ? far : CIVIL_QUEST_NPCS;
        return list[Math.floor(Math.random() * list.length)].key;
    }

    /** 步驟入面嘅 NPC：固定 NPC key，或者 "$from"／"$to" */
    private npcRef(run: Run, ref: string): NpcRef | null {
        if (ref === "$from") {
            const e = this.enemies.get(run.vars.from);
            return e ? { id: e.id, name: e.name.replace(/（.*）$/, ""), x: e.x, z: e.z, where: "" } : null;
        }
        const n = this.npcs.get(ref === "$to" ? run.vars.to : ref);
        const s = n && QUEST_SPOTS[n.spot];
        if (!n || !s) return null;
        const w = streetToWorld(s.u, s.v);
        return { id: NPC_PREFIX + n.key, name: fillNames(n.name), x: w.x, z: w.z, where: s.name };
    }

    /** 任務文字：換 {to}、{where}、{msg} 同名 */
    private text(run: Run, t: string): string {
        if (t.includes("{to}") || t.includes("{where}") || t.includes("{msg}")) {
            const to = this.npcRef(run, "$to");
            t = t.split("{to}").join(to?.name ?? "").split("{where}").join(to?.where ?? "").split("{msg}").join(run.vars.msg);
        }
        return fillNames(t);
    }

    // ==================== 要帶嘅嘢 ====================

    private count(p: Player, itemId: string): number {
        let n = 0;
        p.inventory.forEach((it) => { if (it?.baseId === itemId) n++; });
        return n;
    }

    private ready(p: Player, st: TalkStep): boolean {
        return p.money >= (st.money ?? 0) && (st.need ?? []).every(([id, n]) => this.count(p, id) >= n);
    }

    /** 「花 ✓、鑽石介指 0/1、現金 $300/$5,000」；太多件就淨係講齊咗幾多 */
    private needText(p: Player, st: TalkStep): string {
        const need = (st.need ?? []).map(([id, n]) => ({ name: originalItem(id)?.name ?? id, have: Math.min(n, this.count(p, id)), n }));
        const parts = need.length > 4
            ? [`${need.filter((x) => x.have >= x.n).length}/${need.length} 件`]
            : need.map((x) => (x.have >= x.n ? `${x.name} ✓` : `${x.name} ${x.have}/${x.n}`));
        if (st.money) parts.push(p.money >= st.money ? `現金 ${money(st.money)} ✓` : `現金 ${money(p.money)}/${money(st.money)}`);
        return parts.join("、");
    }

    /** 攞走背包入面嘅物品；回傳攞走咗幾多件 */
    private removeItems(p: Player, itemId: string, n: number): number {
        let left = n;
        for (let i = p.inventory.length - 1; i >= 0 && left > 0; i--) {
            if (p.inventory.at(i)?.baseId !== itemId) continue;
            p.inventory.deleteAt(i);
            this.hooks.removed?.(p, i);
            left--;
        }
        return n - left;
    }

    /** 交出 need／money */
    private handOver(p: Player, st: TalkStep): void {
        if (st.keep) return;
        const gone: string[] = [];
        for (const [id, n] of st.need ?? []) {
            this.removeItems(p, id, n);
            gone.push(`${originalItem(id)?.name ?? id}${n > 1 ? ` ×${n}` : ""}`);
        }
        if (st.money) { p.money -= st.money; gone.push(money(st.money)); }
        if (gone.length) this.send(p, "notification", gone.length > 4 ? `交出 ${gone.length} 件物品` : `交出 ${gone.join("、")}`);
    }

    private say(p: Player, npc: QuestNpcDef, text: string): void {
        this.send(p, "notification", `${fillNames(npc.name)}：${fillNames(text)}`);
    }

    // ==================== 接任務、放棄 ====================

    accept(p: Player, qid: string): void {
        const q = this.quests.get(qid);
        if (!q) return;
        if (this.runs.has(p.sessionId)) { this.send(p, "notification", "你已經有一個原裝任務做緊，做完或者放棄先"); return; }
        if (p.hp <= 0 || p.inPrison) return;
        const run = this.newRun(qid, 0);
        if (qid === MESSENGER_QUEST_ID) {
            run.vars = {
                from: this.msgFrom.get(p.sessionId) ?? "", to: this.pickReceiver(p),
                msg: MESSENGER_TEXTS[Math.floor(Math.random() * MESSENGER_TEXTS.length)],
            };
            const f = this.npcRef(run, "$from");
            if (!f || Math.hypot(p.x - f.x, p.z - f.z) > 15) { this.send(p, "notification", "佢行開咗，行近啲先傳得話"); return; }
            this.hooks.hold?.(run.vars.from, true);
        } else {
            const giver = this.npcs.get(q.giver);
            const w = giver ? this.spotWorld(giver.spot) : null;
            if (!w || Math.hypot(p.x - w.x, p.z - w.z) > 15) { this.send(p, "notification", "行近啲先接得任務"); return; }
            if (!this.availableAll(p, q.giver).quests.some((x) => x.id === qid)) { this.send(p, "notification", "你而家接唔到呢個任務"); return; }
        }
        this.runs.set(p.sessionId, run);
        this.send(p, "notification", `接受任務：${fillNames(q.name)}`);
        this.save(p, run);
        this.exec(p, run);
    }

    abandon(p: Player): boolean {
        const run = this.runs.get(p.sessionId);
        if (!run) return false;
        this.drop(p.sessionId, run);
        p.origQuestJson = "";
        this.send(p, "notification", `已放棄任務：${fillNames(this.quests.get(run.qid)?.name ?? "")}`);
        this.send(p, "bpQuestAbandoned", {});
        return true;
    }

    /** 收工：清走敵人、放返街上個人繼續行 */
    private drop(sessionId: string, run: Run): void {
        this.clearFoes(run);
        if (run.vars.from) this.hooks.hold?.(run.vars.from, false);
        this.runs.delete(sessionId);
    }

    private newRun(qid: string, pc: number): Run {
        return {
            qid, pc, phase: "talk", lines: [], li: 0, then: "advance", jumpTo: "", foes: [], queue: [], killed: 0, total: 0, waitUntil: 0, hidden: "",
            vars: { from: "", to: "", msg: "" }, needKey: "",
            rew: { exp: 0, money: 0, items: [] },
        };
    }

    // ==================== 行步驟 ====================

    private step(run: Run): QuestStep | undefined {
        return this.quests.get(run.qid)?.steps[run.pc];
    }

    private labelIndex(run: Run, name: string): number {
        const steps = this.quests.get(run.qid)!.steps;
        return steps.findIndex((s) => s.do === "label" && s.name === name);
    }

    private spotWorld(spot: string): { x: number; z: number } | null {
        const s = QUEST_SPOTS[spot];
        return s ? streetToWorld(s.u, s.v) : null;
    }

    private near(p: Player, spot: string, range: number): boolean {
        const w = this.spotWorld(spot);
        return !!w && Math.hypot(p.x - w.x, p.z - w.z) <= range;
    }

    private exec(p: Player, run: Run): void {
        const q = this.quests.get(run.qid)!;
        for (let guard = 0; guard < 200; guard++) {
            const st = q.steps[run.pc];
            if (!st) { this.complete(p, run); return; }
            switch (st.do) {
                case "talk": {
                    const npc = this.npcRef(run, st.npc);
                    if (npc && Math.hypot(p.x - npc.x, p.z - npc.z) <= QR.TALK_RANGE && this.ready(p, st)) { this.startDialog(p, run, st.lines, "advance"); return; }
                    this.waitTalk(p, run, st);
                    return;
                }
                case "say":
                    this.startDialog(p, run, st.lines, "advance");
                    return;
                case "choose":
                    run.phase = "choice";
                    this.save(p, run);
                    this.sendChoices(p, run);
                    return;
                case "fight":
                    if (run.total === 0) {
                        run.queue = [];
                        for (const f of st.foes) {
                            const lv = Math.max(1, f.level ?? p.level + (f.plus ?? 0));
                            for (let i = 0; i < (f.count ?? 1); i++) run.queue.push({ name: fillNames(f.name), level: lv });
                        }
                        run.total = run.queue.length;
                        run.killed = 0;
                    }
                    if (this.near(p, st.at, QR.FOE_SPAWN_RANGE)) {
                        if (st.before?.length && run.killed === 0 && run.foes.length === 0) this.startDialog(p, run, st.before, "spawn");
                        else this.spawnFoes(p, run);
                        return;
                    }
                    run.phase = "fightWait";
                    this.tracker(p, run, "location", st.hint, 1);
                    this.save(p, run);
                    return;
                case "goto":
                    if (this.near(p, st.at, QR.ARRIVE_RANGE)) {
                        if (st.lines?.length) { this.startDialog(p, run, st.lines, "advance"); return; }
                        run.pc++;
                        continue;
                    }
                    run.phase = "goto";
                    this.tracker(p, run, "location", st.hint, 1);
                    this.save(p, run);
                    return;
                case "wait":
                    // QUEST_WAIT_MS：測試用，將所有等候縮短
                    if (!run.waitUntil) run.waitUntil = Date.now() + (Number(process.env.QUEST_WAIT_MS) || st.minutes * 60_000);
                    run.phase = "wait";
                    this.tracker(p, run, "location", st.hint, 1);
                    this.save(p, run);
                    return;
                case "give": {
                    const n = st.n ?? 1;
                    let name = st.item;
                    for (let i = 0; i < n; i++) {
                        const it = makeOriginalItemById(st.item);
                        if (it) { p.inventory.push(it); name = it.name; }
                    }
                    this.send(p, "notification", st.text ? fillNames(st.text) : `得到 ${name}${n > 1 ? ` ×${n}` : ""}`);
                    run.pc++;
                    continue;
                }
                case "take": {
                    this.removeItems(p, st.item, st.n ?? 1);
                    if (st.text) this.send(p, "notification", fillNames(st.text));
                    run.pc++;
                    continue;
                }
                case "pay":
                    if (p.money >= st.money) {
                        p.money -= st.money;
                        this.send(p, "notification", `付咗 $${st.money}`);
                        run.pc++;
                        continue;
                    }
                    // 唔夠錢：有 failGoto 就跳過去（例如叫玩家攞夠錢再嚟），冇就任務失敗
                    if (st.failLines?.length) {
                        this.startDialog(p, run, st.failLines, st.failGoto ? "jump" : "fail", st.failGoto);
                        return;
                    }
                    if (st.failGoto) { run.pc = this.labelIndex(run, st.failGoto); continue; }
                    this.fail(p, run, `要 $${st.money}，你得 $${p.money}`);
                    return;
                case "reward":
                    this.applyReward(p, run, st);
                    run.pc++;
                    continue;
                case "join": {
                    const name = nameOf(st.society);
                    p.role = "triad";
                    p.rank = 0;
                    p.society = name;
                    this.send(p, "notification", `你加入咗${name}，由會員做起！`);
                    this.broadcast("chat", { sessionId: "SYSTEM", text: `${p.name} 加入咗${name}` });
                    run.pc++;
                    continue;
                }
                case "promote":
                    if (p.role === "triad" && p.rank < st.rank) {
                        p.rank = st.rank;
                        const t = TRIAD_RANKS[st.rank]?.name ?? String(st.rank);
                        this.send(p, "notification", `升職做${t}！`);
                        this.broadcast("chat", { sessionId: "SYSTEM", text: `${p.name} 升咗做${p.society}${t}` });
                    }
                    run.pc++;
                    continue;
                case "random":
                    run.pc = this.labelIndex(run, st.to[Math.floor(Math.random() * st.to.length)]);
                    continue;
                case "hurt":
                    this.broadcast("combatText", { targetId: p.sessionId, text: `-${st.hp}` });
                    if (p.hp > st.hp) { p.hp -= st.hp; run.pc++; continue; }
                    // 頂唔順：當場死（重生由 GameRoom 處理），返去搵返嗰個人再嚟過
                    p.hp = 0;
                    this.send(p, "notification", "你頂唔順，暈咗喺地……補夠血再嚟過啦");
                    run.pc = this.labelIndex(run, st.failGoto);
                    while (this.step(run)?.do === "label") run.pc++;
                    { const next = this.step(run); if (next?.do === "talk") this.waitTalk(p, run, next); }
                    this.send(p, "bpQuestDeadEnd", {});
                    return;
                case "mark": {
                    const done = this.done(p);
                    done.add(st.id);
                    p.origQuestsDone = [...done].join(",");
                    run.pc++;
                    continue;
                }
                case "label":
                    run.pc++;
                    continue;
                case "jump":
                    run.pc = this.labelIndex(run, st.to);
                    continue;
                case "end":
                    if (st.fail) this.fail(p, run, st.text ? fillNames(st.text) : "任務失敗");
                    else this.complete(p, run);
                    return;
            }
        }
        console.error(`[原裝任務] ${run.qid} 第 ${run.pc} 步循環太多`);
    }

    private applyReward(p: Player, run: Run, st: Extract<QuestStep, { do: "reward" }>): void {
        if (st.money) { p.money += st.money; run.rew.money += st.money; }
        if (st.moral) p.moral = Math.max(-9999, Math.min(9999, p.moral + st.moral));
        if (st.exp) {
            run.rew.exp += st.exp;
            const lv = gainExp(p, st.exp);
            if (lv !== null) this.broadcast("chat", { sessionId: "SYSTEM", text: `🎉 ${p.name} 升到 Lv${lv}！` });
        }
        for (const [id, n] of st.items ?? []) {
            let name = id;
            for (let i = 0; i < n; i++) {
                const it = makeOriginalItemById(id);
                if (it) { p.inventory.push(it); name = it.name; }
            }
            run.rew.items.push({ itemId: id, itemName: name, quantity: n });
        }
    }

    private complete(p: Player, run: Run): void {
        const q = this.quests.get(run.qid)!;
        this.drop(p.sessionId, run);
        const done = this.done(p);
        if (!q.repeatable) done.add(run.qid);
        p.origQuestsDone = [...done].join(",");
        p.origQuestJson = "";
        const name = fillNames(q.name);
        this.send(p, "bpQuestComplete", { questName: name, rewardXp: run.rew.exp, rewardMoney: run.rew.money, rewardItems: run.rew.items });
        this.send(p, "notification", `任務完成：${name}`);
    }

    private fail(p: Player, run: Run, text: string): void {
        this.drop(p.sessionId, run);
        p.origQuestJson = "";
        this.send(p, "bpQuestDeadEnd", {});
        this.send(p, "bpQuestAbandoned", {});
        this.send(p, "notification", text);
    }

    // ==================== 對白、選擇 ====================

    private speakerName(p: Player, run: Run, who: string): string {
        if (who === "玩家") return p.name;
        if (!who) return "";
        if (who.startsWith("$")) return this.npcRef(run, who)?.name ?? "";
        const npc = this.npcs.get(who);
        return fillNames(npc ? npc.name : who);
    }

    private startDialog(p: Player, run: Run, lines: QuestLine[], then: Then, jumpTo = ""): void {
        run.phase = "dialog";
        run.lines = lines;
        run.li = 0;
        run.then = then;
        run.jumpTo = jumpTo;
        this.save(p, run);
        this.sendLine(p, run);
    }

    private sendLine(p: Player, run: Run): void {
        const [who, text] = run.lines[run.li];
        this.send(p, "bpQuestDialogue", { npcName: this.speakerName(p, run, who), speaker: who, text: this.text(run, text).split("{player}").join(p.name) });
    }

    private sendChoices(p: Player, run: Run): void {
        const st = this.step(run);
        if (st?.do !== "choose") return;
        this.send(p, "bpQuestChoices", {
            npcName: st.speaker ? this.speakerName(p, run, st.speaker) : "",
            speaker: st.speaker ? "x" : "",
            options: st.options.map((o) => ({ text: fillNames(o.text) })),
        });
    }

    private resend(p: Player, run: Run): void {
        if (run.phase === "dialog") this.sendLine(p, run);
        else if (run.phase === "choice") this.sendChoices(p, run);
    }

    /** 對白撳「繼續」 */
    next(p: Player): void {
        const run = this.runs.get(p.sessionId);
        if (!run || run.phase !== "dialog") return;
        run.li++;
        if (run.li < run.lines.length) { this.sendLine(p, run); return; }
        const then = run.then;
        if (then === "spawn") { this.spawnFoes(p, run); return; }
        if (then === "jump") { run.pc = this.labelIndex(run, run.jumpTo); this.exec(p, run); return; }
        if (then === "fail") { this.fail(p, run, "任務失敗，可以再接過"); return; }
        const st = this.step(run);
        if (st?.do === "talk") {
            if (!this.ready(p, st)) { this.waitTalk(p, run, st); return; } // 講講下唔見咗件嘢
            this.handOver(p, st);
        }
        // 打完之後嘅對白講完 → 下一步
        run.pc++;
        run.total = 0; run.killed = 0;
        this.exec(p, run);
    }

    choose(p: Player, idx: number): void {
        const run = this.runs.get(p.sessionId);
        if (!run || run.phase !== "choice") return;
        const st = this.step(run);
        if (st?.do !== "choose") return;
        const o = st.options[Math.floor(Number(idx))];
        if (!o) return;
        if (o.lines?.length) {
            if (o.goto) this.startDialog(p, run, o.lines, "jump", o.goto);
            else this.startDialog(p, run, o.lines, "advance");
            return;
        }
        if (o.goto) run.pc = this.labelIndex(run, o.goto);
        else run.pc++;
        this.exec(p, run);
    }

    // ==================== 追蹤 HUD ====================

    private tracker(p: Player, run: Run, type: string, hint: string, required: number): void {
        const q = this.quests.get(run.qid)!;
        const st = this.step(run);
        // 目的地：client 畫箭嘴同地上記號
        let at: { x?: number; z?: number; entityId?: string; until?: number } = {};
        if (st?.do === "talk") {
            const n = this.npcRef(run, st.npc);
            if (n) at = { x: n.x, z: n.z, entityId: st.npc === "$from" ? n.id : undefined };
        } else if (st?.do === "fight" || st?.do === "goto") {
            const w = this.spotWorld(st.at);
            if (w) at = { x: w.x, z: w.z };
        } else if (st?.do === "wait") at = { until: run.waitUntil };
        this.send(p, "bpQuestTaskStart", {
            blueprintId: run.qid, questName: fillNames(q.name), taskType: type, targetId: "", description: this.text(run, hint), required, ...at,
        });
    }

    /** 等玩家去搵 NPC（要帶嘢就列埋帶齊未） */
    private waitTalk(p: Player, run: Run, st: TalkStep): void {
        run.phase = "talk";
        run.total = 0; run.killed = 0;
        const npc = this.npcRef(run, st.npc);
        run.needKey = this.needText(p, st);
        const hint = st.hint ?? `去搵${npc?.name ?? ""}（${npc?.where ?? ""}）`;
        this.tracker(p, run, "interact", run.needKey ? `${hint}｜${run.needKey}` : hint, 1);
        this.save(p, run);
    }

    // ==================== 打鬥 ====================

    private spawnFoes(p: Player, run: Run): void {
        const st = this.step(run);
        if (st?.do !== "fight") return;
        const npcW = st.asNpc ? this.spotWorld(this.npcs.get(st.asNpc)?.spot ?? "") : null;
        const w = npcW ?? this.spotWorld(st.at)!;
        run.phase = "fight";
        if (st.asNpc) this.hideNpc(run, st.asNpc);
        while (run.foes.length < QR.FOES_AT_ONCE && run.queue.length) {
            const f = run.queue.shift()!;
            const e = new Enemy();
            e.id = `${FOE_PREFIX}${p.sessionId}_${(this.foeSeq++).toString(36)}`;
            const a = Math.random() * Math.PI * 2;
            const r0 = npcW && run.foes.length === 0 ? 0 : 3;
            e.x = w.x + Math.cos(a) * r0; e.z = w.z + Math.sin(a) * r0;
            e.name = `${f.name} Lv${f.level}`;
            e.level = f.level;
            e.maxHp = maxHpForLevel(f.level);
            e.hp = e.maxHp;
            e.type = "enemy";
            e.npcType = "gangs";
            e.attack = 0;
            e.territoryId = "quest"; // EnemyManager 唔郁佢（AI 喺呢度）
            this.enemies.set(e.id, e);
            run.foes.push(e.id);
        }
        this.tracker(p, run, "kill", st.hint, run.total);
        this.send(p, "bpQuestTaskProgress", { current: run.killed, required: run.total });
        this.save(p, run);
    }

    /** 收返喺場嘅敵人，未打低嘅放返入隊（下次再出） */
    private recallFoes(run: Run): void {
        for (const id of run.foes) {
            const e = this.enemies.get(id);
            if (e && e.hp > 0) run.queue.unshift({ name: e.name.replace(/ Lv\d+$/, ""), level: e.level });
        }
        this.clearFoes(run);
    }

    private clearFoes(run: Run): void {
        this.unhideNpc(run);
        for (const id of run.foes) {
            this.enemies.delete(id);
            this.players.forEach((x) => { if (x.inCombatWithEnemy === id) x.inCombatWithEnemy = ""; });
        }
        run.foes = [];
    }

    // ==================== 每 tick ====================

    update(): void {
        const now = Date.now();
        for (const [sid, run] of this.runs) {
            const p = this.players.get(sid);
            if (!p) continue;
            const st = this.step(run);
            if (!st) continue;
            if (run.phase === "goto" && st.do === "goto" && this.near(p, st.at, QR.ARRIVE_RANGE)) { this.exec(p, run); continue; }
            if (run.phase === "fightWait" && st.do === "fight" && p.hp > 0 && this.near(p, st.at, QR.FOE_SPAWN_RANGE)) { this.exec(p, run); continue; }
            if (run.phase === "talk" && st.do === "talk") {
                const npc = this.npcRef(run, st.npc);
                // 行到 NPC 身邊自動講（唔使撳；要帶嘢就帶齊先）
                if (npc && p.hp > 0 && !p.inPrison && Math.hypot(p.x - npc.x, p.z - npc.z) <= 3 && this.ready(p, st)) { this.startDialog(p, run, st.lines, "advance"); continue; }
                // 攞多咗／少咗嘢 → 更新追蹤
                if ((st.need || st.money) && this.needText(p, st) !== run.needKey) this.waitTalk(p, run, st);
            }
            if (run.phase === "wait" && now >= run.waitUntil) { run.waitUntil = 0; run.pc++; this.exec(p, run); continue; }
            if (run.phase === "fight" && st.do === "fight") this.updateFight(p, run, st.at, now);
        }
    }

    private updateFight(p: Player, run: Run, at: string, now: number): void {
        // 打低咗嘅
        const alive = run.foes.filter((id) => { const e = this.enemies.get(id); return e && e.hp > 0; });
        const died = run.foes.length - alive.length;
        if (died > 0) {
            run.foes.filter((id) => !alive.includes(id)).forEach((id) => this.enemies.delete(id));
            run.foes = alive;
            run.killed += died;
            this.send(p, "bpQuestTaskProgress", { current: run.killed, required: run.total });
            if (run.killed >= run.total) {
                this.unhideNpc(run);
                const st = this.step(run);
                const after = st?.do === "fight" ? st.after : undefined;
                if (after?.length) { this.startDialog(p, run, after, "advance"); return; }
                run.pc++;
                run.total = 0; run.killed = 0;
                this.exec(p, run);
                return;
            }
            if (run.queue.length) this.spawnFoes(p, run);
        }
        // 死咗、入咗冊、行開太遠 → 收返敵人，再嚟過
        if (p.hp <= 0 || p.inPrison || !this.near(p, at, QR.FOE_LEASH)) {
            this.recallFoes(run);
            run.phase = "fightWait";
            const st = this.step(run);
            if (st?.do === "fight") this.tracker(p, run, "location", `${st.hint}（再嚟過，已經打低 ${run.killed}/${run.total}）`, 1);
            return;
        }
        // 敵人 AI：追住任務主人打
        for (const id of run.foes) {
            const e = this.enemies.get(id);
            if (!e) continue;
            const d = Math.hypot(p.x - e.x, p.z - e.z);
            if (d > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                e.x += ((p.x - e.x) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.z += ((p.z - e.z) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.state = "chase";
            } else if (p.hp > 0 && now - (this.lastHit.get(id) || 0) >= TERRITORY_RULES.GUARD_ATTACK_INTERVAL_MS) {
                this.lastHit.set(id, now);
                e.state = "attack";
                const res = enemyHitsPlayer(e, p);
                p.hp = Math.max(0, p.hp - res.damage);
                this.broadcast("combatText", { targetId: p.sessionId, text: combatText(res), from: e.id });
            }
        }
    }

    // ==================== 存檔、上落線 ====================

    private save(p: Player, run: Run): void {
        p.origQuestJson = JSON.stringify({ qid: run.qid, pc: run.pc, killed: run.killed, total: run.total, waitUntil: run.waitUntil, ...(run.vars.from ? { vars: run.vars } : {}) });
    }

    /** 上線：由 Player 欄位恢復做緊嘅任務（由嗰一步重新開始） */
    onJoin(p: Player): void {
        if (!p.origQuestJson) return;
        try {
            const s = JSON.parse(p.origQuestJson);
            const q = this.quests.get(s.qid);
            if (!q || !q.steps[s.pc]) { p.origQuestJson = ""; return; }
            const run = this.newRun(s.qid, s.pc);
            run.waitUntil = s.waitUntil || 0;
            if (s.vars) { run.vars = { from: String(s.vars.from), to: String(s.vars.to), msg: String(s.vars.msg) }; this.hooks.hold?.(run.vars.from, true); }
            const st = q.steps[s.pc];
            if (st.do === "fight" && s.total > 0) {
                // 打咗一半：未打低嘅再排隊
                const lvl = (f: { level?: number; plus?: number }) => Math.max(1, f.level ?? p.level + (f.plus ?? 0));
                const all: { name: string; level: number }[] = [];
                for (const f of st.foes) for (let i = 0; i < (f.count ?? 1); i++) all.push({ name: fillNames(f.name), level: lvl(f) });
                run.total = all.length;
                run.killed = Math.min(s.killed || 0, all.length);
                run.queue = all.slice(run.killed);
            }
            // 對白、選擇講到一半：由頭講過嗰步
            if (st.do === "choose" || st.do === "say") run.phase = "talk";
            this.runs.set(p.sessionId, run);
            setTimeout(() => { if (this.runs.get(p.sessionId) === run) this.exec(p, run); }, 1500);
        } catch {
            p.origQuestJson = "";
        }
    }

    /** 測試工具：而家要去邊、搵邊個、打邊個 */
    debugWhere(p: Player): unknown {
        const run = this.runs.get(p.sessionId);
        if (!run) return null;
        const st = this.step(run);
        const npc = st?.do === "talk" ? this.npcRef(run, st.npc) : null;
        const npcId = npc?.id ?? "";
        const w = npc ?? (st?.do === "fight" || st?.do === "goto" ? this.spotWorld(st.at) : null);
        const need = st?.do === "talk" ? { need: st.need, money: st.money } : {};
        return { ...need, waitUntil: run.waitUntil, qid: run.qid, pc: run.pc, phase: run.phase, step: st?.do ?? "", npcId, x: w?.x ?? 0, z: w?.z ?? 0, foes: run.foes, killed: run.killed, total: run.total };
    }

    onLeave(sessionId: string): void {
        for (const k of [...this.offerIdx.keys()]) if (k.startsWith(sessionId + ":")) this.offerIdx.delete(k);
        this.msgFrom.delete(sessionId);
        const run = this.runs.get(sessionId);
        if (!run) return;
        this.recallFoes(run);
        this.drop(sessionId, run);
    }
}
