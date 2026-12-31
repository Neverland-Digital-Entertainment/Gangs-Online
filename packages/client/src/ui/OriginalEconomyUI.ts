/**
 * 原裝經濟介面：銀行、大押、醫院、會所大廈、博彩會（六合彩）、交易；行近 NPC 按 E：追殺令、收保護費
 *
 * - 設施喺地上有色圈（銀行金、大押紫、醫院綠）；行近會提示「按 E」，E 開設施面板
 * - Y 鍵：附近玩家列表，可以邀請交易；收到邀請會彈出接受／拒絕
 * - 交易視窗：揀自己背包物品同金錢 → 更新出價 → 鎖定 → 確認（雙方都確認先交換；任何一方改出價要重新鎖定）
 */
import * as BABYLON from "@babylonjs/core";
import * as GUI from "@babylonjs/gui";
import { Room } from "colyseus.js";
import {
    FACILITIES, FacilityDef, ECONOMY_RULES, HOSPITAL_TREATMENTS, streetToWorld, originalItem,
    MARK6_RULES, MARK6_PRIZES, BOUNTY_RULES, PROTECTION_RULES, FIGHT_CLUB_RULES, GAMBLE_RULES, FORTUNE_RULES,
    SHOP_NAMES, SHOP_RULES, ShopId, shopStock, describeStats, weightOf, maxWeight, roundsPerBox, POLICE_WEAPONS, equipSlotOf,
    TRAIN_SKILLS, TrainSkill, skillDef,
} from "@gangs-online/shared";
import { skillStore, groupBag } from "./skillStore";
import { OriginalSpecialsUI } from "./OriginalSpecialsUI";
import { OriginalTrainingUI } from "./OriginalTrainingUI";
import { OriginalTransportUI } from "./OriginalTransportUI";
import { OriginalCarPanels } from "./OriginalCarPanels";
import { VehicleSystem } from "../systems/VehicleSystem";
import { OriginalHousingUI } from "./OriginalHousingUI";

const PANEL = `
    display: none; position: fixed; top: 60px; right: max(8px, min(20px, 100vw - 396px)); width: 376px;
    box-sizing: border-box; max-width: calc(100vw - 16px); max-height: 78vh; overflow-y: auto;
    background: rgba(10, 10, 15, 0.95); border: 2px solid #FFD700; border-radius: 10px; padding: 14px 16px;
    color: #eee; font-family: "Microsoft JhengHei", sans-serif; font-size: 13px; z-index: 920;
`;
const BTN = `background:#FFD700;color:#000;border:none;border-radius:4px;padding:2px 8px;margin:2px;cursor:pointer;font-size:12px;`;
const BTN_DARK = `background:#333;color:#FFD700;border:1px solid #FFD700;border-radius:4px;padding:2px 8px;margin:2px;cursor:pointer;font-size:12px;`;
const CLOSE = `color:#888;font-size:11px;cursor:pointer;padding:6px 0 6px 12px;`;
const INPUT = `width:90px;background:#222;color:#eee;border:1px solid #555;border-radius:4px;padding:2px 4px;`;
const COLORS: Record<string, BABYLON.Color3> = {
    bank: new BABYLON.Color3(1, 0.8, 0.1), pawn: new BABYLON.Color3(0.6, 0.3, 0.9), hospital: new BABYLON.Color3(0.2, 0.9, 0.4),
    clubhouse: new BABYLON.Color3(0.9, 0.2, 0.2),
    betting: new BABYLON.Color3(0.2, 0.6, 1),
    police: new BABYLON.Color3(0.3, 0.3, 1),
    fightclub: new BABYLON.Color3(1, 0.5, 0.1),
    courier: new BABYLON.Color3(0.5, 0.9, 0.9),
    temple: new BABYLON.Color3(0.9, 0.1, 0.5),
    shop: new BABYLON.Color3(1, 0.65, 0.35),
    informant: new BABYLON.Color3(0.7, 0.7, 0.7),
    blackmarket: new BABYLON.Color3(0.45, 0.35, 0.5),
    training: new BABYLON.Color3(0.4, 0.8, 0.3),
    mtr: new BABYLON.Color3(0.85, 0.15, 0.2),
    bus: new BABYLON.Color3(0.2, 0.65, 0.6),
    taxi: new BABYLON.Color3(0.95, 0.35, 0.25),
    cardealer: new BABYLON.Color3(0.35, 0.6, 1),
    carpark: new BABYLON.Color3(0.25, 0.45, 0.95),
    garage: new BABYLON.Color3(0.55, 0.6, 0.7),
    dojo: new BABYLON.Color3(0.95, 0.4, 0.15),
    estate: new BABYLON.Color3(0.2, 0.75, 0.55),
    homeshop: new BABYLON.Color3(0.8, 0.55, 0.3),
    hometower: new BABYLON.Color3(0.55, 0.75, 0.95),
};
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

/** 幾近先見到設施招牌（米）；畫面大約睇到前後 20 米 */
const SIGN_RANGE = 30;
/** 背包入面可以疊埋顯示：唔係裝備、子彈 */
const stackable = (it: any) => { const d = originalItem(it?.baseId); return !!d && !equipSlotOf(d) && !roundsPerBox(d.id); };
const HOUSING: string[] = ["estate", "homeshop", "hometower"];
const red = (bad: boolean, t: string) => `<span style="color:${bad ? "#ff6666" : "inherit"}">${t}</span>`;

export class OriginalEconomyUI {
    private panel: HTMLDivElement;
    private tradePanel: HTMLDivElement;
    private hint: HTMLDivElement;
    private current: FacilityDef | null = null;   // 而家開緊邊個設施
    private nearby: FacilityDef | null = null;
    private trade: any = null;                     // 最新 tradeState
    private tradeSel = new Set<number>();
    private club: any = null;                      // 最新 clubhouseInfo（會所大廈）
    private mark6: any = null;                     // 最新 mark6Info（博彩會）
    private prison: any = null;                    // 最新 prisonList（警署）
    private courier: any = null;                   // 最新 courierList（速遞公司）
    private fortune: any = null;                   // 最近求到嘅籤
    private box: any[] | null = null;              // 最新 safeBox（銀行保險箱）
    private signTexture: GUI.AdvancedDynamicTexture;
    private signs: { f: FacilityDef; disc: BABYLON.Mesh; label: GUI.Rectangle | null }[] = [];
    private pressing = false;                      // 滑鼠／手指撳住面板
    private shopTab = "";                          // 商店開緊邊個分類
    private shopView = false;                      // 警署：開緊裝備部
    private shopKey = "";                          // 商店上次畫嘅內容；冇變就唔重畫（唔會撳到一半俾人換走粒掣）
    private marketCode = "";                       // 天文台講嘅暗號
    private marketInside = false;
    private bounties: any[] = [];                  // 最新 bountyList
    private npc: any = null;                       // 開緊選單嘅 NPC（{ id, name, npcType }）
    private nearbyNpc: any = null;

    private training: OriginalTrainingUI;
    private transport: OriginalTransportUI;
    private cars: OriginalCarPanels;

    constructor(private room: Room, scene: BABYLON.Scene, private myPos: () => BABYLON.Vector3 | null, private vehicles: VehicleSystem, private specials: OriginalSpecialsUI, private housing: OriginalHousingUI) {
        housing.redraw = () => { this.tick(); if (HOUSING.includes(this.current?.kind ?? "") && !housing.viewing) this.renderFacility(true); };
        this.training = new OriginalTrainingUI(room);
        this.transport = new OriginalTransportUI(room);
        this.cars = new OriginalCarPanels(room, vehicles.builder, myPos, () => { if (["cardealer", "carpark", "garage"].includes(this.current?.kind ?? "")) this.renderFacility(true); });
        this.panel = this.div(PANEL);
        this.tradePanel = this.div(PANEL + "right: max(8px, min(416px, 100vw - 384px));");
        this.panel.addEventListener("pointerdown", () => { this.pressing = true; });
        window.addEventListener("pointerup", () => window.setTimeout(() => { this.pressing = false; }, 0));
        window.addEventListener("pointercancel", () => { this.pressing = false; });
        this.hint = this.div(`display:none;position:fixed;bottom:max(90px, calc(var(--hotbar, 0px) + 8px));left:50%;transform:translateX(-50%);
            background:rgba(0,0,0,0.75);color:#FFD700;padding:6px 14px;border-radius:6px;z-index:910;
            font-family:"Microsoft JhengHei",sans-serif;font-size:14px;cursor:pointer;`);
        this.hint.onclick = () => this.toggleFacility(); // 手機冇 E 掣，㩒提示就得
        this.panel.addEventListener("click", (e) => {
            if (!(e.target as HTMLElement).closest("[data-close]")) return;
            if (this.current || this.npc) this.toggleFacility(); else this.toggleNearbyPlayers();
        });

        // 地上色圈
        for (const f of FACILITIES) {
            const w = streetToWorld(f.u, f.v);
            const disc = BABYLON.MeshBuilder.CreateDisc(`facility_${f.id}`, { radius: 2.2, tessellation: 32 }, scene);
            disc.alphaIndex = 0; // 早過淡出嘅大廈畫，否則會俾大廈切走
            disc.rotation.x = Math.PI / 2;
            disc.position.set(w.x, 0.28, w.z);
            disc.isPickable = false;
            const m = new BABYLON.StandardMaterial(`facilityMat_${f.id}`, scene);
            m.disableLighting = true; // 太陽下面打光會曬到發白，分唔到邊間
            m.emissiveColor = COLORS[f.kind];
            m.alpha = 0.6;
            m.zOffset = -2;
            disc.material = m;
            this.signs.push({ f, disc, label: null });
        }
        this.signTexture = GUI.AdvancedDynamicTexture.CreateFullscreenUI("FacilitySigns", true, scene);

        window.addEventListener("keydown", (e) => {
            const el = document.activeElement;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
            const k = e.key.toLowerCase();
            if (k === "e") this.toggleFacility();
            if (k === "y") this.toggleNearbyPlayers();
        });

        room.onMessage("safeBox", (m: any) => { this.box = m?.items ?? []; if (this.current?.safeBox) this.renderFacility(true); });
        room.onMessage("blackMarketCode", (m: { code: string }) => { this.marketCode = m.code; if (this.current?.kind === "informant") this.renderFacility(true); });
        room.onMessage("blackMarketDoor", (m: { inside: boolean }) => { this.marketInside = m.inside; if (this.current?.kind === "blackmarket") this.renderFacility(true); });
        room.onMessage("fortuneResult", (m: any) => { this.fortune = m; if (this.current?.kind === "temple") this.renderFacility(true); });
        room.onMessage("courierList", (m: any) => { this.courier = m; if (this.current?.kind === "courier") this.renderFacility(true); });
        // 原裝搏擊會：贏咗問繼續定攞錢走
        room.onMessage("fightClubPrompt", (m: { round: number; prize: number; nextPrize: number }) => {
            const yes = window.confirm(`第 ${m.round} 場贏咗！\n「確定」= 繼續博 $${m.nextPrize}（回滿血，輸咗全部沒收）\n「取消」= 攞 $${m.prize} 走`);
            this.room.send("fightClubContinue", { yes });
        });
        room.onMessage("prisonList", (m: any) => { this.prison = m; if (this.current?.kind === "police") this.renderFacility(true); });
        room.onMessage("mark6Info", (m: any) => { this.mark6 = m; if (this.current?.kind === "betting") this.renderFacility(true); });
        room.onMessage("bountyList", (m: any[]) => { this.bounties = m || []; if (this.npc) this.renderNpc(true); });
        room.onMessage("clubhouseInfo", (m: any) => { this.club = m; if (this.current?.kind === "clubhouse") this.renderFacility(true); });
        room.onMessage("tradeInvite", (m: { fromId: string; fromName: string }) => this.showInvite(m.fromId, m.fromName));
        // 原裝傳銷：有人邀請你做佢手下
        room.onMessage("downlineInvite", (m: { fromId: string; fromName: string }) => {
            const box = this.div(PANEL + "display:block;top:40%;right:auto;left:50%;transform:translateX(-50%);width:280px;text-align:center;");
            box.innerHTML = `<div style="margin-bottom:10px;">${esc(m.fromName)} 想徵召你做佢手下<br><span style="color:#888;font-size:11px;">（佢會分到你打鬥經驗嘅一部分，你唔會少咗；答應之後唔轉得上線）</span></div>
                <button data-r="1" style="${BTN}">答應</button><button data-r="0" style="${BTN_DARK}">唔好</button>`;
            box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
                b.onclick = () => { this.room.send("downlineRespond", { fromId: m.fromId, accept: b.dataset.r === "1" }); box.remove(); };
            });
            window.setTimeout(() => box.remove(), 30_000);
        });
        room.onMessage("tradeState", (m: any) => { this.trade = m; this.renderTrade(); });
        room.onMessage("tradeClosed", (m: { reason: string }) => {
            this.trade = null;
            this.tradeSel.clear();
            this.tradePanel.style.display = "none";
            this.flash(m.reason);
        });

        window.setInterval(() => this.tick(), 400);
    }

    private div(css: string): HTMLDivElement {
        const d = document.createElement("div");
        d.style.cssText = css;
        document.body.appendChild(d);
        return d;
    }

    private me(): any {
        return (this.room.state as any).players?.get(this.room.sessionId);
    }

    private flash(text: string): void {
        this.hint.textContent = text;
        this.hint.style.display = "block";
        window.setTimeout(() => this.tick(), 2500);
    }

    /** 設施招牌：行近（SIGN_RANGE）先整，行遠就收 */
    private updateSigns(pos: BABYLON.Vector3 | null): void {
        for (const s of this.signs) {
            const show = !!pos && Math.hypot(pos.x - s.disc.position.x, pos.z - s.disc.position.z) < SIGN_RANGE;
            if (show === !!s.label) continue;
            if (!show) { s.label!.dispose(); s.label = null; continue; }
            const box = new GUI.Rectangle(`sign_${s.f.id}`);
            box.adaptWidthToChildren = true;
            box.height = "24px";
            box.cornerRadius = 4;
            box.thickness = 2;
            box.color = COLORS[s.f.kind].toHexString();
            box.background = "rgba(10,10,15,0.8)";
            box.isHitTestVisible = false;
            const t = new GUI.TextBlock("", s.f.name);
            t.color = "#fff";
            t.fontSize = 14;
            t.fontFamily = "Microsoft JhengHei, sans-serif";
            t.resizeToFit = true;
            t.paddingLeft = t.paddingRight = "8px";
            box.addControl(t);
            this.signTexture.addControl(box);
            box.linkWithMesh(s.disc);
            box.linkOffsetY = 34; // 掛喺色圈下面，唔會遮住企喺度嘅人
            s.label = box;
        }
    }

    /** 搵身邊嘅設施，更新提示；面板開住就重畫 */
    private tick(): void {
        // 睇緊樓：收埋晒面板，睇完再開返
        if (this.housing.atHome) { this.nearby = this.nearbyNpc = null; if (this.current) this.closeFacility(); if (this.npc) this.closeNpc(); }
        if (this.housing.viewing && this.current) this.panel.style.display = "none";
        if (this.housing.viewing || this.housing.atHome) { this.hint.style.display = "none"; return; }
        if (this.current && this.panel.style.display === "none") this.panel.style.display = "block";
        const at = this.myPos();
        this.updateSigns(at);
        const pos = this.vehicles.inCar ? null : at; // 喺車入面用唔到設施
        this.nearby = null;
        if (!pos) this.transport.close();
        if (pos) {
            for (const f of FACILITIES) {
                const w = streetToWorld(f.u, f.v);
                if (Math.hypot(pos.x - w.x, pos.z - w.z) <= ECONOMY_RULES.INTERACT_RANGE) { this.nearby = f; break; }
            }
        }
        // 冇設施：搵身邊 NPC（市民、舖頭、任務），按 E「你想做乜？」
        this.nearbyNpc = null;
        if (pos && !this.nearby) {
            let bd = Infinity;
            (this.room.state as any).enemies?.forEach((e: any) => {
                if (e.type !== "npc" || !["citizen", "shop", "quest"].includes(e.npcType)) return;
                const d = Math.hypot(e.x - pos.x, e.z - pos.z);
                if (d <= BOUNTY_RULES.NPC_RANGE && d < bd) { bd = d; this.nearbyNpc = { id: e.id, name: e.name, npcType: e.npcType }; }
            });
        }
        const idle = !this.current && !this.npc;
        this.hint.style.display = (this.nearby || this.nearbyNpc) && idle ? "block" : "none";
        if (this.nearby && idle) this.hint.textContent = `按 E ${this.nearby.kind === "mtr" || this.nearby.kind === "bus" ? "搭車：" : this.nearby.kind === "taxi" ? "截的士：" : "使用"}${this.nearby.name}`;
        else if (this.nearbyNpc && idle) this.hint.textContent = `按 E 同${this.nearbyNpc.name}傾偈`;
        if (this.current && this.current !== this.nearby) this.closeFacility();
        if (this.npc && this.nearbyNpc?.id !== this.npc.id) this.closeNpc();
        if (this.current) this.renderFacility();
    }

    private toggleFacility(): void {
        if (this.current) return this.closeFacility();
        if (this.npc) return this.closeNpc();
        if (!this.nearby && this.nearbyNpc) return this.openNpc(this.nearbyNpc);
        if (!this.nearby) return;
        if (["mtr", "bus", "taxi"].includes(this.nearby.kind)) { if (this.transport.isOpen) this.transport.close(); else this.transport.open(this.nearby); return; }
        this.current = this.nearby;
        if (["cardealer", "carpark", "garage"].includes(this.current.kind)) this.cars.open();
        if (HOUSING.includes(this.current.kind)) this.housing.open(this.current);
        this.panel.style.display = "block";
        if (this.current.kind === "clubhouse") { this.club = null; this.room.send("clubhouseInfo"); }
        if (this.current.kind === "betting") { this.mark6 = null; this.room.send("mark6Info"); }
        if (this.current.kind === "police") { this.prison = null; this.room.send("prisonList"); }
        if (this.current.kind === "courier") { this.courier = null; this.room.send("courierList"); }
        if (this.current.safeBox) { this.box = null; this.room.send("safeBox"); }
        this.shopTab = ""; this.shopKey = ""; this.shopView = false;
        this.panel.scrollTop = 0;
        this.renderFacility();
    }

    private closeFacility(): void {
        if (this.current?.kind === "clubhouse" && this.club?.inside) this.room.send("clubhouseLeave");
        this.current = null;
        this.marketInside = false; // 行開就要再講暗號（伺服器都係）
        this.panel.style.display = "none";
    }

    private header(title: string): string {
        return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <b style="color:#FFD700;font-size:15px;">${esc(title)}</b><span data-close style="${CLOSE}">E 關閉</span></div>`;
    }

    private renderFacility(force = false): void {
        const p = this.me();
        const f = this.current;
        if (!p || !f) return;
        // 輸入緊數字、撳緊掣就唔好重畫（會清走輸入，或者撳到一半粒掣俾人換走）
        const el = document.activeElement;
        if (!force && (this.pressing || (el?.tagName === "INPUT" && this.panel.contains(el)))) return;
        if (f.kind === "shop" || this.shopView || (f.kind === "blackmarket" && this.marketInside)) {
            this.renderShop(p, f, force);
        } else if (f.kind === "cardealer" || f.kind === "carpark" || f.kind === "garage") {
            this.cars.render(this.panel, f, p, this.header(f.name), force);
        } else if (HOUSING.includes(f.kind)) {
            this.housing.render(this.panel, f, p, this.header(f.name), force);
        } else if (f.kind === "training") {
            this.panel.innerHTML = this.header(f.name) + `<div style="color:#aaa;font-size:12px;">玩小遊戲學技能；學識之後再玩，每過一級都有技能經驗</div>` + TRAIN_SKILLS.map((t) => {
                const lv = skillStore.skills[t.id].lv;
                return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #333;">
                    <span><b>${skillDef(t.id)!.name}</b> <span style="color:${lv ? "#8f8" : "#888"};font-size:11px;">${lv ? `Lv${lv}` : "未學識"}</span><br>
                    <span style="color:#aaa;font-size:11px;">${t.game}：${t.help}</span></span>
                    <button data-train="${t.id}" style="${BTN}">${lv ? "練習" : "學"}</button></div>`;
            }).join("");
            this.panel.querySelectorAll<HTMLButtonElement>("button[data-train]").forEach((b) => {
                b.onclick = () => { b.blur(); this.training.start(b.dataset.train as TrainSkill); };
            });
        } else if (f.kind === "informant") {
            this.panel.innerHTML = this.header(f.name) + `<div>天文台：想入黑市？暗號 $${SHOP_RULES.BLACK_MARKET_CODE_PRICE}，過咗 ${SHOP_RULES.BLACK_MARKET_CODE_MS / 60_000} 分鐘就轉。</div>
                <div style="margin-top:6px;">現金 $${p.money}　<button data-a="code" style="${BTN}">俾錢問暗號</button></div>
                ${this.marketCode ? `<div style="margin-top:8px;">暗號：<b style="color:#FFD700;font-size:16px;letter-spacing:2px;">${esc(this.marketCode)}</b><br><span style="color:#888;font-size:11px;">上海街西邊黑市門口，同守衞講</span></div>` : ""}`;
            this.bind("code", () => this.room.send("blackMarketCode"));
        } else if (f.kind === "blackmarket") {
            this.panel.innerHTML = this.header(f.name) + `<div>守衞：暗號？</div>
                <div style="margin-top:6px;"><input id="bmCode" maxlength="${SHOP_RULES.BLACK_MARKET_CODE_LENGTH}" autocomplete="off" style="${INPUT}width:120px;text-transform:uppercase;"><button data-a="say" style="${BTN}">講</button></div>
                <div style="color:#888;font-size:11px;margin-top:4px;">唔知暗號？登打士街西邊搵「天文台」${this.marketCode ? `（佢上次話你知：${esc(this.marketCode)}）` : ""}</div>`;
            const say = () => { const el = this.panel.querySelector("#bmCode") as HTMLInputElement; this.room.send("blackMarketEnter", { code: el.value }); el.blur(); };
            this.bind("say", say);
            (this.panel.querySelector("#bmCode") as HTMLInputElement).onkeydown = (e) => { if (e.key === "Enter") say(); };
        } else if (f.kind === "clubhouse") {
            this.renderClubhouse(p, f);
        } else if (f.kind === "betting") {
            this.renderBetting(p, f);
        } else if (f.kind === "police") {
            this.renderPolice(p, f);
        } else if (f.kind === "fightclub") {
            this.panel.innerHTML = this.header(f.name) + `<div>車輪戰：報名費 $${FIGHT_CLUB_RULES.ENTRY_FEE}。打贏第一場 $${FIGHT_CLUB_RULES.FIRST_PRIZE}，
                之後每場可以揀繼續（回滿血、獎金 +$${FIGHT_CLUB_RULES.PRIZE_STEP}、對手強啲）或者攞錢走；輸咗所有獎金沒收。</div>
                <div style="margin-top:6px;">現金 $${p.money}　<button data-a="fc" style="${BTN}">報名</button></div>
                <div style="color:#888;font-size:11px;margin-top:4px;">對手喺擂台出現，揀佢嚟打；行開擂台當棄權</div>`;
            this.bind("fc", () => this.room.send("fightClubJoin"));
        } else if (f.kind === "courier") {
            this.renderCourier(f);
        } else if (f.kind === "dojo") {
            const key = f.id + this.specials.dojoKey(p);
            if (key === this.shopKey && !force) return;
            this.shopKey = key;
            const top = this.panel.scrollTop;
            this.panel.innerHTML = this.header(f.name) + this.specials.dojoHtml(p, f.master!);
            this.panel.scrollTop = top;
            this.specials.bindDojo(this.panel);
        } else if (f.kind === "temple") {
            const lot = this.fortune;
            this.panel.innerHTML = this.header(f.name) + `<div>求簽：香油錢 $${FORTUNE_RULES.PRICE}，每日一次</div>
                <div style="margin:6px 0;"><button data-a="draw" style="${BTN}">求簽</button><button data-a="gear" style="${BTN_DARK}">廟祝：買香燭、符水、神像</button></div>
                <div style="color:#888;font-size:11px;">神打要香燭、符水同神靈嘅像；買齊喺技能頁「特技（X）」請神</div>` +
                (lot ? `<div style="border:1px solid #844;border-radius:6px;padding:8px;margin-top:6px;">
                    <div><b>第${esc(lot.name)}籤</b>　<span style="color:${lot.level.startsWith("上") ? "#6f6" : lot.level.startsWith("下") ? "#f66" : "#FFD700"}">${esc(lot.level)}</span></div>
                    <div style="margin-top:4px;line-height:1.7;">${esc(lot.poem).split(" ").join("<br>")}</div>
                    ${lot.info ? `<div style="margin-top:4px;color:#aaa;">${esc(lot.info)}</div>` : ""}</div>` : "");
            this.bind("draw", () => this.room.send("fortuneDraw"));
            this.bind("gear", () => { this.shopView = true; this.shopKey = ""; this.renderFacility(true); });
        } else if (f.kind === "bank") {
            this.panel.innerHTML = this.header(f.name) + `
                <div>現金 <b>$${p.money}</b>　存款 <b>$${p.bank ?? 0}</b></div>
                <div style="margin-top:8px;"><input id="ecoAmt" type="number" min="1" style="${INPUT}" placeholder="金額">
                <button data-a="dep" style="${BTN}">存入</button><button data-a="wd" style="${BTN}">提取</button>
                <button data-a="depAll" style="${BTN_DARK}">全部存入</button></div>` + (f.safeBox ? this.safeBoxHtml(p) : "");
            const amt = () => Number((this.panel.querySelector("#ecoAmt") as HTMLInputElement)?.value || 0);
            this.bind("dep", () => this.room.send("bankDeposit", { amount: amt() }));
            this.bind("wd", () => this.room.send("bankWithdraw", { amount: amt() }));
            this.bind("depAll", () => this.room.send("bankDeposit", { amount: p.money }));
            if (f.safeBox) {
                const wire = (attr: string, msg: string) => this.panel.querySelectorAll<HTMLButtonElement>(`button[${attr}]`).forEach((b) => {
                    b.onclick = () => this.room.send(msg, { index: Number(b.getAttribute(attr)) });
                });
                wire("data-boxin", "safeDeposit");
                wire("data-boxout", "safeWithdraw");
            }
        } else if (f.kind === "pawn") {
            const rows: string[] = [];
            groupBag(p, stackable).forEach(({ it, index: i, count }) => {
                const d = originalItem(it?.baseId);
                const full = roundsPerBox(it?.baseId);
                const price = d?.price ? Math.floor(d.price * ECONOMY_RULES.PAWN_RATE * (full ? Math.min(1, it.value / full) : 1)) : 0;
                rows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #333;">
                    <span>${esc(it.name)}${count > 1 ? ` ×${count}` : ""}</span>
                    <span>${price > 0 ? `$${price}<button data-sell="${i}" style="${BTN}">賣</button>` : `<span style="color:#666">唔收</span>`}</span></div>`);
            });
            this.panel.innerHTML = this.header(f.name) + `<div style="margin-bottom:6px;">現金 $${p.money}（收價係原價一半）</div>` + (rows.join("") || "背包係空嘅");
            this.panel.querySelectorAll<HTMLButtonElement>("button[data-sell]").forEach((b) => {
                b.onclick = () => this.room.send("pawnSell", { index: Number(b.dataset.sell) });
            });
        } else {
            this.panel.innerHTML = this.header(f.name) + `<div style="margin-bottom:6px;">生命值 ${Math.round(p.hp)} / ${p.maxHp}　現金 $${p.money}</div>` +
                HOSPITAL_TREATMENTS.map((t) => `<div style="display:flex;justify-content:space-between;padding:3px 0;">
                    <span>${t.name}（回復 ${Math.round(t.healRatio * 100)}%）</span>
                    <span>$${t.price}<button data-a="h_${t.id}" style="${BTN}">做</button></span></div>`).join("");
            for (const t of HOSPITAL_TREATMENTS) this.bind(`h_${t.id}`, () => this.room.send("hospitalTreat", { id: t.id }));
        }
    }

    /** 銀行保險箱：左邊存、右邊攞（原裝似交易介面） */
    private safeBoxHtml(p: any): string {
        const line = (name: string, btn: string) => `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid #333;"><span>${esc(name)}</span>${btn}</div>`;
        const rounds = (it: any) => (roundsPerBox(it.baseId) ? `（${it.value} 發）` : "");
        const bag: string[] = [];
        groupBag(p, stackable).forEach(({ it, index: i, count }) => { bag.push(line(it.name + rounds(it) + (count > 1 ? ` ×${count}` : ""), `<button data-boxin="${i}" style="${BTN}">存</button>`)); });
        const box = this.box?.map((it, i) => line(it.name + rounds(it), `<button data-boxout="${i}" style="${BTN_DARK}">攞</button>`));
        return `<hr style="border-color:#444;margin:10px 0;"><b style="color:#FFD700;">保險箱</b> <span style="color:#888;font-size:11px;">${this.box?.length ?? 0} / ${SHOP_RULES.SAFE_BOX_SLOTS}　放喺度唔計負重，死咗都唔會跌</span>
            ${box ? box.join("") || `<div style="color:#666">係空嘅</div>` : "載入中…"}
            <div style="margin-top:8px;"><b>背包</b></div>${bag.join("") || `<div style="color:#666">係空嘅</div>`}`;
    }

    /** 原裝商店：分類揀貨；價錢紅 = 唔夠錢，等級紅 = 未用得住 */
    private renderShop(p: any, f: FacilityDef, force: boolean): void {
        const shop = f.shop as ShopId;
        const stock = shopStock(shop);
        const cats = [...new Set(stock.map((x) => x.cat))];
        if (!cats.includes(this.shopTab)) this.shopTab = cats[0];
        let carried = 0;
        p.inventory?.forEach((it: any) => { carried += weightOf(it?.baseId); });
        p.equipment?.forEach((it: any) => { carried += weightOf(it?.baseId); });
        const limit = maxWeight(p.level, p.str);
        const key = [shop, this.shopTab, p.money, p.level, carried, limit].join("|");
        if (key === this.shopKey && !force) return;
        this.shopKey = key;
        const rows = stock.filter((x) => x.cat === this.shopTab).map((d) => {
            const price = d.price ?? 0;
            const many = !equipSlotOf(d) && price > 0;
            const cantUse = p.role === "police" && equipSlotOf(d) === "weapon" && !POLICE_WEAPONS.has(d.id);
            return `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid #333;">
                <div><b>${esc(d.name)}</b>${d.lv ? ` <span style="font-size:11px;color:#888">${red(d.lv > p.level, `Lv${d.lv}`)}</span>` : ""}${cantUse ? ` <span style="font-size:11px;color:#ff6666">警察用唔到</span>` : ""}
                    <br><span style="color:#aaa;font-size:11px;">${esc(describeStats(d) || d.desc)}　重 ${d.heavy ?? 0}</span></div>
                <div style="white-space:nowrap;text-align:right;">${price ? red(price > p.money, `$${price.toLocaleString()}`) : "免費"}<br>
                    <button data-buy="${d.id}" data-n="1" style="${BTN}">${price ? "買" : "領"}</button>${many ? `<button data-buy="${d.id}" data-n="5" style="${BTN_DARK}">×5</button>` : ""}</div></div>`;
        }).join("");
        const top = this.panel.scrollTop;
        this.panel.innerHTML = this.header(this.shopView ? SHOP_NAMES[shop] : f.name) +
            `<div>現金 <b>$${p.money.toLocaleString()}</b>　負重 ${red(carried > limit, `${carried} / ${limit}`)}</div>
            <div style="margin:6px 0;">${cats.map((c) => `<button data-tab="${esc(c)}" style="${c === this.shopTab ? BTN : BTN_DARK}">${esc(c)}</button>`).join("")}
            ${this.shopView ? `<button data-a="back" style="${BTN_DARK}">返回</button>` : ""}</div>${rows}`;
        this.panel.scrollTop = top;
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-tab]").forEach((b) => {
            b.onclick = () => { this.shopTab = b.dataset.tab!; b.blur(); this.panel.scrollTop = 0; this.renderFacility(true); };
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-buy]").forEach((b) => {
            b.onclick = () => { b.blur(); this.room.send("shopBuy", { shop, baseId: b.dataset.buy, qty: Number(b.dataset.n) }); };
        });
        this.bind("back", () => { this.shopView = false; this.renderFacility(true); });
    }

    /** 原裝博彩會：買六合彩（自己揀 6 個號碼或者電腦揀）、睇攪珠結果、攞彩票對獎 */
    private renderBetting(p: any, f: FacilityDef): void {
        const m = this.mark6;
        const pad2 = (n: number) => String(n).padStart(2, "0");
        let html = this.header(f.name);
        if (!m) { this.panel.innerHTML = html + "載入中…"; return; }
        html += `<div>六合彩：每晚七點攪珠；一注 $${m.price}（揀 ${MARK6_RULES.PICK} 個 1–${MARK6_RULES.MAX_NUMBER}）。而家買係 <b>${esc(m.nextDrawId)}</b> 期</div>
            <div style="margin:6px 0;">${Array.from({ length: MARK6_RULES.PICK }, (_, i) =>
                `<input class="m6n" type="number" min="1" max="${MARK6_RULES.MAX_NUMBER}" style="${INPUT}width:38px;" data-i="${i}">`).join("")}</div>
            <button data-a="buy" style="${BTN}">買</button><button data-a="qp" style="${BTN_DARK}">電腦揀</button>
            <div style="margin-top:8px;"><b>攪珠結果</b></div>`;
        html += (m.results || []).map((r: any) => `<div>${esc(r.drawId)}：${r.numbers.map(pad2).join(" ")}　特別 ${pad2(r.special)}</div>`).join("") || `<div style="color:#888;">未有</div>`;
        const tickets: string[] = [];
        p.inventory?.forEach((it: any, i: number) => {
            if (it.baseId === MARK6_RULES.TICKET_BASE_ID) tickets.push(`<div style="display:flex;justify-content:space-between;"><span>${esc(it.name)}</span><button data-claim="${i}" style="${BTN}">對獎</button></div>`);
        });
        html += `<div style="margin-top:8px;"><b>你嘅彩票</b></div>` + (tickets.join("") || `<div style="color:#888;">冇</div>`);
        html += `<div style="color:#888;font-size:11px;margin-top:6px;">${MARK6_PRIZES.map((x) => `${x.name} $${x.prize}`).join("、")}</div>`;
        html += `<hr style="border-color:#444;"><div><b>大細、魚蝦蟹</b>　注碼 <input id="gBet" type="number" min="${GAMBLE_RULES.MIN_BET}" max="${GAMBLE_RULES.MAX_BET}" value="100" style="${INPUT}width:70px;"></div>
            <div>大細：<button data-a="big" style="${BTN}">押大</button><button data-a="small" style="${BTN}">押細</button></div>
            <div>魚蝦蟹：${GAMBLE_RULES.FISH_PRAWN_CRAB.map((n, i) => `<button data-fpc="${i}" style="${BTN_DARK}">${n}</button>`).join("")}</div>`;
        this.panel.innerHTML = html;
        const bet = () => Number((this.panel.querySelector("#gBet") as HTMLInputElement)?.value || 0);
        this.bind("big", () => this.room.send("sicBo", { bet: "big", amount: bet() }));
        this.bind("small", () => this.room.send("sicBo", { bet: "small", amount: bet() }));
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-fpc]").forEach((b) => {
            b.onclick = () => this.room.send("fishPrawnCrab", { pick: Number(b.dataset.fpc), amount: bet() });
        });
        const refresh = () => window.setTimeout(() => this.room.send("mark6Info"), 400);
        this.bind("buy", () => {
            const nums = [...this.panel.querySelectorAll<HTMLInputElement>("input.m6n")].map((x) => Number(x.value));
            this.room.send("mark6Buy", { numbers: nums });
            refresh();
        });
        this.bind("qp", () => { this.room.send("mark6Buy", { quickPick: true }); refresh(); });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-claim]").forEach((b) => {
            b.onclick = () => { this.room.send("mark6Claim", { index: Number(b.dataset.claim) }); refresh(); };
        });
    }

    /** 原裝速遞公司：六個工作揀一個，送到目的地先收錢 */
    private renderCourier(f: FacilityDef): void {
        const c = this.courier;
        let html = this.header(f.name);
        if (!c) { this.panel.innerHTML = html + "載入中…"; return; }
        if (c.error) { this.panel.innerHTML = html + esc(c.error); return; }
        if (c.active) html += `<div style="margin-bottom:6px;">手上工作：送去「${esc(c.active.dest)}」（$${Number(c.active.pay)}）<button data-a="cc" style="${BTN_DARK}">放棄</button></div>`;
        html += c.jobs.map((j: any, i: number) => `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid #333;">
            <span>送去「${esc(j.dest)}」</span><span>$${Number(j.pay)}${c.active ? "" : `<button data-job="${i}" style="${BTN}">接</button>`}</span></div>`).join("");
        this.panel.innerHTML = html;
        this.bind("cc", () => { this.room.send("courierCancel"); window.setTimeout(() => this.room.send("courierList"), 400); });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-job]").forEach((b) => {
            b.onclick = () => { this.room.send("courierAccept", { index: Number(b.dataset.job) }); window.setTimeout(() => this.room.send("courierList"), 400); };
        });
    }

    /** 原裝警署（監獄入口）：保釋（善惡值越高越平）；警察可以放犯（會降職） */
    private renderPolice(p: any, f: FacilityDef): void {
        const m = this.prison;
        let html = this.header(f.name);
        if (!m) { this.panel.innerHTML = html + "載入中…"; return; }
        html += `<div style="margin-bottom:6px;">監獄入面（善惡值係正數，保釋金平啲）：</div>`;
        html += (m.prisoners || []).map((x: any) => `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid #333;">
            <span>${esc(x.name)}（剩 ${Number(x.minutesLeft)} 分鐘）</span>
            <span>${x.sessionId === this.room.sessionId ? "" : `<button data-bail="${esc(x.sessionId)}" style="${BTN}">保釋 $${Number(x.bail)}</button>`}
            ${m.isPolice && x.sessionId !== this.room.sessionId ? `<button data-release="${esc(x.sessionId)}" style="${BTN_DARK}">放犯（會降職）</button>` : ""}</span></div>`).join("")
            || `<div style="color:#888;">監獄冇人</div>`;
        if (m.isPolice && f.shop) html += `<div style="margin-top:8px;"><button data-a="gear" style="${BTN}">裝備部（警棍、警鎗、子彈）</button></div>`;
        this.panel.innerHTML = html;
        this.bind("gear", () => { this.shopView = true; this.shopKey = ""; this.renderFacility(true); });
        const refresh = () => window.setTimeout(() => this.room.send("prisonList"), 400);
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-bail]").forEach((b) => {
            b.onclick = () => { this.room.send("prisonBail", { targetId: b.dataset.bail }); refresh(); };
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-release]").forEach((b) => {
            b.onclick = () => { if (window.confirm("放犯會即刻降職，確定？")) { this.room.send("prisonRelease", { targetId: b.dataset.release }); refresh(); } };
        });
    }

    // ==================== NPC 選單（追殺令、收保護費） ====================

    private openNpc(npc: any): void {
        // 任務 NPC：直接傾偈（古惑仔仲可以喺面板發追殺令，所以照開面板，入面有「傾偈」掣）
        if (npc.npcType === "quest" && this.me()?.role !== "triad") { this.room.send("interact", { npcId: npc.id }); return; }
        this.npc = npc;
        this.panel.style.display = "block";
        this.room.send("bountyList");
        this.renderNpc(true);
    }

    private closeNpc(): void {
        this.npc = null;
        this.panel.style.display = "none";
    }

    /** 原裝：NPC「你想做乜？」— 發追殺令、執行追殺任務（古惑仔）；舖頭可以收保護費 */
    private renderNpc(force = false): void {
        const p = this.me();
        const n = this.npc;
        if (!p || !n) return;
        if (this.panel.contains(document.activeElement) && !force) return;
        let html = this.header(n.name) + `<div style="margin-bottom:6px;">你想做乜？</div>`;
        if (n.npcType === "quest") html += `<div style="margin-bottom:8px;"><button data-a="talk" style="${BTN}">傾偈</button></div>`;
        if (p.role === "triad") {
            html += `<div><b>發追殺令</b><br>目標：<input id="bName" style="${INPUT}" placeholder="玩家名"> 酬金：<input id="bReward" type="number" min="${BOUNTY_RULES.MIN_REWARD}" style="${INPUT}width:70px;">
                <button data-a="issue" style="${BTN}">確定</button></div>
                <div style="margin-top:6px;"><b>執行追殺任務</b></div>`;
            const rows = this.bounties.filter((b) => !b.onMe).map((b) => `<div style="display:flex;justify-content:space-between;padding:2px 0;">
                <span>${esc(b.targetName)}　$${Number(b.reward)}（${esc(b.issuerName)} 發）</span>
                ${b.mine ? `<span style="color:#888">你發嘅</span>` : b.taken ? `<span style="color:#6f6">已接</span>` : `<button data-take="${esc(b.id)}" style="${BTN}">執行</button>`}</div>`);
            html += rows.join("") || `<div style="color:#888;">暫時冇追殺任務</div>`;
        } else {
            html += `<div style="color:#888;">古惑仔先可以發追殺令、執行追殺任務</div>`;
        }
        if (n.npcType === "shop" && p.role !== "police") {
            html += `<div style="margin-top:8px;"><b>收保護費</b>（$${PROTECTION_RULES.MIN}–$${PROTECTION_RULES.MAX}，每 $${PROTECTION_RULES.UNIT} 扣 1 點善惡值）<br>
                <input id="pAmt" type="range" min="${PROTECTION_RULES.MIN}" max="${PROTECTION_RULES.MAX}" step="${PROTECTION_RULES.UNIT}" value="100" style="width:200px;">
                <span id="pShow">$100</span><button data-a="collect" style="${BTN}">收</button></div>`;
        }
        this.panel.innerHTML = html;
        const val = (id: string) => (this.panel.querySelector(`#${id}`) as HTMLInputElement)?.value || "";
        this.bind("issue", () => {
            this.room.send("bountyIssue", { targetName: val("bName"), reward: Number(val("bReward")) });
            window.setTimeout(() => this.room.send("bountyList"), 400);
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-take]").forEach((b) => {
            b.onclick = () => { this.room.send("bountyTake", { id: b.dataset.take }); window.setTimeout(() => this.room.send("bountyList"), 400); };
        });
        const slider = this.panel.querySelector("#pAmt") as HTMLInputElement | null;
        if (slider) slider.oninput = () => { (this.panel.querySelector("#pShow") as HTMLElement).textContent = `$${slider.value}`; };
        this.bind("talk", () => { this.closeNpc(); this.room.send("interact", { npcId: n.id }); });
        this.bind("collect", () => this.room.send("protectionCollect", { npcId: n.id, amount: Number(val("pAmt")) }));
    }

    /** 原裝會所大廈大堂：租用會所、進入會所、更改密碼、停止租用；入咗會所用倉庫、擺會所守衛 */
    private renderClubhouse(p: any, f: FacilityDef): void {
        this.renderClubhouseInner(p, f);
        // 原裝會所秘書處：攞手下經驗（唔使有社團）
        const sec = document.createElement("div");
        sec.style.cssText = "margin-top:8px;padding-top:6px;border-top:1px solid #444;";
        sec.innerHTML = `<b>秘書處</b>：手下經驗 ${Math.floor(p.downlineExp ?? 0)}（手下 ${Number(p.downlineCount ?? 0)} 人）<button data-a="sec" style="${BTN}">攞</button>`;
        this.panel.appendChild(sec);
        this.bind("sec", () => this.room.send("downlineCollect"));
    }

    private renderClubhouseInner(p: any, f: FacilityDef): void {
        const c = this.club;
        const kindName = (k: string) => (k === "active" ? "主動型" : "被動型");
        const pw = (id: string) => (this.panel.querySelector(`#${id}`) as HTMLInputElement)?.value || "";
        const refresh = () => window.setTimeout(() => this.room.send("clubhouseInfo"), 400);
        let html = this.header(f.name);
        if (!c) { this.panel.innerHTML = html + "載入中…"; return; }
        if (!c.hasSociety) { this.panel.innerHTML = html + "會所係社團租用嘅；你未有社團。"; return; }
        if (!c.rented) {
            html += `<div>你哋社團未有會所。租金 $${c.rentPerWeek}／${c.rentDays} 日（社團資金付，到期自動續租），送 2 個會所守衛。</div>
                <div style="color:#aaa;font-size:12px;margin:4px 0;">有會所先可以招聘更多地盤守衛；社戰否戰時，約戰方要殺晒會所守衛先贏。</div>`;
            html += c.canManage
                ? `<div>設定密碼：<input id="clubPw" type="password" maxlength="8" style="${INPUT}"><button data-a="rent" style="${BTN}">租用會所</button></div>`
                : `<div style="color:#888;">要揸fit人或以上先可以租用</div>`;
            this.panel.innerHTML = html;
            this.bind("rent", () => this.room.send("clubhouseRent", { password: pw("clubPw") }));
            return;
        }
        const until = new Date(c.rentedUntil).toLocaleString("zh-HK", { hour12: false });
        if (!c.inside) {
            html += `<div>租到 ${esc(until)}</div>
                <div style="margin-top:6px;">密碼：<input id="clubPw" type="password" maxlength="8" style="${INPUT}"><button data-a="enter" style="${BTN}">進入會所</button></div>`;
            this.panel.innerHTML = html;
            this.bind("enter", () => this.room.send("clubhouseEnter", { password: pw("clubPw") }));
            return;
        }
        html += `<div>租到 ${esc(until)}　社團資金 $${Number(c.funds)}<button data-a="leave" style="${BTN_DARK}">離開會所</button></div>`;
        // 倉庫
        html += `<div style="margin-top:8px;"><b>社團倉庫</b>（${(c.warehouse || []).length} 件）</div>`;
        (c.warehouse || []).forEach((w: any, i: number) => {
            html += `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid #333;"><span>${esc(w.name)}</span><button data-wd="${i}" style="${BTN_DARK}">攞走</button></div>`;
        });
        html += `<div style="margin-top:6px;"><b>你嘅背包</b></div>`;
        p.inventory?.forEach((it: any, i: number) => {
            html += `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid #333;"><span>${esc(it.name)}</span><button data-dep="${i}" style="${BTN}">存入</button></div>`;
        });
        // 會所守衛
        html += `<div style="margin-top:8px;"><b>會所守衛</b>（${(c.guards || []).length}／${c.maxGuards}）</div>`;
        (c.guards || []).forEach((g: any) => {
            html += `<div>• ${kindName(g.kind)} Lv${g.level}${g.isDefault ? "（會所送）" : ""}${c.canManage && !g.isDefault ? `<button data-recall="${esc(g.id)}" style="${BTN_DARK}">撤走</button>` : ""}</div>`;
        });
        if (c.canManage && (c.pool || []).length && (c.guards || []).length < c.maxGuards) {
            html += `<div>守衛庫：${c.pool.map((g: any) => `${kindName(g.kind)} Lv${g.level}<button data-deploy="${esc(g.id)}" style="${BTN}">擺入會所</button>`).join(" ")}</div>`;
        }
        if (c.canManage) {
            html += `<div style="margin-top:8px;">新密碼：<input id="clubPw2" type="password" maxlength="8" style="${INPUT}"><button data-a="pw" style="${BTN}">更改密碼</button></div>
                <div><button data-a="stop" style="${BTN_DARK}">停止租用</button></div>`;
        }
        this.panel.innerHTML = html;
        this.bind("leave", () => { this.room.send("clubhouseLeave"); });
        this.bind("pw", () => this.room.send("clubhousePassword", { password: pw("clubPw2") }));
        this.bind("stop", () => { if (window.confirm("停止租用會所？（倉庫物品會保留）")) this.room.send("clubhouseStop"); });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-wd]").forEach((b) => {
            b.onclick = () => { this.room.send("societyWithdraw", { warehouseIndex: Number(b.dataset.wd) }); refresh(); };
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-dep]").forEach((b) => {
            b.onclick = () => { this.room.send("societyDeposit", { itemIndex: Number(b.dataset.dep) }); refresh(); };
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-recall]").forEach((b) => {
            b.onclick = () => this.room.send("clubhouseRecallGuard", { guardId: b.dataset.recall });
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-deploy]").forEach((b) => {
            b.onclick = () => this.room.send("clubhouseDeployGuard", { guardId: b.dataset.deploy });
        });
    }

    private bind(a: string, fn: () => void): void {
        const b = this.panel.querySelector<HTMLButtonElement>(`button[data-a="${a}"]`);
        if (b) b.onclick = fn;
    }

    // ==================== 交易 ====================

    private toggleNearbyPlayers(): void {
        if (this.trade) return;
        if (this.panel.style.display !== "none" && !this.current) { this.panel.style.display = "none"; return; }
        this.closeFacility();
        this.housing.refresh();
        const me = this.me();
        const pos = this.myPos();
        const rows: string[] = [];
        (this.room.state as any).players?.forEach((p: any, sid: string) => {
            if (sid === this.room.sessionId || !pos) return;
            const d = Math.hypot(p.x - pos.x, p.z - pos.z);
            if (d > ECONOMY_RULES.TRADE_RANGE * 2) return;
            const frisk = me?.role === "police" ? `<button data-frisk="${sid}" style="${BTN_DARK}">搜身</button>` : "";
            const recruit = !p.uplineUid ? `<button data-recruit="${sid}" style="${BTN_DARK}">徵召手下</button>` : "";
            rows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0;"><span>${esc(p.name)}（${d.toFixed(0)}m）</span>
                <span><button data-trade="${sid}" style="${BTN}">邀請交易</button>${frisk}${recruit}${this.housing.keyButtons(sid)}</span></div>`);
        });
        this.panel.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:8px;"><b style="color:#FFD700;font-size:15px;">附近玩家</b>
            <span data-close style="${CLOSE}">Y 關閉</span></div>` + (rows.join("") || `<div style="color:#666">附近冇人（要行近 ${ECONOMY_RULES.TRADE_RANGE} 米內）</div>`);
        this.panel.style.display = "block";
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-trade]").forEach((b) => {
            b.onclick = () => { this.room.send("tradeRequest", { targetId: b.dataset.trade }); this.panel.style.display = "none"; };
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-frisk]").forEach((b) => {
            b.onclick = () => this.room.send("frisk", { targetId: b.dataset.frisk });
        });
        this.panel.querySelectorAll<HTMLButtonElement>("button[data-recruit]").forEach((b) => {
            b.onclick = () => this.room.send("downlineInvite", { targetId: b.dataset.recruit });
        });
        void me;
    }

    private showInvite(fromId: string, fromName: string): void {
        const box = this.div(PANEL + "display:block;top:40%;right:auto;left:50%;transform:translateX(-50%);width:260px;text-align:center;");
        box.innerHTML = `<div style="margin-bottom:10px;">${esc(fromName)} 想同你交易</div>
            <button data-r="1" style="${BTN}">接受</button><button data-r="0" style="${BTN_DARK}">拒絕</button>`;
        box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
            b.onclick = () => { this.room.send("tradeRespond", { fromId, accept: b.dataset.r === "1" }); box.remove(); };
        });
        window.setTimeout(() => box.remove(), 30_000);
    }

    private renderTrade(): void {
        const t = this.trade;
        const p = this.me();
        if (!t || !p) return;
        this.tradePanel.style.display = "block";
        const mineIdx = new Set<number>(t.mine.items.map((i: any) => i.index));
        this.tradeSel = new Set(mineIdx);
        const status = (o: any) => o.confirmed ? `<b style="color:#6f6">已確認</b>` : o.locked ? `<b style="color:#FFD700">已鎖定</b>` : `<span style="color:#888">揀緊</span>`;
        const invRows: string[] = [];
        p.inventory?.forEach((it: any, i: number) => {
            invRows.push(`<label style="display:block;padding:2px 0;"><input type="checkbox" data-i="${i}" ${mineIdx.has(i) ? "checked" : ""}> ${esc(it.name)}</label>`);
        });
        this.tradePanel.innerHTML = `
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><b style="color:#FFD700;font-size:15px;">同 ${esc(t.partnerName)} 交易</b></div>
            <div style="margin-bottom:6px;"><b>對方出：</b>${status(t.theirs)}<br>
              ${t.theirs.items.map((i: any) => esc(i.name)).join("、") || "（冇物品）"}　$${t.theirs.money}</div>
            <hr style="border-color:#444;">
            <div><b>你出：</b>${status(t.mine)}</div>
            <div style="max-height:180px;overflow-y:auto;margin:4px 0;">${invRows.join("") || "背包係空嘅"}</div>
            <div>金錢 <input id="tradeMoney" type="number" min="0" value="${t.mine.money}" style="${INPUT}">（現金 $${p.money}）</div>
            <div style="margin-top:8px;">
              <button data-t="offer" style="${BTN}">更新出價</button>
              <button data-t="lock" style="${BTN}">鎖定</button>
              <button data-t="confirm" style="${BTN}">確認</button>
              <button data-t="cancel" style="${BTN_DARK}">取消</button>
            </div>`;
        const on = (a: string, fn: () => void) => {
            const b = this.tradePanel.querySelector<HTMLButtonElement>(`button[data-t="${a}"]`);
            if (b) b.onclick = fn;
        };
        on("offer", () => {
            const items = [...this.tradePanel.querySelectorAll<HTMLInputElement>("input[data-i]")].filter((c) => c.checked).map((c) => Number(c.dataset.i));
            const money = Number((this.tradePanel.querySelector("#tradeMoney") as HTMLInputElement)?.value || 0);
            this.room.send("tradeOffer", { items, money });
        });
        on("lock", () => this.room.send("tradeLock"));
        on("confirm", () => this.room.send("tradeConfirm"));
        on("cancel", () => this.room.send("tradeCancel"));
    }
}
