/**
 * 原裝公共交通（伺服器端；規則見 shared/original/transport.ts）
 * 地鐵、巴士：喺站搭去另一個站；的士：喺的士站搭去邊都得。警察免費。
 */
import { Player } from "../rooms/schema/GameState";
import {
    FACILITIES, FacilityDef, TRANSPORT_RULES as R, TransportKind, mtrFare, taxiQuote, streetToWorld,
} from "@gangs-online/shared";
import { nearFacility } from "./OriginalEconomy";

export class TransportSystem {
    constructor(private d: {
        players: { get(sid: string): Player | undefined };
        broadcast: (type: string, msg: unknown) => void;
        delay: (fn: () => void, ms: number) => void;
    }) {}

    ride(p: Player, input: any): string {
        const kind = input?.kind as TransportKind;
        if (kind !== "mtr" && kind !== "bus" && kind !== "taxi") return "";
        const from = nearFacility(p, kind);
        if (!from) return kind === "taxi" ? "要去的士站先截到車" : `要去${kind === "mtr" ? "地鐵站" : "巴士站"}先搭到`;
        if (p.inCombatWith || p.inCombatWithEnemy) return "打緊交，搭唔到車";
        let fare: number | null = null, u = 0, v = 0, name = "";
        if (kind === "taxi") {
            const f = FACILITIES.find((x) => x.id === input?.to);
            const q = taxiQuote(from, f ?? { u: Number(input?.u), v: Number(input?.v) });
            if (!q) return "司機：嗰度去唔到喎";
            // 去設施就喺門口落車
            fare = q.fare; u = f?.u ?? q.u; v = f?.v ?? q.v; name = f?.name ?? "目的地";
        } else {
            const to = FACILITIES.find((x): x is FacilityDef => x.kind === kind && x.id !== from.id && (kind === "mtr" ? x.station === input?.to : x.id === input?.to));
            if (!to) return "嗰個站未開放";
            fare = kind === "mtr" ? mtrFare(from.station!, to.station!) : R.LOCAL_BUS_FARE;
            u = to.u; v = to.v; name = to.name;
        }
        if (fare === null) return "去唔到嗰度";
        if (p.role === "police" && R.POLICE_FREE) fare = 0;
        if (p.money < fare) return `車費 $${fare}，你得 $${p.money}`;
        p.money -= fare;
        p.running = false;
        p.riding = kind;
        const a = { x: p.x, z: p.z }, b = streetToWorld(u, v);
        this.d.broadcast("ride", { sessionId: p.sessionId, kind, from: a, to: b, ms: R.RIDE_MS });
        this.d.delay(() => {
            const q = this.d.players.get(p.sessionId);
            if (!q || q.riding !== kind) return;
            q.riding = "";
            if (q.hp <= 0 || q.inPrison) return;
            q.x = b.x; q.z = b.z;
            this.d.broadcast("teleport", { sessionId: q.sessionId, x: b.x, z: b.z });
        }, R.RIDE_MS);
        return `${fare ? `車費 $${fare}` : "警察免費"}，去${name}`;
    }
}
