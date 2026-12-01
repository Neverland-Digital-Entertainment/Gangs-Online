/**
 * 原裝禁區（伺服器端）
 *
 * 每 PERIOD_MS（原裝：每個鐘）喺候選地點抽 ACTIVE_COUNT 個做禁區，每個禁區有警察企位把守；
 * 唔係警察嘅玩家行入禁區，GRACE_MS 內唔離開就被捕坐監。
 * 環境變數 DANGER_ZONE_PERIOD_MS 可以縮短週期（測試用）。
 */
import { Client } from "colyseus";
import { GameState, DangerZone, Enemy, Player } from "../rooms/schema/GameState";
import { DANGER_ZONE_RULES, DANGER_ZONE_CANDIDATES, streetToWorld, maxHpForLevel } from "@gangs-online/shared";
import { PrisonSystem } from "./PrisonSystem";

export class DangerZoneSystem {
    private nextRotate = 0;
    private entered = new Map<string, number>();
    private readonly period = Number(process.env.DANGER_ZONE_PERIOD_MS) || DANGER_ZONE_RULES.PERIOD_MS;

    constructor(
        private state: GameState,
        private prison: PrisonSystem,
        private clients: () => Client[],
        private broadcastChat: (text: string) => void,
    ) {
        for (const def of DANGER_ZONE_CANDIDATES) {
            const z = new DangerZone();
            const w = streetToWorld(def.u, def.v);
            z.id = def.id; z.name = def.name; z.x = w.x; z.z = w.z; z.radius = def.radius;
            this.state.dangerZones.set(z.id, z);
        }
    }

    /** 每秒行一次 */
    tick(now: number): void {
        if (now >= this.nextRotate) this.rotate(now);
        this.state.players.forEach((p, sid) => this.checkPlayer(p, sid, now));
    }

    private rotate(now: number): void {
        // 收返上一輪嘅把守警察
        this.state.enemies.forEach((e, id) => { if (id.startsWith("npc_police_zone_")) this.state.enemies.delete(id); });
        const ids = [...this.state.dangerZones.keys()].sort(() => Math.random() - 0.5);
        const chosen = new Set(ids.slice(0, DANGER_ZONE_RULES.ACTIVE_COUNT));
        this.nextRotate = now + this.period;
        const names: string[] = [];
        this.state.dangerZones.forEach((z, id) => {
            z.active = chosen.has(id);
            z.until = z.active ? this.nextRotate : 0;
            if (!z.active) return;
            names.push(z.name);
            for (let i = 0; i < DANGER_ZONE_RULES.GUARDS_PER_ZONE; i++) this.spawnGuard(z, i);
        });
        this.entered.clear();
        this.broadcastChat(`🚧 警方公佈：而家嘅禁區係 ${names.join("、")}，有警察把守，入去會被捕`);
        console.log(`🚧 [DangerZone] 禁區：${names.join("、")}（${Math.round(this.period / 60000)} 分鐘）`);
    }

    private spawnGuard(z: DangerZone, i: number): void {
        const g = new Enemy();
        g.id = `npc_police_zone_${z.id}_${i}`;
        const a = (i / DANGER_ZONE_RULES.GUARDS_PER_ZONE) * Math.PI * 2;
        g.x = z.x + Math.cos(a) * 3;
        g.z = z.z + Math.sin(a) * 3;
        g.name = "警察";
        g.type = "npc";
        g.npcType = "police";
        g.state = "idle";
        g.level = DANGER_ZONE_RULES.GUARD_LEVEL;
        g.maxHp = maxHpForLevel(g.level);
        g.hp = g.maxHp;
        this.state.enemies.set(g.id, g);
    }

    private zoneAt(p: Player): DangerZone | null {
        let hit: DangerZone | null = null;
        this.state.dangerZones.forEach((z) => {
            if (z.active && Math.hypot(p.x - z.x, p.z - z.z) <= z.radius) hit = z;
        });
        return hit;
    }

    private checkPlayer(p: Player, sid: string, now: number): void {
        const z = p.hp > 0 && !p.inPrison && p.role !== "police" ? this.zoneAt(p) : null;
        if (!z) {
            this.entered.delete(sid);
            return;
        }
        const client = this.clients().find((c) => c.sessionId === sid);
        const since = this.entered.get(sid);
        if (since === undefined) {
            this.entered.set(sid, now);
            client?.send("notification", `⚠️ 你行入咗禁區「${z.name}」！${DANGER_ZONE_RULES.GRACE_MS / 1000} 秒內唔離開會被警察拘捕`);
            return;
        }
        if (now - since >= DANGER_ZONE_RULES.GRACE_MS) {
            this.entered.delete(sid);
            this.prison.sendToPrison(p);
            client?.send("notification", `🚔 你喺禁區「${z.name}」被警察拘捕！`);
            console.log(`🚔 [DangerZone] ${p.name} 喺 ${z.name} 被捕`);
        }
    }
}
