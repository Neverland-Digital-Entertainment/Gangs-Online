/**
 * 原裝特技同神打介面
 * - 畫面底快捷鍵：數字鍵 1–9、0（或者原裝 F1–F10）出特技；上面條係特技棒
 * - 未打人／未儲滿就撳：先記住，一打到、一滿就出（原裝右掣預選特技）
 * - 技能頁「特技」：改快捷鍵、請神上身
 * 規則見 shared/original/moves.ts、spirit.ts；真正結果由伺服器決定
 */
import { Room } from "colyseus.js";
import * as BABYLON from "@babylonjs/core";
import { AdvancedDynamicTexture, InputText } from "@babylonjs/gui";
import {
    MOVES, MOVE_RULES, MoveDef, moveDef, canUseMove, movePower, weaponSkillOf, normalPoses, FACILITIES, DOJO_NAMES, DojoMaster,
    SPIRITS, SPIRIT_RULES, INCENSE, TALISMAN, describeSpirit, spiritChance, spiritDef, originalItem, isRanged, loadedAmmo,
} from "@gangs-online/shared";
import { skillStore } from "./skillStore";
import { CombatAnimator } from "../systems/CombatAnimator";

const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:3px 9px;margin:2px;cursor:pointer;font-size:12px;`;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const keyName = (slot: number) => String((slot + 1) % 10);
/** 普通攻擊：伺服器計完先通知，所以起手快啲 */
const HIT_WINDUP = 130, HIT_GAP = 260;

export class OriginalSpecialsUI {
    learned: number[] = [];
    slots: number[] = Array(MOVE_RULES.SLOTS).fill(0);
    private fullAt = 0;
    private barTotal = 1;
    private spiritUntil = 0;
    private armed = 0;         // 記住咗等緊出嘅特技
    private lastSent = 0;
    version = 0;

    private bar: HTMLDivElement;
    private fill!: HTMLDivElement;
    private key = "";

    constructor(private room: Room, private animator: CombatAnimator, private floatText: (id: string, text: string, color: string, size: number) => void) {
        this.bar = document.createElement("div");
        const phone = window.innerWidth < 600; // 手機：靠左下角，避開右下角嘅掣
        this.bar.style.cssText = `display:none;position:fixed;z-index:898;
            ${phone ? "bottom:8px;left:8px;max-width:calc(100vw - 134px);box-sizing:border-box;" : "bottom:34px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 16px);"}background:rgba(0,0,0,0.6);border:1px solid #7a6410;border-radius:8px;padding:4px 6px;
            font-family:"Microsoft JhengHei",sans-serif;user-select:none;`;
        document.body.appendChild(this.bar);
        this.bar.addEventListener("pointerdown", (e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>("[data-slot]");
            if (el) { e.preventDefault(); this.press(Number(el.dataset.slot)); }
        });

        room.onMessage("specials", (m: any) => {
            this.learned = m?.learned ?? [];
            this.slots = m?.slots ?? this.slots;
            this.fullAt = Date.now() + (m?.barLeft ?? 0);
            this.barTotal = Math.max(1, m?.barTotal ?? 1);
            this.spiritUntil = m?.spirit ? Date.now() + (m?.spiritLeft ?? 0) : 0;
            this.version++;
        });
        room.onMessage("special", (m: { from: string; to: string; id: number }) => this.onSpecial(m));
        room.onMessage("combatText", (m: { targetId: string; from?: string }) => this.onHit(m));
        room.send("specials");

        window.addEventListener("keydown", (e) => this.onKey(e));
        window.setInterval(() => this.tick(), 100);
    }

    private me(): any { return (this.room.state as any).players?.get(this.room.sessionId); }

    /** 而家當揸緊邊把武器（鎗冇子彈 = 空手；同伺服器 activeWeaponId 一樣） */
    private weapon(p: any): string | undefined {
        const id = p?.equipment?.get?.("weapon")?.baseId;
        return id && !(isRanged(id) && !loadedAmmo(p)) ? id : undefined;
    }

    // ==================== 出招 ====================

    private onKey(e: KeyboardEvent): void {
        const el = document.activeElement;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.typing()) return;
        const f = /^F(\d+)$/.exec(e.key);
        const slot = f ? Number(f[1]) - 1 : /^[0-9]$/.test(e.key) ? (Number(e.key) + 9) % 10 : -1;
        if (slot < 0 || slot >= MOVE_RULES.SLOTS || !this.slots[slot]) return; // 冇擺招就唔好搶瀏覽器嘅 F 鍵
        e.preventDefault();
        this.press(slot);
    }

    /** 聊天框係 Babylon GUI 輸入框 */
    private typing(): boolean {
        return !!BABYLON.EngineStore.LastCreatedScene?.textures.some((t) => t instanceof AdvancedDynamicTexture && t.focusedControl instanceof InputText);
    }

    private press(slot: number): void {
        const id = this.slots[slot];
        if (!id) return;
        this.armed = this.armed === id ? 0 : id;
        this.tick();
    }

    /** 記住咗嘅特技：打緊人而且儲滿就出 */
    private fire(p: any): void {
        if (!this.armed) return;
        if (!(p.inCombatWith || p.inCombatWithEnemy) || this.fullAt > Date.now() || Date.now() - this.lastSent < 700) return;
        this.lastSent = Date.now();
        this.room.send("special", { id: this.armed });
        this.armed = 0;
    }

    private onSpecial(m: { from: string; to: string; id: number }): void {
        const def = moveDef(m.id);
        if (!def) { if (m.id === 315) this.animator.play(m.from, ["pray"], { windup: SPIRIT_RULES.CAST_MS - 300, gap: 300 }); return; }
        const p = (this.room.state as any).players?.get(m.from);
        this.animator.play(m.from, def.steps, { targetId: m.to, twoHanded: this.twoHanded(this.weapon(p)) });
        this.floatText(m.from, `${def.name}！`, "#ffd84a", 18);
    }

    private twoHanded(weapon: string | undefined): boolean {
        return canUseMove(327, weapon) || canUseMove(319, weapon);
    }

    /** 普通攻擊：出招嗰個做一下動作 */
    private onHit(m: { targetId: string; from?: string }): void {
        if (!m.from || this.animator.busy(m.from)) return;
        const p = (this.room.state as any).players?.get(m.from);
        const weapon = this.weapon(p);
        const poses = normalPoses(weapon);
        this.animator.play(m.from, [poses[Math.floor(Math.random() * poses.length)]], { targetId: m.targetId, windup: HIT_WINDUP, gap: HIT_GAP, twoHanded: this.twoHanded(weapon) });
    }

    // ==================== 快捷鍵列 ====================

    private tick(): void {
        const p = this.me();
        if (!p) return;
        this.fire(p);
        const used = this.slots.map((id, i) => ({ i, def: moveDef(id) })).filter((x) => x.def) as { i: number; def: MoveDef }[];
        const show = used.length > 0 && !p.driving && !p.riding && !p.inPrison;
        this.bar.style.display = show ? "block" : "none";
        // 「按 E」提示要企喺快捷鍵列上面（OriginalEconomyUI 讀呢個數）
        document.documentElement.style.setProperty("--hotbar", show ? `${Math.round(window.innerHeight - this.bar.getBoundingClientRect().top)}px` : "0px");
        if (!show) return;
        const w = this.weapon(p);
        const full = this.fullAt <= Date.now();
        const key = [this.slots.join(), w, this.armed, full, p.level].join("|");
        if (key !== this.key) {
            this.key = key;
            this.bar.innerHTML = `<div title="特技棒：滿咗先出得特技" style="height:6px;background:#333;border-radius:3px;overflow:hidden;margin-bottom:4px;"><div data-fill style="height:100%;"></div></div>
                <div style="display:flex;gap:4px;justify-content:center;flex-wrap:wrap;">` + used.map(({ i, def }) => {
                const ok = canUseMove(def.id, w) && p.level >= def.lv;
                const on = this.armed === def.id;
                return `<button data-slot="${i}" title="${esc(def.combo)}${ok ? "" : "（而家揸嘅武器用唔到）"}" style="cursor:pointer;min-width:44px;max-width:76px;padding:3px 5px;border-radius:5px;font-size:11px;line-height:1.25;
                    border:1px solid ${on ? "#fff" : ok ? "#FFD700" : "#555"};background:${on ? "#a06a00" : ok && full ? "#4a3b00" : "#222"};color:${ok ? "#ffe9a0" : "#777"};">
                    <span style="color:#aaa;font-size:10px;">${keyName(i)}</span><br>${esc(def.name)}</button>`;
            }).join("") + `</div>`;
            this.fill = this.bar.querySelector<HTMLDivElement>("[data-fill]")!;
        }
        const pct = full ? 100 : Math.max(0, 100 - ((this.fullAt - Date.now()) / this.barTotal) * 100);
        this.fill.style.width = `${pct}%`;
        this.fill.style.background = full ? "#ffcf33" : "#b0722a";
    }

    // ==================== 技能頁「特技」 ====================

    /** 狀態欄一行：神靈上緊身 */
    spiritText(p: any): string {
        const s = spiritDef(p?.spirit);
        if (!s) return "";
        const left = Math.max(0, Math.round((this.spiritUntil - Date.now()) / 1000));
        return `${s.name}上身　${describeSpirit(s)}　${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    }

    /** 有變先要重畫 */
    panelKey(p: any): string { return [this.version, this.weapon(p), p.spirit, p.level].join(); }

    panelHtml(p: any, bag: Map<string, number>): string {
        const w = this.weapon(p);
        const lvOf = skillStore.skills[weaponSkillOf(w)].lv;
        const mine = MOVES.filter((m) => this.learned.includes(m.id));
        const rows = mine.map((m) => {
            const ok = canUseMove(m.id, w);
            const at = this.slots.indexOf(m.id);
            const opts = `<option value="-1">冇</option>` + this.slots.map((id, i) => `<option value="${i}" ${i === at ? "selected" : ""}>${keyName(i)}${id && i !== at ? `（換走${esc(moveDef(id)?.name)}）` : ""}</option>`).join("");
            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #333;">
                <span><b>${esc(m.name)}</b> <span style="font-size:11px;color:${ok ? "#8f8" : "#ff8866"};">${ok ? "用得" : "武器唔啱"}</span><br>
                <span style="color:#aaa;font-size:11px;">${esc(m.combo)}　傷害 +${movePower(m, lvOf)}${m.area ? "　打一群人" : ""}</span></span>
                <label style="white-space:nowrap;font-size:11px;color:#aaa;">快捷鍵 <select data-move="${m.id}" style="width:58px;background:#222;color:#FFD700;border:1px solid #666;border-radius:4px;padding:2px;">${opts}</select></label></div>`;
        }).join("");
        const have = (id: string) => bag.get(id) ?? 0;
        const mark = (id: string) => `<span style="color:${have(id) ? "#8f8" : "#ff6666"}">${esc(originalItem(id)?.name)} ×${have(id)}</span>`;
        const chance = Math.round(spiritChance(skillStore.skills.spirit.lv) * 100);
        return `<div style="color:#aaa;font-size:11px;">打緊人嗰陣撳數字鍵（或者 F1–F10）出特技；特技棒滿咗先出得，耐力越高儲得越快。未滿或者未開打都可以先撳定，一得就會出。</div>
            ${rows || `<div style="padding:8px 0;">未學識特技。去武館搵師傅學：</div>`}
            <div style="color:#888;font-size:11px;padding:6px 0;">${FACILITIES.filter((f) => f.kind === "dojo").map((f) => `${esc(f.name)}：${esc(MASTER_WHERE[f.master!])}`).join("<br>")}</div>
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid #7a6410;"><b style="color:#FFD700;">神打</b>　Lv ${skillStore.skills.spirit.lv}　成功率 ${chance}%
                <div style="font-size:11px;margin:3px 0;">每次要 ${mark(INCENSE)}、${mark(TALISMAN)}，同嗰位神靈嘅像（唔會用咗）；廟祝有得賣</div>
                ${SPIRITS.map((s) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #333;">
                    <span><b style="color:${s.color}">${s.name}</b> <span style="font-size:11px;">${mark(s.statue)}</span><br><span style="color:#aaa;font-size:11px;">${describeSpirit(s)}　${SPIRIT_RULES.DURATION_MS / 60_000} 分鐘</span></span>
                    <button data-pray="${s.id}" style="${BTN}${have(INCENSE) && have(TALISMAN) && have(s.statue) && p.spirit !== s.id ? "" : "opacity:.4;"}">${p.spirit === s.id ? "上緊身" : "請神"}</button></div>`).join("")}</div>`;
    }

    bindPanel(panel: HTMLElement): void {
        panel.querySelectorAll<HTMLSelectElement>("select[data-move]").forEach((s) => {
            s.onchange = () => {
                const id = Number(s.dataset.move), to = Number(s.value);
                s.blur();
                if (to < 0) this.room.send("moveSlot", { slot: this.slots.indexOf(id), id: 0 });
                else this.room.send("moveSlot", { slot: to, id });
            };
        });
        panel.querySelectorAll<HTMLButtonElement>("button[data-pray]").forEach((b) => {
            b.onclick = () => { b.blur(); this.room.send("spiritPray", { id: b.dataset.pray }); };
        });
    }

    // ==================== 武館 ====================

    dojoHtml(p: any, master: DojoMaster): string {
        return `<div style="color:#aaa;font-size:12px;">${DOJO_NAMES[master]}：俾學費就教你。${master === "fist" ? "門口有唔同級數嘅弟子俾你練功，打低咗五分鐘後返嚟。" : ""}</div>
            <div style="margin:4px 0;">現金 <b>$${Number(p.money).toLocaleString()}</b>　等級 <b>${p.level}</b></div>` +
            MOVES.filter((m) => m.master === master).map((m) => {
                const known = this.learned.includes(m.id);
                const lvOk = p.level >= m.lv, cash = p.money >= m.price;
                return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #333;">
                    <span><b>${esc(m.name)}</b> <span style="font-size:11px;color:${lvOk ? "#888" : "#ff6666"}">Lv${m.lv}</span><br>
                    <span style="color:#aaa;font-size:11px;">${esc(m.combo)}　傷害 +${movePower(m)}${m.area ? "　打一群人" : ""}<br>${esc(weaponText(m))}</span></span>
                    <span style="white-space:nowrap;text-align:right;">${known ? `<span style="color:#8f8;">已學識</span>` : `<span style="color:${cash ? "inherit" : "#ff6666"}">$${m.price.toLocaleString()}</span><br>
                    <button data-learn="${m.id}" style="${BTN}${lvOk && cash ? "" : "opacity:.4;"}">學</button>`}</span></div>`;
            }).join("");
    }

    dojoKey(p: any): string { return [this.version, p.money, p.level].join(); }

    bindDojo(panel: HTMLElement): void {
        panel.querySelectorAll<HTMLButtonElement>("button[data-learn]").forEach((b) => {
            b.onclick = () => { b.blur(); this.room.send("moveLearn", { id: Number(b.dataset.learn) }); };
        });
    }
}

/** 武館喺邊（介面用） */
const MASTER_WHERE: Record<DojoMaster, string> = {
    fist: "南邊橫街（西）", blade: "上海街（北）", heavy: "通菜街（北）", gun: "彌敦道（南）巴士站附近",
};

/** 呢招用咩武器（介面用） */
function weaponText(m: MoveDef): string {
    if (m.master === "fist") return "空手、手套、爪、拳套";
    if (m.master === "gun") return m.id === 346 ? "手鎗（每下一發子彈）" : m.id === 347 ? "機鎗（每下一發子彈）" : m.id === 348 ? "散彈鎗（每下一發子彈）" : "弩（每下一支箭）";
    if (m.id === 319) return "長棍";
    if (m.id === 351) return "刀、斧、短棒、匕首";
    return m.master === "heavy" ? "雙手武器（大刀、大斧、大鎚）" : "單手刀、斧、棒";
}
