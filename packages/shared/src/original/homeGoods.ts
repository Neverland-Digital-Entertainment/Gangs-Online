/**
 * 原裝裝修目錄（Old_GDD/砌樓.sdc、GamePlay.htm「裝修房屋」）
 *
 * 原裝開發清單寫明目標數量：
 *   傢俬：梳化、Table、Chair、櫃、其他擺設 各 20 款
 *   電器：電視、Hi-Fi、分體式冷氣、企燈、電腦 各 10 款
 *   牆紙、地板：普通 feel、Cyber feel、中國 feel 各 10 款
 * 原裝淨係寫咗種類同數量，冇逐款名、價錢；下面嘅款式、價錢係暫定（見問題清單）。
 *
 * 尺寸係遊戲單位（真實米數 × 1.65，同角色一樣比例）：w = 闊、d = 深、h = 高；正面向 +z。
 */
export type HomePage = "decor" | "furniture" | "appliance";
/** solid 企地；top 可以擺喺枱面、櫃面；rug 地氈；wall 掛牆；finish 牆紙地板 */
export type HomeLayer = "solid" | "top" | "rug" | "wall" | "finish";
export type HomeFeel = "普通" | "Cyber" | "中國";

export interface HomeGood {
    id: string; page: HomePage; cat: string; name: string; price: number;
    shape: string; skin: string; layer: HomeLayer;
    w: number; d: number; h: number;
    surface?: number;                 // 面頭可以擺嘢：幾高
    mount?: number;                   // 掛牆：中心幾高
    store?: "clothes" | "shoes";      // 衣櫃、鞋櫃
    finish?: "wall" | "floor"; feel?: HomeFeel;
}

export const HOME_PAGE_NAMES: Record<HomePage, string> = { decor: "裝修", furniture: "傢俬", appliance: "電器" };
/** 原裝三種收據（發票）：買完返屋企用 */
export const HOME_RECEIPTS: Record<HomePage, string> = { decor: "tb_30072", furniture: "tb_30073", appliance: "tb_30074" };

const goods: HomeGood[] = [];
type Shape = [shape: string, name: string, w: number, d: number, h: number, price: number, more?: Partial<HomeGood>];
type Skin = [skin: string, name: string, times: number];
const round = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10);

/** 款式 × 物料 = 成個分類 */
function family(page: HomePage, cat: string, layer: HomeLayer, shapes: Shape[], skins: Skin[]): void {
    for (const [shape, name, w, d, h, price, more] of shapes) for (const [skin, label, times] of skins)
        goods.push({ id: `${shape}_${skin}`, page, cat, name: label + name, price: round(price * times), shape, skin, layer, w, d, h, ...more });
}

// ---- 傢俬 ----
family("furniture", "梳化", "solid", [
    ["sofa1", "單座位梳化", 1.6, 1.45, 1.45, 1200], ["sofa2", "雙座位梳化", 2.7, 1.45, 1.45, 2200],
    ["sofa3", "三座位梳化", 3.7, 1.45, 1.45, 3200], ["sofaL", "L 形梳化", 3.7, 2.7, 1.45, 5200], ["chaise", "貴妃椅", 1.4, 2.7, 1.4, 2600],
], [["linen", "米色布", 1], ["velvet", "酒紅絨", 1.2], ["brown", "啡色皮", 1.6], ["black", "黑色皮", 1.7]]);

family("furniture", "枱", "solid", [
    ["dining", "餐枱", 2.4, 1.5, 1.25, 900, { surface: 1.25 }], ["round", "圓枱", 1.9, 1.9, 1.25, 800, { surface: 1.25 }],
    ["coffee", "茶几", 1.9, 1.1, 0.72, 500, { surface: 0.72 }], ["desk", "書枱", 2.3, 1.15, 1.25, 700, { surface: 1.25 }],
    ["mahjong", "麻雀枱", 1.6, 1.6, 1.25, 1200],
], [["teak", "柚木", 1], ["white", "白色", 1.1], ["glass", "玻璃", 1.5], ["rosewood", "酸枝", 4]]);

family("furniture", "椅", "solid", [
    ["chair", "餐椅", 0.85, 0.9, 1.65, 180], ["stool", "圓凳", 0.72, 0.72, 0.8, 80], ["fold", "摺凳", 0.8, 0.85, 1.45, 60],
    ["office", "轉椅", 1.05, 1.05, 1.9, 480], ["master", "太師椅", 1.15, 1, 1.75, 1600],
], [["teak", "柚木色", 1], ["white", "白色", 1], ["black", "黑色", 1], ["red", "紅色", 1.1]]);

family("furniture", "櫃", "solid", [
    ["wardrobe", "衣櫃", 2.1, 1.05, 3.6, 2200, { store: "clothes" }], ["shoe", "鞋櫃", 1.6, 0.65, 1.6, 700, { store: "shoes", surface: 1.6 }],
    ["book", "書櫃", 1.7, 0.6, 3.4, 1200], ["tvcab", "電視櫃", 2.9, 0.95, 0.85, 900, { surface: 0.85 }],
    ["drawer", "抽屜櫃", 1.5, 0.85, 1.5, 800, { surface: 1.5 }],
], [["teak", "柚木", 1], ["white", "白色", 1.1], ["walnut", "胡桃木", 1.4], ["rosewood", "酸枝", 4]]);

const misc = (shape: string, name: string, layer: HomeLayer, w: number, d: number, h: number, price: number, more: Partial<HomeGood> = {}) =>
    goods.push({ id: shape, page: "furniture", cat: "其他擺設", name, price, shape, skin: "", layer, w, d, h, ...more });
misc("bed1", "單人床", "solid", 1.75, 3.4, 1.5, 1500);
misc("bed2", "雙人床", "solid", 2.7, 3.5, 1.6, 2800);
misc("bunk", "碌架床", "solid", 1.75, 3.4, 3.1, 1800);
misc("moneytree", "發財樹", "solid", 1, 1, 2.6, 380);
misc("bamboo", "富貴竹", "top", 0.5, 0.5, 1.4, 120);
misc("fishtank", "魚缸連櫃", "solid", 1.9, 0.85, 2.3, 2600);
misc("rug_plain", "米色地氈", "rug", 3.3, 2.3, 0.03, 600);
misc("rug_persian", "波斯地氈", "rug", 3.8, 2.7, 0.03, 4800);
misc("landscape", "山水畫", "wall", 2.4, 0.08, 1.1, 1200, { mount: 2.75 });
misc("calligraphy", "書法「忍」", "wall", 0.9, 0.08, 1.6, 680, { mount: 2.6 });
misc("clock", "掛鐘", "wall", 0.7, 0.12, 0.7, 160, { mount: 3 });
misc("poster", "賽車海報", "wall", 1, 0.04, 1.4, 60, { mount: 2.5 });
misc("screen", "雕花屏風", "solid", 3.2, 0.5, 3, 5600);
misc("shrine", "關公神位", "solid", 1.4, 0.75, 2.7, 1680);
misc("vase", "青花大花瓶", "solid", 0.75, 0.75, 1.7, 2200);
misc("grandclock", "落地大鐘", "solid", 0.9, 0.6, 3.4, 6800);
misc("sandbag", "沙包架", "solid", 1.2, 1.2, 3.4, 1300);
misc("coatrack", "衣帽架", "solid", 0.8, 0.8, 3, 220);
misc("piano", "鋼琴", "solid", 2.5, 1.1, 2.1, 28000, { surface: 2.1 });
misc("luckycat", "招財貓", "top", 0.42, 0.4, 0.55, 88);

// ---- 電器 ----
family("appliance", "電視", "top", [
    ["tv14", "14 吋電視", 0.75, 0.7, 0.68, 900], ["tv21", "21 吋電視", 1.05, 0.85, 0.95, 1800], ["tv29", "29 吋電視", 1.4, 1, 1.2, 4200],
    ["tvrear", "43 吋背投電視", 1.95, 1, 2.25, 15000, { layer: "solid" }], ["tvplasma", "42 吋等離子電視", 1.95, 0.45, 1.3, 38000],
], [["black", "黑色", 1], ["silver", "銀色", 1.05]]);
family("appliance", "Hi-Fi", "top", [
    ["cdradio", "床頭收音機", 0.7, 0.35, 0.32, 400], ["mini", "迷你組合", 1.25, 0.55, 0.6, 1800], ["vinyl", "黑膠唱盤", 0.8, 0.65, 0.34, 3200],
    ["tower", "座地組合音響", 2, 0.75, 2, 6800, { layer: "solid" }], ["cinema", "家庭影院", 2.8, 0.7, 1.9, 12800, { layer: "solid" }],
], [["black", "黑色", 1], ["silver", "銀色", 1.05]]);
family("appliance", "冷氣", "wall", [
    ["ac1", "一匹分體冷氣", 1.3, 0.34, 0.46, 2800, { mount: 4.05 }], ["ac15", "匹半分體冷氣", 1.5, 0.36, 0.48, 3600, { mount: 4.05 }],
    ["ac2", "兩匹分體冷氣", 1.75, 0.38, 0.5, 4800, { mount: 4.05 }], ["ac3", "三匹分體冷氣", 2, 0.42, 0.54, 7200, { mount: 4.05 }],
    ["acinv", "變頻分體冷氣", 1.6, 0.36, 0.48, 6800, { mount: 4.05 }],
], [["white", "白色", 1], ["silver", "銀色", 1.1]]);
family("appliance", "企燈", "solid", [
    ["lampshade", "布罩企燈", 0.85, 0.85, 2.8, 380], ["lamptube", "紙筒企燈", 0.55, 0.55, 2.4, 280], ["lamparc", "弧形企燈", 1.7, 0.6, 3.2, 980],
    ["lamppalace", "宮燈企燈", 0.75, 0.75, 2.9, 1280], ["lampneon", "霓虹企燈", 0.5, 0.5, 2.9, 1680],
], [["warm", "暖光", 1], ["cool", "白光", 1]]);
family("appliance", "電腦", "top", [
    ["pccrt", "座枱電腦", 1.35, 0.95, 1, 5800], ["pclcd", "LCD 座枱電腦", 1.35, 0.75, 1, 9800], ["laptop", "手提電腦", 0.65, 0.5, 0.45, 12800],
    ["pcdesk", "電腦枱連電腦", 2.1, 1.15, 2.3, 7800, { layer: "solid" }], ["rack", "伺服器機櫃", 1.1, 1.2, 3.3, 48000, { layer: "solid" }],
], [["beige", "米色", 1], ["black", "黑色", 1.05]]);

// ---- 牆紙、地板：每種風格 10 款 ----
function finishes(finish: "wall" | "floor", feel: HomeFeel, price: number, list: [string, string][]): void {
    list.forEach(([key, name], i) => goods.push({
        id: `${finish}_${key}`, page: "decor", cat: `${finish === "wall" ? "牆紙" : "地板"}（${feel}）`, name, price: round(price * (1 + i * 0.06)),
        shape: finish, skin: key, layer: "finish", w: 0, d: 0, h: 0, finish, feel,
    }));
}
finishes("wall", "普通", 800, [["cream", "米白油漆"], ["sky", "天藍油漆"], ["mint", "淺綠油漆"], ["pinkstripe", "粉紅直間牆紙"], ["beigestripe", "米黃直間牆紙"],
    ["flower", "小碎花牆紙"], ["rose", "玫瑰牆紙"], ["check", "格仔牆紙"], ["brick", "紅磚牆"], ["wood", "木板牆"]]);
finishes("wall", "Cyber", 1800, [["circuit", "電路板牆紙"], ["neongrid", "霓虹格網牆紙"], ["metal", "金屬板牆"], ["hex", "蜂巢牆紙"], ["blueline", "藍光線條牆紙"],
    ["digital", "數碼雨牆紙"], ["concrete", "清水混凝土牆"], ["hazard", "警戒線牆紙"], ["carbon", "碳纖牆紙"], ["violet", "紫霓虹牆紙"]]);
finishes("wall", "中國", 1500, [["cloud", "祥雲牆紙"], ["fret", "回紋牆紙"], ["bamboo", "竹林牆紙"], ["plum", "梅花牆紙"], ["fuk", "福字牆紙"],
    ["coin", "金錢紋牆紙"], ["greybrick", "青磚牆"], ["lattice", "窗花木牆"], ["wave", "海水江崖牆紙"], ["shou", "壽字牆紙"]]);
finishes("floor", "普通", 1200, [["parquet", "柚木拼花地板"], ["oak", "橡木長條地板"], ["walnut", "胡桃木長條地板"], ["whitetile", "白色瓷磚"], ["beigetile", "米色瓷磚"],
    ["checker", "黑白格仔地磚"], ["granite", "灰麻石地板"], ["beigecarpet", "米色地氈（全屋）"], ["bluecarpet", "藍色地氈（全屋）"], ["vinyl", "綠色膠地板"]]);
finishes("floor", "Cyber", 2600, [["grate", "金屬格柵地板"], ["plate", "防滑鋼板"], ["gloss", "黑色高光地磚"], ["neontile", "霓虹格地板"], ["bluehex", "藍光蜂巢地板"],
    ["circuit", "電路板地板"], ["cement", "水泥地"], ["hazard", "警戒線地板"], ["glow", "發光白地磚"], ["violet", "紫霓虹地板"]]);
finishes("floor", "中國", 2000, [["cementred", "紅黃花階磚"], ["cementblue", "藍白花階磚"], ["cementgreen", "綠色花階磚"], ["herring", "青磚人字地"], ["redbrick", "紅磚地"],
    ["rosewood", "酸枝拼花地板"], ["fretstone", "回紋雲石地"], ["square", "方磚地"], ["octagon", "八角地磚"], ["golden", "金磚地"]]);

export const HOME_GOODS: readonly HomeGood[] = goods;

/** 大廈本身有嘅設備：唔賣、唔郁得 */
const FIXED: HomeGood[] = [
    { id: "fx_kitchen", page: "furniture", cat: "", name: "廚櫃", price: 0, shape: "fx_kitchen", skin: "", layer: "solid", w: 2.2, d: 0.95, h: 1.4 },
    { id: "fx_toilet", page: "furniture", cat: "", name: "座廁", price: 0, shape: "fx_toilet", skin: "", layer: "solid", w: 0.8, d: 1.2, h: 1.3 },
    { id: "fx_basin", page: "furniture", cat: "", name: "洗手盆", price: 0, shape: "fx_basin", skin: "", layer: "solid", w: 0.95, d: 0.75, h: 1.4 },
];
const BY_ID = new Map<string, HomeGood>([...goods, ...FIXED].map((g) => [g.id, g]));

export function homeGood(id: string | undefined): HomeGood | null {
    return (id && BY_ID.get(id)) || null;
}
