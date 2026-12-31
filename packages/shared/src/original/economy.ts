/**
 * 原裝經濟設施（Old_GDD/GamePlay.htm「賺錢途徑」、Interior.html「銀行、提款機」「醫院」、Dialogue.htm）
 *
 * - 銀行／提款機：存款、提款（死亡只會跌現金，錢放銀行最安全）
 * - 大押：賣物品換錢
 * - 醫院：小／中／大手術 $500／$1000／$1500
 * - 交易：雙方揀物品同金錢 → 鎖定 → 確認，一次過交換
 * Gangs Online 場景用真實地圖，所以設施擺喺出生點附近驗證過嘅行人路（街道座標 u, v）同廣華醫院。
 */
import type { ShopId } from "./shops.js";
import type { DojoMaster } from "./moves.js";
import type { HomePage } from "./homeGoods.js";
import { HOME_BUILDINGS } from "./housing.js";

export type FacilityKind = "bank" | "pawn" | "hospital" | "clubhouse" | "betting" | "police" | "fightclub" | "courier" | "temple" | "shop" | "informant" | "blackmarket" | "training" | "mtr" | "bus" | "taxi" | "cardealer" | "carpark" | "garage" | "dojo" | "estate" | "homeshop" | "hometower";

export interface FacilityDef {
    id: string; kind: FacilityKind; name: string; u: number; v: number;
    shop?: ShopId;          // 呢度賣嘢（商店、黑市、警署裝備部）
    station?: string;       // 地鐵站名
    safeBox?: boolean;      // 有保險箱（銀行有，提款機冇）
    master?: DojoMaster;    // 武館：邊位師傅
    page?: HomePage;        // 裝修公司、傢俬店、電器舖：賣邊版
    building?: string;      // 住宅大廈門口
}

export const ECONOMY_RULES = {
    INTERACT_RANGE: 6,          // 行近幾多米可以用設施
    TRADE_RANGE: 6,             // 交易雙方距離
    // ---- 暫定 ----
    PAWN_RATE: 0.5,             // 大押收價 = 原價 × 0.5
} as const;

export const HOSPITAL_TREATMENTS = [
    { id: "small", name: "小手術", price: 500, healRatio: 0.3 },
    { id: "medium", name: "中手術", price: 1000, healRatio: 0.6 },
    { id: "large", name: "大手術", price: 1500, healRatio: 1.0 },
] as const;

// 彌敦道東邊行人路（u ≈ 0.5–2.5，已試過行得通）同廣華醫院前地（醫院重生點）
export const FACILITIES: FacilityDef[] = [
    { id: "bank_nathan", kind: "bank", name: "銀行", u: 1.5, v: 12, safeBox: true },
    { id: "atm_dundas", kind: "bank", name: "提款機", u: 1.5, v: -42 },
    { id: "pawn_nathan", kind: "pawn", name: "大押", u: 1.5, v: 45 },
    { id: "hospital_kwh", kind: "hospital", name: "廣華醫院", u: 136, v: -118 },
    // 原裝「會所專用大廈」大堂：彌敦道東邊行人路，東面貼住大廈（射線掃過：u ≤ 2 係街面，u ≥ 4 係大廈）
    { id: "clubhouse_tower", kind: "clubhouse", name: "會所大廈", u: 1, v: -78 },
    // 原裝博彩會（六合彩）：彌敦道東邊行人路（射線掃過：u ≤ 2 係街面，u ≥ 4 係大廈）
    { id: "betting_club", kind: "betting", name: "博彩會", u: 1, v: -22 },
    // 原裝監獄（放犯、保釋）：監獄喺地圖外，所以喺彌敦道北行人路擺警署做入口（射線掃過：u ≤ 0 係街面，u ≥ 2 係大廈）
    { id: "police_station", kind: "police", name: "警署", u: -0.5, v: 122, shop: "police" },
    // 原裝搏擊會、速遞公司：射線掃過嘅空地（半徑 6 米係街面），避開禁區、地盤、戰場、其他設施
    { id: "fight_club", kind: "fightclub", name: "搏擊會", u: -38, v: -166 },
    { id: "courier_office", kind: "courier", name: "速遞公司", u: -74, v: -66 },
    // 原裝求簽：東邊橫街空地（射線掃過，半徑 6 米係街面）
    { id: "temple", kind: "temple", name: "廟（求簽、神打用品）", u: 110, v: 38, shop: "temple" },
    // 原裝商店、黑市：全部喺街頭 NPC 嘅行人路線上面（gen_ambient_lanes.py 驗證過行得通），避開禁區、地盤、戰場、其他設施、任務位
    { id: "shop_hardware", kind: "shop", name: "五金舖", u: 0.9, v: -6, shop: "hardware" },
    { id: "shop_grocery", kind: "shop", name: "雜貨店", u: 28, v: -58.1, shop: "grocery" },
    { id: "shop_cafe", kind: "shop", name: "茶餐廳", u: 88, v: 79.4, shop: "cafe" },
    { id: "shop_clothes", kind: "shop", name: "時裝店", u: 58, v: 38, shop: "clothes" },
    { id: "shop_shoes", kind: "shop", name: "鞋店", u: 58.7, v: -38, shop: "shoes" },
    { id: "shop_jewelry", kind: "shop", name: "金舖", u: 2.1, v: -118, shop: "jewelry" },
    { id: "shop_airgun", kind: "shop", name: "氣鎗舖", u: 92, v: -57.4, shop: "airgun" },
    // 合成材料：上海街（現實入面嗰頭都係賣工具、廚具）
    { id: "shop_craft", kind: "shop", name: "工藝材料行", u: -134.6, v: 27, shop: "craft" },
    // 原裝職業介紹所：玩小遊戲學技能
    { id: "job_centre", kind: "training", name: "職業介紹所", u: -73, v: 30 },
    // 電腦舖（手提電腦、Modem、零件）
    { id: "shop_computer", kind: "shop", name: "電腦舖", u: 57.7, v: 106, shop: "computer" },
    // 原裝交通：地鐵站（油麻地站北面出口、旺角站——真實出口再北少少，嗰邊未有場景）、巴士站、的士站
    { id: "mtr_ymt", kind: "mtr", name: "地鐵油麻地站", u: 3, v: -180, station: "油麻地" },
    { id: "mtr_mk", kind: "mtr", name: "地鐵旺角站", u: -0.3, v: 142, station: "旺角" },
    { id: "bus_nathan", kind: "bus", name: "巴士站（彌敦道）", u: 3.2, v: -200 },
    { id: "bus_shanghai", kind: "bus", name: "巴士站（上海街）", u: -133.8, v: 51 },
    { id: "bus_syc", kind: "bus", name: "巴士站（西洋菜南街）", u: 57.9, v: 122 },
    { id: "taxi_nathan", kind: "taxi", name: "的士站（彌敦道）", u: -0.2, v: 26 },
    { id: "taxi_dundas", kind: "taxi", name: "的士站（登打士街）", u: 120, v: -57 },
    { id: "taxi_portland", kind: "taxi", name: "的士站（砵蘭街）", u: -72.4, v: -96 },
    // 原裝汽車：車行買賣、停車場取車泊車、車房改裝（上海街一帶現實都係車房多）
    { id: "car_dealer", kind: "cardealer", name: "汽車行", u: -150, v: -101 },
    { id: "car_garage", kind: "garage", name: "車房（改裝）", u: -130.6, v: -125 },
    { id: "carpark_shanghai", kind: "carpark", name: "停車場（上海街）", u: -149.6, v: -43 },
    { id: "carpark_portland", kind: "carpark", name: "停車場（砵蘭街）", u: -72.4, v: -6 },
    { id: "carpark_dundas", kind: "carpark", name: "停車場（登打士街）", u: 64, v: -57.5 },
    // 原裝武館、教特技嘅師傅：唔同武器系搵唔同師傅（位置喺行人路線上面，避開禁區、地盤、戰場、其他設施、任務位）
    { id: "dojo_fist", kind: "dojo", name: "武館（格鬥）", u: -100, v: -162.4, master: "fist" },
    { id: "dojo_blade", kind: "dojo", name: "武館（刀棒）", u: -135.8, v: 119, master: "blade" },
    { id: "dojo_heavy", kind: "dojo", name: "武館（雙手武器）", u: 116, v: 92, master: "heavy" },
    { id: "dojo_gun", kind: "dojo", name: "練靶場", u: -23.2, v: -188, master: "gun" },
    { id: "observatory", kind: "informant", name: "天文台", u: -30, v: -58.5 },
    { id: "black_market", kind: "blackmarket", name: "黑市門口", u: -150.7, v: 53, shop: "blackmarket" },
    // 原裝房屋：地產公司、三間裝修舖頭（砵蘭街現實都係裝修舖多）、住宅大廈門口
    { id: "estate_nathan", kind: "estate", name: "地產公司", u: 1, v: -34 },
    { id: "home_decor", kind: "homeshop", name: "室內設計公司", u: -72.3, v: -50, page: "decor" },
    { id: "home_furniture", kind: "homeshop", name: "傢俬店", u: -72.6, v: -76, page: "furniture" },
    { id: "home_appliance", kind: "homeshop", name: "電器舖", u: 100, v: -67, page: "appliance" },
    ...HOME_BUILDINGS.map((b): FacilityDef => ({ id: `home_${b.id}`, kind: "hometower", name: b.name, u: b.u, v: b.v, building: b.id })),
];

export const FACILITY_KIND_NAMES: Record<FacilityKind, string> = { bank: "銀行", pawn: "大押", hospital: "醫院", clubhouse: "會所大廈", betting: "博彩會", police: "警署", fightclub: "搏擊會", courier: "速遞公司", temple: "廟", shop: "商店", informant: "天文台", blackmarket: "黑市", training: "職業介紹所", mtr: "地鐵站", bus: "巴士站", taxi: "的士站", cardealer: "汽車行", carpark: "停車場", garage: "車房", dojo: "武館", estate: "地產公司", homeshop: "裝修舖", hometower: "住宅大廈" };
