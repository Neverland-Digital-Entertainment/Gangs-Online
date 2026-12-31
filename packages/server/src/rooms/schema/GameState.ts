import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";
import { IEnemyData, ILootData, IItem, IQuestState, EntityType, ItemType, PlayerRole, NPCType, SkillBook, normaliseSkills, MoveBook, normaliseMoves, OwnedCar, StockBook } from "@gangs-online/shared";

type StatName = "str" | "sta" | "sc" | "parry" | "force";

/**
 * Item Schema (Phase 8)
 */
export class Item extends Schema implements IItem {
    @type("string") id: string = "";
    @type("string") name: string = "";
    @type("string") type: ItemType = "consumable";
    @type("number") value: number = 0;

    // Phase 21: 武器升級系統
    @type("string") baseId: string = "";      // 靜態定義 ID（如 weapon_tang_sword / enhance_stone）
    @type("number") enhanceLevel: number = 0; // 武器強化等級 +0 ~ +15
    @type("number") failCount: number = 0;    // 連續強化失敗次數（保底用）
}

/**
 * Quest Schema (Phase 10: Dynamic Quest State)
 */
export class Quest extends Schema implements IQuestState {
    @type("string") id: string = "";
    @type("string") name: string = "";
    @type("string") description: string = "";
    @type("number") currentCount: number = 0;
    @type("number") requiredCount: number = 0;
    @type("boolean") completed: boolean = false;
    @type("number") rewardXp: number = 0;
    @type("number") rewardMoney: number = 0;
}

/**
 * Player Schema (Complete definition - not extending from shared due to ESM/CJS compatibility)
 */
export class Player extends Schema {
    @type("string") id: string = "";
    @type("string") sessionId: string = "";
    @type("string") firebaseUid: string = ""; // Phase 12: Firebase User ID for persistence
    @type("number") x: number = 0;
    @type("number") y: number = 0;
    @type("number") z: number = 0;
    @type("string") role: PlayerRole = 'citizen';
    @type("number") hp: number = 100;
    @type("number") maxHp: number = 100;
    @type("string") name: string = "";
    @type("string") type: EntityType = "player";
    @type("string") inCombatWith: string = "";
    @type("string") inCombatWithEnemy: string = "";

    // Progression System (Phase 7)；原裝：xp 係累計經驗，maxXp 係今級累計經驗上限（試算表 MAX_EXP）
    @type("number") level: number = 1;
    @type("number") xp: number = 0;
    @type("number") maxXp: number = 100;

    // 原裝屬性（出街 client 狀態欄五項 + 能力點數；Model.2GC 起始模板）
    @type("string") modelId: string = "";
    @type("number") str: number = 0;        // 攻擊力／力量
    @type("number") sta: number = 0;        // 防守力／耐力
    @type("number") sc: number = 0;         // 命中
    @type("number") parry: number = 0;      // 敏捷
    @type("number") force: number = 0;      // 爆炸力
    @type("number") statPoints: number = 0; // 未分配能力點數
    @type("number") vp: number = 0;         // 氣
    @type("number") maxVp: number = 0;
    @type("boolean") running: boolean = false; // 原裝行／跑（Alt+Z）；跑步扣氣
    @type("number") moral: number = 0;
    @type("string") society: string = "";   // 原裝：古惑仔所屬預設社團名
    @type("number") rank: number = 0;       // 原裝職銜級數（古惑仔 0–9、警察 0–14）
    @type("string") uplineUid: string = "";  // 原裝傳銷：上線（徵召你嘅人）
    @type("number") downlineExp: number = 0; // 原裝傳銷：未攞嘅手下經驗（會所秘書處攞）
    @type("number") downlineCount: number = 0; // 原裝傳銷：手下數目（隱藏數值，所有代）
    origQuestJson: string = "";               // 原裝任務：做緊邊個、第幾步（唔同步去 client，存檔用）
    origQuestsDone: string = "";              // 原裝任務：做完嘅任務 id（逗號分隔）
    skills: SkillBook = normaliseSkills();    // 原裝十二項技能（唔同步去 client，有變先傳俾自己；存檔用）
    moves: MoveBook = normaliseMoves();       // 原裝特技：學咗邊啲、快捷鍵（唔同步去 client；存檔用）
    @type("string") spirit: string = "";      // 原裝神打：邊位神靈上緊身（guan／wukong／nezha；空 = 冇）
    pill: { up: StatName; down: StatName; pct: number; until: number } | null = null;  // 自製藥：一項能力 +%、另一項 −%
    poison: { pct: number; until: number } | null = null;                              // 自製有毒食物
    @type("string") driving: string = "";     // 揸緊嘅車（carSpec；空 = 冇揸車）
    @type("string") riding: string = "";      // 坐緊邊個架車（司機 sessionId），或者 mtr／bus／taxi
    @type("number") heading: number = 0;      // 車頭方向（同 client mesh.rotation.y 一樣）
    @type("string") home: string = "";        // 原裝房屋：喺邊個單位入面（空 = 喺街；唔存檔，下線就當返咗大廈門口）
    garage: OwnedCar[] = [];                  // 原裝汽車：自己嘅車（唔同步去 client，存檔用）
    stocks: StockBook = {};                   // 原裝股票：手上嘅股票（唔同步去 client，存檔用）
    safeBoxJson: string = "";                 // 原裝銀行保險箱（唔同步去 client，存檔用）
    buffs: { atk: number; def: number; atkUntil: number; defUntil: number } = { atk: 0, def: 0, atkUntil: 0, defUntil: 0 }; // 酒：短暫升攻／防（唔存檔）
    @type("number") arrests: number = 0;    // 警察拉咗幾多個通緝犯      // 善惡值 −9999 至 +9999（原裝；通緝另用 evilValue > 0）

    // Inventory System (Phase 8)
    @type("number") money: number = 0;
    @type("number") bank: number = 0;      // 原裝銀行存款（死亡唔會跌）
    @type([Item]) inventory = new ArraySchema<Item>();
    // 原裝裝備位：weapon / hand / eye / body / foot / accessory → 裝住嘅物品（由背包搬過嚟）
    @type({ map: Item }) equipment = new MapSchema<Item>();

    // Quest System (Phase 10)
    @type(Quest) activeQuest: Quest | null = null;

    // Guild System (Phase 13)
    @type("string") guildId: string = "";
    @type("string") guildName: string = "";

    // Evil Value & Prison System (Phase 14)
    @type("number") evilValue: number = 0; // 罪惡值 (0-3)
    @type("boolean") inPrison: boolean = false; // 是否在監獄中
    @type("number") prisonReleaseTime: number = 0; // 釋放時間戳

    // Phase 21: 武器升級系統（裝備中武器的攻擊加成）
    @type("number") attackBonus: number = 0;
    @type("number") equippedWeaponIndex: number = -1; // 背包 index，-1 = 未裝備
    @type("string") equippedWeaponName: string = "";

    // Phase 21: 社團系統擴展
    @type("string") societyRole: string = ""; // 話事人/坐館/紅棍/白紙扇/草鞋/四九仔
    @type("number") contribution: number = 0; // 可用貢獻度

    // Phase 21: 組隊系統
    @type("string") partyId: string = "";

    // Blueprint Quest System (Phase 20)
    @type("string") activeBlueprintId: string = ""; // 當前藍圖任務 ID
    @type("string") activeBlueprintName: string = ""; // 當前任務名稱
    @type("string") activeTaskType: string = ""; // 當前任務目標類型 (kill/collect/interact/location)
    @type("string") activeTaskTarget: string = ""; // 當前目標 ID
    @type("string") activeTaskDesc: string = ""; // 當前任務描述
    @type("number") activeTaskCurrent: number = 0; // 當前進度
    @type("number") activeTaskRequired: number = 0; // 需要數量
}

/**
 * Loot Schema (Phase 8)
 */
export class Loot extends Schema implements ILootData {
    @type("string") id: string = "";
    @type("number") x: number = 0;
    @type("number") z: number = 0;
    @type(Item) item: Item = new Item();
}

/**
 * Enemy Schema for PVE System (Phase 9: 也用於 NPC, Phase 14: 擴展 NPC 類型, Phase 16-2: 支援自定義模型與對話樹)
 */
export class Enemy extends Schema implements IEnemyData {
    @type("string") id: string = "";
    @type("number") x: number = 0;
    @type("number") z: number = 0;
    @type("number") hp: number = 50;
    @type("number") maxHp: number = 50;
    @type("string") name: string = "街頭混混";
    @type("string") state: 'idle' | 'chase' | 'attack' = "idle";
    @type("string") type: EntityType = "enemy"; // Phase 9: 可以是 'enemy' 或 'npc'
    @type("string") npcType: NPCType = "gangs"; // Phase 14: NPC 類型 (citizen, police, gangs, shop, quest)
    @type("number") attack: number = 5; // Phase 14: 攻擊力
    @type("number") level: number = 1;  // 原裝：等級決定戰鬥屬性（當標準角色：每項 = 29 + 等級）同經驗
    @type("string") modelId: string = ""; // Phase 16-2: 自定義模型 ID，空字串時使用預設模型
    @type("string") dialogueTreeJson: string = ""; // Phase 16-2: 對話樹 JSON（序列化的 DialogueTree）
    @type("string") linkedShopId: string = ""; // Phase 16-3: 關聯商店 ID

    // Phase 21: 佔領地盤系統（守衛）
    @type("string") territoryId: string = "";   // 所屬地盤 ID（非守衛為空）
    @type("number") guardLevel: number = 0;     // 守衛等級 1~10（非守衛為 0）
    @type("string") ownerGuildId: string = "";  // 守衛所屬社團 ID
    @type("string") ownerGuildName: string = "";
}

/**
 * 原裝禁區：每段時間有幾個區域變禁區，有警察把守，入去會被捕
 */
export class DangerZone extends Schema {
    @type("string") id: string = "";
    @type("string") name: string = "";
    @type("number") x: number = 0;
    @type("number") z: number = 0;
    @type("number") radius: number = 15;
    @type("boolean") active: boolean = false;
    @type("number") until: number = 0; // 今輪禁區幾時完（毫秒時間戳）
}

/** 泊喺路邊嘅車（key = 車主 sessionId，每人最多一架） */
export class ParkedCar extends Schema {
    @type("string") uid: string = "";
    @type("string") owner: string = "";
    @type("string") ownerName: string = "";
    @type("string") spec: string = "";
    @type("number") x: number = 0;
    @type("number") z: number = 0;
    @type("number") heading: number = 0;
}

/**
 * Game State - 包含所有玩家、敵人和戰利品 (Phase 8)
 */
export class GameState extends Schema {
    @type({ map: Player }) players = new MapSchema<Player>();
    @type({ map: Enemy }) enemies = new MapSchema<Enemy>();
    @type({ map: Loot }) lootItems = new MapSchema<Loot>();
    @type({ map: DangerZone }) dangerZones = new MapSchema<DangerZone>();
    @type({ map: ParkedCar }) cars = new MapSchema<ParkedCar>();
}
