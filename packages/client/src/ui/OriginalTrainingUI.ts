/**
 * 學技能小遊戲（職業介紹所）：調藥、車衫、揼釘、裝齒輪、砌電腦
 * 題目由伺服器出（trainChallenge），答案送返去核對（trainAnswer → trainResult）；滑鼠、手指都玩得
 */
import { Room } from "colyseus.js";
import { Challenge, PC_PARTS, TrainSkill, distToPath, hammerPos, skillDef, trainDef } from "@gangs-online/shared";

const BTN = `background:#FFD700;color:#000;border:none;border-radius:6px;padding:8px 14px;margin:4px;cursor:pointer;font-size:14px;`;
const BTN_DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:6px;padding:8px 14px;margin:4px;cursor:pointer;font-size:14px;`;
const TUBE_COLORS = ["#e74c3c", "#f1c40f", "#2ecc71", "#3498db", "#9b59b6", "#e67e22"];

export class OriginalTrainingUI {
    private root: HTMLDivElement;
    private title!: HTMLDivElement;
    private bar!: HTMLDivElement;
    private body!: HTMLDivElement;
    private foot!: HTMLDivElement;
    private skill: TrainSkill = "pharmacy";
    private round = 0;                      // 每題 +1；舊題嘅計時器、動畫見到唔同就停
    private onSpace: (() => void) | null = null;

    constructor(private room: Room) {
        this.root = document.createElement("div");
        this.root.style.cssText = `display:none;position:fixed;inset:0;z-index:1100;background:rgba(0,0,0,.6);align-items:center;justify-content:center;
            font-family:"Microsoft JhengHei",sans-serif;color:#eee;touch-action:none;user-select:none;`;
        this.root.innerHTML = `<div style="box-sizing:border-box;width:460px;max-width:calc(100vw - 16px);background:#12121a;border:2px solid #FFD700;border-radius:12px;padding:16px;">
            <div data-r="title" style="font-size:15px;min-height:40px;"></div>
            <div style="height:6px;background:#333;border-radius:3px;margin:8px 0;"><div data-r="bar" style="height:100%;width:100%;background:#FFD700;border-radius:3px;"></div></div>
            <div data-r="body" style="text-align:center;min-height:200px;"></div>
            <div data-r="foot" style="text-align:center;margin-top:8px;"></div></div>`;
        const get = (r: string) => this.root.querySelector(`[data-r=${r}]`) as HTMLDivElement;
        this.title = get("title"); this.bar = get("bar"); this.body = get("body"); this.foot = get("foot");
        document.body.appendChild(this.root);
        // 玩緊嗰陣鍵盤唔好傳去遊戲（例如 S、C、E 會開其他面板）
        window.addEventListener("keydown", (e) => {
            if (this.root.style.display === "none") return;
            e.stopImmediatePropagation();
            if (e.key === "Escape") this.close();
            if (e.key === " ") { e.preventDefault(); if (!e.repeat) this.onSpace?.(); }
        }, true);
        room.onMessage("trainChallenge", (m: any) => this.play(m));
        room.onMessage("trainResult", (m: any) => { if (this.root.style.display !== "none" && (m.done || !m.ok)) this.finish(m.text, m.ok); });
    }

    start(skill: TrainSkill): void { this.room.send("trainStart", { skill }); }

    private close(): void {
        this.round++;
        this.onSpace = null;
        this.root.style.display = "none";
        this.room.send("trainQuit");
    }

    private finish(text: string, ok: boolean): void {
        this.round++;
        this.onSpace = null;
        this.body.innerHTML = `<div style="padding:60px 0;font-size:20px;color:${ok ? "#8f8" : "#ff6666"}">${text}</div>`;
        this.buttons([["再玩", BTN, () => this.start(this.skill)], ["離開", BTN_DARK, () => this.close()]]);
    }

    private buttons(list: [string, string, () => void][]): void {
        this.foot.innerHTML = "";
        for (const [text, css, fn] of list) this.foot.appendChild(this.btn(text, css, fn));
    }

    private btn(text: string, css: string, fn: () => void): HTMLButtonElement {
        const b = document.createElement("button");
        b.textContent = text;
        b.style.cssText = css;
        b.onclick = () => { b.blur(); fn(); };
        return b;
    }

    private play(m: { skill: TrainSkill; learned: boolean; learnAt: number; challenge: Challenge }): void {
        this.skill = m.skill;
        const id = ++this.round;
        const c = m.challenge;
        const t0 = performance.now();
        this.onSpace = null;
        this.root.style.display = "flex";
        this.title.innerHTML = `<b style="color:#FFD700">${trainDef(m.skill)!.game}</b>　第 ${c.stage} 級${m.learned ? `（過關：${skillDef(m.skill)!.name}經驗 +${c.stage}）` : `（過咗第 ${m.learnAt} 級就學識${skillDef(m.skill)!.name}）`}
            <br><span style="color:#aaa;font-size:12px;">${trainDef(m.skill)!.help}</span>`;
        this.body.innerHTML = "";
        this.buttons([["放棄", BTN_DARK, () => this.close()]]);
        let sent = false;
        const answer = (a: unknown) => {
            if (sent || id !== this.round) return;
            sent = true;
            this.room.send("trainAnswer", { answer: a });
        };
        const timer = window.setInterval(() => {
            if (id !== this.round || sent) return window.clearInterval(timer);
            const left = 1 - (performance.now() - t0) / c.limitMs;
            this.bar.style.width = `${Math.max(0, left * 100)}%`;
            if (left <= 0) answer(null); // 夠鐘
        }, 100);
        const alive = () => id === this.round && !sent;
        switch (c.kind) {
            case "pharmacy": return this.pharmacy(c, answer, alive);
            case "computer": return this.computer(c, answer);
            case "mechanic": return this.mechanic(c, answer);
            case "smith": return this.smith(c, answer, alive, t0);
            case "sewing": return this.sewing(c, answer, alive);
        }
    }

    private canvas(ratio: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; w: number; h: number } {
        const w = Math.min(420, this.body.clientWidth || 420), h = Math.round(w * ratio);
        const cv = document.createElement("canvas");
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = w * dpr; cv.height = h * dpr;
        cv.style.cssText = `width:${w}px;height:${h}px;background:#1c1c28;border-radius:8px;touch-action:none;`;
        this.body.appendChild(cv);
        const g = cv.getContext("2d")!;
        g.scale(dpr, dpr);
        return { cv, g, w, h };
    }

    /** 記住閃動次序 */
    private pharmacy(c: Extract<Challenge, { kind: "pharmacy" }>, answer: (a: unknown) => void, alive: () => boolean): void {
        const got: number[] = [];
        let ready = false;
        const say = document.createElement("div");
        say.textContent = "留意…";
        say.style.margin = "10px 0";
        const rack = document.createElement("div");
        rack.style.cssText = "display:flex;justify-content:center;gap:10px;";
        const tubes = Array.from({ length: c.tubes }, (_, i) => {
            const t = document.createElement("div");
            t.style.cssText = `width:44px;height:130px;border:2px solid #aaa;border-top:none;border-radius:0 0 22px 22px;cursor:pointer;opacity:.45;
                background:linear-gradient(transparent 30%, ${TUBE_COLORS[i]} 30%);transition:opacity .08s,transform .08s;`;
            t.onpointerdown = () => {
                if (!ready || !alive()) return;
                flash(i, 150);
                got.push(i);
                say.textContent = `倒咗 ${got.length} / ${c.sequence.length}`;
                if (got[got.length - 1] !== c.sequence[got.length - 1] || got.length === c.sequence.length) answer(got);
            };
            rack.appendChild(t);
            return t;
        });
        const flash = (i: number, ms: number) => {
            tubes[i].style.opacity = "1"; tubes[i].style.transform = "translateY(-8px)";
            window.setTimeout(() => { tubes[i].style.opacity = ".45"; tubes[i].style.transform = ""; }, ms);
        };
        this.body.append(say, rack);
        c.sequence.forEach((t, k) => window.setTimeout(() => { if (alive()) flash(t, 380); }, 600 + k * 600));
        window.setTimeout(() => { if (alive()) { ready = true; say.textContent = "到你：順次序倒入試杯"; } }, 600 + c.sequence.length * 600);
    }

    /** 跟次序裝零件 */
    private computer(c: Extract<Challenge, { kind: "computer" }>, answer: (a: unknown) => void): void {
        const order: string[] = [];
        const list = document.createElement("div");
        list.style.cssText = "min-height:44px;margin:8px 0;color:#8f8;font-size:13px;";
        const pool = document.createElement("div");
        const nameOf = (id: string) => PC_PARTS.find((p) => p.id === id)!.name;
        const draw = () => {
            list.textContent = order.length ? order.map((id, i) => `${i + 1}. ${nameOf(id)}`).join("　") : "機箱係空嘅";
            pool.innerHTML = "";
            for (const id of c.parts) {
                if (order.includes(id)) continue;
                pool.appendChild(this.btn(nameOf(id), BTN_DARK, () => { order.push(id); draw(); if (order.length === c.parts.length) answer(order); }));
            }
            if (order.length) pool.appendChild(this.btn("拆返上一件", BTN, () => { order.pop(); draw(); }));
        };
        this.body.append(list, pool);
        draw();
    }

    /** 揀啱大細嘅齒輪接駁頭尾 */
    private mechanic(c: Extract<Challenge, { kind: "mechanic" }>, answer: (a: unknown) => void): void {
        const picked: number[] = [];
        const { g, w, h } = this.canvas(0.42);
        const total = c.start + c.gaps.reduce((s, v) => s + v, 0) + c.end;
        const k = Math.min((w - 16) / total, (h - 16) / 18);
        const x0 = (w - total * k) / 2 + c.start * k;
        const xs = [x0];
        for (const v of c.gaps) xs.push(xs[xs.length - 1] + v * k);
        const gear = (x: number, r: number, color: string, label: string) => {
            g.fillStyle = color;
            g.beginPath();
            const teeth = Math.max(8, r * 4);
            for (let i = 0; i < teeth * 2; i++) {
                const a = (i / (teeth * 2)) * Math.PI * 2, rr = r * k * (i % 2 ? 1 : 0.9);
                g.lineTo(x + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr);
            }
            g.fill();
            g.fillStyle = "#fff"; g.font = "12px sans-serif"; g.textAlign = "center"; g.fillText(label, x, h / 2 + 4);
        };
        const pool = document.createElement("div");
        const draw = () => {
            g.clearRect(0, 0, w, h);
            for (const x of xs) { g.fillStyle = "#666"; g.beginPath(); g.arc(x, h / 2, 3, 0, 7); g.fill(); }
            gear(xs[0], c.start, "#2e8b57", "Start");
            gear(xs[xs.length - 1], c.end, "#b03030", "End");
            picked.forEach((gi, i) => gear(xs[i + 1], c.gears[gi], "rgba(160,160,190,.75)", String(c.gears[gi])));
            // 軸同軸之間嘅距離 = 兩個齒輪半徑加埋
            g.fillStyle = "#aaa"; g.font = "11px sans-serif"; g.textAlign = "center";
            c.gaps.forEach((v, i) => g.fillText(`↔${v}`, (xs[i] + xs[i + 1]) / 2, h - 6));
            pool.innerHTML = `<div style="color:#aaa;font-size:12px;">齒輪（數字係半徑，Start 係 ${c.start}、End 係 ${c.end}）：</div>`;
            c.gears.forEach((r, i) => { if (!picked.includes(i) && picked.length < c.gaps.length - 1) pool.appendChild(this.btn(String(r), BTN_DARK, () => { picked.push(i); draw(); })); });
            if (picked.length) pool.appendChild(this.btn("拆返上一個", BTN_DARK, () => { picked.pop(); draw(); }));
            if (picked.length === c.gaps.length - 1) pool.appendChild(this.btn("開機", BTN, () => answer(picked)));
        };
        this.body.appendChild(pool);
        draw();
    }

    /** 指針行到中間就落鎚 */
    private smith(c: Extract<Challenge, { kind: "smith" }>, answer: (a: unknown) => void, alive: () => boolean, t0: number): void {
        const hits: number[] = [];
        let lockUntil = 0, flashUntil = 0, good = false;
        const { cv, g, w, h } = this.canvas(0.4);
        const hit = () => {
            const t = performance.now() - t0;
            if (!alive() || t < lockUntil) return;
            good = Math.abs(hammerPos(t, c.periodMs) - 0.5) <= c.window && (!hits.length || t - hits[hits.length - 1] >= 150);
            flashUntil = t + 200;
            if (!good) { lockUntil = t + 500; return; } // 揼歪咗要唞一唞
            lockUntil = t + 150;
            hits.push(Math.round(t));
            if (hits.length === c.nails) answer(hits);
        };
        const frame = () => {
            if (!alive()) return;
            const t = performance.now() - t0, pos = hammerPos(t, c.periodMs);
            g.clearRect(0, 0, w, h);
            const bx = 20, bw = w - 40, by = h - 36;
            g.fillStyle = "#444"; g.fillRect(bx, by, bw, 16);
            g.fillStyle = "#2e8b57"; g.fillRect(bx + bw * (0.5 - c.window), by, bw * c.window * 2, 16);
            g.fillStyle = "#fff"; g.fillRect(bx + bw * pos - 2, by - 6, 4, 28);
            for (let i = 0; i < c.nails; i++) { // 釘：揼咗嘅沉晒落去
                const x = 30 + ((w - 60) * (i + 0.5)) / c.nails, down = i < hits.length;
                g.fillStyle = "#8b5a2b"; g.fillRect(x - 14, h * 0.42, 28, 26);
                g.fillStyle = "#ccc"; g.fillRect(x - 2, h * 0.42 - (down ? 2 : 24), 4, down ? 2 : 24); g.fillRect(x - 6, h * 0.42 - (down ? 4 : 27), 12, 4);
            }
            if (t < flashUntil) { g.fillStyle = good ? "#8f8" : "#ff6666"; g.font = "bold 18px sans-serif"; g.textAlign = "center"; g.fillText(good ? "啪！" : "揼歪咗", w / 2, 22); }
            requestAnimationFrame(frame);
        };
        cv.onpointerdown = hit;
        this.onSpace = hit;
        const b = this.btn("落鎚（空白鍵）", BTN, () => {});
        b.onclick = null;
        b.onpointerdown = hit;
        this.body.append(document.createElement("br"), b);
        requestAnimationFrame(frame);
    }

    /** 沿住路線車衫 */
    private sewing(c: Extract<Challenge, { kind: "sewing" }>, answer: (a: unknown) => void, alive: () => boolean): void {
        const { cv, g, w, h } = this.canvas(0.8);
        const pts: [number, number][] = [];
        let on = false;
        const X = (x: number) => x * w, Y = (y: number) => (y - 0.1) * w; // 橫直同一比例，出界距離先啱
        const line = (list: [number, number][]) => { g.beginPath(); list.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); };
        const draw = () => {
            g.clearRect(0, 0, w, h);
            g.lineJoin = g.lineCap = "round";
            g.setLineDash([]); g.strokeStyle = "#35506b"; g.lineWidth = c.tol * 2 * w; line(c.path);
            g.setLineDash([6, 6]); g.strokeStyle = "#cde"; g.lineWidth = 1.5; line(c.path);
            g.setLineDash([]); g.strokeStyle = "#FFD700"; g.lineWidth = 3; if (pts.length) line(pts);
            const dot = ([x, y]: [number, number], col: string) => { g.fillStyle = col; g.beginPath(); g.arc(X(x), Y(y), 9, 0, 7); g.fill(); };
            dot(c.path[0], "#2ecc71"); dot(c.path[c.path.length - 1], "#e74c3c");
        };
        const at = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / w, (e.clientY - r.top) / w + 0.1]; };
        const push = (p: [number, number]) => {
            // 拖得快會跳點：補返中間嘅點
            const last = pts[pts.length - 1] ?? p;
            const n = Math.max(1, Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / 0.015));
            for (let i = 1; i <= n; i++) pts.push([last[0] + ((p[0] - last[0]) * i) / n, last[1] + ((p[1] - last[1]) * i) / n]);
        };
        cv.onpointerdown = (e) => {
            const p = at(e);
            if (!alive() || Math.hypot(p[0] - c.path[0][0], p[1] - c.path[0][1]) > c.tol * 1.3) return;
            cv.setPointerCapture(e.pointerId);
            on = true; pts.length = 0; push(p); draw();
        };
        cv.onpointermove = (e) => {
            if (!on || !alive()) return;
            const from = pts.length;
            push(at(e));
            draw();
            const end = c.path[c.path.length - 1], p = pts[pts.length - 1];
            if (pts.slice(from).some((q) => distToPath(q[0], q[1], c.path) > c.tol)) { on = false; answer(null); } // 出界
            else if (Math.hypot(p[0] - end[0], p[1] - end[1]) < c.tol * 0.8) { on = false; answer(pts); }
        };
        cv.onpointerup = () => { if (on && alive()) { on = false; answer(null); } }; // 鬆手＝斷線
        draw();
    }
}
