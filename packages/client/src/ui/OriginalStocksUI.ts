/**
 * 原裝手提電腦：買賣股票、入侵股票行（老虎機）。背包撳手提電腦「開機」入嚟。
 * 規則見 shared/original/stocks.ts；股價、買賣、入侵結果全部由伺服器決定。
 */
import { Room } from "colyseus.js";
import { STOCKS, STOCK_RULES as R, stockDef, buyCost, sellValue, stockTick, HackChallenge, hackCell, caughtChance, LAPTOP, MODEM } from "@gangs-online/shared";
import { skillStore } from "./skillStore";

const PANEL = `
    display: none; position: fixed; top: 60px; left: 50%; transform: translateX(-50%); width: 460px;
    box-sizing: border-box; max-width: calc(100vw - 16px); max-height: 78vh; overflow-y: auto;
    background: rgba(10, 12, 18, 0.97); border: 2px solid #FFD700; border-radius: 10px; padding: 14px 16px;
    color: #eee; font-family: "Microsoft JhengHei", sans-serif; font-size: 13px; z-index: 935;
`;
const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:5px 11px;margin:2px;cursor:pointer;font-size:12px;`;
const BTN_DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:4px;padding:5px 11px;margin:2px;cursor:pointer;font-size:12px;`;
const LINE = "#7fb2ff", UP = "#4fd17a", DOWN = "#ff7070";
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const price = (p: number) => p.toFixed(stockTick(p) < 0.1 ? 2 : 1);
/** 香港習慣：綠升紅跌；一定連埋箭咀同正負號，唔淨係靠色 */
const change = (now: number, from: number) => {
    const pct = (now / from - 1) * 100;
    return Math.abs(pct) < 0.05 ? `<span style="color:#aaa">— 0.0%</span>` : `<span style="color:${pct > 0 ? UP : DOWN}">${pct > 0 ? "▲ +" : "▼ −"}${Math.abs(pct).toFixed(1)}%</span>`;
};

interface Row { id: string; price: number; hist: number[] }

export class OriginalStocksUI {
    private panel: HTMLDivElement;
    private data: { rows: Row[]; book: Record<string, { n: number; cost: number }>; nextAt: number; hackAt: number; skew: number } | null = null;
    private pick = STOCKS[0].id;
    private lots = 1;
    private key = "";
    private pressing = false;
    private mode: "market" | "hack" | "choose" = "market";
    private hack: { c: HackChallenge; t0: number; hits: number[]; streak: number; misses: number; over: boolean } | null = null;
    private chooseUntil = 0;
    private raf = 0;

    constructor(private room: Room) {
        this.panel = document.createElement("div");
        this.panel.style.cssText = PANEL;
        document.body.appendChild(this.panel);
        this.panel.addEventListener("pointerdown", () => { this.pressing = true; });
        window.addEventListener("pointerup", () => window.setTimeout(() => { this.pressing = false; }, 0));
        window.addEventListener("pointercancel", () => { this.pressing = false; });
        this.panel.addEventListener("click", (e) => this.click((e.target as HTMLElement).closest<HTMLElement>("[data-do]")));
        window.addEventListener("keydown", (e) => {
            if (this.panel.style.display !== "block") return;
            if (e.key === " " && this.mode === "hack") { e.preventDefault(); if (!e.repeat) this.stop(); }
            if (e.key === "Escape") this.close();
        });
        room.onMessage("stockList", (m: any) => {
            this.data = { ...m, skew: Date.now() - m.now };
            if (this.mode === "market") this.render();
        });
        room.onMessage("hackChallenge", (c: HackChallenge) => {
            this.hack = { c, t0: performance.now(), hits: [], streak: 0, misses: 0, over: false };
            this.mode = "hack";
            this.renderHack();
        });
        room.onMessage("hackResult", (m: { ok: boolean; caught?: boolean; chooseMs?: number }) => {
            cancelAnimationFrame(this.raf);
            if (m.ok) {
                this.mode = "choose";
                this.chooseUntil = performance.now() + (m.chooseMs ?? R.HACK_CHOOSE_MS);
                this.renderChoose();
            } else {
                this.finish(m.caught ? "入侵失敗，仲俾網絡警察追蹤到！" : "入侵失敗，連線斷咗");
                if (m.caught) this.close();
            }
        });
        window.setInterval(() => {
            if (this.panel.style.display !== "block" || this.mode !== "market") return;
            this.room.send("stockList");
        }, 3000);
        window.setInterval(() => { if (this.panel.style.display === "block" && this.mode === "market") this.render(); }, 500);
    }

    open(): void {
        this.panel.style.display = "block";
        this.panel.scrollTop = 0;
        this.mode = "market"; this.key = "";
        this.room.send("stockList");
        this.render();
    }
    private close(): void {
        // 入侵到一半閂機當失敗
        if (this.mode === "hack" && this.hack && !this.hack.over) this.sendHack();
        cancelAnimationFrame(this.raf);
        this.mode = "market";
        this.panel.style.display = "none";
    }
    private me(): any { return (this.room.state as any).players?.get(this.room.sessionId); }
    private bagHas(id: string): boolean { let ok = false; this.me()?.inventory?.forEach((it: any) => { if (it?.baseId === id) ok = true; }); return ok; }
    private head(title: string): string {
        return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><b style="color:#FFD700;font-size:15px;">${title}</b>
            <span data-do="close" style="color:#888;font-size:11px;cursor:pointer;padding:6px 0 6px 12px;">關閉</span></div>`;
    }

    private click(el: HTMLElement | null): void {
        if (!el) return;
        const [what, arg] = el.dataset.do!.split(":");
        if (what === "close") return this.close();
        if (what === "pick") this.pick = arg;
        if (what === "lots") this.lots = Math.max(1, Number(arg));
        if (what === "buy" || what === "sell") this.room.send(what === "buy" ? "stockBuy" : "stockSell", { id: this.pick, lots: this.lots });
        if (what === "hack") this.room.send("hackStart");
        if (what === "stop") return this.stop();
        if (what === "choose") { const [id, up] = arg.split("/"); this.room.send("hackChoose", { id, up: up === "1" }); this.mode = "market"; }
        this.key = "";
        this.render();
    }

    // ==================== 股市 ====================

    private render(): void {
        const p = this.me(), d = this.data;
        if (this.mode !== "market" || this.pressing || !p) return;
        if (!this.bagHas(LAPTOP)) return this.close();
        if (!d) { this.panel.innerHTML = this.head("股票買賣") + "連線中…"; return; }
        const wait = Math.max(0, Math.ceil((d.nextAt + d.skew - Date.now()) / 1000));
        const cool = Math.max(0, d.hackAt + d.skew - Date.now());
        const key = [this.pick, this.lots, p.money, p.role, skillStore.skills.computer.lv, this.bagHas(MODEM), Math.ceil(cool / 60_000), JSON.stringify(d.book), d.rows.map((r) => r.price).join()].join("|");
        if (key === this.key) { const w = this.panel.querySelector("#stkWait"); if (w) w.textContent = `${wait} 秒`; return; }
        this.key = key;
        const cur = d.rows.find((r) => r.id === this.pick)!, def = stockDef(cur.id)!, own = d.book[cur.id] ?? { n: 0, cost: 0 };
        const n = this.lots * R.LOT, total = buyCost(cur.price, n);
        const worth = d.rows.reduce((s, r) => s + (d.book[r.id]?.n ?? 0) * r.price, 0);
        const room = Math.floor(Math.min(p.money, R.MAX_COST - own.cost) / buyCost(cur.price, R.LOT));
        const lots = [1, 5, 10, 50, ...(own.n ? [own.n / R.LOT] : []), ...(room > 0 ? [room] : [])];
        const lot = (v: number, text: string) => `<button data-do="lots:${v}" style="${v === this.lots ? BTN : BTN_DARK}">${text}</button>`;
        const lv = skillStore.skills.computer.lv;
        const need = [p.role === "police" ? "警察唔可以" : "", this.bagHas(MODEM) ? "" : "欠電腦 Modem", lv < 1 ? "未學識電腦（職業介紹所）" : "", cool > 0 ? `等 ${Math.ceil(cool / 60_000)} 分鐘` : ""].filter(Boolean);
        const top = this.panel.scrollTop;
        this.panel.innerHTML = this.head("股票買賣") + `
            <div style="display:flex;justify-content:space-between;color:#bbb;">
                <span>現金 <b style="color:#eee;">${money(p.money)}</b>　持股市值 <b style="color:#eee;">${money(worth)}</b></span><span>下次報價 <span id="stkWait">${wait} 秒</span></span></div>
            <div style="margin:10px 0 2px;display:flex;align-items:baseline;gap:10px;"><b style="font-size:16px;">${def.name}</b><span style="color:#999;">${def.id}</span>
                <b style="font-size:20px;">$${price(cur.price)}</b>${change(cur.price, cur.hist[0])}<span style="color:#888;font-size:11px;">近 ${Math.round((cur.hist.length * R.TICK_MS) / 60_000)} 分鐘</span></div>
            ${this.chart(cur)}
            <div style="margin:6px 0;color:#bbb;">持有 <b style="color:#eee;">${own.n.toLocaleString("en-US")}</b> 股${own.n ? `　平均成本 $${price(own.cost / own.n)}　${own.n * cur.price >= own.cost ? "賺" : "蝕"} <b style="color:#eee;">${money(Math.abs(sellValue(cur.price, own.n) - own.cost))}</b>` : ""}</div>
            <div>${[...new Set(lots)].map((v) => lot(v, v === room && room > 0 && ![1, 5, 10, 50].includes(v) ? `最多 ${v} 手` : v * R.LOT === own.n && ![1, 5, 10, 50].includes(v) ? `全部 ${v} 手` : `${v} 手`)).join("")}</div>
            <div style="margin:6px 0 12px;"><button data-do="buy" style="${BTN}${total > p.money ? "opacity:.45;" : ""}">買入 ${n.toLocaleString("en-US")} 股（${money(total)}）</button>
                <button data-do="sell" style="${BTN_DARK}${own.n < n ? "opacity:.45;" : ""}">賣出（收 ${money(sellValue(cur.price, n))}）</button></div>
            <div role="table">${d.rows.map((r) => {
                const s = stockDef(r.id)!, o = d.book[r.id];
                return `<div data-do="pick:${r.id}" role="row" style="display:grid;grid-template-columns:1fr 92px 62px 74px;align-items:center;gap:8px;padding:5px 6px;cursor:pointer;border-bottom:1px solid #2a2d35;${r.id === this.pick ? "background:#23262f;" : ""}">
                    <span><b>${s.name}</b>${o ? ` <span style="color:#FFD700;font-size:11px;">${o.n.toLocaleString("en-US")} 股</span>` : ""}</span>${this.spark(r)}
                    <span style="text-align:right;">$${price(r.price)}</span><span style="text-align:right;font-size:12px;">${change(r.price, r.hist[0])}</span></div>`;
            }).join("")}</div>
            <div style="margin-top:12px;border-top:1px solid #444;padding-top:8px;"><b style="color:#FFD700;">入侵股票行</b>
                <div style="color:#aaa;font-size:11px;margin:3px 0;">連續接到 ${R.HACK_PASSES} 次 PASS! 就入侵成功，5 秒內揀一隻股票升定跌。會俾人發現拉去坐監${lv > 0 ? `（而家電腦 Lv${lv}：冇失手都有 ${Math.round(caughtChance(lv, 0) * 100)}%，每失手一次加 ${Math.round((caughtChance(lv, 1) - caughtChance(lv, 0)) * 100)}%）` : ""}</div>
                <button data-do="hack" style="${BTN_DARK}${need.length ? "opacity:.45;" : ""}">開始入侵</button> <span style="color:#ff9a9a;font-size:11px;">${need.join("、")}</span></div>`;
        this.panel.scrollTop = top;
        this.hover(cur);
    }

    private points(h: number[], w: number, ht: number, pad: number): [number, number][] {
        const lo = Math.min(...h), hi = Math.max(...h), span = hi - lo || hi * 0.01;
        return h.map((v, i) => [pad + (i / Math.max(1, h.length - 1)) * (w - pad * 2), ht - pad - ((v - lo) / span) * (ht - pad * 2)]);
    }
    private spark(r: Row): string {
        return `<svg width="92" height="24" aria-hidden="true"><polyline fill="none" stroke="${LINE}" stroke-width="1.5" stroke-linejoin="round" points="${this.points(r.hist, 92, 24, 3).map((q) => q.map((x) => x.toFixed(1)).join()).join(" ")}"/></svg>`;
    }
    /** 走勢圖：右邊標高低位；滑鼠／手指掃過睇返嗰陣幾多錢 */
    private chart(r: Row): string {
        const W = 420, H = 120, pts = this.points(r.hist, W - 46, H, 8), end = pts[pts.length - 1];
        const lo = Math.min(...r.hist), hi = Math.max(...r.hist);
        const grid = (y: number, v: number) => `<line x1="0" x2="${W - 46}" y1="${y}" y2="${y}" stroke="#2f333d"/><text x="${W - 40}" y="${y + 4}" fill="#9aa0ab" font-size="11">$${price(v)}</text>`;
        return `<svg id="stkChart" viewBox="0 0 ${W} ${H}" style="width:100%;display:block;touch-action:none;" role="img" aria-label="${stockDef(r.id)!.name} 走勢，最低 ${price(lo)}，最高 ${price(hi)}，現價 ${price(r.price)}">
            ${grid(8, hi)}${hi > lo ? grid(H - 8, lo) : ""}
            <polyline fill="none" stroke="${LINE}" stroke-width="2" stroke-linejoin="round" points="${pts.map((q) => q.map((x) => x.toFixed(1)).join()).join(" ")}"/>
            <circle cx="${end[0]}" cy="${end[1]}" r="4" fill="${LINE}" stroke="#0a0c12" stroke-width="2"/>
            <g id="stkCross" style="display:none;"><line y1="4" y2="${H - 4}" stroke="#9aa0ab" stroke-dasharray="3 3"/><circle r="4" fill="#fff"/><rect rx="4" width="104" height="20" fill="#23262f" stroke="#555"/><text fill="#eee" font-size="11"></text></g></svg>`;
    }
    private hover(r: Row): void {
        const svg = this.panel.querySelector<SVGSVGElement>("#stkChart"), g = this.panel.querySelector<SVGGElement>("#stkCross");
        if (!svg || !g) return;
        const pts = this.points(r.hist, 374, 120, 8);
        svg.onpointermove = (e) => {
            const b = svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 420;
            const i = Math.max(0, Math.min(pts.length - 1, Math.round(((x - 8) / 358) * (pts.length - 1)))), [px, py] = pts[i];
            const ago = Math.round(((pts.length - 1 - i) * R.TICK_MS) / 1000);
            g.style.display = "";
            const [line, dot, box, text] = [...g.children] as SVGElement[];
            line.setAttribute("x1", `${px}`); line.setAttribute("x2", `${px}`);
            dot.setAttribute("cx", `${px}`); dot.setAttribute("cy", `${py}`);
            const bx = Math.max(0, Math.min(270, px - 52)), by = py > 60 ? 6 : 94;
            box.setAttribute("x", `${bx}`); box.setAttribute("y", `${by}`);
            text.setAttribute("x", `${bx + 7}`); text.setAttribute("y", `${by + 14}`);
            text.textContent = `$${price(r.hist[i])}　${ago ? (ago >= 60 ? `${Math.floor(ago / 60)} 分${ago % 60 ? `${ago % 60} 秒` : ""}前` : `${ago} 秒前`) : "而家"}`;
        };
        svg.onpointerleave = () => { g.style.display = "none"; };
    }

    // ==================== 入侵 ====================

    private renderHack(): void {
        const h = this.hack!;
        this.panel.innerHTML = this.head("入侵股票行") + `
            <div style="height:6px;background:#333;border-radius:3px;"><div id="hkTime" style="height:100%;width:100%;background:#FFD700;border-radius:3px;"></div></div>
            <div style="margin:14px auto;width:220px;border:2px solid #3a8f56;border-radius:8px;background:#04120a;font-family:Consolas,monospace;text-align:center;overflow:hidden;">
                <div id="hkUp" style="padding:8px;font-size:18px;color:#2c5a3c;"></div>
                <div id="hkNow" style="padding:12px;font-size:28px;font-weight:bold;border-top:1px solid #3a8f56;border-bottom:1px solid #3a8f56;"></div>
                <div id="hkDown" style="padding:8px;font-size:18px;color:#2c5a3c;"></div></div>
            <div id="hkDots" style="text-align:center;font-size:20px;letter-spacing:8px;"></div>
            <div style="text-align:center;margin-top:10px;"><button data-do="stop" style="${BTN}font-size:18px;padding:12px 44px;">停！</button>
                <div style="color:#aaa;font-size:11px;margin-top:6px;">PASS! 去到中間就撳（空白鍵都得）；要連中 ${h.c.passes} 次，失手由頭嚟過</div></div>`;
        const junk = ["ERROR", "DENIED", "0x4F", "LOCKED", "404", "TRACE", "NULL", "FAIL"];
        const word = (i: number) => (h.c.wheel[(i + h.c.wheel.length) % h.c.wheel.length] ? "PASS!" : junk[(i + junk.length) % junk.length]);
        const $ = (id: string) => this.panel.querySelector<HTMLElement>(id)!;
        const loop = () => {
            if (this.mode !== "hack" || h.over) return;
            const t = performance.now() - h.t0, i = hackCell(h.c, t);
            $("#hkUp").textContent = word(i - 1); $("#hkDown").textContent = word(i + 1);
            $("#hkNow").textContent = word(i); $("#hkNow").style.color = h.c.wheel[i] ? "#7dffa5" : "#8a4a4a";
            $("#hkTime").style.width = `${Math.max(0, 100 - (t / h.c.limitMs) * 100)}%`;
            $("#hkDots").innerHTML = Array.from({ length: h.c.passes }, (_, k) => `<span style="color:${k < h.streak ? "#7dffa5" : "#555"}">${k < h.streak ? "●" : "○"}</span>`).join("") + (h.misses ? `<span style="font-size:12px;letter-spacing:0;color:#ff9a9a;"> 失手 ${h.misses}</span>` : "");
            if (t > h.c.limitMs) return this.sendHack();
            this.raf = requestAnimationFrame(loop);
        };
        loop();
    }

    private stop(): void {
        const h = this.hack;
        if (!h || h.over || this.mode !== "hack") return;
        const t = Math.round(performance.now() - h.t0), last = h.hits[h.hits.length - 1] ?? -Infinity;
        if (t - last < 160) return; // 伺服器唔收太密嘅
        h.hits.push(t);
        if (h.c.wheel[hackCell(h.c, t)]) { if (++h.streak >= h.c.passes) this.sendHack(); } else { h.streak = 0; h.misses++; }
    }
    private sendHack(): void {
        if (!this.hack || this.hack.over) return;
        this.hack.over = true;
        this.room.send("hackAnswer", { hits: this.hack.hits });
    }

    private renderChoose(): void {
        const rows = this.data?.rows ?? [];
        this.panel.innerHTML = this.head("已經入侵！揀一隻股票") + `<div style="height:6px;background:#333;border-radius:3px;margin-bottom:8px;"><div id="hkTime" style="height:100%;background:#FFD700;border-radius:3px;"></div></div>` +
            rows.map((r) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #2a2d35;"><span><b>${stockDef(r.id)!.name}</b> <span style="color:#aaa;">$${price(r.price)}</span>${this.data!.book[r.id] ? ` <span style="color:#FFD700;font-size:11px;">持有</span>` : ""}</span>
                <span><button data-do="choose:${r.id}/1" style="${BTN}">▲ 升</button><button data-do="choose:${r.id}/0" style="${BTN_DARK}">▼ 跌</button></span></div>`).join("");
        this.panel.scrollTop = 0;
        const bar = this.panel.querySelector<HTMLElement>("#hkTime")!;
        const loop = () => {
            if (this.mode !== "choose") return;
            const left = this.chooseUntil - performance.now();
            bar.style.width = `${Math.max(0, (left / R.HACK_CHOOSE_MS) * 100)}%`;
            if (left <= 0) { this.room.send("hackChoose", {}); return this.finish(""); }
            this.raf = requestAnimationFrame(loop);
        };
        loop();
    }
    private finish(text: string): void {
        this.mode = "market"; this.key = "";
        this.room.send("stockList");
        this.render();
        if (text) this.panel.insertAdjacentHTML("afterbegin", `<div style="background:#4a1c1c;padding:6px 10px;border-radius:6px;margin-bottom:8px;">${text}</div>`);
    }
}
