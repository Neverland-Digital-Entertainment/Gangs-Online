/** 原裝汽車行、車房、停車場面板（由 OriginalEconomyUI 開；規則見 shared/original/cars.ts） */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import {
    CAR_MODELS, CAR_COLORS, CAR_RULES, PAINT_PRICE, FacilityDef, OwnedCar, carModel, carSpec, carStats, carSellPrice, parseCarSpec, partsFor, looksFor, tunePrice,
} from "@gangs-online/shared";
import { CarBuilder } from "../entities/carModel";

const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:4px 10px;margin:2px;cursor:pointer;font-size:12px;`;
const BTN_DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:4px;padding:4px 10px;margin:2px;cursor:pointer;font-size:12px;`;
const $m = (n: number) => `$${n.toLocaleString("en-US")}`;

export class OriginalCarPanels {
    private cars: OwnedCar[] | null = null;
    private out = "";
    private color = 0;
    private pick = "";              // 車房：改緊邊架
    private tab: "tune" | "look" = "tune";
    private key = "";

    constructor(private room: Room, private builder: CarBuilder, private pos: () => BABYLON.Vector3 | null, private redraw: () => void) {
        room.onMessage("garage", (m: { cars: OwnedCar[]; out: string }) => { this.cars = m.cars; this.out = m.out; this.key = ""; this.redraw(); });
    }

    open(): void { this.key = ""; this.room.send("garage"); }

    /** 影相要少少時間，影好先放入去 */
    private pic(car: Pick<OwnedCar, "model" | "color" | "tune" | "look">, w: number): string {
        const spec = carSpec(car as OwnedCar), key = spec.split("|").slice(0, 3).join("|"), at = this.pos();
        if (at) void this.builder.thumb(key, parseCarSpec(spec)!, at).then((url) => {
            document.querySelectorAll<HTMLImageElement>(`img[data-car-pic="${key}"]`).forEach((i) => { if (!i.src) i.src = url; });
        });
        return `<img data-car-pic="${key}" alt="${carModel(car.model)!.name}" style="width:${w}px;height:${Math.round(w * 0.5625)}px;object-fit:cover;border-radius:6px;background:#20232b;flex:none;">`;
    }
    private stats(c: Pick<OwnedCar, "model" | "tune" | "look">): string {
        const s = carStats(c), m = carModel(c.model)!;
        return `${m.bike ? `${s.ps.toFixed(1)} kW・${m.cc} cc` : `${Math.round(s.ps)} 匹・${m.engine === "Turbo" ? "渦輪" : "自然吸氣"}`}・${Math.round(s.kg)} kg・${m.seats} 座<br>極速 <b style="color:#eee;">${Math.round(s.kmh)} km/h</b>（行路 ×${s.mult.toFixed(1)}）・加速力 ${s.accel.toFixed(2)}`;
    }

    render(panel: HTMLElement, f: FacilityDef, p: any, header: string, force: boolean): void {
        const key = [f.id, p.money, this.color, this.pick, this.tab, this.out, JSON.stringify(this.cars)].join("|");
        if (key === this.key && !force) return;
        this.key = key;
        const top = panel.scrollTop, cars = this.cars;
        const cash = `<div style="margin-bottom:6px;">現金 <b>${$m(p.money)}</b>　你有 ${cars?.length ?? "…"} / ${CAR_RULES.MAX_CARS} 架車</div>`;
        const row = (c: OwnedCar, btns: string) => `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid #333;">${this.pic(c, 112)}
            <div style="flex:1;font-size:11px;color:#aaa;"><b style="color:#eee;font-size:13px;">${carModel(c.model)!.name}</b>${c.uid === this.out ? ` <span style="color:#FFD700;">喺街度</span>` : ""}<br>${this.stats(c)}<div>${btns}</div></div></div>`;
        const swatches = (sel: number, act: string) => `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0;">${CAR_COLORS.map((c, i) =>
            `<button data-c="${act}:${i}" title="${c.name}" aria-label="${c.name}色" style="width:28px;height:28px;border-radius:50%;cursor:pointer;background:${c.hex};border:${i === sel ? "3px solid #FFD700" : "2px solid #666"};"></button>`).join("")}</div>`;
        let html = header + cash;
        if (!cars) html += "載入中…";
        else if (f.kind === "cardealer") {
            html += `<div>車身顏色：${CAR_COLORS[this.color].name}</div>${swatches(this.color, "color")}` + CAR_MODELS.map((m) => {
                const c = { model: m.id, color: this.color, tune: {}, look: {} };
                return `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid #333;">${this.pic(c, 128)}
                    <div style="flex:1;font-size:11px;color:#aaa;"><b style="color:#eee;font-size:13px;">${m.name}</b><br>${this.stats(c)}<div style="margin-top:3px;"><b style="font-size:13px;color:${m.price > p.money ? "#ff6666" : "#eee"};">${$m(m.price)}</b> <button data-c="buy:${m.id}" style="${BTN}">買</button></div></div></div>`;
            }).join("") + (cars.length ? `<div style="margin-top:10px;"><b style="color:#FFD700;">賣返俾車行</b> <span style="color:#888;font-size:11px;">車價同改裝費嘅一半</span></div>${cars.map((c) => row(c, `<button data-c="sell:${c.uid}" style="${BTN_DARK}">賣 ${$m(carSellPrice(c))}</button>`)).join("")}` : "");
        } else if (!cars.length) html += `<div style="color:#aaa;">你仲未有車，去上海街「汽車行」買</div>`;
        else if (f.kind === "carpark") {
            html += `<div style="color:#aaa;font-size:11px;">攞咗車：撳條馬路就揸過去，撳住唔放會一路跟住；揸返嚟停車場就泊得返</div>` + cars.map((c) => row(c, `<button data-c="take:${c.uid}" style="${BTN}">攞車</button>`)).join("");
        } else {
            const c = cars.find((x) => x.uid === this.pick) ?? cars[0], m = carModel(c.model)!;
            this.pick = c.uid;
            const looks = looksFor(m);
            html += (cars.length > 1 ? `<div>${cars.map((x) => `<button data-c="pick:${x.uid}" style="${x === c ? BTN : BTN_DARK}">${carModel(x.model)!.name}</button>`).join("")}</div>` : "") +
                `<div style="display:flex;gap:10px;align-items:center;margin:6px 0;">${this.pic(c, 176)}<div style="font-size:11px;color:#aaa;"><b style="color:#eee;font-size:14px;">${m.name}</b><br>${this.stats(c)}</div></div>
                <div><button data-c="tab:tune" style="${this.tab === "tune" ? BTN : BTN_DARK}">性能</button><button data-c="tab:look" style="${this.tab === "look" ? BTN : BTN_DARK}">外觀</button></div>`;
            if (this.tab === "tune") html += partsFor(m).map((t) => {
                const lv = c.tune[t.id] ?? 0, next = lv < t.max ? { ...c, tune: { ...c.tune, [t.id]: lv + 1 } } : null;
                const a = carStats(c), b = next && carStats(next);
                const gain = b && [Math.round(b.kmh) !== Math.round(a.kmh) ? `極速 ${b.kmh > a.kmh ? "+" : "−"}${Math.abs(b.kmh - a.kmh).toFixed(0)}` : "", b.accel > a.accel ? `加速力 +${(b.accel - a.accel).toFixed(2)}` : ""].filter(Boolean).join("、");
                return `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #333;"><span><b>${t.name}</b> <span style="color:#FFD700;letter-spacing:1px;">${"●".repeat(lv)}<span style="color:#555;">${"●".repeat(t.max - lv)}</span></span><br><span style="color:#aaa;font-size:11px;">${gain || (next ? "輕少少" : "已經改到頂")}</span></span>
                    ${next ? `<span style="white-space:nowrap;"><span style="color:${tunePrice(t, lv + 1) > p.money ? "#ff6666" : "#eee"};">${$m(tunePrice(t, lv + 1))}</span><button data-c="tune:${t.id}" style="${BTN}">升 Lv${lv + 1}</button></span>` : ""}</div>`;
            }).join("");
            else html += `<div style="margin-top:6px;"><b>噴色</b> <span style="color:#aaa;font-size:11px;">${$m(PAINT_PRICE)}，而家係${CAR_COLORS[c.color].name}色</span></div>${swatches(c.color, "paint")}` + looks.map((l) =>
                `<div style="padding:5px 0;border-top:1px solid #333;"><b>${l.name}</b><br>${l.options.map((o, i) => `<button data-c="look:${l.id}/${i}" style="${(c.look[l.id] ?? 0) === i ? BTN : BTN_DARK}">${o.name}${o.price && (c.look[l.id] ?? 0) !== i ? ` ${$m(o.price)}` : ""}</button>`).join("")}</div>`).join("") + (m.bike ? `<div style="color:#888;">電單車淨係噴得色</div>` : "");
        }
        panel.innerHTML = html;
        panel.scrollTop = top;
        panel.querySelectorAll<HTMLButtonElement>("button[data-c]").forEach((b) => { b.onclick = () => { b.blur(); this.act(b.dataset.c!); }; });
    }

    private act(s: string): void {
        const [what, arg] = s.split(":");
        if (what === "color") this.color = Number(arg);
        if (what === "pick") this.pick = arg;
        if (what === "tab") this.tab = arg as "tune" | "look";
        if (what === "buy") this.room.send("carBuy", { model: arg, color: this.color });
        if (what === "sell") { const c = this.cars?.find((x) => x.uid === arg); if (c && window.confirm(`賣咗架${carModel(c.model)!.name}？收 ${$m(carSellPrice(c))}，賣咗攞唔返`)) this.room.send("carSell", { uid: arg }); }
        if (what === "take") this.room.send("carTakeOut", { uid: arg });
        if (what === "tune") this.room.send("carTune", { uid: this.pick, part: arg });
        if (what === "paint") this.room.send("carLook", { uid: this.pick, part: "color", option: Number(arg) });
        if (what === "look") { const [part, option] = arg.split("/"); this.room.send("carLook", { uid: this.pick, part, option: Number(option) }); }
        this.redraw();
    }
}
