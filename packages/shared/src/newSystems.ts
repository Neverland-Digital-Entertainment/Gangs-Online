/**
 * ==================== Phase 21: Core Gameplay Systems ====================
 * 依據 GDD_Core_System v0.2 新增的核心系統類型與數值設定：
 * 1. 武器升級系統（+0 ~ +15，失敗只損失金錢與強化石，5 次保底）
 * 2. 社團系統擴展（三合會職級 / 權限矩陣 / 倉庫 / 貢獻度 / 社團商店）
 * 3. 佔領地盤系統（守衛雙模式：成員練功可重生、非成員佔領不重生）
 * 4. 練功掉落擴展（強化石掉落表）
 * 5. 組隊系統（5 人，範圍內隊員各得全額經驗）
 *
 * 所有數值集中在本檔案的 *_CONFIG 常數，方便後續調整。
 */

// ==================== 1. 武器升級系統 ====================

/**
 * 武器強化設定（+0 ~ +15）
 * - successRates[n] = 從 +n 升到 +n+1 的成功率（0~1）
 * - 失敗懲罰：只損失金錢與強化石（不降級、不損毀）
 * - 保底：同一把武器連續失敗 PITY_FAIL_COUNT 次後，下一次必定成功
 */
export const WEAPON_ENHANCE_CONFIG = {
    MAX_LEVEL: 15,
    PITY_FAIL_COUNT: 5,
    ENHANCE_STONE_ITEM_ID: "enhance_stone",
    // index = 目前等級（0-based：從 +0 升 +1 用 index 0）
    SUCCESS_RATES: [1.0, 1.0, 1.0, 1.0, 1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2],
    // 每次強化消耗的金幣（index = 目前等級）
    GOLD_COSTS: [500, 800, 1200, 1700, 2300, 3000, 4000, 5200, 6600, 8200, 10000, 12500, 15500, 19000, 23000],
    // 每次強化消耗的強化石數量（index = 目前等級）
    STONE_COSTS: [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3],
    // 每個強化等級的累計攻擊力加成（index = 強化等級，遞增曲線）
    ATTACK_BONUS: [0, 2, 4, 7, 10, 14, 18, 23, 28, 34, 41, 49, 58, 68, 79, 91],
};

/** 取得武器顯示名稱，如「唐刀 +7」 */
export const getWeaponDisplayName = (baseName: string, enhanceLevel: number): string =>
    enhanceLevel > 0 ? `${baseName} +${enhanceLevel}` : baseName;

/** 武器強化請求（Client → Server） */
export interface IEnhanceRequest {
    itemIndex: number; // 背包中武器的 index
}

/** 武器強化結果（Server → Client） */
export interface IEnhanceResult {
    success: boolean;       // 本次請求是否有效執行（資源不足等為 false）
    enhanceSuccess?: boolean; // 強化是否成功
    message: string;
    weaponName?: string;    // 強化後顯示名稱
    enhanceLevel?: number;  // 強化後等級
    failCount?: number;     // 目前連續失敗次數（保底用）
    pityTriggered?: boolean;
}

/** 武器強化紀錄（Firebase Collection: weapon_enhance_logs，供 Dashboard 檢視） */
export interface IEnhanceLog {
    userId: string;
    playerName: string;
    weaponId: string;
    weaponName: string;
    fromLevel: number;
    toLevel: number;
    success: boolean;
    pityTriggered: boolean;
    goldCost: number;
    stoneCost: number;
    timestamp: number;
}

// ==================== 2. 社團系統（擴展現有幫會系統） ====================

/**
 * 社團職級：原裝《古惑仔Online》10 級（低 → 高）
 * 舊資料兼容（normalizeSocietyRole）：Phase 21 嘅話事人→龍頭、坐館→管數人、白紙扇→白先生、紅棍→紅花帥、
 * 草鞋→草頭、四九仔→會員；更早嘅副幫主→管數人、堂主→揸fit人、護法→白先生、成員→會員
 */
export const SOCIETY_ROLE_ORDER = [
    '會員', '合子', '三索', '草頭', '金牌打手', '揸fit人', '紅花帥', '白先生', '管數人', '龍頭',
] as const;
export type SocietyRole = typeof SOCIETY_ROLE_ORDER[number];

/** 舊職級 → 原裝職級 */
export const normalizeSocietyRole = (role: string): SocietyRole => {
    if ((SOCIETY_ROLE_ORDER as readonly string[]).includes(role)) return role as SocietyRole;
    switch (role) {
        case '話事人': return '龍頭';
        case '坐館': case '副幫主': return '管數人';
        case '白紙扇': case '護法': return '白先生';
        case '紅棍': return '紅花帥';
        case '堂主': return '揸fit人';
        case '草鞋': return '草頭';
        default: return '會員';
    }
};

/** 職級高低（0 = 會員 … 9 = 龍頭） */
export const societyRankIndex = (role: string): number => SOCIETY_ROLE_ORDER.indexOf(normalizeSocietyRole(role));

/** 社團權限鍵 */
export type SocietyPermission =
    | 'appoint_all'          // （保留兼容）龍頭
    | 'appoint_mid'          // 職位分配：只可以分比自己低嘅職位（原裝金牌打手或以上）
    | 'disband'              // 解散社團（龍頭）
    | 'manage_money'         // 攞錢：動用社團資金（管數人、龍頭）
    | 'warehouse_withdraw'   // 從社團倉庫取出物品（Gangs Online 新增；跟攞錢）
    | 'warehouse_deposit'    // 存入社團倉庫
    | 'recruit'              // 招收成員（合子或以上）
    | 'yield'                // 職銜讓位（三索或以上）
    | 'kick'                 // 徹銷成員（草頭或以上）
    | 'deploy_guards'        // 招聘守衛、守衛分佈（揸fit人或以上）
    | 'declare_war'          // 發動／取消社戰（揸fit人或以上）
    | 'coup'                 // 篡位：發起社團重組（管數人）
    | 'shop_buy';            // 使用社團商店（Gangs Online 新增）

/** 每個權限要幾高職級先有（原裝 GamePlay.htm 職銜表：權限逐級遞增） */
export const SOCIETY_PERMISSION_MIN_ROLE: Record<SocietyPermission, SocietyRole> = {
    warehouse_deposit: '會員', shop_buy: '會員',
    recruit: '合子',
    yield: '三索',
    kick: '草頭',
    appoint_mid: '金牌打手',
    deploy_guards: '揸fit人', declare_war: '揸fit人',
    manage_money: '管數人', warehouse_withdraw: '管數人', coup: '管數人',
    appoint_all: '龍頭', disband: '龍頭',
};

/** 篡位只限管數人（原裝「社團重組必需由二路元帥發起」）；其他權限高過最低職級都有 */
export const hasSocietyPermission = (role: string, permission: SocietyPermission): boolean => {
    if (permission === 'coup') return normalizeSocietyRole(role) === '管數人';
    return societyRankIndex(role) >= societyRankIndex(SOCIETY_PERMISSION_MIN_ROLE[permission]);
};

/** 兼容舊介面：每個職級有咩權限 */
export const SOCIETY_PERMISSION_MATRIX: Record<SocietyRole, SocietyPermission[]> = Object.fromEntries(
    SOCIETY_ROLE_ORDER.map((r) => [r, (Object.keys(SOCIETY_PERMISSION_MIN_ROLE) as SocietyPermission[]).filter((p) => hasSocietyPermission(r, p))]),
) as Record<SocietyRole, SocietyPermission[]>;

/** 各職級名額上限（原裝；-1 = 唔限） */
export const SOCIETY_ROLE_LIMITS: Record<SocietyRole, number> = {
    '會員': -1, '合子': 200, '三索': 100, '草頭': 60, '金牌打手': 30,
    '揸fit人': 12, '紅花帥': 6, '白先生': 3, '管數人': 2, '龍頭': 1,
};

/** 社團系統數值設定 */
export const SOCIETY_CONFIG = {
    CREATE_MIN_LEVEL: 70,         // 原裝：建立社團要 Lv70
    CREATE_GOLD_COST: 0,          // 原裝冇開團費，改為成立時每位成員俾 20% 總財產（見 server OriginalSocietyFounding）
    CREATE_SUPPORTERS: 20,        // 原裝：24 小時內要 20 位玩家支持
    CREATE_WINDOW_HOURS: 24,
    GOLD_PER_CONTRIBUTION: 100,   // 捐獻 100 金 = 1 貢獻度
    MAX_SOCIETY_LEVEL: 5,
    // 社團升級所需累計經驗（成員總貢獻 + 佔地貢獻），index = 目前等級-1 → 升下一級
    // 4 筆 = 1→2、2→3、3→4、4→5（滿級後不再有下一級門檻）
    LEVEL_EXP_THRESHOLDS: [500, 2000, 6000, 15000],
    // 各社團等級的成員上限（index = 等級-1）
    MEMBER_CAPS: [20, 26, 32, 40, 50],
    TERRITORY_CONTRIBUTION_PER_HOUR: 10, // 每塊持有地盤每小時計入社團經驗
    WAREHOUSE_CAPACITY: 100,      // 社團倉庫格數
};

/** 社團倉庫物品（儲存在 guild doc 的 warehouse 陣列） */
export interface ISocietyWarehouseItem {
    id: string;
    name: string;
    type: string;
    value: number;
    enhanceLevel?: number; // 武器強化等級
    quantity: number;
}

/** 社團商店商品（貢獻度兌換，獨立於一般商店） */
export interface ISocietyShopItem {
    itemId: string;
    name: string;
    type: string;         // ItemType
    value: number;
    contributionPrice: number; // 貢獻度價格
    minSocietyLevel: number;   // 需要的社團等級
}

/** 預設社團商店商品清單（與強化石/稀有材料掛鉤） */
export const SOCIETY_SHOP_ITEMS: ISocietyShopItem[] = [
    { itemId: "enhance_stone", name: "強化石", type: "material", value: 0, contributionPrice: 20, minSocietyLevel: 1 },
    { itemId: "food_large", name: "叉燒飯 (Rice)", type: "consumable", value: 50, contributionPrice: 5, minSocietyLevel: 1 },
    { itemId: "weapon_watermelon_knife", name: "西瓜刀", type: "weapon", value: 12, contributionPrice: 100, minSocietyLevel: 1 },
    { itemId: "weapon_tang_sword", name: "唐刀", type: "weapon", value: 20, contributionPrice: 300, minSocietyLevel: 2 },
    { itemId: "rare_material_jade", name: "翡翠原石", type: "material", value: 500, contributionPrice: 150, minSocietyLevel: 3 },
];

/** 社團擴展資料（新增在 guilds collection 文件上的欄位） */
export interface ISocietyExtension {
    level: number;                 // 社團等級
    exp: number;                   // 社團經驗（總貢獻累計）
    funds: number;                 // 社團資金（金幣）
    warehouse: ISocietyWarehouseItem[];
    contributions: { [userId: string]: number }; // 各成員可用貢獻度
    totalContributions: { [userId: string]: number }; // 各成員歷史總貢獻
}

// ==================== 3. 佔領地盤系統 ====================

/** 地盤多邊形頂點 */
export interface ITerritoryVertex {
    x: number;
    z: number;
}

/** 守衛槽位狀態 */
export interface ITerritoryGuard {
    slot: number;        // 0~9
    level: number;       // 原裝：守衛嘅角色等級（舊 Phase 21 資料係 1~10，載入時轉換）
    id?: string;         // 原裝：守衛編號（招聘時產生）
    tier?: number;       // 原裝：守衛等級表（GUARD_TIERS）
    kind?: "passive" | "active"; // 原裝：被動型／主動型
    neutral?: boolean;   // 原裝：無主地盤嘅守衛
    isDefault?: boolean; // 原裝：佔地盤時送嘅預設守衛（唔可以撤走）
    alive: boolean;
    hp: number;
    maxHp: number;
    respawnAt: number;   // 練功模式被擊殺後的重生時間戳（0 = 不需重生）
}

/**
 * 地盤資料（Firebase Collection: territories）
 * 由 Dashboard 地盤設置模組建立（初始一律中立無主），伺服器運行時管理歸屬
 */
export interface ITerritory {
    id: string;
    name: string;
    vertices: ITerritoryVertex[];   // 封閉多邊形頂點（依序連線，數量不限）
    maxGuardSlots: number;          // 固定 10（對應 GDD 3.3）
    ownerGuildId: string;           // "" = 中立無主
    ownerGuildName: string;
    protectionUntil: number;        // 換旗保護期截止時間戳（30 分鐘）
    guards: ITerritoryGuard[];
    capturedAt: number;
    createdAt: number;
    updatedAt: number;
}

/** 地盤 / 守衛數值設定 */
export const TERRITORY_CONFIG = {
    MAX_GUARD_SLOTS: 10,                 // 全域固定值
    PROTECTION_DURATION_MS: 30 * 60 * 1000, // 換旗後 30 分鐘保護期
    MAX_GUARD_LEVEL: 10,
    // 招聘守衛費用（index = 守衛等級-1），從社團資金扣款
    GUARD_HIRE_COSTS: [1000, 2500, 5000, 8000, 12000, 17000, 23000, 30000, 40000, 50000],
    // 守衛屬性（依等級線性成長）
    GUARD_HP_PER_LEVEL: 200,
    GUARD_ATTACK_BASE: 5,
    GUARD_ATTACK_PER_LEVEL: 3,
    // 守衛練功經驗：等級越高經驗越多（成員在自家地盤打守衛）
    GUARD_XP_PER_LEVEL: 80,
    // 非持有社團成員攻擊守衛（佔領模式）獲得的經驗照一般怪計算
    // 守衛練功模式重生時間（毫秒）
    GUARD_TRAINING_RESPAWN_MS: 30 * 1000,
    // 社團等級 N 可招聘的最高守衛等級 = N * 2
    GUARD_LEVEL_PER_SOCIETY_LEVEL: 2,
    // 守衛掉落（差異化：強化石掉落率比野外高）
    GUARD_ENHANCE_STONE_DROP_RATE: 0.35,
    GUARD_GOLD_DROP_BASE: 50,       // 掉落金幣 = BASE * 守衛等級
    // 守衛練功產出歸公比例（掉落金幣的一部分進入社團資金）
    GUARD_INCOME_TO_SOCIETY_RATE: 0.2,
};

/** 地盤即時狀態摘要（Server → Client，地盤資訊面板用） */
export interface ITerritoryStatus {
    id: string;
    name: string;
    ownerGuildId: string;
    ownerGuildName: string;
    protectionUntil: number;
    guardCount: number;      // 存活守衛數
    hiredGuardCount: number; // 已招聘槽位數
    maxGuardSlots: number;
    /** 原裝：每個守衛（被動／主動、等級、存唔存活） */
    guards?: { slot: number; level: number; tier: number; kind: "passive" | "active"; alive: boolean; respawnInSec: number; neutral: boolean; isDefault: boolean }[];
}

// ==================== 4. 練功掉落擴展 ====================

/** 野外練功掉落表（一般敵人） */
export const HUNTING_DROP_CONFIG = {
    ENHANCE_STONE_DROP_RATE: 0.15,  // 野外強化石掉落率（守衛為 0.35，差異化設計）
    GOLD_DROP_RATE: 0.5,
    GOLD_DROP_MIN: 10,
    GOLD_DROP_MAX: 50,
    CONSUMABLE_DROP_RATE: 0.3,
};

// ==================== 5. 組隊系統 ====================

/**
 * 組隊設定
 * 經驗分配：擊殺時，同 Room 且在擊殺點 XP_SHARE_RANGE 範圍內的每位隊員
 * 各獲得「全額」經驗（不均分 — 均分會使組隊失去價值）
 */
export const PARTY_CONFIG = {
    MAX_MEMBERS: 5,
    XP_SHARE_RANGE: 40, // 公尺
    INVITE_EXPIRE_MS: 30 * 1000,
};

/** 組隊狀態（Server → Client 同步用） */
export interface IPartyInfo {
    partyId: string;
    leaderSessionId: string;
    members: { sessionId: string; name: string; level: number }[];
}

// ==================== Phase 21: 測試用武器道具定義 ====================

/** 武器道具靜態定義（value = 基礎攻擊力） */
export interface IWeaponDef {
    id: string;
    name: string;
    baseAttack: number;
    price: number; // 一般商店金幣價格
}

export const WEAPON_DEFS: IWeaponDef[] = [
    { id: "weapon_watermelon_knife", name: "西瓜刀", baseAttack: 12, price: 2000 },
    { id: "weapon_machete", name: "開山刀", baseAttack: 16, price: 5000 },
    { id: "weapon_tang_sword", name: "唐刀", baseAttack: 20, price: 12000 },
    { id: "weapon_baseball_bat", name: "棒球棍", baseAttack: 8, price: 800 },
];

export const getWeaponDef = (id: string): IWeaponDef | undefined =>
    WEAPON_DEFS.find((w) => w.id === id);
