/**
 * 原裝汽車（伺服器端；規則見 shared/original/cars.ts、roads.ts）
 *
 * - 汽車行買賣、車房改裝、停車場取車泊車；車跟玩家存檔
 * - 駕駛：client 淨係講想去邊，路線、車速由伺服器計，每個 tick 郁位置（client 改唔到車速、穿唔到牆）
 * - 隊友可以上車做乘客；落車之後架車泊喺路邊，車主離線就自動返停車場
 */
import { Player, ParkedCar } from "../rooms/schema/GameState";
import {
    CAR_RULES as R, CAR_COLORS, PAINT_PRICE, OwnedCar, carModel, carSpec, carStats, carSellPrice, partsFor, looksFor, tunePrice,
    FACILITIES, drivePath, nearestRoad, streetToWorld, worldToStreet,
} from "@gangs-online/shared";
import { nearFacility } from "./OriginalEconomy";

const WALK = 9;              // 行路每秒幾多米（client moveSpeed 0.15 × 60 格）
const SIDE_GRIP = 26;        // 轉彎最大橫向加速度（越大轉得越快）
const BRAKE = 24;

interface Drive {
    car: OwnedCar; top: number; accel: number;
    path: [number, number][]; limit: number[]; i: number;
    speed: number; x: number; z: number; u: number; v: number; lastOrder: number;
    leaving?: boolean;       // 撳咗落車，停定就落
}

export class VehiclesSystem {
    private drives = new Map<string, Drive>();
    private seq = 0;

    constructor(private d: {
        players: { get(sid: string): Player | undefined; forEach(cb: (p: Player, sid: string) => void): void };
        cars: { get(id: string): ParkedCar | undefined; set(id: string, c: ParkedCar): unknown; delete(id: string): unknown };
        send: (p: Player, type: string, msg: unknown) => void;
    }) {}

    private note(p: Player, text: string): void { this.d.send(p, "notification", text); }
    inCar(p: Player): boolean { return !!(p.driving || p.riding); }

    garage(p: Player): void {
        const out = this.drives.get(p.sessionId)?.car.uid ?? this.d.cars.get(p.sessionId)?.uid ?? "";
        this.d.send(p, "garage", { cars: p.garage, out });
    }

    // ==================== 汽車行、車房 ====================

    buy(p: Player, model: unknown, color: unknown): string {
        const m = carModel(model);
        if (!m) return "冇呢款車";
        if (!nearFacility(p, "cardealer")) return "要去汽車行先買得";
        if (p.garage.length >= R.MAX_CARS) return `最多擁有 ${R.MAX_CARS} 架車，賣返一架先`;
        if (p.money < m.price) return `${m.name} 要 $${m.price}，你得 $${p.money}`;
        p.money -= m.price;
        p.garage.push({ uid: `${Date.now().toString(36)}${++this.seq}`, model: m.id, color: CAR_COLORS[Number(color)] ? Number(color) : 0, tune: {}, look: {}, spent: m.price });
        console.log(`🚗 [Car] ${p.name} 買 ${m.name}（$${m.price}）`);
        this.garage(p);
        return `買咗 ${m.name}，去停車場就攞得車`;
    }

    sell(p: Player, uid: unknown): string {
        const c = p.garage.find((x) => x.uid === uid);
        if (!c) return "冇呢架車";
        if (!nearFacility(p, "cardealer")) return "要去汽車行先賣得";
        const got = carSellPrice(c);
        p.garage = p.garage.filter((x) => x !== c);
        if (this.d.cars.get(p.sessionId)?.uid === c.uid) this.d.cars.delete(p.sessionId);
        p.money += got;
        this.garage(p);
        return `賣咗 ${carModel(c.model)!.name}，收 $${got}`;
    }

    tune(p: Player, uid: unknown, part: unknown): string {
        const c = p.garage.find((x) => x.uid === uid);
        if (!c) return "冇呢架車";
        if (!nearFacility(p, "garage")) return "要去車房先改得車";
        const t = partsFor(carModel(c.model)!).find((x) => x.id === part);
        if (!t) return "呢架車改唔到呢樣";
        const lv = (c.tune[t.id] ?? 0) + 1; // 原裝：要逐級升
        if (lv > t.max) return `${t.name} 已經改到頂`;
        const err = this.pay(p, c, tunePrice(t, lv), `${t.name} Lv${lv}`);
        if (err) return err;
        c.tune[t.id] = lv;
        this.changed(p, c);
        return `${t.name} 升到 Lv${lv}，極速 ${Math.round(carStats(c).kmh)} km/h`;
    }

    look(p: Player, uid: unknown, part: unknown, option: unknown): string {
        const c = p.garage.find((x) => x.uid === uid);
        if (!c) return "冇呢架車";
        if (!nearFacility(p, "garage")) return "要去車房先改得車";
        if (part === "color") {
            const col = CAR_COLORS[Number(option)];
            if (!col || c.color === Number(option)) return "";
            const err = this.pay(p, c, PAINT_PRICE, `噴${col.name}色`);
            if (err) return err;
            c.color = Number(option);
            this.changed(p, c);
            return `噴咗${col.name}色`;
        }
        const l = looksFor(carModel(c.model)!).find((x) => x.id === part);
        const o = l?.options[Number(option)];
        if (!l || !o || (c.look[l.id] ?? 0) === Number(option)) return "";
        const err = this.pay(p, c, o.price, `${l.name}（${o.name}）`);
        if (err) return err;
        if (Number(option)) c.look[l.id] = Number(option); else delete c.look[l.id];
        this.changed(p, c);
        return `${l.name} 換咗${o.name}`;
    }

    private pay(p: Player, c: OwnedCar, price: number, what: string): string | null {
        if (p.money < price) return `${what} 要 $${price}，你得 $${p.money}`;
        p.money -= price;
        c.spent += price;
        return null;
    }

    private changed(p: Player, c: OwnedCar): void {
        const parked = this.d.cars.get(p.sessionId);
        if (parked?.uid === c.uid) parked.spec = carSpec(c);
        this.garage(p);
    }

    // ==================== 取車、泊車、上落車 ====================

    private canBoard(p: Player): string | null {
        if (this.inCar(p)) return "你已經喺車入面";
        if (p.inCombatWith || p.inCombatWithEnemy) return "打緊交，上唔到車";
        return null;
    }

    takeOut(p: Player, uid: unknown): string {
        const c = p.garage.find((x) => x.uid === uid);
        if (!c) return "冇呢架車";
        const lot = nearFacility(p, "carpark");
        if (!lot) return "要去停車場先攞到車";
        const err = this.canBoard(p);
        if (err) return err;
        const road = nearestRoad(lot.u, lot.v, R.PARK_SEARCH);
        if (!road) return "停車場出口塞咗";
        this.d.cars.delete(p.sessionId); // 另一架泊喺街嘅車由停車場收返
        const w = streetToWorld(road.u, road.v);
        this.start(p, c, w.x, w.z, p.heading);
        return `${carModel(c.model)!.name}：撳條馬路就會揸過去，F 落車`;
    }

    private start(p: Player, c: OwnedCar, x: number, z: number, heading: number): void {
        const s = carStats(c);
        const uv = worldToStreet(x, z);
        p.running = false;
        p.x = x; p.z = z; p.heading = heading;
        p.driving = carSpec(c);
        this.drives.set(p.sessionId, { car: c, top: s.mult * WALK, accel: (s.mult * WALK) / (R.ACCEL_MS / 1000 / s.accel), path: [], limit: [], i: 0, speed: 0, x, z, ...uv, lastOrder: 0 });
        this.garage(p);
    }

    /** 泊返入停車場（揸到停車場附近） */
    store(p: Player): string {
        const d = this.drives.get(p.sessionId);
        if (!d) return "";
        const near = FACILITIES.some((f) => f.kind === "carpark" && Math.hypot(f.u - d.u, f.v - d.v) <= 14);
        if (!near) return "要揸到停車場門口先泊到";
        this.end(p);
        this.garage(p);
        return "泊好車";
    }

    exit(p: Player): string {
        if (p.riding) {
            const driver = this.drives.get(p.riding);
            if (!driver) return ""; // 搭緊公共交通，到站先落得
            if (driver.speed > 3) return "架車行緊，停定先落車";
            this.standBeside(p, driver.x, driver.z, this.d.players.get(p.riding)!.heading);
            p.riding = "";
            return "落咗車";
        }
        const d = this.drives.get(p.sessionId);
        if (!d) return "";
        if (d.speed > 3) { this.halt(d); d.leaving = true; return ""; }
        const car = new ParkedCar();
        car.uid = d.car.uid; car.owner = p.sessionId; car.ownerName = p.name; car.spec = p.driving;
        car.x = d.x; car.z = d.z; car.heading = p.heading;
        this.end(p);
        this.d.cars.set(p.sessionId, car);
        this.garage(p);
        return "落咗車，架車泊咗喺路邊";
    }

    /** 上返自己泊低嘅車，或者上隊友架車 */
    enter(p: Player): string {
        const err = this.canBoard(p);
        if (err) return err;
        const mine = this.d.cars.get(p.sessionId);
        if (mine && Math.hypot(mine.x - p.x, mine.z - p.z) <= R.ENTER_RANGE) {
            const c = p.garage.find((x) => x.uid === mine.uid);
            const { x, z, heading } = mine;
            this.d.cars.delete(p.sessionId);
            if (!c) return "";
            this.start(p, c, x, z, heading);
            return "";
        }
        if (!p.partyId) return "附近冇你嘅車";
        for (const [sid, d] of this.drives) {
            const driver = this.d.players.get(sid);
            if (!driver || driver.partyId !== p.partyId || Math.hypot(d.x - p.x, d.z - p.z) > R.ENTER_RANGE) continue;
            if (d.speed > 3) return "架車行緊，等佢停定";
            let seats = carModel(d.car.model)!.seats - 1;
            this.d.players.forEach((q) => { if (q.riding === sid) seats--; });
            if (seats < 1) return "架車坐滿咗";
            p.running = false;
            p.riding = sid;
            p.x = d.x; p.z = d.z;
            this.note(driver, `${p.name} 上咗你架車`);
            return `上咗${driver.name}架車，F 落車`;
        }
        return "附近冇你或者隊友嘅車";
    }

    private standBeside(p: Player, x: number, z: number, heading: number): void {
        // 香港揸左邊：行人路喺車嘅左手邊
        p.x = x - Math.cos(heading) * 2.6;
        p.z = z + Math.sin(heading) * 2.6;
    }

    /** 收車：司機同乘客落車 */
    private end(p: Player, stay = false): void {
        const d = this.drives.get(p.sessionId);
        if (!d) return;
        this.drives.delete(p.sessionId);
        this.d.players.forEach((q) => {
            if (q.riding !== p.sessionId) return;
            q.riding = "";
            this.standBeside(q, d.x, d.z, p.heading);
        });
        if (!stay) this.standBeside(p, d.x, d.z, p.heading);
        p.driving = "";
    }

    // ==================== 駕駛 ====================

    private halt(d: Drive): void {
        // 沿住條路煞停
        const stop = (d.speed * d.speed) / (2 * BRAKE);
        let left = stop, i = d.i, u = d.u, v = d.v;
        while (i < d.path.length && left > 0) { left -= Math.hypot(d.path[i][0] - u, d.path[i][1] - v); [u, v] = d.path[i]; i++; }
        d.path = d.path.slice(0, Math.max(d.i, i));
        d.limit = this.limits(d.path, d);
    }

    /** 每點最高幾快：彎越急越慢，提早煞車，終點要停 */
    private limits(path: [number, number][], d: { top: number }): number[] {
        const n = path.length, lim = new Array<number>(n).fill(d.top);
        if (!n) return lim;
        lim[n - 1] = 0;
        for (let i = 1; i < n - 1; i++) {
            const a = Math.atan2(path[i][1] - path[i - 1][1], path[i][0] - path[i - 1][0]);
            const b = Math.atan2(path[i + 1][1] - path[i][1], path[i + 1][0] - path[i][0]);
            const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
            const seg = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
            if (turn > 0.01) lim[i] = Math.min(d.top, Math.max(5, Math.sqrt((SIDE_GRIP * seg) / turn)));
        }
        for (let i = n - 2; i >= 0; i--) {
            const seg = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
            lim[i] = Math.min(lim[i], Math.sqrt(lim[i + 1] ** 2 + 2 * BRAKE * seg));
        }
        return lim;
    }

    /** 司機撳咗地圖一點：沿馬路揸過去 */
    drive(p: Player, x: unknown, z: unknown): void {
        const d = this.drives.get(p.sessionId);
        const now = Date.now();
        if (!d || !Number.isFinite(x) || !Number.isFinite(z) || now - d.lastOrder < 120) return;
        d.lastOrder = now;
        const to = worldToStreet(Number(x), Number(z));
        if (!nearestRoad(to.u, to.v, 40)) { this.note(p, "嗰邊冇馬路"); return; }
        const path = drivePath([d.u, d.v], [to.u, to.v]);
        if (!path || path.length < 2) return;
        // 轉方向就慢返落嚟，掉頭等於停低
        const w0 = streetToWorld(path[0][0], path[0][1]), w1 = streetToWorld(path[1][0], path[1][1]);
        const dir = Math.atan2(w1.x - w0.x, w1.z - w0.z);
        d.speed *= Math.max(0, Math.cos(dir - p.heading));
        d.path = path; d.i = 1; d.leaving = false;
        d.limit = this.limits(path, d);
    }

    /** 每個 tick（50ms） */
    tick(ms: number): void {
        const dt = Math.min(0.2, ms / 1000);
        for (const [sid, d] of this.drives) {
            const p = this.d.players.get(sid);
            if (!p) { this.drives.delete(sid); continue; }
            // 死咗、入獄、俾其他系統傳送走：架車返停車場，人留喺嗰度
            if (p.hp <= 0 || p.inPrison || Math.hypot(p.x - d.x, p.z - d.z) > 1) { this.end(p, true); this.garage(p); continue; }
            if (d.i >= d.path.length) { d.speed = 0; if (d.leaving) this.note(p, this.exit(p)); continue; }
            const want = Math.max(3, d.limit[d.i] ?? 0);
            d.speed = d.speed < want ? Math.min(want, d.speed + d.accel * dt) : Math.max(want, d.speed - BRAKE * 1.5 * dt);
            let left = d.speed * dt;
            const u0 = d.u, v0 = d.v;
            while (left > 0 && d.i < d.path.length) {
                const [u, v] = d.path[d.i];
                const seg = Math.hypot(u - d.u, v - d.v);
                if (seg <= left) { left -= seg; d.u = u; d.v = v; d.i++; continue; }
                d.u += ((u - d.u) * left) / seg; d.v += ((v - d.v) * left) / seg;
                left = 0;
            }
            const w = streetToWorld(d.u, d.v), w0 = streetToWorld(u0, v0);
            if (Math.hypot(w.x - w0.x, w.z - w0.z) > 0.02) p.heading = Math.atan2(w.x - w0.x, w.z - w0.z);
            p.x = d.x = w.x; p.z = d.z = w.z;
        }
        this.d.players.forEach((q) => {
            const d = q.riding ? this.drives.get(q.riding) : undefined;
            if (!d) return;
            if (q.hp <= 0 || q.inPrison) { q.riding = ""; return; }
            q.x = d.x; q.z = d.z;
        });
    }

    onLeave(p: Player): void {
        this.end(p);
        this.d.cars.delete(p.sessionId);
        p.riding = "";
    }
}
