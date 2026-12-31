/**
 * 原裝技能頁（S 鍵）、道具合成（C 鍵）、特技同神打（X 鍵，內容喺 OriginalSpecialsUI）；手機由狀態欄標題或者 HUD「技能」掣入
 * 規則見 shared/original/skills.ts、crafted.ts；真正結果由伺服器決定
 */
import { Room } from "colyseus.js";
import {
    SKILLS, SKILL_RULES, FAVOURED_SKILLS, skillExpToNext, isCombatSkill, reviveMs,
    CRAFT_KINDS, CRAFT_RECIPES, CRAFT_RULES, CraftKind, craftChance, originalItem, describeStats, spiritChance,
} from "@gangs-online/shared";
import { skillStore } from "./skillStore";
import { OriginalSpecialsUI } from "./OriginalSpecialsUI";

type Tab = "skills" | "craft" | "moves";

const PANEL = `
    display: none; position: fixed; top: 60px; left: max(8px, min(370px, 100vw - 436px)); width: 420px;
    box-sizing: border-box; max-width: calc(100vw - 16px); max-height: 78vh; overflow-y: auto;
    background: rgba(10, 10, 15, 0.95); border: 2px solid #FFD700; border-radius: 10px; padding: 14px 16px;
    color: #eee; font-family: "Microsoft JhengHei", sans-serif; font-size: 13px; z-index: 930;
`;
const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:3px 9px;margin:2px;cursor:pointer;font-size:12px;`;
const BTN_DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:4px;padding:3px 9px;margin:2px;cursor:pointer;font-size:12px;`;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const nameOf = (id: string) => originalItem(id)?.name ?? id;

export class OriginalSkillsUI {
    private panel: HTMLDivElement;
    private tab: Tab = "skills";
    private kind: CraftKind = "medicine";
    private key = "";
    private pressing = false;

    constructor(private room: Room, private specials: OriginalSpecialsUI) {
        this.panel = document.createElement("div");
        this.panel.style.cssText = PANEL;
        document.body.appendChild(this.panel);
        this.panel.addEventListener("pointerdown", () => { this.pressing = true; });
        window.addEventListener("pointerup", () => window.setTimeout(() => { this.pressing = false; }, 0));
        window.addEventListener("pointercancel", () => { this.pressing = false; });
        this.panel.addEventListener("click", (e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tab],[data-kind],[data-craft],[data-close]");
            if (!el) return;
            if (el.dataset.close !== undefined) { this.panel.style.display = "none"; return; }
            if (el.dataset.craft) { this.room.send("craft", { no: Number(el.dataset.craft), qty: Number(el.dataset.n) }); return; }
            if (el.dataset.tab) this.tab = el.dataset.tab as Tab;
            if (el.dataset.kind) this.kind = el.dataset.kind as CraftKind;
            this.panel.scrollTop = 0;
            this.render(true);
        });
        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k === "s") this.toggle("skills");
            if (k === "c") this.toggle("craft");
            if (k === "x") this.toggle("moves");
        });
        window.setInterval(() => { if (this.panel.style.display === "block") this.render(); }, 300);
    }

    toggle(tab: Tab = "skills"): void {
        const open = this.panel.style.display === "block";
        if (open && this.tab === tab) { this.panel.style.display = "none"; return; }
        this.tab = tab;
        this.panel.style.display = "block";
        this.panel.scrollTop = 0;
        if (!open) { this.room.send("skills"); this.room.send("specials"); }
        this.render(true);
    }

    private render(force = false): void {
        const p = (this.room.state as any).players?.get(this.room.sessionId);
        if (!p || (this.pressing && !force)) return;
        if (!force && document.activeElement?.tagName === "SELECT" && this.panel.contains(document.activeElement)) return; // 揀緊快捷鍵
        const bag = new Map<string, number>();
        const add = (it: any) => { if (it?.baseId) bag.set(it.baseId, (bag.get(it.baseId) ?? 0) + 1); };
        p.inventory?.forEach(add);
        // 冇變就唔重畫，捲動同撳掣唔會俾打斷
        const key = [this.tab, this.kind, skillStore.version, p.role, [...bag].join(), p.equipment?.get("weapon")?.baseId, this.tab === "moves" ? this.specials.panelKey(p) : ""].join("|");
        if (key === this.key && !force) return;
        this.key = key;
        const top = this.panel.scrollTop;
        const tabBtn = (id: string, text: string) => `<button data-tab="${id}" style="${this.tab === id ? BTN : BTN_DARK}">${text}</button>`;
        this.panel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span>${tabBtn("skills", "技能（S）")}${tabBtn("craft", "合成（C）")}${tabBtn("moves", "特技（X）")}</span>
            <span data-close style="color:#888;font-size:11px;cursor:pointer;padding:6px 0 6px 12px;">關閉</span></div>` +
            (this.tab === "skills" ? this.skillsHtml(p) : this.tab === "craft" ? this.craftHtml(p, bag) : this.specials.panelHtml(p, bag));
        if (this.tab === "moves") this.specials.bindPanel(this.panel);
        this.panel.scrollTop = top;
    }

    private skillsHtml(p: any): string {
        const fav = FAVOURED_SKILLS[p.role || "citizen"] ?? [];
        return SKILLS.map((s) => {
            const st = skillStore.skills[s.id];
            const need = skillExpToNext(st.lv);
            const pct = Number.isFinite(need) ? Math.min(100, (st.exp / need) * 100) : 100;
            const effect = st.lv < 1 ? "" : isCombatSkill(s.id) ? `攻擊力 +${((st.lv - 1) * SKILL_RULES.ATTACK_PCT_PER_LEVEL).toFixed(1)}%`
                : s.id === "spirit" ? `請神成功率 ${Math.round(spiritChance(st.lv) * 100)}%`
                : s.id === "firstaid" ? `急救要 ${(reviveMs(st.lv) / 1000).toFixed(1)} 秒` : "";
            return `<div style="padding:5px 0;border-bottom:1px solid #333;">
                <div style="display:flex;justify-content:space-between;"><span><b>${s.name}</b>${fav.includes(s.id) ? ` <span style="color:#FFD700;font-size:11px;">擅長</span>` : ""}
                    <span style="color:#888;font-size:11px;">${esc(s.desc)}</span></span>
                    <span>${st.lv < 1 ? `<span style="color:#888">未學識</span>` : `Lv <b>${st.lv}</b>`}</span></div>
                ${st.lv < 1 ? `<div style="color:#888;font-size:11px;">去西邊「職業介紹所」玩小遊戲學</div>` : `<div style="display:flex;align-items:center;gap:8px;">
                    <div style="flex:1;height:5px;background:#333;border-radius:3px;"><div style="width:${pct}%;height:100%;background:#FFD700;border-radius:3px;"></div></div>
                    <span style="color:#aaa;font-size:11px;">${Number.isFinite(need) ? `${Math.floor(st.exp)} / ${need}` : "滿級"}${effect ? `　${effect}` : ""}</span></div>`}</div>`;
        }).join("");
    }

    private craftHtml(p: any, bag: Map<string, number>): string {
        const k = CRAFT_KINDS.find((x) => x.kind === this.kind)!;
        const skill = SKILLS.find((s) => s.id === k.skill)!;
        const lv = skillStore.skills[k.skill].lv;
        const worn = new Set<string>();
        p.equipment?.forEach((it: any) => { if (it?.baseId) worn.add(it.baseId); });
        const mark = (ok: boolean, t: string) => `<span style="color:${ok ? "#8f8" : "#ff6666"}">${t}</span>`;
        const hasTools = k.tools.every((t) => bag.has(t) || worn.has(t));
        const rows = CRAFT_RECIPES.filter((r) => r.kind === this.kind).map((r) => {
            const it = originalItem(r.result)!;
            const chance = craftChance(r, lv);
            const enough = r.mats.every((m) => (bag.get(m.id) ?? 0) >= m.n);
            const can = chance > 0 && hasTools && enough;
            const btn = (n: number, style: string) => `<button data-craft="${r.no}" data-n="${n}" style="${style}${can ? "" : "opacity:.4;"}">${n === 1 ? "整" : `×${n}`}</button>`;
            return `<div style="padding:6px 0;border-bottom:1px solid #333;${chance > 0 ? "" : "opacity:.65;"}">
                <div style="display:flex;justify-content:space-between;align-items:center;"><span><b>${esc(it.name)}</b>${it.lv ? ` <span style="color:#888;font-size:11px;">Lv${it.lv} 用得</span>` : ""}
                    <br><span style="color:#aaa;font-size:11px;">${esc(describeStats(it))}</span></span>
                    <span style="white-space:nowrap;">${btn(1, BTN)}${btn(CRAFT_RULES.MAX_BATCH, BTN_DARK)}</span></div>
                <div style="font-size:11px;">${r.mats.map((m) => mark((bag.get(m.id) ?? 0) >= m.n, `${esc(nameOf(m.id))} ${bag.get(m.id) ?? 0}/${m.n}`)).join("　")}</div>
                <div style="font-size:11px;color:#888;">${mark(lv >= r.skillMin, `${skill.name} Lv${r.skillMin}`)}${chance > 0 ? `　成功率 ${Math.round(chance * 100)}%` : ""}${lv > r.skillMax ? "　太易，學唔到嘢" : ""}</div></div>`;
        }).join("");
        return `<div>${CRAFT_KINDS.map((x) => `<button data-kind="${x.kind}" style="${x.kind === this.kind ? BTN : BTN_DARK}">${esc(x.name.replace("自製", ""))}</button>`).join("")}</div>
            <div style="margin:6px 0;">${skill.name} ${lv < 1 ? `<span style="color:#ff6666">未學識（去職業介紹所）</span>` : `Lv <b>${lv}</b>`}　工具：${k.tools.map((t) => mark(bag.has(t) || worn.has(t), esc(nameOf(t)))).join("、")}</div>
            <div style="color:#888;font-size:11px;">材料喺上海街「工藝材料行」買，罌粟花、毒蛇毒囊要去黑市；失敗都會用咗材料</div>${rows}`;
    }
}
