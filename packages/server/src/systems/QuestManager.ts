import { Client } from "colyseus";
import { Player, Quest } from "../rooms/schema/GameState";
import { IQuestDef, PROFESSION_RULES, PROFESSION_NAMES } from "@gangs-online/shared";
import { gainExp } from "./OriginalCombat";
// 使用 TypeScript resolveJsonModule 從外部 JSON 文件加載任務數據
import questData from "../data/quests.json";

/**
 * 任務管理器 (Phase 10: Data-Driven Quest System)
 * 負責管理任務數據和處理任務邏輯
 */
export class QuestManager {
    private questDefinitions: Map<string, IQuestDef> = new Map();

    constructor() {
        this.loadQuestData();
    }

    /**
     * 從外部 JSON 文件加載任務數據
     */
    private loadQuestData(): void {
        const quests = questData as IQuestDef[];
        quests.forEach((quest) => {
            this.questDefinitions.set(quest.id, quest);
        });
        console.log(`✅ QuestManager: Loaded ${this.questDefinitions.size} quests from quests.json`);
    }

    /**
     * 獲取任務定義
     */
    getQuestDefinition(questId: string): IQuestDef | undefined {
        return this.questDefinitions.get(questId);
    }

    /**
     * 獲取所有任務定義
     */
    getAllQuestDefinitions(): IQuestDef[] {
        return Array.from(this.questDefinitions.values());
    }

    /**
     * 獲取任務定義 Map (Phase 12: 用於持久化系統)
     */
    getQuestDefinitions(): Map<string, IQuestDef> {
        return this.questDefinitions;
    }

    /**
     * 獲取第一個可接任務（沒有前置任務的）
     */
    getFirstAvailableQuest(): IQuestDef | undefined {
        // 目前返回第一個任務
        return this.questDefinitions.get("q1_first_blood");
    }

    /**
     * 接受任務
     */
    acceptQuest(client: Client, player: Player, questId: string): boolean {
        const questDef = this.questDefinitions.get(questId);

        if (!questDef) {
            client.send("notification", "找不到這個任務！");
            return false;
        }

        if (player.activeQuest) {
            client.send("notification", "你已經有進行中的任務了！");
            return false;
        }
        // 原裝轉職任務：只限指定職業接（轉咗唔可以再轉）
        const role = player.role || "citizen";
        if (questDef.requireRole && questDef.requireRole !== role) {
            client.send("notification", `呢個任務只限${PROFESSION_NAMES[questDef.requireRole]}，你係${PROFESSION_NAMES[role as keyof typeof PROFESSION_NAMES] ?? role}`);
            return false;
        }
        if (questDef.grantRole === "police" && (player.moral < PROFESSION_RULES.POLICE_MIN_MORAL || player.evilValue > 0)) {
            client.send("notification", "警隊唔收有案底嘅人（善惡值要 0 或以上、冇通緝）");
            return false;
        }

        // 創建新的任務狀態
        const newQuest = new Quest();
        newQuest.id = questDef.id;
        newQuest.name = questDef.name;
        newQuest.description = questDef.description;
        newQuest.requiredCount = questDef.requiredCount;
        newQuest.currentCount = 0;
        newQuest.completed = false;
        newQuest.rewardXp = questDef.reward.xp;
        newQuest.rewardMoney = questDef.reward.money;

        player.activeQuest = newQuest;

        // 發送任務狀態更新消息到客戶端
        const questState = {
            id: newQuest.id,
            name: newQuest.name,
            description: newQuest.description,
            currentCount: newQuest.currentCount,
            requiredCount: newQuest.requiredCount,
            completed: newQuest.completed,
            rewardXp: newQuest.rewardXp,
            rewardMoney: newQuest.rewardMoney,
        };
        console.log("📋 [Server] Sending questStateUpdate:", questState);
        client.send("questStateUpdate", questState);

        client.send("notification", `接受任務: ${questDef.name}`);
        console.log(`📋 ${player.name} accepted quest: ${questDef.name}`);

        return true;
    }

    /**
     * 更新任務進度（擊殺敵人時調用）
     */
    updateKillProgress(client: Client, player: Player, enemyId: string): void {
        if (!player.activeQuest || player.activeQuest.completed) return;

        const questDef = this.questDefinitions.get(player.activeQuest.id);
        if (!questDef || questDef.type !== "kill") return;

        // 檢查是否是目標敵人（使用 includes 允許 "mob_thug_1" 匹配 "mob_thug"）
        if (enemyId.includes(questDef.targetId)) {
            player.activeQuest.currentCount++;
            console.log(`📋 Quest progress: ${player.activeQuest.currentCount}/${player.activeQuest.requiredCount}`);

            if (player.activeQuest.currentCount >= player.activeQuest.requiredCount) {
                player.activeQuest.completed = true;
                client.send("notification", "任務目標達成！返去交任務。");
                console.log(`✅ Quest completed: ${player.activeQuest.name}`);
            } else {
                client.send(
                    "notification",
                    `任務進度: ${player.activeQuest.currentCount}/${player.activeQuest.requiredCount}`
                );
            }

            // 發送任務狀態更新消息
            client.send("questStateUpdate", {
                id: player.activeQuest.id,
                name: player.activeQuest.name,
                description: player.activeQuest.description,
                currentCount: player.activeQuest.currentCount,
                requiredCount: player.activeQuest.requiredCount,
                completed: player.activeQuest.completed,
                rewardXp: player.activeQuest.rewardXp,
                rewardMoney: player.activeQuest.rewardMoney,
            });
        }
    }

    /**
     * 完成任務並領取獎勵
     */
    completeQuest(
        client: Client,
        player: Player,
        broadcast: (type: string, data: any) => void
    ): { xpGained: number; moneyGained: number; newLevel: number | null } | null {
        if (!player.activeQuest || !player.activeQuest.completed) {
            client.send("notification", "你還沒有完成任務！");
            return null;
        }

        const quest = player.activeQuest;
        const questDef = this.questDefinitions.get(quest.id);

        // 發放獎勵
        const xpGained = quest.rewardXp;
        const moneyGained = quest.rewardMoney;

        player.money += moneyGained;

        // 原裝累計經驗表同升級
        const newLevel = gainExp(player, xpGained);
        if (newLevel !== null) {
            broadcast("chat", { sessionId: "SYSTEM", text: `🎉 ${player.name} 升到 Lv${newLevel}！` });
        }

        // 原裝轉職：古惑仔入預設社團（由會員做起）、警察由警員做起
        if (questDef?.grantRole && (player.role || "citizen") === "citizen") {
            player.role = questDef.grantRole;
            player.rank = 0;
            player.society = questDef.grantRole === "triad" ? (questDef.grantSociety ?? "") : "";
            const what = questDef.grantRole === "triad" ? `加入咗${player.society}，由會員做起` : "加入咗警隊，由警員做起";
            client.send("notification", `你${what}！`);
            broadcast("chat", { sessionId: "SYSTEM", text: `${player.name} ${what}` });
        }

        client.send("notification", `任務完成！獲得 $${moneyGained}, ${xpGained}XP`);
        console.log(`🎉 ${player.name} completed quest: ${quest.name}`);

        // 清除當前任務
        player.activeQuest = null;

        // 發送任務清除消息
        client.send("questStateUpdate", null);

        return { xpGained, moneyGained, newLevel };
    }

    /**
     * 放棄任務
     */
    abandonQuest(client: Client, player: Player): boolean {
        if (!player.activeQuest) {
            client.send("notification", "你沒有進行中的任務！");
            return false;
        }

        const questName = player.activeQuest.name;
        player.activeQuest = null;

        // 發送任務清除消息
        client.send("questStateUpdate", null);

        client.send("notification", `已放棄任務: ${questName}`);
        console.log(`❌ ${player.name} abandoned quest: ${questName}`);

        return true;
    }
}
