/**
 * 原裝街頭 NPC（Old_GDD/GameIntro.htm「除了警察以外，還有 32 位平民及 32 位古惑仔都是 NPC」）
 *
 * - 市民：唔還手；殺市民 = 通緝、扣善惡值（OriginalLaw.onNpcKill）；可以喺佢哋身邊發追殺令
 * - 古惑仔：被動型，俾人打先還手（GamePlay.htm「可在任何地方攻擊古惑仔NPC而不會被通緝」）；id 用 mob_thug_ 開頭，舊任務（投考警隊）計得
 * - 兩種都沿住行人路線（ambientLanes.ts）慢慢行，停一陣再行；俾人打緊就企定
 * - 死咗一分鐘後喺隨機路線重生
 */
export const AMBIENT_RULES = {
    CITIZENS: 32,
    TRIADS: 32,
    MESSENGERS: 3,                           // 暫定：周圍行、想搵人傳話嘅人（通風報訊）
    RESPAWN_MS: 60_000,
    WALK_SPEED: 1.3,                         // 米／秒（玩家行路大約 4）
    PAUSE_MS: [2_000, 9_000] as [number, number],
    CITIZEN_LEVEL: [1, 5] as [number, number],
    TRIAD_LEVEL: [1, 25] as [number, number], // 低等級多啲（見 ambientLevel）
} as const;

/** 原裝人物表（Old_GDD/人物.txt「市民」）嘅類別 */
export const CITIZEN_NAMES = [
    "女中學生", "男中學生", "男小學生", "女小學生", "小販", "郵差", "大肚婆", "阿婆", "阿伯", "途人",
    "工人", "地盤佬", "女文員", "男文員", "銀行職員", "餐廳伙計", "巴士司機",
];

/** 街頭古惑仔（原裝人物表嗰啲係漫畫授權角色，所以用通稱） */
export const TRIAD_NAMES = ["古惑仔", "街頭混混", "𡃁仔", "爛仔", "打手", "收數佬", "飛仔"];

/** 古惑仔等級：低等級多啲（平方分佈），新手唔會成街都打唔過 */
export function ambientLevel(range: readonly [number, number], r: number): number {
    const [lo, hi] = range;
    return lo + Math.floor(r * r * (hi - lo + 1));
}
