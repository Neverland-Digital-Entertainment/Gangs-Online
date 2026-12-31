/**
 * 原裝房屋介面：地產公司、三間裝修舖頭、住宅大廈大堂（由 OriginalEconomyUI 開），
 * 同屋入面嘅掣（裝修、衣櫃、鞋櫃、離開）。規則見 shared/original/housing.ts。
 */
import { Room } from "colyseus.js";
import {
    FacilityDef, HOME_BUILDINGS, HOME_PAGE_NAMES, HOUSE_TYPES, HOUSING_RULES as R, HomeGood, HomePage, IBPQuestTaskStart,
    equipSlotOf, flatRef, homeBuilding, homeGood, homeStock, originalItem, receiptGood, cabinetSlots, streetToWorld,
} from "@gangs-online/shared";
import { HomeSceneSystem } from "../systems/HomeSceneSystem";

const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:5px 11px;margin:2px;cursor:pointer;font-size:12px;`;
const DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:4px;padding:5px 11px;margin:2px;cursor:pointer;font-size:12px;`;
const OFF = `background:#2a2a2a;color:#777;border:1px solid #444;border-radius:4px;padding:5px 11px;margin:2px;font-size:12px;`;
const INPUT = `background:#222;color:#eee;border:1px solid #555;border-radius:4px;padding:5px 6px;font-size:13px;`;
const ROW = `display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid #333;`;
const $m = (n: number) => `$${n.toLocaleString("en-US")}`;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
/** 遊戲單位 → 真實尺寸（人同屋都放大咗 1.65 倍） */
const feet = (w: number, d: number) => Math.round((w * d * 10.764) / (1.65 * 1.65));
const size = (g: HomeGood) => (g.layer === "finish" ? "鋪晒成間屋" : `闊 ${(g.w / 1.65).toFixed(1)}・深 ${(g.d / 1.65).toFixed(1)}${g.layer === "rug" ? "" : `・高 ${(g.h / 1.65).toFixed(1)}`} 米`);

interface EstateInfo {
    open: boolean;
    buildings: { id: string; left: number }[];
    resale: { flat: string; price: number; owner: string; mine: boolean }[];
    mine: { flat: string; price: number; password: string; key: boolean }[];
}
interface Lobby { building: string; open: boolean; password: string; flats: { flat: string; owner: string; mine: boolean; key: boolean }[] }

export class OriginalHousingUI {
    /** 叫 OriginalEconomyUI 重畫設施面板 */
    redraw: () => void = () => {};
    private info: EstateInfo | null = null;
    private lobby: Lobby | null = null;
    private tab: "new" | "resale" | "mine" = "new";
    private area = HOME_BUILDINGS[0].area;
    private building = "";
    private shopCat = "";
    private key = "";
    private urls = new Map<string, string>();

    private bar: HTMLDivElement;
    private panel: HTMLDivElement;
    private page: HomePage = "furniture";
    private cabinet: { kind: "clothes" | "shoes"; slots: number; items: any[] } | null = null;
    private panelKey = "";
    private barKey = "";
    private pressing = false;

    constructor(private room: Room, private home: HomeSceneSystem, private guide: (t: IBPQuestTaskStart | null) => void) {
        room.onMessage("estateInfo", (m: EstateInfo) => { this.info = m; this.key = ""; this.fillKeys(); this.redraw(); });
        room.onMessage("homeLobby", (m: Lobby) => { this.lobby = m; this.key = ""; this.redraw(); });
        room.onMessage("homeCabinet", (m: any) => { this.cabinet = m; this.renderPanel(true); });
        const div = (css: string) => { const d = document.createElement("div"); d.style.cssText = css; document.body.appendChild(d); return d; };
        this.bar = div(`display:none;position:fixed;left:50%;transform:translateX(-50%);bottom:max(104px, calc(var(--hotbar, 0px) + 8px));z-index:915;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;
            background:rgba(10,10,15,0.88);border:1px solid #FFD700;border-radius:8px;padding:6px 12px;color:#eee;text-align:center;font:13px "Microsoft JhengHei",sans-serif;`);
        this.panel = div("display:none;");
        for (const el of [this.panel, this.bar]) el.addEventListener("pointerdown", () => { this.pressing = true; });
        window.addEventListener("pointerup", () => window.setTimeout(() => { this.pressing = false; }, 0));
        window.addEventListener("pointercancel", () => { this.pressing = false; });
        home.onChange = () => { if (!home.inside || home.edit) this.cabinet = home.edit ? null : this.cabinet; if (!home.active) this.cabinet = null; this.renderBar(); this.renderPanel(); this.redraw(); };
        home.onCabinet = (kind) => this.openCabinet(kind);
        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (!home.inside || (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))) return;
            const k = e.key.toLowerCase();
            if (k === "e" && !home.edit) this.use();
            if (k === "b" && !home.edit) this.toggleDecor();
            if (k === "escape" && !home.edit) { this.cabinet = null; if (home.decorating) this.toggleDecor(); else this.renderPanel(true); }
        });
        window.setInterval(() => { this.renderBar(); if (home.inside) this.renderPanel(); }, 400);
        window.setTimeout(() => room.send("estateInfo"), 1500); // 配匙選單要知我有邊幾間屋
    }

    get viewing(): boolean { return this.home.viewing; }
    get atHome(): boolean { return this.home.inside; }
    private me(): any { return (this.room.state as any).players?.get(this.room.sessionId); }
    private send(t: string, m?: unknown): void { this.room.send(t, m); }

    /** 貨品相 */
    private pic(g: HomeGood, w: number): string {
        const url = this.urls.get(g.id);
        if (!url) void this.home.thumb(g).then((u) => { this.urls.set(g.id, u); document.querySelectorAll<HTMLImageElement>(`img[data-home-pic="${g.id}"]`).forEach((i) => { i.src = u; }); });
        return `<img data-home-pic="${g.id}" ${url ? `src="${url}"` : ""} alt="${esc(g.name)}" style="width:${w}px;height:${w * 0.75}px;object-fit:cover;border-radius:6px;background:#2b2e35;flex:none;">`;
    }

    // ==================== 設施面板 ====================

    open(f: FacilityDef): void {
        this.key = "";
        if (f.kind === "estate") { this.building = ""; this.tab = "new"; this.send("estateInfo"); }
        if (f.kind === "hometower") { this.lobby = null; this.send("homeLobby", { building: f.building }); }
        if (f.kind === "homeshop") this.shopCat = "";
    }

    render(panel: HTMLElement, f: FacilityDef, p: any, header: string, force: boolean): void {
        const key = [f.id, p.money, this.tab, this.area, this.building, this.shopCat, JSON.stringify(f.kind === "estate" ? this.info : f.kind === "hometower" ? this.lobby : ""), this.info?.mine.length].join("|");
        if (key === this.key) return;
        void force;
        this.key = key;
        const top = panel.scrollTop;
        panel.innerHTML = header + (f.kind === "estate" ? this.estateHtml(p) : f.kind === "homeshop" ? this.shopHtml(p, f.page!) : this.lobbyHtml(f));
        panel.scrollTop = top;
        this.wire(panel);
    }

    private wire(panel: HTMLElement): void {
        panel.querySelectorAll<HTMLButtonElement>("button[data-h]").forEach((b) => { b.onclick = () => { b.blur(); this.act(b.dataset.h!, panel); }; });
        panel.querySelectorAll<HTMLInputElement>("input[data-enter]").forEach((i) => { i.onkeydown = (e) => { if (e.key === "Enter") { i.blur(); this.act(i.dataset.enter!, panel); } }; });
    }

    private estateHtml(p: any): string {
        const info = this.info;
        const chip = (on: boolean, act: string, text: string) => `<button data-h="${act}" style="${on ? BTN : DARK}">${text}</button>`;
        let html = `<div style="margin-bottom:6px;">現金 <b>${$m(p.money)}</b></div>`;
        if (!info) return html + "載入中…";
        const resale = info.resale.filter((x) => !x.mine);
        html += `<div style="margin-bottom:8px;">${chip(this.tab === "new", "tab:new", "新樓")}${chip(this.tab === "resale", "tab:resale", `二手樓（${resale.length}）`)}${chip(this.tab === "mine", "tab:mine", `我嘅物業（${info.mine.length} / ${R.MAX_FLATS}）`)}</div>`;
        const line = (a: string, b: string) => `<div style="display:flex;gap:10px;padding:3px 0;"><span style="color:#999;width:64px;flex:none;">${a}</span><span>${b}</span></div>`;
        const price = (n: number) => `<b style="color:${n > p.money ? "#ff6666" : "#8fe08f"};">${$m(n)}</b>`;
        if (this.tab === "new") {
            const b = homeBuilding(this.building);
            if (b) {
                const t = HOUSE_TYPES[b.type], left = info.buildings.find((x) => x.id === b.id)?.left ?? 0;
                return html + `<div style="border:1px solid #555;border-radius:8px;padding:10px;"><b style="font-size:16px;">${b.name}</b>
                    ${line("地區", b.area)}${line("種類", `${t.name}（${t.rooms}，實用 ${feet(t.w, t.d)} 呎）`)}${line("位置", `X ${Math.round(b.u)}　Y ${Math.round(b.v)}`)}${line("價錢", price(t.price))}${line("業主", "地產公司（新樓）")}
                    ${line("剩餘單位", left ? `${left} 個（共 ${b.floors * b.perFloor} 個）` : `<span style="color:#ff6666;">賣晒</span>`)}${line("介紹", b.intro)}
                    <div style="margin-top:8px;"><button data-h="buy:${b.id}" style="${left && p.money >= t.price ? BTN : OFF}" ${left ? "" : "disabled"}>購買</button><button data-h="view:${b.id}" style="${DARK}">睇樓</button><button data-h="guide:${b.id}" style="${DARK}">帶路</button><button data-h="back" style="${DARK}">取消</button></div></div>`;
            }
            const areas = [...new Set(HOME_BUILDINGS.map((x) => x.area))];
            return html + `<div style="color:#999;">地區</div><div>${areas.map((a) => chip(a === this.area, `area:${a}`, a)).join("")}</div>` + HOME_BUILDINGS.filter((x) => x.area === this.area).map((x) => {
                const t = HOUSE_TYPES[x.type], left = info.buildings.find((q) => q.id === x.id)?.left ?? 0;
                return `<div style="${ROW}justify-content:space-between;"><span><b style="font-size:14px;">${x.name}</b><br><span style="color:#aaa;font-size:11px;">${t.name}・${t.rooms}・${feet(t.w, t.d)} 呎<br>${left ? `剩 ${left} 個單位` : "賣晒"}</span></span>
                    <span style="text-align:right;white-space:nowrap;">${price(t.price)}<br><button data-h="pick:${x.id}" style="${BTN}">詳情</button></span></div>`;
            }).join("");
        }
        if (this.tab === "resale") return html + (resale.map((x) => {
            const r = flatRef(x.flat)!;
            return `<div style="${ROW}justify-content:space-between;"><span><b style="font-size:14px;">${r.label}</b><br><span style="color:#aaa;font-size:11px;">${r.building.area}・${r.type.name}・${feet(r.type.w, r.type.d)} 呎<br>業主 ${esc(x.owner)}・連傢俬</span></span>
                <span style="text-align:right;white-space:nowrap;">${price(x.price)}<br><button data-h="viewflat:${x.flat}" style="${DARK}">睇樓</button><button data-h="buyflat:${x.flat}:${x.price}" style="${p.money >= x.price ? BTN : OFF}">購買</button></span></div>`;
        }).join("") || `<div style="color:#888;">而家冇人放售</div>`);
        return html + (info.mine.map((x) => {
            const r = flatRef(x.flat)!;
            return `<div style="padding:8px 0;border-bottom:1px solid #333;"><b style="font-size:14px;">${r.label}</b> <span style="color:#aaa;font-size:11px;">${r.type.name}・${r.building.area}（X ${Math.round(r.building.u)}　Y ${Math.round(r.building.v)}）</span>
                <div>大廈密碼 <b style="color:#FFD700;letter-spacing:2px;">${x.password}</b>${x.key ? "" : `　<span style="color:#ff9966;">冇鎖匙，去大堂換門鎖</span>`}　<button data-h="guide:${r.building.id}" style="${DARK}">帶路</button><button data-h="viewflat:${x.flat}" style="${DARK}">睇</button></div>
                <div style="margin-top:4px;">${x.price ? `放緊售 <b>${$m(x.price)}</b>　<button data-h="unlist:${x.flat}" style="${DARK}">唔賣喇</button>`
                    : `<input data-price="${x.flat}" data-enter="list:${x.flat}" type="number" min="1" placeholder="叫價" aria-label="叫價" style="${INPUT}width:110px;"><button data-h="list:${x.flat}" style="${BTN}">放售</button><button data-h="quick:${x.flat}" style="${DARK}">即刻賣 ${$m(Math.floor(r.type.price * R.QUICK_SALE))}</button>`}</div></div>`;
        }).join("") || `<div style="color:#888;">你仲未有物業</div>`) + `<div style="color:#888;font-size:11px;margin-top:8px;">放售：其他玩家喺「二手樓」買，連入面嘅傢俬；賣出咗錢會入你銀行，你唔使喺線。</div>`;
    }

    private shopHtml(p: any, page: HomePage): string {
        const stock = homeStock(page), cats = [...new Set(stock.map((g) => g.cat))];
        if (!cats.includes(this.shopCat)) this.shopCat = cats[0];
        return `<div style="margin-bottom:6px;">現金 <b>${$m(p.money)}</b>　<span style="color:#aaa;font-size:11px;">買完得張收據，返屋企「裝修」用</span></div>
            ${this.info && !this.info.mine.length ? `<div style="color:#ff9966;margin-bottom:6px;">你未有屋，去彌敦道地產公司買樓先</div>` : ""}
            <div style="margin-bottom:4px;">${cats.map((c) => `<button data-h="cat:${c}" style="${c === this.shopCat ? BTN : DARK}">${c}</button>`).join("")}</div>` +
            stock.filter((g) => g.cat === this.shopCat).map((g) => `<div style="${ROW}">${this.pic(g, 104)}<div style="flex:1;min-width:0;"><b>${g.name}</b><br><span style="color:#aaa;font-size:11px;">${size(g)}${g.store ? `<br>放到 ${R.CABINET_SLOTS} 件` : g.layer === "top" ? "<br>擺得上枱面、櫃面" : ""}</span>
                <div style="display:flex;justify-content:space-between;align-items:center;"><b style="color:${g.price > p.money ? "#ff6666" : "#eee"};">${$m(g.price)}</b><button data-h="good:${g.id}" style="${BTN}">買</button></div></div></div>`).join("");
    }

    private lobbyHtml(f: FacilityDef): string {
        const m = this.lobby?.building === f.building ? this.lobby : null, b = homeBuilding(f.building)!;
        const about = `<div style="color:#aaa;font-size:12px;margin-bottom:8px;">${b.area}・${HOUSE_TYPES[b.type].name}</div>`;
        if (!m) return about + "載入中…";
        if (!m.open) return about + `<div>大堂大門：請輸入密碼</div><div style="margin-top:6px;"><input data-code data-enter="code" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="大廈密碼" style="${INPUT}width:90px;letter-spacing:4px;"><button data-h="code" style="${BTN}">開門</button></div>
            <div style="color:#888;font-size:11px;margin-top:6px;">${m.password ? `你係業主，密碼係 <b style="color:#FFD700;">${m.password}</b>` : "業主買樓嗰陣知道密碼；朋友配匙俾你嗰陣都會話你知"}</div>`;
        return about + (m.flats.map((x) => `<div style="${ROW}justify-content:space-between;"><span><b>${flatRef(x.flat)!.label}</b><br><span style="color:#aaa;font-size:11px;">${x.mine ? "你嘅單位" : `業主 ${esc(x.owner)}`}${x.key ? "" : "・冇鎖匙"}</span></span>
            <span>${x.key ? `<button data-h="enter:${x.flat}" style="${BTN}">入屋</button>` : ""}${x.mine ? `<button data-h="lock:${x.flat}" style="${DARK}">換門鎖 ${$m(R.LOCK_PRICE)}</button>` : ""}</span></div>`).join("") || `<div style="color:#888;">你喺呢座大廈冇單位，亦都冇鎖匙</div>`) +
            (m.flats.some((x) => x.mine) ? `<div style="color:#888;font-size:11px;margin-top:8px;">管理員：換咗門鎖，以前配出去嘅鎖匙全部冇用。想配匙俾朋友：Y 開附近玩家</div>` : "");
    }

    private act(s: string, panel: HTMLElement): void {
        const [what, arg, more] = s.split(":"), again = () => { this.key = ""; this.redraw(); };
        const b = homeBuilding(arg), r = flatRef(arg);
        switch (what) {
            case "tab": this.tab = arg as any; this.building = ""; panel.scrollTop = 0; again(); break;
            case "area": this.area = arg; again(); break;
            case "pick": this.building = arg; again(); break;
            case "back": this.building = ""; again(); break;
            case "cat": this.shopCat = arg; panel.scrollTop = 0; again(); break;
            case "view": this.send("homeView", { building: arg }); break;
            case "viewflat": this.send("homeView", { flat: arg }); break;
            case "guide": { const w = streetToWorld(b!.u, b!.v); this.guide({ x: w.x, z: w.z } as IBPQuestTaskStart); break; }
            case "buy": if (window.confirm(`用 ${$m(HOUSE_TYPES[b!.type].price)} 買${b!.name}一個單位？`)) this.send("estateBuy", { building: arg }); break;
            case "buyflat": if (window.confirm(`用 ${$m(Number(more))} 買${r!.label}（連傢俬）？`)) this.send("estateBuyResale", { flat: arg, price: Number(more) }); break;
            case "list": this.send("estateSell", { flat: arg, price: Number(panel.querySelector<HTMLInputElement>(`input[data-price="${arg}"]`)?.value) || -1 }); break;
            case "unlist": this.send("estateSell", { flat: arg, price: 0 }); break;
            case "quick": if (window.confirm(`${r!.label}連入面嘅傢俬即刻賣返俾地產公司，收 ${$m(Math.floor(r!.type.price * R.QUICK_SALE))}？賣咗攞唔返`)) this.send("estateQuickSell", { flat: arg }); break;
            case "good": this.send("homeShop", { id: arg }); break;
            case "code": this.send("homePassword", { building: this.lobby?.building, code: panel.querySelector<HTMLInputElement>("input[data-code]")?.value ?? "" }); break;
            case "enter": this.send("homeEnter", { flat: arg }); break;
            case "lock": if (window.confirm(`用 ${$m(R.LOCK_PRICE)} 換${r!.label}嘅門鎖？以前配出去嘅鎖匙會全部冇用`)) this.send("homeLock", { flat: arg }); break;
            // 屋入面
            case "page": this.page = arg as HomePage; this.renderPanel(true); break;
            case "place": { const it = this.receipts().find((x) => x.g.id === arg); if (!it) break; if (it.g.layer === "finish") this.send("homeDecor", { op: "finish", receipt: it.id }); else this.home.startPlace(it.g, it.id); break; }
            case "rotate": this.home.rotate(); break;
            case "ok": this.home.confirm(); break;
            case "no": this.home.cancel(); break;
            case "take": this.home.pickUp(); break;
            case "decor": this.toggleDecor(); break;
            case "use": this.use(); break;
            case "leave": this.home.viewing ? this.home.endView() : this.home.leave(); break;
            case "close": this.cabinet = null; this.renderPanel(true); break;
            case "in": case "out": case "wear": this.send("homeCabinetUse", { kind: this.cabinet?.kind, op: what, index: Number(arg) }); break;
        }
    }

    /** 原裝互動選單「配匙」：附近玩家每行嘅掣（問完伺服器有邊幾條匙先填） */
    keyButtons(sid: string): string { return `<span data-keys="${esc(sid)}"></span>`; }
    private fillKeys(): void {
        const mine = (this.info?.mine ?? []).filter((x) => x.key);
        document.querySelectorAll<HTMLElement>("span[data-keys]").forEach((s) => {
            s.innerHTML = mine.map((x) => `<button data-flat="${x.flat}" style="${DARK}">配匙：${flatRef(x.flat)!.label}</button>`).join("");
            s.querySelectorAll("button").forEach((b) => { b.onclick = () => this.send("homeKeyCopy", { targetId: s.dataset.keys, flat: b.dataset.flat }); });
        });
    }
    refresh(): void { this.send("estateInfo"); }

    // ==================== 屋入面 ====================

    private receipts(): { id: string; g: HomeGood; n: number }[] {
        const map = new Map<string, { id: string; g: HomeGood; n: number }>();
        this.me()?.inventory?.forEach((it: any) => { const g = receiptGood(it?.id); if (!g) return; const x = map.get(g.id); if (x) x.n++; else map.set(g.id, { id: it.id, g, n: 1 }); });
        return [...map.values()];
    }

    private openCabinet(kind: "clothes" | "shoes"): void { this.home.decorating = false; this.cabinet = { kind, slots: 0, items: [] }; this.send("homeCabinet", { kind }); this.renderPanel(true); }
    private use(): void {
        if (this.cabinet) { this.cabinet = null; this.renderPanel(true); return; }
        const c = this.home.nearCabinet();
        if (c) this.openCabinet(c); else if (this.home.nearDoor()) this.home.leave();
    }
    private toggleDecor(): void {
        if (!this.home.look?.mine) return;
        this.cabinet = null;
        this.home.decorating = !this.home.decorating;
        this.renderBar(); this.renderPanel(true);
    }

    private renderBar(): void {
        const h = this.home, look = h.look, show = !!look && !h.edit && !(h.decorating && window.innerWidth < 700);
        this.bar.style.display = show ? "block" : "none";
        if (!show || !look || this.pressing) return;
        const near = h.viewing ? null : h.nearCabinet(), door = !h.viewing && h.nearDoor();
        const html = h.viewing ? `<b>睇樓：${esc(look.label)}</b><br><span style="color:#aaa;font-size:11px;">拖住畫面可以睇晒成間屋，撳任何掣離開</span> <button data-h="leave" style="${BTN}">離開</button>`
            : `<b>${esc(look.label)}</b>${look.mine ? "" : ` <span style="color:#aaa;font-size:11px;">業主 ${esc(look.owner)}</span>`}<br>
                ${look.mine ? `<button data-h="decor" style="${h.decorating ? BTN : DARK}">${h.decorating ? "完成裝修" : "裝修（B）"}</button>` : ""}${near ? `<button data-h="use" style="${BTN}">${near === "shoes" ? "鞋櫃" : "衣櫃"}（E）</button>` : ""}<button data-h="leave" style="${door && !near ? BTN : DARK}">離開${door && !near ? "（E）" : ""}</button>`;
        if (html === this.barKey) return;
        this.barKey = html; this.bar.innerHTML = html; this.wire(this.bar);
    }

    private renderPanel(force = false): void {
        const h = this.home, look = h.look, show = h.inside && (h.decorating || !!h.edit || !!this.cabinet);
        const under = this.bar.style.display === "none" ? 0 : window.innerHeight - this.bar.getBoundingClientRect().top;
        if (!show || !look) { this.panel.style.display = "none"; this.panelKey = ""; h.inset = { right: 0, bottom: under }; return; }
        if (this.pressing && !force && !h.edit) return;
        const phone = window.innerWidth < 700, e = h.edit;
        const css = `display:block;position:fixed;box-sizing:border-box;overflow-y:auto;background:rgba(10,10,15,0.95);border:2px solid #FFD700;border-radius:10px;padding:12px 14px;color:#eee;font:13px 'Microsoft JhengHei',sans-serif;z-index:920;` +
            (phone ? `left:8px;right:8px;bottom:calc(var(--hotbar, 0px) + 8px);max-height:38vh;` : e ? `left:50%;transform:translateX(-50%);bottom:calc(var(--hotbar, 0px) + 16px);width:460px;` : `top:60px;right:20px;width:376px;max-height:78vh;`);
        let html: string, key: string;
        const close = `<button data-h="${this.cabinet ? "close" : "decor"}" style="${DARK}">${this.cabinet ? "關閉" : "完成"}</button>`;
        const head = (t: string) => `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><b style="color:#FFD700;font-size:15px;">${t}</b>${close}</div>`;
        if (e) {
            key = `edit|${e.good.id}|${e.error}|${e.index}`;
            html = `<div style="display:flex;gap:10px;align-items:center;">${this.pic(e.good, 72)}<div style="flex:1;"><b>${e.good.name}</b><br><span style="color:${e.error ? "#ff7a6a" : "#8fe08f"};">${e.error ?? "擺得落"}</span><br><span style="color:#aaa;font-size:11px;">拖或者㩒地下移位</span></div></div>
                <div style="margin-top:6px;text-align:center;"><button data-h="rotate" style="${DARK}">${e.good.layer === "wall" ? "換邊幅牆" : "轉向"}${phone ? "" : "（R）"}</button><button data-h="ok" style="${e.error ? OFF : BTN}" ${e.error ? "disabled" : ""}>確定</button><button data-h="no" style="${DARK}">取消</button>${e.index >= 0 ? `<button data-h="take" style="${DARK}">收起（變返收據）</button>` : ""}</div>`;
        } else if (this.cabinet) {
            const c = this.cabinet, bag: string[] = [], shoes = c.kind === "shoes";
            this.me()?.inventory?.forEach((it: any, i: number) => { const s = equipSlotOf(originalItem(it?.baseId) as any); if (shoes ? s === "foot" : s === "body" || s === "eye" || s === "hand" || s === "accessory") bag.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #333;"><span>${esc(it.name)}</span><button data-h="in:${i}" style="${DARK}">放入</button></div>`); });
            html = head(shoes ? "鞋櫃" : "衣櫃") + `<div style="color:#aaa;font-size:11px;">${c.items.length} / ${c.slots || cabinetSlots(look.items, c.kind)} 件；換低嗰件會放返入櫃</div>` +
                (c.items.map((it, i) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #333;"><span>${esc(it.name)}</span><span><button data-h="wear:${i}" style="${BTN}">著</button><button data-h="out:${i}" style="${DARK}">攞</button></span></div>`).join("") || `<div style="color:#777;padding:4px 0;">係空嘅</div>`) +
                `<div style="margin-top:8px;"><b>背包</b></div>${bag.join("") || `<div style="color:#777;">冇${shoes ? "鞋" : "衫"}</div>`}`;
            key = html;
        } else {
            const all = this.receipts(), list = all.filter((x) => x.g.page === this.page), count = (q: HomePage) => all.filter((x) => x.g.page === q).reduce((s, x) => s + x.n, 0);
            html = head("裝修") + `<div style="margin-bottom:4px;">${(["decor", "furniture", "appliance"] as HomePage[]).map((q) => `<button data-h="page:${q}" style="${q === this.page ? BTN : DARK}">${HOME_PAGE_NAMES[q]}收據（${count(q)}）</button>`).join("")}</div>` +
                (list.map((x) => `<div style="${ROW}">${this.pic(x.g, 80)}<div style="flex:1;"><b>${x.g.name}</b>${x.n > 1 ? ` ×${x.n}` : ""}<br><span style="color:#aaa;font-size:11px;">${size(x.g)}</span></div><button data-h="place:${x.g.id}" style="${BTN}">${x.g.layer === "finish" ? "鋪" : "擺放"}</button></div>`).join("") ||
                    `<div style="color:#888;padding:6px 0;">冇${HOME_PAGE_NAMES[this.page]}收據，去${{ decor: "砵蘭街室內設計公司", furniture: "砵蘭街傢俬店", appliance: "登打士街電器舖" }[this.page]}買</div>`) +
                `<div style="color:#aaa;font-size:11px;margin-top:6px;">擺咗嘅嘢（${look.items.length} / ${R.MAX_ITEMS}）：㩒畫面入面嗰件就可以移位、轉向、收起。<br>牆紙：${homeGood(look.wall)?.name}　地板：${homeGood(look.floor)?.name}</div>`;
            key = html;
        }
        if (this.panel.style.cssText !== css) { this.panel.style.cssText = css; }
        if (key !== this.panelKey) {
            this.panelKey = key;
            const top = this.panel.scrollTop;
            this.panel.innerHTML = html; this.panel.scrollTop = top; this.wire(this.panel);
        }
        const box = this.panel.getBoundingClientRect();
        h.inset = phone || e ? { right: 0, bottom: window.innerHeight - box.top } : { right: window.innerWidth - box.left, bottom: under };
    }
}
