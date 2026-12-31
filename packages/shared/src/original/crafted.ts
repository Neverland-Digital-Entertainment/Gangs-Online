/**
 * 原裝合成列表（Old_GDD/Item4.html，EI001–EI130）：配方同整出嚟嘅物品
 *
 * 原裝有齊配方：自製藥、手裝備、衣服、鞋、眼鏡、爆發飾物。
 * 原裝淨係寫咗工具、等級、效果，未寫材料：整體飾物、格鬥／斬劈／揮打／器械武器、食物、有毒食物
 * → 材料同未寫嘅數值係暫定（provisional），用返原裝材料表入面有、但係冇配方用到嘅材料。
 *
 * 整出嚟嘅物品原裝物品表冇，所以用新編號 91001–91130（= EI 編號 + 91000），唔會喺商店或者戰利品出現。
 */
import type { OriginalItem } from "./data.js";

export type CraftKind =
    | "medicine" | "hand" | "body" | "foot" | "eye" | "force" | "charm"
    | "fist" | "slash" | "swing" | "machine" | "food" | "poison" | "computer";
export type CraftSkill = "computer" | "pharmacy" | "sewing" | "smith" | "mechanic" | "cooking";

export interface CraftKindDef { kind: CraftKind; name: string; skill: CraftSkill; tools: string[]; provisional: boolean }

const M: Record<string, string> = {
    薄荷: "tb_30075", 藥粉: "tb_30076", 罌粟花: "tb_30077", 膠囊: "tb_30078", 香草: "tb_30079", 毒蛇毒囊: "tb_30080", 松果: "tb_30081",
    蜂蜜: "tb_30082", 天然植物: "tb_30083", 葡萄糖: "tb_30084", 清水: "tb_30085", 化學藥劑: "tb_30086", 綿花: "tb_30087", 皮革: "tb_30088",
    軟鐵片: "tb_30089", 頭髮: "tb_30090", 尼龍: "tb_30091", 布: "tb_30092", 絲: "tb_30093", 膠: "tb_30094", 木塊: "tb_30095",
    玻璃片: "tb_30105", 玻璃纖維: "tb_30106", 黃金: "tb_30107", 白銀: "tb_30108", 玉石: "tb_30109", 鑽石: "tb_30110",
    精鋼: "tb_30030", 叉電池: "tb_30111", 電線: "tb_30113",
};
const T = {
    針線盒: "tb_30097", 試管: "tb_30098", 試杯: "tb_30099", 煲: "tb_30100", 電磁爐: "tb_30101",
    鉗仔: "tb_30114", 焊接器: "tb_30115", 鎚仔: "tb_60009", 大鋸: "tb_50012", 螺絲批: "tb_80007",
};

/** 材料同工具嘅價錢（原裝物品表冇寫，暫定） */
export const MATERIAL_PRICES: Record<string, number> = {
    [M.薄荷]: 5, [M.藥粉]: 8, [M.罌粟花]: 30, [M.膠囊]: 5, [M.香草]: 5, [M.毒蛇毒囊]: 50, [M.松果]: 5, [M.蜂蜜]: 10, [M.天然植物]: 5,
    [M.葡萄糖]: 8, [M.清水]: 2, [M.化學藥劑]: 20, [M.綿花]: 5, [M.皮革]: 15, [M.軟鐵片]: 30, [M.頭髮]: 3, [M.尼龍]: 10, [M.布]: 8,
    [M.絲]: 20, [M.膠]: 8, [M.木塊]: 10, [M.玻璃片]: 15, [M.玻璃纖維]: 12, [M.黃金]: 300, [M.白銀]: 100, [M.玉石]: 500, [M.鑽石]: 1500,
    [M.精鋼]: 200, [M.叉電池]: 40, [M.電線]: 10,
    [T.針線盒]: 100, [T.試管]: 50, [T.試杯]: 50, [T.煲]: 100, [T.電磁爐]: 300, [T.鉗仔]: 80, [T.焊接器]: 500,
};
/** 電腦同零件嘅價錢（原裝冇寫，暫定）；電腦舖賣 */
export const COMPUTER_PRICES: Record<string, number> = {
    tb_30021: 4000, tb_30022: 500, tb_30023: 700, tb_30024: 300, tb_30025: 500, tb_30026: 450, tb_30027: 550,
};
/** 普通舖頭冇得賣、要去黑市買嘅材料（暫定） */
export const BLACK_MARKET_MATERIALS: ReadonlySet<string> = new Set([M.罌粟花, M.毒蛇毒囊]);

/** 每一級配方要嘅技能等級範圍、整出嚟嘅裝備要幾多級先用得（原裝） */
export const CRAFT_TIERS: readonly { skill: readonly [number, number]; lv: number }[] = [
    { skill: [1, 12], lv: 25 }, { skill: [8, 22], lv: 30 }, { skill: [18, 32], lv: 35 }, { skill: [28, 42], lv: 40 }, { skill: [38, 52], lv: 45 },
    { skill: [48, 62], lv: 50 }, { skill: [58, 72], lv: 60 }, { skill: [68, 82], lv: 70 }, { skill: [78, 92], lv: 80 }, { skill: [88, 99], lv: 90 },
];
const TIER_NAMES = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

type TieredKind = CraftKindDef & { kind: Exclude<CraftKind, "computer"> };
const TIERED_KINDS: readonly TieredKind[] = [
    { kind: "medicine", name: "自製藥", skill: "pharmacy", tools: [T.試管, T.試杯], provisional: false },
    { kind: "hand", name: "自製手裝備", skill: "sewing", tools: [T.針線盒], provisional: false },
    { kind: "body", name: "自製衣服", skill: "sewing", tools: [T.針線盒], provisional: false },
    { kind: "foot", name: "自製鞋", skill: "sewing", tools: [T.針線盒], provisional: false },
    { kind: "eye", name: "自製眼鏡", skill: "smith", tools: [T.鉗仔, T.鎚仔], provisional: false },
    { kind: "force", name: "自製爆發飾物", skill: "smith", tools: [T.鉗仔, T.鎚仔], provisional: false },
    { kind: "charm", name: "自製飾物", skill: "smith", tools: [T.鉗仔, T.鎚仔], provisional: true },
    { kind: "fist", name: "自製格鬥武器", skill: "smith", tools: [T.鎚仔, T.大鋸], provisional: true },
    { kind: "slash", name: "自製斬劈武器", skill: "smith", tools: [T.鎚仔, T.大鋸], provisional: true },
    { kind: "swing", name: "自製揮打武器", skill: "smith", tools: [T.鎚仔, T.大鋸], provisional: true },
    { kind: "machine", name: "自製器械武器", skill: "mechanic", tools: [T.焊接器, T.螺絲批], provisional: true },
    { kind: "food", name: "自製食物", skill: "cooking", tools: [T.電磁爐, T.煲], provisional: true },
    { kind: "poison", name: "自製有毒食物", skill: "cooking", tools: [T.電磁爐, T.煲], provisional: true },
];
/** 原裝「電腦：可以以電腦零件裝成一套電腦」：冇分級，工具暫定用螺絲批 */
export const CRAFT_KINDS: readonly CraftKindDef[] = [...TIERED_KINDS, { kind: "computer", name: "電腦", skill: "computer", tools: [T.螺絲批], provisional: true }];

// 每行一級：材料(數量)
const R: Record<Exclude<CraftKind, "computer">, string[]> = {
    medicine: [
        "薄荷1 藥粉3 罌粟花1", "藥粉3 罌粟花3 膠囊3", "藥粉5 罌粟花3 化學藥劑2", "天然植物5 松果2 罌粟花5", "香草5 清水1 藥粉5 膠囊3 罌粟花5",
        "葡萄糖3 蜂蜜2 清水1 藥粉5 罌粟花5", "香草3 薄荷3 罌粟花6 化學藥劑5 膠囊5", "天然植物3 蜂蜜1 清水4 化學藥劑3 罌粟花4",
        "葡萄糖3 藥粉6 松果1 罌粟花8 膠囊6", "化學藥劑7 藥粉9 罌粟花8 清水3 薄荷4",
    ],
    hand: [
        "綿花3 皮革3", "綿花3 皮革5 尼龍3", "綿花2 布3 絲3", "綿花2 皮革2 尼龍3 布5", "綿花2 皮革5 軟鐵片1", "尼龍3 布5 軟鐵片1",
        "皮革5 布5 綿花3 軟鐵片1", "皮革5 布5 綿花3 軟鐵片1 尼龍3", "皮革5 綿花5 軟鐵片2 尼龍2", "皮革3 布3 綿花5 軟鐵片3 尼龍5",
    ],
    body: [
        "綿花3 皮革5 軟鐵片1", "皮革5 軟鐵片1 布5", "皮革5 軟鐵片2 頭髮10 尼龍3", "皮革7 軟鐵片2 頭髮10 綿花5", "皮革7 軟鐵片2 頭髮10 布5",
        "皮革5 軟鐵片3 頭髮15 絲3", "布7 軟鐵片3 頭髮15 絲5", "皮革7 軟鐵片4 頭髮15 尼龍5", "皮革7 軟鐵片4 頭髮15 絲5 綿花7",
        "皮革3 軟鐵片5 頭髮20 綿花10 尼龍5 絲5",
    ],
    foot: [
        "布5 尼龍1", "皮革3 尼龍1 布2", "皮革5 尼龍3 布2", "皮革5 尼龍3 綿花5", "皮革5 尼龍3 絲1", "皮革5 尼龍3 布2 絲1",
        "皮革5 尼龍3 綿花3 絲3", "皮革5 尼龍3 綿花3 布3", "皮革5 尼龍3 綿花3 布3 絲3", "皮革5 尼龍5 綿花5 布5 絲5",
    ],
    eye: [
        "玻璃纖維2 膠3", "玻璃片2 膠3", "玻璃纖維2 膠3 尼龍3", "玻璃片2 膠3 尼龍3", "玻璃纖維2 白銀3 尼龍3", "玻璃片2 白銀3 尼龍3",
        "玻璃纖維2 黃金3 尼龍3", "玻璃片2 黃金3 尼龍3", "玻璃纖維2 精鋼3 尼龍3", "玻璃片2 精鋼3 尼龍3",
    ],
    force: [
        "玻璃纖維1 尼龍3 白銀3", "尼龍3 白銀3 絲1", "尼龍3 黃金3 絲1", "尼龍3 白銀3 絲1 玉石1", "尼龍3 黃金3 絲1 玉石1",
        "尼龍3 白銀3 絲1 玉石3 玻璃纖維3", "尼龍3 黃金3 絲1 玉石3 玻璃纖維3", "尼龍3 白銀3 絲1 鑽石3 玻璃纖維3",
        "尼龍3 黃金3 絲1 鑽石3 玻璃纖維3", "尼龍5 黃金5 絲3 鑽石5 玻璃纖維3 玉石5",
    ],
    // ---- 以下材料係暫定 ----
    charm: [
        "白銀2 膠2", "白銀3 絲1", "黃金2 絲1", "黃金3 絲2", "黃金3 玉石1", "黃金3 玉石2 絲2", "黃金4 玉石3", "黃金4 玉石3 鑽石1", "黃金5 鑽石3", "黃金6 玉石5 鑽石5",
    ],
    fist: [
        "軟鐵片2 皮革2", "軟鐵片3 皮革2", "軟鐵片3 皮革3 精鋼1", "軟鐵片4 皮革3 精鋼1", "軟鐵片4 皮革4 精鋼2", "軟鐵片5 皮革4 精鋼2",
        "軟鐵片5 皮革5 精鋼3", "軟鐵片6 皮革5 精鋼4", "軟鐵片6 皮革6 精鋼5", "軟鐵片8 皮革6 精鋼6",
    ],
    slash: [
        "軟鐵片3 木塊2", "軟鐵片3 木塊2 精鋼1", "軟鐵片4 木塊2 精鋼1", "軟鐵片4 木塊3 精鋼2", "軟鐵片5 木塊3 精鋼2", "軟鐵片5 木塊3 精鋼3",
        "軟鐵片6 木塊4 精鋼4", "軟鐵片6 木塊4 精鋼5", "軟鐵片7 木塊5 精鋼6", "軟鐵片8 木塊5 精鋼8",
    ],
    swing: [
        "木塊4 軟鐵片1", "木塊4 軟鐵片2", "木塊5 軟鐵片2 精鋼1", "木塊5 軟鐵片3 精鋼1", "木塊6 軟鐵片3 精鋼2", "木塊6 軟鐵片4 精鋼2",
        "木塊7 軟鐵片4 精鋼3", "木塊7 軟鐵片5 精鋼4", "木塊8 軟鐵片5 精鋼5", "木塊8 軟鐵片6 精鋼6",
    ],
    machine: [
        "軟鐵片2 電線3 叉電池1", "軟鐵片3 電線3 叉電池1", "軟鐵片3 電線4 叉電池1 精鋼1", "軟鐵片4 電線4 叉電池2 精鋼1", "軟鐵片4 電線5 叉電池2 精鋼2",
        "軟鐵片5 電線5 叉電池2 精鋼2", "軟鐵片5 電線6 叉電池3 精鋼3", "軟鐵片6 電線7 叉電池3 精鋼4", "軟鐵片6 電線8 叉電池4 精鋼5", "軟鐵片8 電線9 叉電池4 精鋼6",
    ],
    food: [
        "清水1 香草2 松果2", "清水1 香草3 松果3 天然植物1 蜂蜜1", "清水2 香草4 松果4 天然植物2 蜂蜜1", "清水2 香草4 松果5 天然植物3 蜂蜜2",
        "清水2 香草5 松果5 天然植物4 蜂蜜3", "清水3 香草5 松果6 天然植物5 蜂蜜3", "清水3 香草6 松果6 天然植物6 蜂蜜4",
        "清水3 香草6 松果7 天然植物7 蜂蜜5", "清水4 香草7 松果8 天然植物8 蜂蜜5", "清水5 香草8 松果8 天然植物9 蜂蜜6",
    ],
    poison: [1, 1, 2, 2, 3, 3, 4, 4, 5, 6].map((n) => `清水1 香草2 毒蛇毒囊${n}`),
};

export interface CraftRecipe {
    no: number;                              // EI 編號
    kind: CraftKind;
    tier: number;                            // 1–10
    skill: CraftSkill;
    skillMin: number; skillMax: number;
    mats: { id: string; n: number }[];
    tools: string[];
    result: string;                          // 整出嚟嘅物品 baseId
    provisional: boolean;                    // 材料係暫定
}

/** 食、用嘅時候嘅特別效果 */
export interface CraftedEffect {
    pill?: number;                           // 隨機一項能力 +%、另一項 −%
    hp?: readonly [number, number];          // 隨機補 HP
    hpPct?: readonly [number, number];       // 隨機補 HP（% 上限）
    poisonPct?: number;                      // 每秒扣而家 HP 嘅 %
}

// 自製武器攻擊力（暫定）：比同級舖頭武器高大約 15%（原裝：「合成後的道具比一般買到的道具效果會更顯著」）
const WEAPON_ATK = [37, 41, 48, 53, 60, 66, 71, 76, 82, 87];
const CHARM_ALL = [15, 18, 20, 24, 27, 30, 35, 40, 45, 50];    // 整體飾物（暫定，接住觀音項鍊／陶瓷觀音像嘅數）
const GEAR_HEAVY = [5, 6, 8, 10, 12, 14, 16, 18, 20, 22];
const WEAPON_HEAVY = [10, 12, 14, 16, 18, 20, 23, 26, 29, 32];

const STYLE: Record<Exclude<CraftKind, "computer">, { style: number; cat: string }> = {
    medicine: { style: 1, cat: "回復" }, food: { style: 1, cat: "回復" }, poison: { style: 1, cat: "回復" },
    hand: { style: 2, cat: "手裝備" }, eye: { style: 3, cat: "眼裝備" }, body: { style: 4, cat: "身裝備" }, foot: { style: 5, cat: "腳裝備" },
    force: { style: 6, cat: "飾物" }, charm: { style: 6, cat: "飾物" },
    fist: { style: 8, cat: "格鬥武器" }, slash: { style: 9, cat: "斬劈武器" }, swing: { style: 10, cat: "揮打武器" }, machine: { style: 11, cat: "機械武器" },
};

const EFFECTS = new Map<string, CraftedEffect>();
export const CRAFTED_ITEMS: OriginalItem[] = [];
export const CRAFT_RECIPES: CraftRecipe[] = [];

TIERED_KINDS.forEach((k, ki) => R[k.kind].forEach((line, i) => {
    const no = ki * 10 + i + 1;
    const t = CRAFT_TIERS[i];
    const id = `tb_${91000 + no}`;
    const mats = line.split(" ").map((x) => {
        const m = /^(\D+)(\d+)$/.exec(x)!;
        return { id: M[m[1]], n: Number(m[2]) };
    });
    const it: OriginalItem = {
        id, no: 91000 + no, ...STYLE[k.kind], name: `${TIER_NAMES[i]}級${k.name}`, desc: "",
        price: mats.reduce((s, m) => s + MATERIAL_PRICES[m.id] * m.n, 0), // 大押收半價，冇得靠合成賺差價
    };
    const v = t.lv; // 原裝：修正值 = 使用等級（25、30…90）
    if (it.style === 1) {
        it.heavy = 1;
        const pct = (i + 1) * 5;
        const fx: CraftedEffect = k.kind === "medicine" ? { pill: pct }
            : k.kind === "poison" ? { poisonPct: i + 1 }
            : i === 9 ? { hpPct: [50, 100] } : { hp: [500 * (i + 1) - 50, 500 * (i + 1) + 50] };
        EFFECTS.set(id, fx);
        it.desc = fx.pill ? `隨機一種能力 +${pct}%、另一種 −${pct}%（5 分鐘）` : fx.poisonPct ? `有毒：5 分鐘內每秒扣 HP ${i + 1}%`
            : fx.hpPct ? "隨機補充 HP 50%–100%" : `隨機補充 HP ${fx.hp![0]}–${fx.hp![1]}`;
    } else {
        it.lv = t.lv;
        const weapon = it.style >= 8;
        it.heavy = (weapon ? WEAPON_HEAVY : GEAR_HEAVY)[i];
        it.desc = "自己整嘅裝備";
        if (weapon) it.atk = WEAPON_ATK[i];
        if (k.kind === "hand") it.atk = v;
        if (k.kind === "body") { it.def = v; if (i >= 2) it.gun = -50; } // 三級起鎗械攻擊威力減半
        if (k.kind === "foot") it.parry = v;
        if (k.kind === "eye") it.sc = v;
        if (k.kind === "force") it.force = v;
        if (k.kind === "charm") it.atk = it.def = it.sc = it.parry = it.force = CHARM_ALL[i];
    }
    CRAFTED_ITEMS.push(it);
    CRAFT_RECIPES.push({ no, kind: k.kind, tier: i + 1, skill: k.skill, skillMin: t.skill[0], skillMax: t.skill[1], mats, tools: k.tools, result: id, provisional: k.provisional });
}));

// 131：五件零件砌一部手提電腦（平過買）
CRAFT_RECIPES.push({
    no: 131, kind: "computer", tier: 1, skill: "computer", skillMin: 1, skillMax: 40,
    mats: ["tb_30023", "tb_30024", "tb_30025", "tb_30026", "tb_30027"].map((id) => ({ id, n: 1 })), tools: [T.螺絲批], result: "tb_30021", provisional: true,
});

export const craftedEffect = (baseId: string | undefined | null): CraftedEffect | undefined => baseId ? EFFECTS.get(baseId) : undefined;
export const craftRecipe = (no: unknown): CraftRecipe | undefined => CRAFT_RECIPES[Number(no) - 1];

export const CRAFT_RULES = {
    // ---- 暫定 ----
    SUCCESS_AT_MIN: 0.5,        // 啱啱夠技能等級嘅成功率
    SUCCESS_AT_MAX: 0.95,       // 去到配方最高等級嘅成功率
    MAX_BATCH: 5,               // 一次最多連續整幾多件
    COOLDOWN_MS: 500,
    EFFECT_MS: 300_000,         // 自製藥效果、中毒時間（中毒原裝寫五分鐘）
} as const;

/** 技能等級 lv 整呢樣嘢嘅成功率（唔夠級 = 0） */
export function craftChance(r: CraftRecipe, lv: number): number {
    if (lv < r.skillMin) return 0;
    const t = Math.min(1, (lv - r.skillMin) / (r.skillMax - r.skillMin));
    return CRAFT_RULES.SUCCESS_AT_MIN + (CRAFT_RULES.SUCCESS_AT_MAX - CRAFT_RULES.SUCCESS_AT_MIN) * t;
}
