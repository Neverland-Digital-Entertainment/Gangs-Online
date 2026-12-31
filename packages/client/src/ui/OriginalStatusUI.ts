/**
 * 原裝狀態欄、物品欄 + 戰鬥字
 *
 * - Q 鍵（原裝 Alt+Q）或者 HUD「角色」掣：狀態欄
 *   等級、HP、氣、經驗、現金、負重、五項屬性（有能力點數時可以「+」分配）、六個裝備位（可以卸下）
 * - W 鍵（原裝 Alt+W）：物品欄——原裝物品顯示分類、屬性、等級要求、重量；可以使用、裝備、丟棄
 * - 伺服器 combatText：喺目標頭頂彈出扣血、Miss、會心
 *
 * DOM 做法同 CoreSystemsUI 一樣；聊天輸入框 focus 時唔觸發快捷鍵。
 */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import {
    attackPower, defencePower, maxWeight, CombatStats,
    originalItem, equipSlotOf, describeStats, weightOf, EQUIP_SLOTS, EQUIP_SLOT_NAMES, OriginalItem,
    citizenTitle, professionTitle, PROFESSION_NAMES, joinQuestHints,
    isRanged, isFirearm, loadedAmmo, attackRangeOf, roundsPerBox, skillAttackPct, spiritDef, LAPTOP,
} from "@gangs-online/shared";
import { skillStore, groupBag } from "./skillStore";

const TAP = `color:#888;font-size:11px;cursor:pointer;`;
const PANEL_BASE = `
    display: none; position: fixed; top: 60px; background: rgba(10, 10, 15, 0.94);
    border: 2px solid #FFD700; border-radius: 10px; padding: 14px 16px; color: #eee;
    font-family: "Microsoft JhengHei", sans-serif; font-size: 13px; z-index: 900;
    max-height: 78vh; overflow-y: auto; box-sizing: border-box; max-width: calc(100vw - 16px);
`;
const BTN = `
    background: #FFD700; color: #000; border: none; border-radius: 4px; padding: 1px 6px;
    margin-left: 4px; cursor: pointer; font-size: 12px;
`;
const BTN_DARK = `
    background: #333; color: #FFD700; border: 1px solid #FFD700; border-radius: 4px; padding: 0 6px;
    margin-left: 4px; cursor: pointer; font-size: 12px;
`;

const STATS: { key: "str" | "sta" | "sc" | "parry" | "force"; label: string }[] = [
    { key: "str", label: "攻擊力" },
    { key: "sta", label: "防守力" },
    { key: "sc", label: "命中" },
    { key: "parry", label: "敏捷" },
    { key: "force", label: "爆炸力" },
];

const esc = (s: unknown): string =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

type Locate = (id: string) => BABYLON.Vector3 | null;

export class OriginalStatusUI {
    private statusPanel: HTMLDivElement;
    private invPanel: HTMLDivElement;
    private timer: number | null = null;
    /** 神打上緊身嘅一行字（OriginalSpecialsUI 提供） */
    spiritText?: (p: any) => string;
    onSkills: (() => void) | null = null;   // 開技能頁
    onLaptop: () => void = () => {};        // 手提電腦開機

    constructor(
        private room: Room,
        private scene: BABYLON.Scene,
        private camera: BABYLON.Camera,
        private locate: Locate,
    ) {
        this.statusPanel = this.makePanel("left: max(8px, min(20px, 100vw - 352px)); width: 336px;");
        this.invPanel = this.makePanel("left: max(8px, min(340px, 100vw - 432px)); width: 416px;");

        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            if (e.key === "q" || e.key === "Q") this.toggle();
            if (e.key === "w" || e.key === "W") this.toggleInventory();
            // 原裝 Alt+Z：行／跑切換（跑步兩倍速、扣氣）
            if (e.key === "z" || e.key === "Z") this.room.send("setRun", { on: !this.me()?.running });
        });

        this.prepareTracers();
        room.onMessage("shot", (m: { from: string; to: string }) => this.showShot(m.from, m.to));
        room.onMessage("combatText", (m: { targetId: string; text: string }) => this.showCombatText(m.targetId, m.text));
    }

    private makePanel(css: string): HTMLDivElement {
        const p = document.createElement("div");
        p.style.cssText = PANEL_BASE + css;
        document.body.appendChild(p);
        // 手機冇鍵盤：㩒標題列嘅字就開關
        p.addEventListener("click", (e) => {
            const which = (e.target as HTMLElement).closest<HTMLElement>("[data-panel]")?.dataset.panel;
            if (which === "status") this.toggle();
            if (which === "inv") this.toggleInventory();
            if (which === "skills") this.onSkills?.();
        });
        return p;
    }

    toggle(): void {
        this.flip(this.statusPanel);
    }

    toggleInventory(): void {
        this.flip(this.invPanel);
    }

    private flip(panel: HTMLDivElement): void {
        panel.style.display = panel.style.display === "none" ? "block" : "none";
        const anyOpen = this.statusPanel.style.display !== "none" || this.invPanel.style.display !== "none";
        if (anyOpen && this.timer === null) {
            this.render();
            this.timer = window.setInterval(() => this.render(), 500);
        } else if (!anyOpen && this.timer !== null) {
            window.clearInterval(this.timer);
            this.timer = null;
        }
        if (anyOpen) this.render();
    }

    private me(): any {
        return (this.room.state as any).players?.get(this.room.sessionId);
    }

    private render(): void {
        const p = this.me();
        if (!p) return;
        if (this.statusPanel.style.display !== "none") this.renderStatus(p);
        if (this.invPanel.style.display !== "none") this.renderInventory(p);
    }

    /** 背包 + 裝備總重 */
    private carried(p: any): number {
        let w = 0;
        p.inventory?.forEach((it: any) => { w += weightOf(it?.baseId); });
        p.equipment?.forEach((it: any) => { w += weightOf(it?.baseId); });
        return w;
    }

    /** 同伺服器 OriginalCombat.playerStats 一樣嘅計法（顯示用） */
    private stats(p: any): CombatStats {
        const s: CombatStats = { level: p.level, str: p.str, sta: p.sta, sc: p.sc, parry: p.parry, force: p.force };
        let hasWeapon = false;
        p.equipment?.forEach((it: any, slot: string) => {
            const d = originalItem(it?.baseId);
            if (!d) return;
            if (slot === "weapon") {
                hasWeapon = true;
                s.weaAtk = (s.weaAtk ?? 0) + (d.atk ?? 0); s.weaDef = (s.weaDef ?? 0) + (d.def ?? 0);
            } else {
                s.eqAtk = (s.eqAtk ?? 0) + (d.atk ?? 0); s.eqDef = (s.eqDef ?? 0) + (d.def ?? 0);
            }
        });
        if (!hasWeapon) s.weaAtk = p.attackBonus || 0;
        // 自製藥、武器技能（同伺服器 playerStats 一樣）
        const pill = skillStore.pill;
        if (pill && pill.until > Date.now()) { s[pill.up] *= 1 + pill.pct / 100; s[pill.down] *= 1 - pill.pct / 100; }
        const wid = p.equipment?.get("weapon")?.baseId;
        s.atkPct = skillAttackPct(skillStore.skills, isRanged(wid) && !loadedAmmo(p) ? undefined : wid);
        // 神打（同伺服器 playerStats 一樣）
        const god = spiritDef(p.spirit);
        if (god) { s.atkPct += god.atk; s.defPct = god.def; s.parry *= 1 + god.parry / 100; }
        // 鎗、弩：計埋子彈；冇子彈就當赤手空拳
        if (isRanged(p.equipment?.get("weapon")?.baseId)) {
            const ammo = loadedAmmo(p);
            if (ammo) { s.weaAtk = (s.weaAtk ?? 0) + (ammo.def.atk ?? 0); s.atkPct += ammo.def.atk2 ?? 0; } else s.weaAtk = 0;
        }
        return s;
    }

    private row(label: string, value: string): string {
        return `<div style="display:flex;justify-content:space-between;margin:3px 0;"><span style="color:#aaa;white-space:nowrap;padding-right:10px;">${label}</span><span style="text-align:right;">${value}</span></div>`;
    }

    /** 短暫效果：自製藥、中毒 */
    private effects(): string {
        const left = (until: number) => { const s = Math.max(0, Math.round((until - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
        const label = (k: string) => STATS.find((x) => x.key === k)?.label ?? k;
        const { pill, poison } = skillStore;
        const god = this.spiritText?.(this.me());
        return (god ? this.row("神打", god) : "") + (pill && pill.until > Date.now() ? this.row("自製藥", `${label(pill.up)} +${pill.pct}%　${label(pill.down)} −${pill.pct}%　${left(pill.until)}`) : "")
            + (poison && poison.until > Date.now() ? this.row("中毒", `<span style="color:#ff6666">每秒扣 HP ${poison.pct}%　${left(poison.until)}</span>`) : "");
    }

    private renderStatus(p: any): void {
        const st = this.stats(p);
        const statRows = STATS.map(({ key, label }) => `
            <div style="display:flex;justify-content:space-between;align-items:center;margin:4px 0;">
              <span style="color:#aaa">${label}</span>
              <span>${p[key]}${p.statPoints > 0 ? `<button data-stat="${key}" style="${BTN}">+</button>` : ""}</span>
            </div>`).join("");
        const equipRows = EQUIP_SLOTS.map((slot) => {
            const it = p.equipment?.get(slot);
            const d = originalItem(it?.baseId);
            const value = it
                ? `${esc(it.name)}${d ? ` <span style="color:#888">${esc(describeStats(d))}</span>` : ""}<button data-unequip="${slot}" style="${BTN_DARK}">卸下</button>`
                : `<span style="color:#555">—</span>`;
            return this.row(EQUIP_SLOT_NAMES[slot], value);
        }).join("");
        const weaponId = p.equipment?.get("weapon")?.baseId;
        const ammo = isRanged(weaponId) ? loadedAmmo(p) : null;
        const ammoRow = isRanged(weaponId)
            ? this.row("子彈", ammo ? `${esc(ammo.def.name)}　剩 <b>${ammo.rounds}</b> 發（射程 ${attackRangeOf(p)} 米）` : `<b style="color:#ff6666">冇子彈，當赤手空拳</b>`)
            : "";
        const limit = maxWeight(p.level, p.str);
        const carried = this.carried(p);
        this.statusPanel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <b style="color:#FFD700;font-size:15px;">狀態</b><span style="${TAP}"><span data-panel="status" style="padding:6px;">Q 關閉</span><span data-panel="inv" style="padding:6px;">W 物品</span><span data-panel="skills" style="padding:6px;">S 技能</span></span>
            </div>
            ${this.row("等級", `Lv ${p.level}`)}
            ${this.row("生命值", `${Math.round(p.hp)} / ${p.maxHp}`)}
            ${this.row("氣", `${Math.round(p.vp)} / ${p.maxVp}`)}
            ${this.row("經驗", `${p.xp} / ${p.maxXp}`)}
            ${this.row("現金", `$${p.money}`)}
            ${this.row("職業", `${PROFESSION_NAMES[(p.role || "citizen") as keyof typeof PROFESSION_NAMES] ?? p.role}${p.society ? `（${esc(p.society)}）` : ""}`)}
            ${this.row("稱號", professionTitle(p.role || "citizen", p.rank ?? 0, citizenTitle(p.moral ?? 0)))}
            ${this.row("善惡值", `<span style="color:${(p.moral ?? 0) < 0 ? "#ff6666" : "#eee"}">${p.moral ?? 0}</span>${p.evilValue > 0 ? ` <b style="color:#ff4444">通緝中</b>` : ""}`)}
            ${this.row("負重", `<span style="color:${carried > limit ? "#ff6666" : "#eee"}">${carried} / ${limit}</span>`)}
            <hr style="border-color:#444;margin:8px 0;">
            ${statRows}
            ${this.row("能力點數", `<b style="color:${p.statPoints > 0 ? "#FFD700" : "#eee"}">${p.statPoints}</b>`)}
            ${this.row("實際攻擊", attackPower(st).toFixed(0))}
            ${this.row("實際防守", defencePower(st).toFixed(0))}
            ${this.effects()}
            <hr style="border-color:#444;margin:8px 0;">
            <b style="color:#FFD700;">裝備</b>
            ${equipRows}
            ${ammoRow}
            ${this.questSection(p)}
        `;
        this.statusPanel.querySelectorAll<HTMLButtonElement>("button[data-stat]").forEach((b) => {
            b.onclick = () => this.room.send("allocateStat", { stat: b.dataset.stat, amount: 1 });
        });
        this.statusPanel.querySelectorAll<HTMLButtonElement>("button[data-unequip]").forEach((b) => {
            b.onclick = () => this.room.send("unequipItem", { slot: b.dataset.unequip });
        });
        this.statusPanel.querySelectorAll<HTMLButtonElement>("button[data-quest]").forEach((b) => {
            b.onclick = () => this.room.send("acceptQuest", b.dataset.quest);
        });
        this.statusPanel.querySelectorAll<HTMLButtonElement>("button[data-qact]").forEach((b) => {
            b.onclick = () => this.room.send(b.dataset.qact === "done" ? "completeQuest" : "abandonQuest");
        });
    }

    /** 任務進度；市民未有任務就列原裝轉職任務（入會要親身去搵社團大佬、投考警隊） */
    private questSection(p: any): string {
        const q = p.activeQuest;
        if (q && q.id) {
            return `<hr style="border-color:#444;margin:8px 0;"><b style="color:#FFD700;">任務</b>
                ${this.row(esc(q.name), `${q.currentCount} / ${q.requiredCount}`)}
                <div style="text-align:right;">${q.completed ? `<button data-qact="done" style="${BTN}">交任務</button>` : ""}
                <button data-qact="quit" style="${BTN_DARK}">放棄</button></div>`;
        }
        if ((p.role || "citizen") !== "citizen") return "";
        const rows = joinQuestHints().map((h) =>
            `<div style="margin:3px 0;">入會：${esc(h.society)}　<span style="color:#aaa;">去${esc(h.where)}搵${esc(h.npc)}</span></div>`).join("");
        return `<hr style="border-color:#444;margin:8px 0;"><b style="color:#FFD700;">轉職（轉咗唔可以再轉）</b>${rows}
            <div style="display:flex;justify-content:space-between;margin:3px 0;"><span>投考警隊</span><button data-quest="tb_join_police" style="${BTN}">接受</button></div>`;
    }

    private renderInventory(p: any): void {
        const rows: string[] = [];
        groupBag(p, (x) => { const d = originalItem(x.baseId); return !!d && !equipSlotOf(d) && !roundsPerBox(d.id); }).forEach(({ it, index: i, count }) => {
            const d: OriginalItem | undefined = originalItem(it.baseId);
            const buttons: string[] = [];
            if (d?.style === 1 || (!d && it.type === "consumable")) buttons.push(`<button data-use="${i}" style="${BTN}">使用</button>`);
            if (d && equipSlotOf(d)) buttons.push(`<button data-equip="${i}" style="${BTN}">裝備</button>`);
            if (it.baseId === LAPTOP) buttons.push(`<button data-boot="${i}" style="${BTN}">開機</button>`);
            buttons.push(`<button data-drop="${i}" style="${BTN_DARK}">丟棄</button>`);
            const tooLow = d?.lv && d.lv > p.level;
            const info = d
                ? `<span style="color:#888">${esc(d.cat)}${d.lv ? `・<span style="color:${tooLow ? "#ff6666" : "#888"}">Lv${d.lv}</span>` : ""}・重 ${d.heavy ?? 0}</span><br><span style="color:#aaa;font-size:12px">${esc(describeStats(d) || d.desc)}</span>`
                : `<span style="color:#888">${esc(it.type)}</span>`;
            rows.push(`
              <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #333;">
                <div><b>${esc(it.name)}</b>${count > 1 ? ` <b style="color:#FFD700">×${count}</b>` : ""}${roundsPerBox(it.baseId) ? ` <span style="color:#FFD700">剩 ${it.value} 發</span>` : ""} ${info}</div>
                <div style="white-space:nowrap;">${buttons.join("")}</div>
              </div>`);
        });
        this.invPanel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <b style="color:#FFD700;font-size:15px;">物品欄</b>
              <span style="${TAP}">負重 ${this.carried(p)} / ${maxWeight(p.level, p.str)}<span data-panel="inv" style="padding:6px 0 6px 10px;">W 關閉</span></span>
            </div>
            ${rows.join("") || `<div style="color:#666">背包係空嘅</div>`}
        `;
        const bind = (attr: string, send: (i: number) => void) =>
            this.invPanel.querySelectorAll<HTMLButtonElement>(`button[${attr}]`).forEach((b) => {
                b.onclick = () => send(Number(b.getAttribute(attr)));
            });
        bind("data-boot", () => { this.toggleInventory(); this.onLaptop(); });
        bind("data-use", (i) => this.room.send("useItem", i));
        bind("data-equip", (i) => this.room.send("equipItem", { index: i }));
        bind("data-drop", (i) => this.room.send("dropItem", { index: i }));
    }

    private tracers = new Map<boolean, BABYLON.Mesh>();   // 光線樣板：true = 火器，false = 箭

    /** 樣板同 shader 入場就整好：shader 要編譯，等到開第一鎗先整會睇唔到 */
    private prepareTracers(): void {
        for (const firearm of [true, false]) {
            // 用細長盒、位置寫喺 mesh.position：世界座標好大，直接寫入頂點會唔準
            const tpl = BABYLON.MeshBuilder.CreateBox("shotTemplate", { size: 1 }, this.scene);
            const m = new BABYLON.StandardMaterial("shotMat", this.scene);
            m.disableLighting = true;
            m.emissiveColor = firearm ? new BABYLON.Color3(1, 0.85, 0.3) : new BABYLON.Color3(0.55, 0.4, 0.25);
            tpl.material = m;
            tpl.isPickable = false;
            tpl.setEnabled(false);
            m.forceCompilation(tpl);
            this.tracers.set(firearm, tpl);
        }
    }

    /** 遠程武器：由開火嗰個畫一條短光線去目標（0.15 秒） */
    private showShot(from: string, to: string): void {
        const a = this.locate(from), b = this.locate(to);
        if (!a || !b) return;
        const firearm = isFirearm((this.room.state as any).players?.get(from)?.equipment?.get("weapon")?.baseId);
        const tpl = this.tracers.get(firearm)!;
        const up = new BABYLON.Vector3(0, 1.9, 0);
        const p0 = a.add(up), p1 = b.add(up);
        const shot = tpl.clone("shot");
        shot.setEnabled(true);
        shot.isPickable = false;
        shot.position = BABYLON.Vector3.Center(p0, p1);
        shot.scaling.set(0.07, 0.07, BABYLON.Vector3.Distance(p0, p1));
        shot.lookAt(p1);
        window.setTimeout(() => shot.dispose(), 150);
    }

    /** 喺目標頭頂彈出戰鬥字，1 秒內向上飄同淡出 */
    /** 頭頂彈字；有 style 就唔跟扣血顏色（例如特技名） */
    showCombatText(targetId: string, text: string, style?: { color: string; size: number }): void {
        const pos = this.locate(targetId);
        if (!pos) return;
        const engine = this.scene.getEngine();
        const screen = BABYLON.Vector3.Project(
            pos.add(new BABYLON.Vector3(0, style ? 3.3 : 2.6, 0)),
            BABYLON.Matrix.Identity(),
            this.scene.getTransformMatrix(),
            this.camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()),
        );
        const canvas = engine.getRenderingCanvas();
        const rect = canvas?.getBoundingClientRect();
        if (!rect) return;
        const scale = rect.width / engine.getRenderWidth();
        const el = document.createElement("div");
        const miss = text === "Miss";
        const crit = text.startsWith("會心");
        el.textContent = text;
        el.style.cssText = `
            position: fixed; left: ${rect.left + screen.x * scale}px; top: ${rect.top + screen.y * scale}px;
            transform: translate(-50%, -50%); pointer-events: none; z-index: 950;
            font: bold ${style?.size ?? (crit ? 20 : 15)}px "Microsoft JhengHei", sans-serif;
            color: ${style ? style.color : miss ? "#ccc" : crit ? "#ffcc00" : "#ff5555"}; text-shadow: 0 0 3px #000, 0 0 3px #000;
            transition: transform 1s ease-out, opacity 1s ease-in;
        `;
        document.body.appendChild(el);
        requestAnimationFrame(() => {
            el.style.transform = "translate(-50%, -150%)";
            el.style.opacity = "0";
        });
        window.setTimeout(() => el.remove(), 1100);
    }
}
