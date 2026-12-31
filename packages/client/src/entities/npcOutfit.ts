/**
 * NPC 服裝：由名、類型同 ID 決定衫、褲、鞋、髮色同膚色（同一個 NPC 每次都一樣）。
 *
 * 以前 NPC 全身發藍光、敵人發紅光嚟分敵我；而家靠名牌顏色分，身上就著返正常衫。
 * 顏色全部係 sRGB；太陽光影同對比會令深色再深啲，所以深色衫褲都揀淺一級。
 */

/** 色票上面嘅部位（次序 = 貼圖第幾格） */
export const BODY_PARTS = [
    "skin", "arms", "legs", "bottom", "top", "shins", "shoes", "hair", "white", "black", "iris", "belt", "buckle",
] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

export interface NpcOutfit {
    male: boolean;
    colors: Record<BodyPart, string>;
}

interface Look {
    top: string[];
    bottom: string[];
    /** 長袖：手臂跟衫色 */
    longSleeve?: boolean;
    /** 短褲／短裙：小腿以上露腳 */
    bareLegs?: boolean;
    /** 襪色（冇就同褲或者皮膚一樣） */
    socks?: string;
    shoes?: string[];
    hair?: string[];
}

const SKIN = ["#f0cdb0", "#e8bf9f", "#dfb08c", "#cf9c76"];
const BLACK_HAIR = ["#2a2421", "#33271f", "#3f2e24", "#241f1c"];
const GREY_HAIR = ["#b9b5ad", "#d2cec7", "#8f8a83"];
const DYED_HAIR = ["#c9a05c", "#8a6040", "#2a2421", "#33271f", "#a87a48"];
const JEANS = ["#5f7694", "#4c607d", "#7b8fa8"];
const DARK = ["#3d4046", "#474c53", "#544d48"];

/** 有特定服裝嘅職業（跟名），由上至下第一個啱嘅就用 */
const BY_NAME: [RegExp, Look][] = [
    [/囚犯/, { top: ["#a88a5c"], bottom: ["#a88a5c"], shoes: ["#4a4038"] }],
    [/醫生/, { top: ["#e9ebea"], bottom: ["#5f656e"], longSleeve: true, shoes: ["#26211d"] }],
    [/大肚婆/, { top: ["#d99aa5", "#a9bfd0"], bottom: ["#d99aa5", "#a9bfd0"], bareLegs: true, shoes: ["#d8d6d0"] }],
    [/女中學生/, { top: ["#e6ebf0"], bottom: ["#5877a6"], bareLegs: true, socks: "#e8e8e4", shoes: ["#1d1b1a"] }],
    [/男中學生|學生仔/, { top: ["#eceeed"], bottom: ["#8d9196", "#666c75"], shoes: ["#1d1b1a"] }],
    [/小學生|小孩|小女孩|傑仔|^男孩$/, { top: ["#eceeed"], bottom: ["#5570a3", "#8d9299"], bareLegs: true, socks: "#e8e8e4", shoes: ["#1d1b1a"] }],
    [/郵差/, { top: ["#6fa287"], bottom: ["#4a6e5c"], shoes: ["#26211d"] }],
    [/地盤|工人/, { top: ["#d9762b", "#c9a13a", "#8d8f8c"], bottom: JEANS, shoes: ["#6b4a2c"] }],
    [/司機/, { top: ["#a9c0d6"], bottom: ["#47526a"], shoes: ["#26211d"] }],
    [/伙計/, { top: ["#eceae4"], bottom: ["#3f4146"], shoes: ["#1d1b1a"] }],
    [/教練|籃球|足球/, { top: ["#b5342f", "#2f62a8", "#e0b63a"], bottom: ["#474b55", "#e4e4e0"], bareLegs: true, socks: "#e8e8e4", shoes: ["#dcdcd8"] }],
    [/乞衣/, { top: ["#6d675b", "#5c5a52"], bottom: ["#57524a"], longSleeve: true, hair: GREY_HAIR, shoes: ["#3a332b"] }],
    [/師父|和尚/, { top: ["#b98a3c"], bottom: ["#8c6528"], longSleeve: true, shoes: ["#5b4630"] }],
    [/文員|職員|經理|接待員|銷售員|先生|上班族/, { top: ["#e6e8ea", "#b9cbe0", "#d9d2c4"], bottom: ["#474b56", "#5a5e68"], longSleeve: true, shoes: ["#1d1b1a"] }],
    [/婆$|阿伯|伯$|老太|老吳/, { top: ["#978b7d", "#84928f", "#a5867f", "#767f8e"], bottom: ["#565454", "#665e55"], longSleeve: true, hair: GREY_HAIR, shoes: ["#26211d"] }],
];

const POLICE: Look = { top: ["#8a8e66"], bottom: ["#787c58"], shoes: ["#151413"] }; // 2002 年香港警察夏季軍綠制服
const GUARD: Look = { top: ["#303237", "#3a3c42"], bottom: ["#2c2e32"], longSleeve: true, shoes: ["#151413"] }; // 睇場：全黑
const TRIAD: Look = {
    top: ["#33353a", "#97383a", "#5b4a78", "#3a6c6c", "#d8d3c8", "#a87a3e"],
    bottom: [...JEANS, ...DARK], shoes: ["#1d1b1a", "#5a4230", "#d8d6d0"], hair: DYED_HAIR,
};
const CASUAL_MALE: Look = {
    top: ["#5f7f9f", "#8f9a86", "#a8573f", "#d9d6cc", "#4f6b57", "#6b6f78", "#c2a36a", "#3f4a5f"],
    bottom: [...JEANS, "#8a7d66", "#6d6a62"], shoes: ["#d8d6d0", "#2a2623", "#5a4230"],
};
const CASUAL_FEMALE: Look = {
    top: ["#c9808a", "#e2dccf", "#7fa3b8", "#b9a4c4", "#d8b36c", "#8fae94", "#a84f55", "#4d5568"],
    bottom: [...JEANS, "#8a756d", "#c4b9a4", "#4b4d55"], shoes: ["#d8d6d0", "#2a2623", "#8a5a4a"],
};

/** 名入面睇得出係女人；其餘女角色用 NPC 代號（暫用名可能會改，代號唔會） */
const FEMALE_NAME = /女|婆|小姐|太$|老太|媽|母親|師奶|姐$|妹|姑$/;
const FEMALE_KEYS = new Set(["cv_ling", "cv_yuki", "cv_shan", "cv_wingwing", "cv_koko", "cv_choi", "ping", "cv_wanny", "cv_maria", "cv_chingyi", "hn_eva", "lf_mei", "lf_small", "lf_ngau", "madam"]);
const QUEST_PREFIX = "quest_npc_orig_";

/** 企幾高（1 = 大人）：細路仔矮啲 */
export function npcHeight(npc: { name: string; type: string }): number {
    if (npc.type !== "npc") return 1;
    if (/小學生|小孩$|小女孩|傑仔$|^男孩$|小玲|小朗朗|孫子$|袁小明/.test(npc.name)) return 0.74;
    return /中學生/.test(npc.name) ? 0.93 : 1;
}

/** 字串 → 32 位雜湊（FNV-1a），再逐次攞亂數 */
function seeded(text: string): () => number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    };
}

export function npcOutfit(npc: { id: string; name: string; type: string; npcType: string }): NpcOutfit {
    const rand = seeded(`${npc.id}|${npc.name}`);
    const pick = (list: string[]) => list[Math.floor(rand() * list.length)];
    const key = npc.id.startsWith(QUEST_PREFIX) ? npc.id.slice(QUEST_PREFIX.length) : "";

    const police = npc.npcType === "police" || /警/.test(npc.name);
    const hostile = npc.type !== "npc";
    let male = !(FEMALE_KEYS.has(key) || (FEMALE_NAME.test(npc.name) && !/孫子|仔$/.test(npc.name)));
    // 「途人」「遊客」呢啲冇講男女：一半一半
    if (male && /途人|路人|遊客|會員/.test(npc.name)) male = rand() < 0.5;

    let look = police ? POLICE : BY_NAME.find(([re]) => re.test(npc.name))?.[1];
    if (!look && hostile) look = /守衛|地頭蟲|保鑣/.test(npc.name) ? GUARD : TRIAD;
    if (!look && /古惑|手下|走私|黑市/.test(npc.name)) look = TRIAD;
    if (!look) look = male ? CASUAL_MALE : CASUAL_FEMALE;

    const skin = pick(SKIN);
    const top = pick(look.top);
    const bottom = pick(look.bottom);
    // 女文員、街坊：一半著裙
    const bare = look.bareLegs || (!male && !police && !look.hair && !hostile && rand() < 0.4);
    const legs = bare ? skin : bottom;
    return {
        male,
        colors: {
            skin,
            arms: look.longSleeve ? top : skin,
            legs,
            bottom,
            top,
            shins: look.socks ?? legs,
            shoes: pick(look.shoes ?? DARK),
            hair: pick(look.hair ?? BLACK_HAIR),
            white: "#eeeeea",
            black: "#0c0b0b",
            iris: "#3a261a",
            belt: "#1b1816",
            buckle: "#a8a294",
        },
    };
}
