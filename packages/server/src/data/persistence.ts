/**
 * Player Persistence Module (Phase 12: Firebase Persistence & Auth)
 * 負責玩家資料的儲存和載入
 */
import { Player, Item, Quest } from "../rooms/schema/GameState";
import { IQuestDef, WEAPON_ENHANCE_CONFIG, normaliseSkills, normaliseMoves, normaliseGarage, normaliseStocks } from "@gangs-online/shared";
import { getFirestore, getFieldValue, isFirebaseInitialized } from "../services/FirebaseService";
import { guildService } from "../services/GuildService";
import { homeDoorstep } from "../systems/OriginalHousing";

/**
 * 儲存玩家資料到 Firebase
 * @param player 玩家物件
 * @param firebaseUid Firebase 用戶 ID
 */
export const savePlayer = async (player: Player, firebaseUid: string): Promise<boolean> => {
    const db = getFirestore();
    if (!db) {
        console.warn("[Persistence] Firebase not initialized, skip save.");
        return false;
    }

    // 序列化背包 (過濾掉 undefined 值)
    const inventory = Array.from(player.inventory)
        .filter((item): item is Item => item !== undefined)
        .map((item) => ({
            id: item.id,
            name: item.name,
            type: item.type,
            value: item.value,
            // Phase 21: 武器升級系統欄位
            baseId: item.baseId || "",
            enhanceLevel: item.enhanceLevel || 0,
            failCount: item.failCount || 0
        }));

    // 原裝裝備位（slot → 物品）
    const equipment: Record<string, any> = {};
    player.equipment.forEach((item, slot) => {
        if (item) equipment[slot] = { id: item.id, name: item.name, type: item.type, value: item.value, baseId: item.baseId || "" };
    });

    // 序列化任務
    let activeQuest: any = null;
    if (player.activeQuest) {
        activeQuest = {
            id: player.activeQuest.id,
            currentCount: player.activeQuest.currentCount,
            completed: player.activeQuest.completed
        };
    }

    const at = homeDoorstep(player.home) ?? player; // 喺屋入面就存大廈門口
    const saveData = {
        name: player.name,
        level: player.level,
        xp: player.xp,
        maxXp: player.maxXp,
        money: player.money,
        maxHp: player.maxHp,
        x: at.x,
        z: at.z,
        inventory: inventory,
        activeQuest: activeQuest,
        // Phase 13: 幫會資料現在只存在 guilds 集合，不再存在 players
        // Phase 14: 罪惡值（登出時保存，但監獄釋放會重置）
        evilValue: player.evilValue,
        // Phase 21: 裝備中武器
        equippedWeaponIndex: player.equippedWeaponIndex,
        equippedWeaponName: player.equippedWeaponName,
        attackBonus: player.attackBonus,
        // 原裝屬性（舊存檔冇 modelId，登入時由 migrateToOriginal 補）
        modelId: player.modelId,
        str: player.str,
        sta: player.sta,
        sc: player.sc,
        parry: player.parry,
        force: player.force,
        statPoints: player.statPoints,
        maxVp: player.maxVp,
        moral: player.moral,
        bank: player.bank,
        role: player.role,
        society: player.society,
        rank: player.rank,
        arrests: player.arrests,
        uplineUid: player.uplineUid,
        downlineExp: player.downlineExp,
        downlineCount: player.downlineCount,
        origQuestJson: player.origQuestJson,
        origQuestsDone: player.origQuestsDone,
        safeBoxJson: player.safeBoxJson,
        skills: player.skills,
        moves: player.moves,
        garage: player.garage,
        stocks: player.stocks,
        equipment,
        lastOnline: getFieldValue().serverTimestamp()
    };

    try {
        await db.collection("players").doc(firebaseUid).set(saveData, { merge: true });
        console.log(`[Persistence] Saved player ${player.name} (${firebaseUid})`);
        return true;
    } catch (error) {
        console.error("[Persistence] Save failed:", error);
        return false;
    }
};

/**
 * 從 Firebase 載入玩家資料
 * @param player 要填充資料的玩家物件
 * @param firebaseUid Firebase 用戶 ID
 * @param questDefs 任務定義（用於還原任務）
 * @returns 是否成功載入已存在的資料
 */
export const loadPlayer = async (
    player: Player,
    firebaseUid: string,
    questDefs: Map<string, IQuestDef>
): Promise<boolean> => {
    const db = getFirestore();
    if (!db) {
        console.warn("[Persistence] Firebase not initialized, skip load.");
        return false;
    }

    try {
        const doc = await db.collection("players").doc(firebaseUid).get();

        if (doc.exists) {
            const saved = doc.data() as any;
            console.log(`[Persistence] Restoring player ${saved.name}...`);

            // 還原基本屬性
            player.name = saved.name || player.name;
            player.level = saved.level ?? 1;
            player.xp = saved.xp ?? 0;
            player.maxXp = saved.maxXp ?? 100;
            player.money = saved.money ?? 0;
            player.maxHp = saved.maxHp ?? 100;
            player.hp = saved.maxHp ?? 100; // 登入時恢復滿血
            player.x = saved.x ?? 0;
            player.z = saved.z ?? 0;

            // 原裝屬性（舊存檔冇 → modelId 留空，GameRoom 會補）
            if (saved.modelId) {
                player.modelId = saved.modelId;
                player.str = saved.str ?? 0;
                player.sta = saved.sta ?? 0;
                player.sc = saved.sc ?? 0;
                player.parry = saved.parry ?? 0;
                player.force = saved.force ?? 0;
                player.statPoints = saved.statPoints ?? 0;
                player.maxVp = saved.maxVp ?? 0;
                player.vp = player.maxVp;
            }
            player.moral = saved.moral ?? 0;
            player.bank = saved.bank ?? 0;
            player.role = saved.role ?? "citizen";
            player.society = saved.society ?? "";
            player.rank = saved.rank ?? 0;
            player.arrests = saved.arrests ?? 0;
            player.uplineUid = saved.uplineUid ?? "";
            player.downlineExp = saved.downlineExp ?? 0;
            player.downlineCount = saved.downlineCount ?? 0;
            player.origQuestJson = saved.origQuestJson ?? "";
            player.origQuestsDone = saved.origQuestsDone ?? "";
            player.safeBoxJson = saved.safeBoxJson ?? "";
            player.skills = normaliseSkills(saved.skills);
            player.moves = normaliseMoves(saved.moves);
            player.garage = normaliseGarage(saved.garage);
            player.stocks = normaliseStocks(saved.stocks);
            // 原裝裝備位
            if (saved.equipment && typeof saved.equipment === "object") {
                for (const [slot, d] of Object.entries<any>(saved.equipment)) {
                    const item = new Item();
                    item.id = d.id; item.name = d.name; item.type = d.type; item.value = d.value; item.baseId = d.baseId || "";
                    player.equipment.set(slot, item);
                }
            }

            // 還原背包
            if (saved.inventory && Array.isArray(saved.inventory)) {
                saved.inventory.forEach((itemData: any) => {
                    const item = new Item();
                    item.id = itemData.id;
                    item.name = itemData.name;
                    item.type = itemData.type;
                    item.value = itemData.value;
                    // Phase 21: 武器升級系統欄位
                    item.baseId = itemData.baseId || "";
                    item.enhanceLevel = itemData.enhanceLevel || 0;
                    item.failCount = itemData.failCount || 0;
                    player.inventory.push(item);
                });
            }

            // Phase 21: 還原裝備中武器
            // attackBonus 不直接還原快取值，而是由武器強化等級重新計算（數值表調整後不會殘留舊值）
            player.equippedWeaponIndex = saved.equippedWeaponIndex ?? -1;
            player.equippedWeaponName = saved.equippedWeaponName || "";
            const equippedItem =
                player.equippedWeaponIndex >= 0 && player.equippedWeaponIndex < player.inventory.length
                    ? player.inventory.at(player.equippedWeaponIndex)
                    : undefined;
            if (equippedItem && equippedItem.type === "weapon") {
                player.attackBonus = equippedItem.value +
                    (WEAPON_ENHANCE_CONFIG.ATTACK_BONUS[equippedItem.enhanceLevel] ?? 0);
            } else {
                player.equippedWeaponIndex = -1;
                player.equippedWeaponName = "";
                player.attackBonus = 0;
            }

            // 還原任務
            if (saved.activeQuest && saved.activeQuest.id) {
                const questDef = questDefs.get(saved.activeQuest.id);
                if (questDef) {
                    const quest = new Quest();
                    quest.id = questDef.id;
                    quest.name = questDef.name;
                    quest.description = questDef.description;
                    quest.requiredCount = questDef.requiredCount;
                    quest.rewardXp = questDef.reward.xp;
                    quest.rewardMoney = questDef.reward.money;
                    quest.currentCount = saved.activeQuest.currentCount ?? 0;
                    quest.completed = saved.activeQuest.completed ?? false;
                    player.activeQuest = quest;
                }
            }

            // Phase 13: 從 guilds 集合查詢玩家的幫會資料
            const playerGuild = await guildService.findPlayerGuild(firebaseUid);
            if (playerGuild) {
                player.guildId = playerGuild.guildId;
                player.guildName = playerGuild.guildName;
                console.log(`[Persistence] Player ${saved.name} is in guild: ${playerGuild.guildName}`);
            } else {
                player.guildId = "";
                player.guildName = "";
            }

            // Phase 14: 還原罪惡值（監獄狀態不保存，登入時一律不在監獄）
            player.evilValue = saved.evilValue ?? 0;
            player.inPrison = false; // 登入時不在監獄
            player.prisonReleaseTime = 0;

            console.log(`[Persistence] Player ${saved.name} restored successfully.`);
            return true;
        } else {
            console.log(`[Persistence] No saved data for ${firebaseUid}, creating new player.`);
            return false;
        }
    } catch (error) {
        console.error("[Persistence] Load failed:", error);
        return false;
    }
};

/**
 * 檢查持久化系統是否可用
 */
export const isPersistenceAvailable = (): boolean => {
    return isFirebaseInitialized();
};
