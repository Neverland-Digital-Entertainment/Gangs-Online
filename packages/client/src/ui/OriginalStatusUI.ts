/**
 * 原裝狀態欄 + 戰鬥字
 *
 * - Q 鍵（原裝 Alt+Q）或者 HUD「角色」掣：開關狀態欄
 *   顯示等級、HP、氣、經驗、現金、五項屬性（攻擊力／防守力／命中／敏捷／爆炸力）同能力點數，
 *   有點數時每項屬性旁邊有「+」可以分配（伺服器 allocateStat）
 * - 伺服器 combatText：喺目標頭頂彈出扣血、Miss、會心
 *
 * DOM 做法同 CoreSystemsUI 一樣；聊天輸入框 focus 時唔觸發快捷鍵。
 */
import * as BABYLON from "@babylonjs/core";
import { Room } from "colyseus.js";
import { attackPower, defencePower, maxWeight, CombatStats } from "@gangs-online/shared";

const PANEL_STYLE = `
    display: none; position: fixed; top: 60px; left: 20px; width: 300px;
    background: rgba(10, 10, 15, 0.94); border: 2px solid #FFD700; border-radius: 10px;
    padding: 14px 16px; color: #eee; font-family: "Microsoft JhengHei", sans-serif; font-size: 13px; z-index: 900;
`;
const PLUS_STYLE = `
    background: #FFD700; color: #000; border: none; border-radius: 4px; width: 22px; height: 20px;
    margin-left: 6px; cursor: pointer; font-weight: bold; line-height: 18px; padding: 0;
`;

const STATS: { key: "str" | "sta" | "sc" | "parry" | "force"; label: string }[] = [
    { key: "str", label: "攻擊力" },
    { key: "sta", label: "防守力" },
    { key: "sc", label: "命中" },
    { key: "parry", label: "敏捷" },
    { key: "force", label: "爆炸力" },
];

type Locate = (id: string) => BABYLON.Vector3 | null;

export class OriginalStatusUI {
    private panel: HTMLDivElement;
    private timer: number | null = null;

    constructor(
        private room: Room,
        private scene: BABYLON.Scene,
        private camera: BABYLON.Camera,
        private locate: Locate,
    ) {
        this.panel = document.createElement("div");
        this.panel.style.cssText = PANEL_STYLE;
        document.body.appendChild(this.panel);

        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            if (e.key === "q" || e.key === "Q") this.toggle();
        });

        room.onMessage("combatText", (m: { targetId: string; text: string }) => this.showCombatText(m.targetId, m.text));
    }

    toggle(): void {
        const show = this.panel.style.display === "none";
        this.panel.style.display = show ? "block" : "none";
        if (show) {
            this.render();
            this.timer = window.setInterval(() => this.render(), 500);
        } else if (this.timer !== null) {
            window.clearInterval(this.timer);
            this.timer = null;
        }
    }

    private me(): any {
        return (this.room.state as any).players?.get(this.room.sessionId);
    }

    private render(): void {
        const p = this.me();
        if (!p) return;
        const stats: CombatStats = { level: p.level, str: p.str, sta: p.sta, sc: p.sc, parry: p.parry, force: p.force, weaAtk: p.attackBonus || 0 };
        const row = (label: string, value: string) =>
            `<div style="display:flex;justify-content:space-between;margin:3px 0;"><span style="color:#aaa">${label}</span><span>${value}</span></div>`;
        const statRows = STATS.map(({ key, label }) => `
            <div style="display:flex;justify-content:space-between;align-items:center;margin:4px 0;">
              <span style="color:#aaa">${label}</span>
              <span>${p[key]}${p.statPoints > 0 ? `<button data-stat="${key}" style="${PLUS_STYLE}">+</button>` : ""}</span>
            </div>`).join("");
        this.panel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <b style="color:#FFD700;font-size:15px;">狀態</b>
              <span style="color:#888;font-size:11px;">Q 開關</span>
            </div>
            ${row("等級", `Lv ${p.level}`)}
            ${row("生命值", `${Math.round(p.hp)} / ${p.maxHp}`)}
            ${row("氣", `${Math.round(p.vp)} / ${p.maxVp}`)}
            ${row("經驗", `${p.xp} / ${p.maxXp}`)}
            ${row("現金", `$${p.money}`)}
            <hr style="border-color:#444;margin:8px 0;">
            ${statRows}
            ${row("能力點數", `<b style="color:${p.statPoints > 0 ? "#FFD700" : "#eee"}">${p.statPoints}</b>`)}
            <hr style="border-color:#444;margin:8px 0;">
            ${row("實際攻擊", attackPower(stats).toFixed(0))}
            ${row("實際防守", defencePower(stats).toFixed(0))}
            ${row("負重上限", String(maxWeight(p.level, p.str)))}
        `;
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-stat]").forEach((b) => {
            b.onclick = () => this.room.send("allocateStat", { stat: b.dataset.stat, amount: 1 });
        });
    }

    /** 喺目標頭頂彈出戰鬥字，1 秒內向上飄同淡出 */
    private showCombatText(targetId: string, text: string): void {
        const pos = this.locate(targetId);
        if (!pos) return;
        const engine = this.scene.getEngine();
        const screen = BABYLON.Vector3.Project(
            pos.add(new BABYLON.Vector3(0, 2.6, 0)),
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
            font: bold ${crit ? 20 : 15}px "Microsoft JhengHei", sans-serif;
            color: ${miss ? "#ccc" : crit ? "#ffcc00" : "#ff5555"}; text-shadow: 0 0 3px #000, 0 0 3px #000;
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
