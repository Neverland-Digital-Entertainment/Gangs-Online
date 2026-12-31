/**
 * 原裝街頭 NPC：32 市民 + 32 古惑仔（規則見 shared/original/ambient.ts）
 *
 * - 開服沿行人路線擺位，之後喺條線上面行來行去、停一陣再行
 * - 有玩家同佢打緊（inCombatWithEnemy）就企定；古惑仔還手由 GameRoom 自動戰鬥迴圈負責
 * - 另外有幾個「有口信」嘅人：一樣周圍行，搵人幫佢傳話（原裝「通風報訊」，見 OriginalQuests）；有人幫緊佢就企定等。
 *   佢哋唔行入警方禁區（包括未開嘅候選點），費事玩家跟住去搵佢就俾人拉
 * - 被打死（GameRoom 會移除）→ RESPAWN_MS 之後喺隨機路線重生（同一個 id）
 * - 古惑仔 territoryId = "ambient"：EnemyManager 唔郁佢
 */
import { MapSchema } from "@colyseus/schema";
import { Player, Enemy } from "../rooms/schema/GameState";
import {
    MESSENGER_ID_PREFIX, DANGER_ZONE_CANDIDATES, AMBIENT_RULES as AR, AMBIENT_LANES, CITIZEN_NAMES, TRIAD_NAMES, ambientLevel, maxHpForLevel, streetToWorld,
} from "@gangs-online/shared";

interface Walker {
    id: string;
    kind: "citizen" | "triad" | "messenger";
    lane: number;
    pos: number;        // 沿線位置（第幾點，可以有小數）
    dir: 1 | -1;
    pauseUntil: number;
    respawnAt: number;  // 0 = 喺場
}

export class AmbientNpcSystem {
    private walkers: Walker[] = [];
    private last = Date.now();
    private holds = new Map<string, number>(); // 幾多個玩家幫緊佢傳話（> 0 就企定）

    constructor(private enemies: MapSchema<Enemy>, private players: MapSchema<Player>) {}

    spawnAll(): void {
        if (!AMBIENT_LANES.length) return;
        for (let i = 0; i < AR.CITIZENS; i++) this.add("citizen", `npc_citizen_amb_${i}`);
        for (let i = 0; i < AR.TRIADS; i++) this.add("triad", `mob_thug_amb_${i}`);
        for (let i = 0; i < AR.MESSENGERS; i++) this.add("messenger", `${MESSENGER_ID_PREFIX}${i}`);
        console.log(`✅ [街頭 NPC] ${AR.CITIZENS} 市民、${AR.TRIADS} 古惑仔、${AR.MESSENGERS} 個有口信嘅人（${AMBIENT_LANES.length} 條行人路線）`);
    }

    private add(kind: Walker["kind"], id: string): void {
        const w: Walker = { id, kind, lane: 0, pos: 0, dir: 1, pauseUntil: 0, respawnAt: 0 };
        this.walkers.push(w);
        this.place(w);
    }

    /** 喺禁區（連埋少少邊位）入面？ */
    private nearDangerZone(p: { x: number; z: number }): boolean {
        return DANGER_ZONE_CANDIDATES.some((z) => {
            const c = streetToWorld(z.u, z.v);
            return Math.hypot(c.x - p.x, c.z - p.z) < z.radius + 5;
        });
    }

    /** 喺隨機路線隨機位置出現（路線長啲嘅機會大啲） */
    private place(w: Walker): void {
        const total = AMBIENT_LANES.reduce((s, l) => s + l.length, 0);
        for (let i = 0; i < 40; i++) {
            let r = Math.random() * total;
            let lane = 0;
            while (lane < AMBIENT_LANES.length - 1 && r >= AMBIENT_LANES[lane].length) { r -= AMBIENT_LANES[lane].length; lane++; }
            w.lane = lane;
            w.pos = Math.min(r, AMBIENT_LANES[lane].length - 1);
            if (w.kind !== "messenger" || !this.nearDangerZone(this.at(w))) break;
        }
        w.dir = Math.random() < 0.5 ? 1 : -1;
        w.pauseUntil = Date.now() + Math.random() * AR.PAUSE_MS[1];
        w.respawnAt = 0;

        const e = new Enemy();
        e.id = w.id;
        const p = this.at(w);
        e.x = p.x; e.z = p.z;
        e.state = "idle";
        if (w.kind === "messenger") {
            e.name = `${CITIZEN_NAMES[Math.floor(Math.random() * CITIZEN_NAMES.length)]}（有口信）`;
            e.type = "npc";
            e.npcType = "quest"; // 任務 NPC：打唔到
            e.hp = e.maxHp = 9999; e.attack = 0;
            this.enemies.set(e.id, e);
            return;
        }
        if (w.kind === "citizen") {
            e.name = CITIZEN_NAMES[Math.floor(Math.random() * CITIZEN_NAMES.length)];
            e.type = "npc";
            e.npcType = "citizen";
            e.level = ambientLevel(AR.CITIZEN_LEVEL, Math.random());
            e.attack = 0;
        } else {
            e.level = ambientLevel(AR.TRIAD_LEVEL, Math.random());
            e.name = `${TRIAD_NAMES[Math.floor(Math.random() * TRIAD_NAMES.length)]} Lv${e.level}`;
            e.type = "enemy";
            e.npcType = "gangs";
            e.attack = 0;
            e.territoryId = "ambient"; // EnemyManager 唔郁佢（行路喺呢度）
        }
        e.maxHp = maxHpForLevel(e.level);
        e.hp = e.maxHp;
        this.enemies.set(e.id, e);
    }

    private at(w: Walker): { x: number; z: number } {
        const lane = AMBIENT_LANES[w.lane];
        const i = Math.max(0, Math.min(lane.length - 1, Math.floor(w.pos)));
        const j = Math.min(lane.length - 1, i + 1);
        const f = w.pos - i;
        const u = lane[i][0] + (lane[j][0] - lane[i][0]) * f;
        const v = lane[i][1] + (lane[j][1] - lane[i][1]) * f;
        return streetToWorld(u, v);
    }

    /** 每 tick：行路、重生 */
    update(): void {
        const now = Date.now();
        const dt = Math.min(0.5, (now - this.last) / 1000);
        this.last = now;
        let fighting: Set<string> | null = null;
        for (const w of this.walkers) {
            const e = this.enemies.get(w.id);
            if (!e || e.hp <= 0) {
                if (!w.respawnAt) w.respawnAt = now + (Number(process.env.AMBIENT_RESPAWN_MS) || AR.RESPAWN_MS); // 測試可以縮短
                else if (now >= w.respawnAt) { if (e) this.enemies.delete(w.id); this.place(w); }
                continue;
            }
            if (!fighting) {
                fighting = new Set();
                this.players.forEach((p) => { if (p.inCombatWithEnemy) fighting!.add(p.inCombatWithEnemy); });
            }
            if (fighting.has(w.id)) { e.state = w.kind === "triad" ? "attack" : "idle"; w.pauseUntil = now + 3000; continue; }
            // 打完交離開咗路線（追過遠程武器嘅玩家）：行返去先，唔好彈返條線
            const back = this.at(w);
            const off = Math.hypot(back.x - e.x, back.z - e.z);
            if (off > 0.5) {
                const step = Math.min(off, AR.WALK_SPEED * 2 * dt);
                e.x += ((back.x - e.x) / off) * step;
                e.z += ((back.z - e.z) / off) * step;
                e.state = "chase";
                continue;
            }
            if (now < w.pauseUntil || this.holds.get(w.id)) { if (e.state !== "idle") e.state = "idle"; continue; }
            const lane = AMBIENT_LANES[w.lane];
            const from = w.pos;
            w.pos += w.dir * (AR.WALK_SPEED * dt) / 4; // 每點相隔 4 米
            if (w.kind === "messenger" && this.nearDangerZone(this.at(w))) {
                // 前面係禁區：掉頭
                w.pos = from;
                w.dir = w.dir === 1 ? -1 : 1;
                w.pauseUntil = now + AR.PAUSE_MS[0];
            } else if (w.pos <= 0 || w.pos >= lane.length - 1) {
                w.pos = Math.max(0, Math.min(lane.length - 1, w.pos));
                w.dir = w.dir === 1 ? -1 : 1;
                w.pauseUntil = now + AR.PAUSE_MS[0] + Math.random() * (AR.PAUSE_MS[1] - AR.PAUSE_MS[0]);
            } else if (Math.random() < dt * 0.05) {
                w.pauseUntil = now + AR.PAUSE_MS[0] + Math.random() * (AR.PAUSE_MS[1] - AR.PAUSE_MS[0]);
            }
            const p = this.at(w);
            e.x = p.x; e.z = p.z;
            e.state = "chase"; // client：chase = 行緊（播跑步動畫）
        }
    }

    /** 有人幫佢傳話 → 企定等（可以同時幾個人） */
    hold(id: string, on: boolean): void {
        this.holds.set(id, Math.max(0, (this.holds.get(id) ?? 0) + (on ? 1 : -1)));
    }

    /** 有人撳佢問緊嘢 → 企定一陣，等玩家諗下接唔接 */
    pause(id: string, ms: number): void {
        const w = this.walkers.find((x) => x.id === id);
        if (w) w.pauseUntil = Math.max(w.pauseUntil, Date.now() + ms);
    }

    /** 測試用：而家喺場幾多個 */
    counts(): { citizens: number; triads: number } {
        let citizens = 0, triads = 0;
        for (const w of this.walkers) {
            const e = this.enemies.get(w.id);
            if (!e || e.hp <= 0) continue;
            if (w.kind === "citizen") citizens++; else if (w.kind === "triad") triads++;
        }
        return { citizens, triads };
    }
}
