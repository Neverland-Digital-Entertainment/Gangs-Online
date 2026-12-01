/**
 * 原裝社團戰（Old_GDD/GamePlay.htm「社團戰」）
 *
 * - 每晚九時半至十時（香港時間）；冇勢力範圍唔可以挑戰別人
 * - 社團前三級（揸fit人或以上）發動：揀敵方社團嘅勢力範圍同戰鬥地點；守方成員投票接唔接戰，九點結算
 * - 接戰：九時半問雙方成員「要參戰嗎？」，參戰就傳送去戰場；十點前打低晒對方就贏
 * - 否戰：約戰方可以直接攻擊守方會所總部；守方冇會所就即時失去勢力範圍
 * - 約戰方贏：得到約戰時揀嘅勢力範圍；守方贏：隨機得到約戰方一個勢力範圍
 * - 十點正雙方仲有人企喺度：警察到場，未敗陣嘅全部坐監 5 分鐘
 * - 戰鬥中被打低唔會送急症室，躺喺原地，可以俾隊友急救；戰後先送急症室
 */
export const SOCIETY_WAR_RULES = {
    VOTE_CLOSE_MIN: 21 * 60,        // 九點：投票結算
    START_MIN: 21 * 60 + 30,        // 九點半：開打
    END_MIN: 22 * 60,               // 十點：完場
    POLICE_PRISON_MS: 5 * 60_000,   // 打和：警察到場，坐監 5 分鐘
    REVIVE_RANGE: 3,                // 急救距離（米）
    REVIVE_HP_RATIO: 0.2,           // 急救後血量（暫定；原裝用急救技能，技能未做）
    WIN_GRACE_MS: 3 * 60_000,       // 開打頭 3 分鐘俾人入場，之後一方冇人企喺度就判負（暫定）
    SIDE_OFFSET: 4,                 // 兩邊喺戰場中心兩側幾多米出現
};

/** 戰鬥地點：射線掃過嘅空地（中心半徑 5 米係街面），唔同地盤、禁區重疊（街道座標 u, v） */
export const WAR_BATTLEFIELDS: { id: string; name: string; u: number; v: number }[] = [
    { id: "bf_south", name: "南面空地", u: -12, v: -148 },
    { id: "bf_southwest", name: "西南空地", u: -68, v: -152 },
    { id: "bf_west", name: "西面空地", u: -68, v: 72 },
];

/** 香港時間：日期（YYYY-MM-DD）同當日分鐘數 */
export function hkClock(now: number): { day: string; minutes: number } {
    const d = new Date(now + 8 * 3600_000);
    return { day: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
