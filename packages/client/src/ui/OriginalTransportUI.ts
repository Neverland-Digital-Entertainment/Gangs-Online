/** 原裝地鐵路線圖、巴士站牌、的士平面圖（規則見 shared/original/transport.ts） */
import { Room } from "colyseus.js";
import {
    MTR_LINES, BUS_ROUTES, TRANSPORT_RULES, FACILITIES, FacilityDef, FACILITY_KIND_NAMES, ROAD_GRID, isRoad, mtrFare, mtrStops, taxiQuote, worldToStreet,
} from "@gangs-online/shared";

const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:6px 14px;margin:2px;cursor:pointer;font-size:13px;`;
const WRAP = `display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:940;align-items:center;justify-content:center;font-family:"Microsoft JhengHei",sans-serif;color:#eee;font-size:13px;`;
const BOX = `box-sizing:border-box;max-width:calc(100vw - 16px);max-height:calc(100vh - 24px);overflow:auto;background:rgba(10,10,15,.97);border:2px solid #FFD700;border-radius:10px;padding:12px 14px;`;

/** 路線圖上面每個站嘅位（跟地理大概位置）同字喺邊邊：r l t b */
const AT: Record<string, [number, number, string]> = {
    荃灣: [48, 40, "r"], 大窩口: [72, 66, "r"], 葵興: [96, 92, "r"], 葵芳: [120, 118, "r"], 荔景: [146, 146, "r"], 美孚: [190, 176, "t"], 荔枝角: [222, 188, "t"], 長沙灣: [256, 196, "b"], 深水埗: [292, 203, "t"],
    太子: [330, 212, "l"], 旺角: [330, 246, "l"], 油麻地: [330, 280, "l"], 佐敦: [330, 312, "l"], 尖沙咀: [330, 344, "l"], 金鐘: [330, 404, "b"], 中環: [286, 404, "b"],
    石硤尾: [362, 182, "r"], 九龍塘: [394, 152, "t"], 樂富: [434, 142, "b"], 黃大仙: [476, 142, "t"], 鑽石山: [518, 142, "b"], 彩虹: [558, 148, "t"], 九龍灣: [590, 176, "r"], 牛頭角: [614, 206, "r"], 觀塘: [634, 238, "r"], 藍田: [646, 272, "r"],
    上環: [240, 404, "b"], 灣仔: [374, 402, "t"], 銅鑼灣: [416, 398, "b"], 天后: [456, 392, "t"], 炮台山: [496, 386, "b"], 北角: [536, 380, "t"], 鰂魚涌: [578, 376, "b"], 太古: [616, 380, "t"], 西灣河: [652, 388, "b"], 筲箕灣: [688, 398, "t"], 杏花邨: [720, 412, "b"], 柴灣: [750, 432, "r"],
    香港: [262, 372, "l"], 九龍: [256, 316, "l"], 奧運: [252, 262, "l"], 青衣: [92, 172, "l"], 東涌: [30, 318, "r"], 機場: [30, 262, "l"],
};
const STREETS: [string, number, number, boolean][] = [["上海街", -141, 40, true], ["砵蘭街", -81, 40, true], ["彌敦道", -12, 40, true], ["西洋菜南街", 51, 8, true], ["通菜街", 108, 8, true], ["花園街", 165, 8, true], ["登打士街", -45, -62, false], ["豉油街", 80, 73, false]];

export class OriginalTransportUI {
    private wrap: HTMLDivElement;
    private base: HTMLCanvasElement | null = null;
    private to: { u: number; v: number; id?: string; name: string } | null = null;

    constructor(private room: Room) {
        this.wrap = document.createElement("div");
        this.wrap.style.cssText = WRAP;
        document.body.appendChild(this.wrap);
        this.wrap.addEventListener("click", (e) => { if (e.target === this.wrap || (e.target as HTMLElement).closest("[data-close]")) this.close(); });
        window.addEventListener("keydown", (e) => { if (e.key === "Escape") this.close(); });
    }
    get isOpen(): boolean { return this.wrap.style.display === "flex"; }
    close(): void { this.wrap.style.display = "none"; }
    private me(): any { return (this.room.state as any).players?.get(this.room.sessionId); }
    private show(html: string): void {
        this.wrap.innerHTML = `<div style="${BOX}">${html}</div>`;
        this.wrap.style.display = "flex";
    }
    private head(t: string): string {
        return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;position:sticky;left:0;"><b style="color:#FFD700;font-size:15px;">${t}</b><span data-close style="color:#888;font-size:12px;cursor:pointer;padding:6px 0 6px 12px;">E 關閉</span></div>`;
    }
    private fare(n: number): string { return this.me()?.role === "police" ? "警察免費" : `$${n}`; }
    private go(msg: object): void { this.close(); this.room.send("ride", msg); }

    open(f: FacilityDef): void {
        if (f.kind === "mtr") this.mtr(f); else if (f.kind === "bus") this.bus(f); else this.taxi(f);
    }

    private mtr(f: FacilityDef): void {
        const here = f.station!;
        const open = new Map(FACILITIES.filter((x) => x.station).map((x) => [x.station!, x]));
        const line = MTR_LINES.map((l, i) => {
            // 同一段路有兩條綫就移開少少
            const off = l.id === "kt" ? 5 : l.id === "ae" ? 6 : 0;
            const pts = l.stations.map((s) => [AT[s][0] + off, AT[s][1] + (l.id === "ae" ? 4 : 0)]);
            return `<polyline fill="none" stroke="${l.color}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((q) => q.join()).join(" ")}"${i === 4 ? ` stroke-dasharray="9 5"` : ""}/>`;
        }).join("");
        const dots = Object.entries(AT).map(([s, [x, y, side]]) => {
            const on = open.has(s), me = s === here;
            const [tx, ty, a] = side === "r" ? [x + 13, y + 4, "start"] : side === "l" ? [x - 11, y + 4, "end"] : side === "t" ? [x, y - 11, "middle"] : [x, y + 21, "middle"];
            return `<g data-st="${s}" style="cursor:${on && !me ? "pointer" : "default"};"><circle cx="${x}" cy="${y}" r="16" fill="transparent"/><circle cx="${x}" cy="${y}" r="${on ? 8 : 5}" fill="${me ? "#FFD700" : on ? "#fff" : "#8b8f98"}" stroke="#111" stroke-width="2"/>
                <text x="${tx}" y="${ty}" text-anchor="${a}" font-size="${on ? 14 : 12}" font-weight="${on ? "bold" : "normal"}" fill="${me ? "#FFD700" : on ? "#fff" : "#9aa0ab"}">${s}</text></g>`;
        }).join("");
        this.show(this.head(f.name) + `<div style="color:#aaa;position:sticky;left:0;">黃點係你而家個站；白色大點係開放咗嘅站，撳就搭過去。</div>
            <svg viewBox="-24 0 824 450" style="display:block;width:min(790px, calc(100vw - 50px));min-width:660px;">${line}${dots}</svg>
            <div style="display:flex;flex-wrap:wrap;gap:12px;color:#bbb;font-size:12px;">${MTR_LINES.map((l) => `<span><span style="display:inline-block;width:18px;height:5px;background:${l.color};vertical-align:middle;"></span> ${l.name}</span>`).join("")}</div>
            <div id="mtrInfo" style="margin-top:8px;min-height:34px;position:sticky;left:0;"></div>`);
        const info = this.wrap.querySelector<HTMLElement>("#mtrInfo")!;
        const pick = (s: string) => {
            const fare = mtrFare(here, s);
            if (s === here || fare === null) { info.textContent = `你喺${here}站`; return; }
            const on = open.has(s);
            info.innerHTML = `${here} → <b>${s}</b>　${mtrStops(here, s)} 個站　${this.fare(fare)}　${on ? `<button style="${BTN}">搭車</button>` : `<span style="color:#ff9a9a;">呢區未開放</span>`}`;
            info.querySelector("button")?.addEventListener("click", () => this.go({ kind: "mtr", to: s }));
        };
        this.wrap.querySelectorAll<SVGGElement>("[data-st]").forEach((g) => { g.onclick = () => pick(g.dataset.st!); });
        const other = [...open.keys()].find((s) => s !== here);
        if (other) pick(other);
    }

    private bus(f: FacilityDef): void {
        const stops = FACILITIES.filter((x) => x.kind === "bus" && x.id !== f.id);
        const row = (name: string, right: string) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:30px;padding:6px 0;border-bottom:1px solid #333;"><span>${name}</span><span>${right}</span></div>`;
        this.show(this.head(f.name) + stops.map((s) => row(`<b>${s.name.replace(/^巴士站（(.+)）$/, "$1")}</b>`, `${this.fare(TRANSPORT_RULES.LOCAL_BUS_FARE)}<button data-stop="${s.id}" style="${BTN}">搭車</button>`)).join("") +
            BUS_ROUTES.map((r) => row(`<span style="color:#888;">${r.name}</span>`, `<span style="color:#888;">$${r.fare}　未開放</span>`)).join(""));
        this.wrap.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((b) => { b.onclick = () => this.go({ kind: "bus", to: b.dataset.stop }); });
    }

    /** 平面圖底圖（上面係北）：淨係馬路同街名，畫一次就得 */
    private mapBase(): HTMLCanvasElement {
        if (this.base) return this.base;
        const c = document.createElement("canvas"), S = 4, G = ROAD_GRID;
        c.width = G.cols * S; c.height = G.rows * S;
        const g = c.getContext("2d")!;
        g.fillStyle = "#1b1e26"; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = "#4b515e";
        for (let r = 0; r < G.rows; r++) for (let q = 0; q < G.cols; q++) if (isRoad(G.u0 + (q + 0.5) * G.cell, G.v0 + (r + 0.5) * G.cell)) g.fillRect(q * S - 1, (G.rows - 1 - r) * S - 1, S + 2, S + 2);
        g.fillStyle = "#dfe3ea"; g.font = `20px "Microsoft JhengHei", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
        for (const [name, u, v, down] of STREETS) {
            const [x, y] = this.toMap(u, v);
            if (!down) { g.fillText(name, x, y); continue; }
            [...name].forEach((ch, i) => g.fillText(ch, x, y + (i - (name.length - 1) / 2) * 22));
        }
        return (this.base = c);
    }
    private toMap(u: number, v: number): [number, number] { const G = ROAD_GRID; return [((u - G.u0) / G.cell) * 4, (G.rows - (v - G.v0) / G.cell) * 4]; }

    private taxi(f: FacilityDef): void {
        this.to = null;
        const places = FACILITIES.filter((x) => x.id !== f.id).sort((a, b) => FACILITY_KIND_NAMES[a.kind].localeCompare(FACILITY_KIND_NAMES[b.kind], "zh-HK") || a.name.localeCompare(b.name, "zh-HK"));
        this.show(this.head(f.name) + `<div style="color:#aaa;">撳地圖任何一條街，或者揀地方；藍點係你。</div>
            <select id="txSel" style="width:100%;margin:6px 0;padding:6px;background:#222;color:#eee;border:1px solid #555;border-radius:4px;font-size:13px;"><option value="">— 揀地方 —</option>${places.map((x) => `<option value="${x.id}">${x.name}</option>`).join("")}</select>
            <canvas id="txMap" style="display:block;width:min(500px, calc(100vw - 50px), calc((100vh - 230px) * .9));cursor:crosshair;border-radius:6px;"></canvas>
            <div id="txInfo" style="margin-top:8px;min-height:36px;"></div>`);
        const cv = this.wrap.querySelector<HTMLCanvasElement>("#txMap")!, sel = this.wrap.querySelector<HTMLSelectElement>("#txSel")!, info = this.wrap.querySelector<HTMLElement>("#txInfo")!;
        const base = this.mapBase();
        cv.width = base.width; cv.height = base.height;
        const g = cv.getContext("2d")!;
        const dot = (u: number, v: number, r: number, fill: string, ring = "#111") => { const [x, y] = this.toMap(u, v); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = ring; g.stroke(); };
        const draw = () => {
            g.drawImage(base, 0, 0);
            for (const x of places) dot(x.u, x.v, 6, "#c9a227");
            const p = this.me();
            if (p) { const w = worldToStreet(p.x, p.z); dot(w.u, w.v, 10, "#4aa3ff", "#fff"); }
            if (this.to) dot(this.to.u, this.to.v, 11, "#ff5a4a", "#fff");
        };
        const pick = (t: { u: number; v: number; id?: string; name: string }) => {
            const q = taxiQuote(f, t);
            if (!q) { this.to = null; info.innerHTML = `<span style="color:#ff9a9a;">嗰度冇馬路，去唔到</span>`; draw(); return; }
            this.to = t.id ? t : { ...t, u: q.u, v: q.v };
            info.innerHTML = `去 <b>${t.name}</b>　${Math.round(q.metres)} 米　${this.fare(q.fare)}　<button style="${BTN}">上車</button>`;
            info.querySelector("button")!.onclick = () => this.go({ kind: "taxi", to: t.id, u: t.u, v: t.v });
            draw();
        };
        cv.onclick = (e) => {
            const b = cv.getBoundingClientRect(), G = ROAD_GRID;
            const u = G.u0 + ((e.clientX - b.left) / b.width) * G.cols * G.cell, v = G.v0 + (1 - (e.clientY - b.top) / b.height) * G.rows * G.cell;
            const near = places.map((x) => ({ x, d: Math.hypot(x.u - u, x.v - v) })).sort((a, c) => a.d - c.d)[0];
            sel.value = near.d < 7 ? near.x.id : "";
            pick(near.d < 7 ? { u: near.x.u, v: near.x.v, id: near.x.id, name: near.x.name } : { u, v, name: "地圖上嗰點" });
        };
        sel.onchange = () => { const x = FACILITIES.find((q) => q.id === sel.value); if (x) pick({ u: x.u, v: x.v, id: x.id, name: x.name }); };
        draw();
    }
}
