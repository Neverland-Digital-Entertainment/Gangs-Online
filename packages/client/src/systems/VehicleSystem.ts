/**
 * 原裝汽車、公共交通嘅畫面同操作（位置、車速由伺服器計；呢度淨係畫）
 *
 * - 揸車：撳條馬路就揸過去，撳住唔放就一路跟住隻手指／滑鼠；F 上落車
 * - 揸緊、坐緊車嘅人：收起角色，換做架車；泊低嘅車睇 state.cars
 * - 搭巴士、的士：架車埋站、上客、開走，黑畫面之後喺目的地落車；地鐵直接黑畫面
 */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import { CAR_RULES, FACILITIES, parseCarSpec, ParsedCarSpec, drivePath, nearestRoad, streetToWorld, worldToStreet, LOOK_PARTS } from "@gangs-online/shared";
import { CarBuilder } from "../entities/carModel";
import { PlayerManager } from "../entities/PlayerManager";
import { SunShadowSystem } from "./SunShadowSystem";

const LAG = 110;            // 畫面落後幾多毫秒，先可以喺兩個位置之間行得順
const WALK = 9;             // 行路每秒幾多米（同伺服器一樣）
const BTN = `background:#FFD700;color:#000;border:none;border-radius:6px;padding:8px 14px;cursor:pointer;font-size:14px;font-weight:bold;`;

interface View { root: BABYLON.Mesh; spec: string; buf: { t: number; x: number; z: number; h: number }[]; speed: number; pos: BABYLON.Vector3; at: number; fresh: boolean }
interface Ride { kind: string; root: BABYLON.Mesh | null; path: BABYLON.Vector3[]; stop: number; t0: number; ms: number; sid: string; leaving: boolean }

export class VehicleSystem {
    private views = new Map<string, View>();
    private parked = new Map<string, { root: BABYLON.Mesh; spec: string }>();
    private rides: Ride[] = [];
    readonly builder: CarBuilder;
    private bar: HTMLDivElement;
    private fade: HTMLDivElement;
    private barKey = "";
    private holding = false;
    private lastOrder = 0;
    private zoom = 1;

    constructor(private room: Room, private scene: BABYLON.Scene, private players: PlayerManager, private shadow: SunShadowSystem | null) {
        this.builder = new CarBuilder(scene);
        this.bar = document.createElement("div");
        this.bar.style.cssText = `display:none;position:fixed;bottom:176px;left:50%;transform:translateX(-50%);align-items:center;gap:10px;white-space:nowrap;
            background:rgba(10,10,15,.88);border:1px solid #FFD700;border-radius:10px;padding:8px 12px;color:#eee;z-index:911;font-family:"Microsoft JhengHei",sans-serif;font-size:14px;`;
        this.bar.addEventListener("pointerdown", (e) => {
            const a = (e.target as HTMLElement).closest<HTMLElement>("[data-car]")?.dataset.car;
            if (a) { e.preventDefault(); this.room.send(a); }
        });
        this.fade = document.createElement("div");
        this.fade.style.cssText = `position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .45s;z-index:905;display:flex;align-items:center;justify-content:center;
            color:#ddd;font-family:"Microsoft JhengHei",sans-serif;font-size:20px;letter-spacing:2px;`;
        document.body.append(this.bar, this.fade);
        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.key.toLowerCase() !== "f") return;
            this.room.send(this.me()?.driving || this.me()?.riding ? "carExit" : "carEnter");
        });
        window.addEventListener("pointerup", () => { this.holding = false; });
        window.addEventListener("pointercancel", () => { this.holding = false; });
        room.onMessage("ride", (m: any) => this.startRide(m));
    }

    private me(): any { return (this.room.state as any).players?.get(this.room.sessionId); }
    private now(): number { return performance.now(); }

    /** 自己喺車入面（唔可以行路、打交、用設施） */
    get inCar(): boolean { const p = this.me(); return !!(p?.driving || p?.riding); }

    /** 撳地圖；喺車入面就由呢度處理，回傳 true */
    pointerDown(): boolean {
        const p = this.me();
        if (!p?.driving) return !!p?.riding;
        this.holding = true;
        this.lastOrder = 0;
        this.order();
        return true;
    }

    private order(): void {
        const now = this.now();
        if (now - this.lastOrder < 260) return;
        this.lastOrder = now;
        // 同地面平面相交：撳中大廈都當撳佢後面嗰條街
        const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, BABYLON.Matrix.Identity(), this.scene.activeCamera);
        if (Math.abs(ray.direction.y) < 1e-4) return;
        const k = (0.1 - ray.origin.y) / ray.direction.y;
        this.room.send("drive", { x: ray.origin.x + ray.direction.x * k, z: ray.origin.z + ray.direction.z * k });
    }

    /** 鏡頭望住邊：揸車望前少少，搭車望住架車 */
    focus(fallback: BABYLON.Vector3): BABYLON.Vector3 {
        const p = this.me();
        const v = this.views.get(p?.driving ? this.room.sessionId : p?.riding);
        if (v) return v.pos.add(new BABYLON.Vector3(Math.sin(v.root.rotation.y), 0, Math.cos(v.root.rotation.y)).scale(Math.min(9, v.speed * 0.28)));
        const r = this.rides.find((x) => x.sid === this.room.sessionId && !x.leaving && x.root);
        return r?.root && p?.riding ? r.root.position : fallback;
    }

    /** 揸車要睇遠啲：畫面拉闊幾多倍（慢慢變） */
    cameraZoom(): number {
        const want = this.me()?.driving || this.views.has(this.me()?.riding) ? 1.4 : 1;
        this.zoom += (want - this.zoom) * 0.06;
        if (Math.abs(want - this.zoom) < 0.004) this.zoom = want;
        return this.zoom;
    }

    private spawn(spec: ParsedCarSpec, rider: boolean): BABYLON.Mesh {
        const root = this.builder.build(spec, rider);
        this.shadow?.addCharacter(root);
        return root;
    }

    /** 每幀 */
    update(): void {
        const state = this.room.state as any, now = this.now();
        if (this.holding && this.me()?.driving) this.order();

        state.players?.forEach((p: any, sid: string) => {
            const e = this.players.getEntity(sid);
            if (!e) return;
            const v = this.views.get(sid);
            if (p.driving) this.drawDriver(sid, p, v, now);
            else if (v) { v.root.dispose(); this.views.delete(sid); }
        });
        for (const [sid, v] of this.views) if (!state.players?.get(sid)) { v.root.dispose(); this.views.delete(sid); }

        // 收起／擺返角色
        const here = !!this.me()?.inPrison;
        state.players?.forEach((p: any, sid: string) => {
            const e = this.players.getEntity(sid);
            if (!e) return;
            const v = this.views.get(p.driving ? sid : p.riding);
            const ride = this.rides.find((r) => r.sid === sid && !r.leaving);
            const hide = !!p.driving || !!v || (!!p.riding && (!ride?.root || now - ride.t0 > ride.stop + 350));
            if (hide) {
                if (v) { e.mesh.position.x = v.pos.x; e.mesh.position.z = v.pos.z; e.mesh.computeWorldMatrix(true); } // 收起咗嘅角色唔會自己更新，名牌會留低
                if (!this.players.isHeld(sid)) { this.players.hold(sid, true); e.mesh.setEnabled(false); if (p.riding && e.ui) e.ui.container.isVisible = false; }
            } else if (this.players.isHeld(sid)) {
                this.players.hold(sid, false);
                e.mesh.setEnabled(!!p.inPrison === here);
                if (e.ui) e.ui.container.isVisible = !!p.inPrison === here;
            }
        });

        this.drawParked(state);
        this.drawRides(now);
        this.drawBar(state);
    }

    private drawDriver(sid: string, p: any, v: View | undefined, now: number): void {
        // 車速、加速力變咗唔使換模型，淨係睇款式同顏色
        const looks = p.driving.split("|").slice(0, 3).join("|");
        if (!v || v.spec !== looks) {
            const spec = parseCarSpec(p.driving);
            if (!spec) return;
            const old = v?.root;
            v = { root: this.spawn(spec, true), spec: looks, buf: [], speed: 0, pos: new BABYLON.Vector3(p.x, 0, p.z), at: now, fresh: true };
            old?.dispose();
            this.views.set(sid, v);
        }
        const b = v.buf, last = b[b.length - 1];
        if (!last || last.x !== p.x || last.z !== p.z || last.h !== p.heading) {
            // 停過之後先郁：補一點喺而家，唔好由好耐之前嗰點慢慢拉過嚟
            if (last && now - last.t > 200) b.push({ ...last, t: now - 50 });
            b.push({ t: now, x: p.x, z: p.z, h: p.heading });
            if (b.length > 12) b.shift();
        }
        const t = now - LAG;
        while (b.length > 2 && b[1].t <= t) b.shift();
        const a = b[0], c = b[1] ?? a, k = c.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (c.t - a.t))) : 1;
        const x = a.x + (c.x - a.x) * k, z = a.z + (c.z - a.z) * k;
        const moving = c.t > a.t && t < c.t + 120 ? (Math.hypot(c.x - a.x, c.z - a.z) / (c.t - a.t)) * 1000 : 0;
        v.speed += (moving - v.speed) * 0.2;
        const dh = Math.atan2(Math.sin(c.h - a.h), Math.cos(c.h - a.h));
        const want = a.h + dh * k, cur = v.root.rotation.y;
        const turn = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
        // 掉頭都要轉得順：每秒最多轉 5 弧度
        const max = Math.min(0.1, (now - v.at) / 1000) * 5;
        v.at = now;
        v.root.rotation.y = v.fresh ? want : cur + Math.max(-max, Math.min(max, turn * 0.35));
        v.fresh = false;
        const y = this.players.getGroundHeight(x, z);
        v.pos.set(x, v.pos.y + (y - v.pos.y) * 0.3, z);
        v.root.position.copyFrom(v.pos);
        if (parseCarSpec(p.driving)?.model.bike) v.root.rotation.z = Math.max(-0.45, Math.min(0.45, -turn * 1.6)) * Math.min(1, v.speed / 10); // 轉彎側身
    }

    private drawParked(state: any): void {
        state.cars?.forEach((c: any, id: string) => {
            const looks = c.spec.split("|").slice(0, 3).join("|"), old = this.parked.get(id);
            if (old && old.spec === looks) { old.root.position.x = c.x; old.root.position.z = c.z; old.root.rotation.y = c.heading; return; }
            old?.root.dispose();
            const spec = parseCarSpec(c.spec);
            if (!spec) return;
            const root = this.spawn(spec, false);
            root.position.set(c.x, this.players.getGroundHeight(c.x, c.z), c.z);
            root.rotation.y = c.heading;
            this.parked.set(id, { root, spec: looks });
        });
        for (const [id, c] of this.parked) if (!state.cars?.get(id)) { c.root.dispose(); this.parked.delete(id); }
    }

    // ==================== 公共交通 ====================

    private startRide(m: { sessionId: string; kind: string; from: { x: number; z: number }; to: { x: number; z: number }; ms: number }): void {
        const mine = m.sessionId === this.room.sessionId;
        const a = worldToStreet(m.from.x, m.from.z), b = worldToStreet(m.to.x, m.to.z);
        if (m.kind !== "mtr") {
            this.drive(m, a, b, false);
            // 目的地：架車落咗客之後開走
            window.setTimeout(() => this.drive(m, b, a, true), m.ms);
        } else this.rides.push({ kind: "mtr", root: null, path: [], stop: 0, t0: this.now(), ms: m.ms, sid: m.sessionId, leaving: false });
        if (!mine) return;
        this.fade.textContent = m.kind === "mtr" ? "列車開出，請小心車門…" : "";
        window.setTimeout(() => { this.fade.style.opacity = "1"; }, m.kind === "mtr" ? 150 : m.ms - 550);
        window.setTimeout(() => { this.fade.style.opacity = "0"; }, m.ms + 250);
    }

    private drive(m: { sessionId: string; kind: string; ms: number }, a: { u: number; v: number }, b: { u: number; v: number }, leaving: boolean): void {
        const s = nearestRoad(a.u, a.v, 40), e = nearestRoad(b.u, b.v, 40);
        const path = s && e && drivePath([s.u, s.v], [e.u, e.v]);
        if (!path || path.length < 2) return;
        const pts = path.map(([u, v]) => { const w = streetToWorld(u, v); return new BABYLON.Vector3(w.x, 0, w.z); });
        const y = this.players.getGroundHeight(pts[0].x, pts[0].z);
        pts.forEach((p) => { p.y = y; });
        // 埋站嗰段：由後面直直地駛過嚟
        const back = pts[0].subtract(pts[Math.min(3, pts.length - 1)]).normalize();
        const root = m.kind === "bus" ? this.builder.bus() : this.builder.car(parseCarSpec(`sedan|3|${"0".repeat(LOOK_PARTS.length)}|3|1`)!, true);
        this.shadow?.addCharacter(root);
        root.position.copyFrom(pts[0]);
        root.rotation.y = Math.atan2(-back.x, -back.z);
        this.rides.push({ kind: m.kind, root, path: [pts[0].add(back.scale(16)), ...pts], stop: leaving ? 0 : 800, t0: this.now(), ms: leaving ? 1800 : m.ms, sid: m.sessionId, leaving });
    }

    private drawRides(now: number): void {
        this.rides = this.rides.filter((r) => {
            const t = now - r.t0;
            if (t > r.ms) { r.root?.dispose(); return false; }
            if (!r.root) return true;
            // 埋站 16 米（減速）→ 停 0.5 秒 → 加速開走
            let d: number;
            if (t < r.stop) d = 16 * (1 - (1 - t / r.stop) ** 2);
            else { const g = Math.max(0, t - r.stop - (r.leaving ? 150 : 500)) / 1000; d = 16 + 7 * g * g; }
            let i = 1;
            while (i < r.path.length - 1 && d > BABYLON.Vector3.Distance(r.path[i - 1], r.path[i])) { d -= BABYLON.Vector3.Distance(r.path[i - 1], r.path[i]); i++; }
            const a = r.path[i - 1], b = r.path[i], seg = BABYLON.Vector3.Distance(a, b) || 1;
            BABYLON.Vector3.LerpToRef(a, b, Math.min(1, d / seg), r.root.position);
            const h = Math.atan2(b.x - a.x, b.z - a.z), cur = r.root.rotation.y;
            r.root.rotation.y = cur + Math.atan2(Math.sin(h - cur), Math.cos(h - cur)) * 0.25;
            return true;
        });
    }

    // ==================== 揸車資訊列 ====================

    private drawBar(state: any): void {
        const p = this.me();
        if (!p) return;
        let html = "";
        const btn = (msg: string, text: string, dark = false) => `<button data-car="${msg}" style="${BTN}${dark ? "background:#333;color:#FFD700;" : ""}">${text}</button>`;
        const mine = this.views.get(this.room.sessionId);
        if (p.driving && mine) {
            const spec = parseCarSpec(p.driving)!;
            const at = worldToStreet(p.x, p.z);
            const park = FACILITIES.some((f) => f.kind === "carpark" && Math.hypot(f.u - at.u, f.v - at.v) <= 14);
            const kmh = Math.round((mine.speed / WALK / CAR_RULES.BASE_MULT) * CAR_RULES.BASE_KMH / 5) * 5;
            html = `<span>${spec.model.name}</span><b style="color:#FFD700;min-width:78px;text-align:right;font-size:18px;">${kmh} <span style="font-size:12px;">km/h</span></b>${park ? btn("carStore", "泊車") : ""}${btn("carExit", "落車 F", park)}`;
        } else if (p.riding) {
            const driver = state.players.get(p.riding);
            if (driver) html = `<span>坐緊 ${this.text(driver.name)} 架車</span>${btn("carExit", "落車 F")}`;
        } else {
            const c = state.cars?.get(this.room.sessionId);
            const near = (x: number, z: number) => Math.hypot(x - p.x, z - p.z) <= CAR_RULES.ENTER_RANGE;
            if (c && near(c.x, c.z)) html = `<span>你架 ${parseCarSpec(c.spec)?.model.name ?? "車"}</span>${btn("carEnter", "上車 F")}`;
            else if (p.partyId) state.players.forEach((q: any, sid: string) => {
                if (!html && sid !== this.room.sessionId && q.driving && q.partyId === p.partyId && near(q.x, q.z)) html = `<span>${this.text(q.name)} 架車</span>${btn("carEnter", "上車 F")}`;
            });
        }
        if (html === this.barKey) return;
        this.barKey = html;
        this.bar.innerHTML = html;
        this.bar.style.display = html ? "flex" : "none";
    }
    private text(s: unknown): string { const d = document.createElement("span"); d.textContent = String(s ?? ""); return d.innerHTML; }
}
