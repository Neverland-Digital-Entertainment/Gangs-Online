import * as BABYLON from "@babylonjs/core";
import * as GUI from "@babylonjs/gui";
import { PlayerUIElements } from "../types";
import { linkAboveHead } from "../ui/headLink";

/** NPC 名牌顏色（敵人一律紅色） */
const NPC_NAME_COLORS: Record<string, string> = { police: "#9CC8FF", quest: "#FFD970", shop: "#FFD970" };
const NPC_HP_WIDTH = 64;

export interface NpcUIElements {
    container: GUI.Rectangle;
    hpBg: GUI.Rectangle;
    hpFg: GUI.Rectangle;
    nameLabel: GUI.TextBlock;
    hostile: boolean;
}

/**
 * UI系統
 * 負責玩家UI元素的創建和更新（名字標籤、血條、戰鬥指示器）
 */
export class UISystem {
    private uiTexture: GUI.AdvancedDynamicTexture;

    constructor(uiTexture: GUI.AdvancedDynamicTexture) {
        this.uiTexture = uiTexture;
    }

    /**
     * 為玩家創建UI元素（名字標籤 + 血條 + 戰鬥指示器）
     */
    createPlayerUI(mesh: BABYLON.AbstractMesh, name: string): PlayerUIElements {
        const container = new GUI.Rectangle();
        container.width = "120px";
        container.height = "60px";
        container.thickness = 0;
        this.uiTexture.addControl(container);
        linkAboveHead(this.uiTexture, container, mesh, 32);

        // Combat Indicator (Sword emoji)
        const combatIndicator = new GUI.TextBlock();
        combatIndicator.text = "⚔️";
        combatIndicator.color = "red";
        combatIndicator.fontSize = 24;
        combatIndicator.top = "-25px";
        combatIndicator.isVisible = false; // Hidden by default
        container.addControl(combatIndicator);

        // Name - 只顯示名字，不加等級或頭銜
        const nameLabel = new GUI.TextBlock();
        nameLabel.text = name;
        nameLabel.color = "white";
        nameLabel.fontSize = 14;
        nameLabel.top = "0px";
        nameLabel.shadowBlur = 3;
        nameLabel.shadowColor = "black";
        container.addControl(nameLabel);

        // HP Bar Background (Red)
        const hpBg = new GUI.Rectangle();
        hpBg.width = "80px";
        hpBg.height = "8px";
        hpBg.color = "black";
        hpBg.thickness = 1;
        hpBg.background = "red";
        hpBg.top = "20px";
        container.addControl(hpBg);

        // HP Bar Foreground (Green)
        const hpFg = new GUI.Rectangle();
        hpFg.width = "80px"; // Start full
        hpFg.height = "8px";
        hpFg.thickness = 0;
        hpFg.background = "#00FF00";
        hpFg.horizontalAlignment = GUI.Control.HORIZONTAL_ALIGNMENT_LEFT;
        hpBg.addControl(hpFg);

        return { container, hpFg, hpBg, combatIndicator, nameLabel };
    }

    /**
     * 更新血條
     */
    updateHealthBar(ui: PlayerUIElements, currentHp: number, maxHp: number): void {
        const percent = Math.max(0, currentHp / maxHp);
        ui.hpFg.width = `${percent * 80}px`;
    }

    /**
     * 設置戰鬥指示器可見性
     */
    setCombatIndicator(ui: PlayerUIElements, visible: boolean): void {
        ui.combatIndicator.isVisible = visible;
    }

    /**
     * NPC／敵人頭頂 UI（名牌 + 血條）
     *
     * - 敵人：紅名 + 等級，血條長期顯示
     * - NPC：淨係名（警察藍、任務同商店金、其他白），冇受傷就唔顯示血條
     *
     * 伺服器有啲敵人個名已經帶「Lv20」，有啲冇，所以先剪走再統一加返一次。
     */
    createNpcUI(mesh: BABYLON.AbstractMesh, npc: { name: string; type: string; npcType: string; level: number; hp: number; maxHp: number }, tall = 1): NpcUIElements {
        const hostile = npc.type !== "npc";
        const container = new GUI.Rectangle();
        container.width = "220px";
        container.height = "50px";
        container.thickness = 0;
        this.uiTexture.addControl(container);
        linkAboveHead(this.uiTexture, container, mesh, 18, tall);

        const nameLabel = new GUI.TextBlock();
        const tagged = npc.name.match(/^(.*?)\s*Lv\.?\s*(\d+)$/);
        const name = tagged ? tagged[1] : npc.name;
        nameLabel.text = hostile ? `${name} Lv${tagged ? tagged[2] : npc.level}` : name;
        nameLabel.color = hostile ? "#FF8F80" : NPC_NAME_COLORS[npc.npcType] ?? "white";
        nameLabel.fontSize = 13;
        nameLabel.top = "-8px";
        nameLabel.outlineWidth = 2;
        nameLabel.outlineColor = "rgba(0,0,0,0.85)";
        container.addControl(nameLabel);

        const hpBg = new GUI.Rectangle();
        hpBg.width = `${NPC_HP_WIDTH + 2}px`;
        hpBg.height = "7px";
        hpBg.background = "rgba(0,0,0,0.7)";
        hpBg.color = "black";
        hpBg.thickness = 1;
        hpBg.top = "7px";
        container.addControl(hpBg);

        const hpFg = new GUI.Rectangle();
        hpFg.height = "5px";
        hpFg.background = hostile ? "#E5402F" : "#F0A030";
        hpFg.thickness = 0;
        hpFg.horizontalAlignment = GUI.Control.HORIZONTAL_ALIGNMENT_LEFT;
        hpBg.addControl(hpFg);

        const ui: NpcUIElements = { container, hpBg, hpFg, nameLabel, hostile };
        this.updateNpcHealth(ui, npc.hp, npc.maxHp);
        return ui;
    }

    /** 更新 NPC／敵人血條；冇受傷嘅 NPC 唔顯示 */
    updateNpcHealth(ui: NpcUIElements, currentHp: number, maxHp: number): void {
        const pct = Math.max(0, Math.min(1, currentHp / maxHp));
        ui.hpFg.width = `${pct * NPC_HP_WIDTH}px`;
        ui.hpBg.isVisible = ui.hostile || pct < 1;
    }

    /**
     * 更新玩家名字
     */
    updatePlayerName(nameLabel: GUI.TextBlock | undefined, name: string): void {
        if (!nameLabel) return;
        nameLabel.text = name;
    }

    /**
     * 更新玩家名字顏色（Phase 14: 紅名系統）
     * @param nameLabel 名字標籤
     * @param isWanted 是否為紅名
     */
    updatePlayerNameColor(nameLabel: GUI.TextBlock | undefined, isWanted: boolean): void {
        if (!nameLabel) return;
        nameLabel.color = isWanted ? "#FF0000" : "white"; // 紅名顯示紅色
    }

    /**
     * 更新實體名字顏色（Phase 14）
     * @param ui UI 元素
     * @param isWanted 是否為紅名
     */
    setPlayerWantedState(ui: PlayerUIElements, isWanted: boolean): void {
        if (ui.nameLabel) {
            ui.nameLabel.color = isWanted ? "#FF0000" : "white";
        }
    }
}
