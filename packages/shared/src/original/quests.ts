/**
 * 原裝任務（Old_GDD/Story.html 入會升職、PoliceMission.htm 警察任務、Mission.htm 故事任務）
 *
 * 原裝劇情喺香港各區發生；Gangs Online 地圖得旺角，所以地點全部搬咗去旺角街道（劇情對白跟住改）。
 * 授權角色／社團名用 {代號} 寫，出字嗰陣由 names.ts 換做 docs/original-names.csv 嘅名。
 *
 * 任務 = 一串步驟。玩家撳發任務 NPC 接任務，之後逐步行：
 * - talk  ：去搵某個 NPC 撳佢對話（如果已經喺佢身邊就即刻講）；need／money = 要帶齊嘢先講到，講完就交出
 * - say   ：即時對白（接住上一步）
 * - choose：揀選項（可以跳去 label）
 * - fight ：去某個地點，出現敵人，打低晒先過（死咗要再嚟過）；asNpc = 嗰個 NPC 本人變敵人（打嗰陣 NPC 消失，打完返嚟）
 * - goto  ：行到某個地點
 * - wait  ：等真實時間
 * - random：隨機跳去其中一個 label
 * - hurt  ：扣 HP；頂唔順就當場死，跳返去 failGoto 再嚟過
 * - mark  ：記低一個完成記號（例如揀咗邊條路），俾其他任務嘅 done／notDone 用
 * - give / take / pay / reward / join / promote：改玩家資料
 * - label / jump / end：流程控制（end fail = 任務失敗，可以重新接）
 */

/** 任務 NPC 企嘅位（街道座標 u/v；全部驗過喺行人路、唔喺大廈入面） */
export const QUEST_SPOTS: Record<string, { name: string; u: number; v: number }> = {
    // ---- 義和社（西洋菜南街）----
    hn_home: { name: "西洋菜南街（北）", u: 58, v: 128 },
    hn_dragon_home: { name: "西洋菜南街龍頭府", u: 58, v: 100 },
    hn_white_home: { name: "西洋菜南街龍頭府門口", u: 58, v: 90 },
    hn_kuku_spot: { name: "西洋菜南街（南）", u: 58, v: -30 },
    hn_chicken_spot: { name: "西洋菜南街（信和中心後面）", u: 58, v: 45 },
    // ---- 東聯社（上海街）----
    ty_home: { name: "上海街（南）", u: -133, v: -115 },
    ty_member_spot: { name: "上海街", u: -133, v: -95 },
    ty_roster_spot: { name: "上海街（登打士街口）", u: -133, v: -40 },
    ty_crow_spot: { name: "砵蘭街", u: -74, v: 40 },
    cop_spot: { name: "彌敦道（西邊行人路）", u: -22, v: 60 },
    prison_spot: { name: "警署對面", u: -23, v: 122 },
    // ---- 鴻勝堂（通菜街）----
    ht_home: { name: "通菜街（北）", u: 116, v: 115 },
    ht_mansion: { name: "通菜街豪宅", u: 116, v: 0 },
    ht_garden: { name: "上海街西邊空地", u: -155, v: 120 },   // 一打十、花炮會：要夠闊，遠離禁區
    yk_spot: { name: "登打士街（西）", u: -40, v: -57.5 },
    ht_babai_home: { name: "上海街（北）", u: -134, v: 100 },
    // ---- 福義會（彌敦道南茶餐廳）----
    lf_cafe: { name: "彌敦道茶餐廳", u: -20, v: -125 },
    lf_mei_spot: { name: "通菜街（南）", u: 116, v: -40 },
    lf_small_spot: { name: "砵蘭街（北）", u: -75, v: 100 },
    lf_dock: { name: "上海街尾", u: -133, v: -165 },
    lf_cheung_spot: { name: "西洋菜南街（登打士街口）", u: 60, v: -45 },
    lf_cinema: { name: "西洋菜南街戲院門口", u: 58, v: -10 },
    lf_tape_a: { name: "彌敦道（登打士街口西）", u: -23.5, v: -62 },
    lf_tape_b: { name: "彌敦道（西邊）", u: -20.5, v: -40 },
    // ---- 四海幫（砵蘭街）----
    ts_home: { name: "砵蘭街（南）", u: -73, v: -115 },
    ts_disco: { name: "砵蘭街的士高", u: -74, v: -30 },
    ts_rival_spot: { name: "砵蘭街（北）", u: -76, v: 140 },
    ts_meeting: { name: "上海街空地", u: -128, v: 40 },
    // ---- 警察任務（旺角警署 = 彌敦道北警署）----
    pol_madam: { name: "警署門口", u: 3, v: 134 },
    pol_duty: { name: "警署門口（北）", u: 3, v: 146 },
    pol_hang: { name: "豉油街", u: 81.5, v: 69.5 },
    pol_vice: { name: "砵蘭街架步", u: -74, v: 118 },
    pol_oldbldg: { name: "上海街舊樓", u: -150, v: 40 },
    pol_deal: { name: "上海街（北）交易地點", u: -133, v: 140 },
    pol_factory: { name: "通菜街工廠", u: 116, v: -20 },
    cp_syc: { name: "西洋菜南街路牌", u: 58, v: 115 },
    cp_tc: { name: "通菜街路牌", u: 116, v: 85 },
    cp_soy: { name: "豉油街路牌", u: 135, v: 71.5 },
    cp_dundas: { name: "登打士街路牌", u: 85, v: -56 },
    pol_informer: { name: "通菜街", u: 116, v: 20 },
    pol_member_ntk: { name: "西洋菜南街（北）", u: 58, v: 150 },
    pol_drug_lab: { name: "豉油街（東）製毒工場", u: 135, v: 80.5 },
    pol_cr_1: { name: "砵蘭街", u: -74.5, v: -12 },
    pol_cr_2: { name: "彌敦道（北）", u: -22.5, v: 90 },
    pol_cr_3: { name: "上海街", u: -150, v: 0 },
    pol_club: { name: "彌敦道高級會所", u: -21, v: -10 },
    pol_pier: { name: "上海街（南）", u: -150, v: -60 },
    pol_warehouse: { name: "上海街貨倉", u: -150, v: -90 },
    pol_super: { name: "通菜街", u: 102, v: 48.5 },
    pol_super_man: { name: "西邊橫街", u: -110, v: 22.5 },
    pol_hotel: { name: "豪富酒店", u: -109.5, v: -25.5 },
    pol_ping: { name: "砵蘭街架步房", u: -74.5, v: 84 },
    pol_burner: { name: "通菜街（南）", u: 105, v: -30 },
    pol_upstairs: { name: "登打士街（東）樓上舖", u: 130, v: -56 },
    pol_factory2: { name: "通菜街（南）工廠", u: 116, v: -52 },
    pol_tong: { name: "西邊唐樓", u: -110, v: 40 },
    pol_gold_man: { name: "西洋菜南街（北）", u: 46, v: 140 },
    pol_gold_home: { name: "通菜街（北）私人住宅", u: 116, v: 100 },
    // ---- 故事任務（義和社線）----
    sq_kwong: { name: "上海街車房", u: -133, v: 66.5 },
    sq_leung: { name: "上海街車房樓上", u: -133, v: 58 },
    sq_club: { name: "彌敦道夜總會", u: -21, v: -29.5 },
    sq_hospital: { name: "廣華醫院門口", u: 131, v: -107.5 },
    sq_hotel: { name: "彌敦道酒店", u: -20, v: -139 },
    sq_drug: { name: "登打士街（東）", u: 100, v: -58.5 },
    sq_gold: { name: "通菜街金舖", u: 116, v: -67.5 },
    sq_clinic: { name: "砵蘭街地下診所", u: -74, v: 60 },
    sq_black: { name: "上海街黑市", u: -150, v: 100 },
    sq_dodo: { name: "通菜街民居", u: 115.5, v: 60 },
    sq_feast: { name: "砵蘭街酒樓", u: -75, v: 131 },
    sq_shek_o: { name: "上海街尾破屋", u: -151, v: 150 },
    sq_hei: { name: "通菜街（北）民居", u: 116, v: 135 },
    sq_bus: { name: "旅遊巴站", u: 51, v: -137 },
    sq_fruit: { name: "通菜街生果檔", u: 116, v: 30 },
    sq_shop: { name: "上海街士多", u: -133, v: 20 },
    // ---- 市民任務（MoneyMission；沿街自動揀位，名 = 最近嘅街）----
    cv_yan: { name: "登打士街", u: -150, v: -69 },
    cv_cheung: { name: "上海街", u: -147, v: 64 },
    cv_granny: { name: "豉油街", u: 124, v: 79 },
    cv_ling: { name: "登打士街", u: 63, v: -67 },
    cv_icecream: { name: "南邊橫街", u: -51, v: -159 },
    cv_nb: { name: "登打士街", u: 57, v: -54 },
    cv_buyer1: { name: "上海街", u: -147, v: -146 },
    cv_buyer2: { name: "登打士街", u: 75, v: -57 },
    cv_buyer3: { name: "西邊橫街", u: -104, v: 12 },
    cv_law: { name: "登打士街", u: -33, v: -67 },
    cv_chung: { name: "上海街", u: -136, v: 130 },
    cv_wingwing: { name: "彌敦道", u: -19, v: -175 },
    cv_tailoi: { name: "砵蘭街", u: -87, v: 69 },
    cv_ka: { name: "南邊橫街", u: -90, v: -159 },
    cv_garry: { name: "上海街", u: -134, v: 1 },
    cv_clown: { name: "上海街", u: -147, v: -119 },
    cv_4eyes: { name: "登打士街", u: -108, v: -70 },
    cv_tomato: { name: "南邊橫街", u: 6, v: -146 },
    cv_ming: { name: "砵蘭街", u: -73, v: -105 },
    cv_shop1: { name: "上海街", u: -147, v: -35 },
    cv_shop2: { name: "南邊橫街", u: -126, v: -159 },
    cv_shop3: { name: "上海街", u: -136, v: 88 },
    cv_shop4: { name: "上海街", u: -133, v: -71 },
    cv_koko: { name: "登打士街", u: 84, v: -67 },
    cv_yuki: { name: "通菜街", u: 114, v: 47 },
    cv_sanye: { name: "豉油街", u: 100, v: 79 },
    cv_lun: { name: "上海街", u: -150, v: 25 },
    cv_eddie: { name: "砵蘭街", u: -74, v: -21 },
    cv_lixda: { name: "上海街", u: -134, v: -8 },
    cv_oneman: { name: "上海街", u: -146, v: -50 },
    cv_coach: { name: "登打士街", u: 36, v: -67 },
    cv_master: { name: "上海街", u: -133, v: -143 },
    cv_wongpo: { name: "西洋菜南街", u: 45, v: 131 },
    cv_ng: { name: "登打士街", u: -42, v: -67 },
    cv_shan: { name: "砵蘭街", u: -74, v: -57 },
    cv_fai: { name: "上海街", u: -134, v: -50 },
    cv_pregnant: { name: "上海街", u: -134, v: -29 },
    cv_oldman: { name: "西洋菜南街", u: 56, v: 137 },
    cv_daughter: { name: "上海街", u: -147, v: -14 },
    cv_hon_mum: { name: "上海街", u: -150, v: 91 },
    cv_hon: { name: "上海街", u: -133, v: -104 },
    cv_choi: { name: "彌敦道", u: -19, v: -193 },
    cv_choi_mum: { name: "砵蘭街", u: -73, v: -138 },
    cv_fong: { name: "登打士街", u: 21, v: -67 },
    cv_lostfound: { name: "豉油街", u: 148, v: 79 },
    cv_chanbak: { name: "南邊橫街", u: -114, v: -159 },
    cv_grandson: { name: "上海街", u: -133, v: -83 },
    cv_ng_miss: { name: "砵蘭街", u: -74, v: -90 },
    cv_che: { name: "南邊橫街", u: -150, v: -159 },
    cv_chowbak: { name: "砵蘭街", u: -73, v: -129 },
    cv_jai: { name: "砵蘭街", u: -90, v: -129 },
    cv_cafe_wing: { name: "砵蘭街", u: -74, v: -45 },
    cv_yuen: { name: "豉油街", u: 73, v: 79 },
    cv_yuen_ming: { name: "通菜街", u: 114, v: -10 },
    cv_monk: { name: "上海街", u: -133, v: -134 },
    cv_kid: { name: "南邊橫街", u: -30, v: -159 },
    cv_football: { name: "登打士街", u: 153, v: -57 },
    cv_basket: { name: "上海街", u: -136, v: 79 },
    cv_hawker: { name: "南邊橫街", u: -30, v: -149 },
    cv_lam_mrs: { name: "南邊橫街", u: 27, v: -146 },
    cv_lam_kid: { name: "西邊橫街", u: -47, v: 12 },
    cv_wah: { name: "南邊橫街", u: -21, v: -162 },
    cv_tim: { name: "通菜街", u: 114, v: 11 },
    cv_desk_cop: { name: "西洋菜南街", u: 56, v: 2 },
    cv_pupil: { name: "上海街", u: -147, v: -110 },
    cv_worker: { name: "西洋菜南街", u: 58, v: -19 },
    cv_long: { name: "登打士街", u: 105, v: -67 },
    cv_youth: { name: "上海街", u: -147, v: -128 },
    cv_newsstand: { name: "上海街", u: -147, v: 82 },
    cv_mtr: { name: "登打士街", u: 75, v: -67 },
    cv_ball: { name: "上海街", u: -136, v: 112 },
    cv_collector: { name: "南邊橫街", u: -105, v: -159 },
    // ---- 市民任務第二批（questsCivilMore.ts；同樣喺行人路線上面揀）----
    cv_lam_mr: { name: "彌敦道（南）", u: 3.2, v: -192 },
    cv_wanny: { name: "砵蘭街（南）", u: -72, v: -124 },
    cv_director: { name: "上海街（北）保良局", u: -152.1, v: 109 },
    cv_kit: { name: "上海街（北）公園", u: -152.5, v: 145 },
    cv_wong_mrs: { name: "彌敦道（南）巴士站", u: -23.2, v: -200 },
    cv_maria: { name: "彌敦道（南）巴士站", u: -23.2, v: -196 },
    cv_yin: { name: "登打士街", u: 28, v: -66.6 },
    cv_shing: { name: "砵蘭街（北）", u: -76, v: 106 },
    cv_fan: { name: "彌敦道", u: -0.4, v: 54 },
    cv_game: { name: "彌敦道寫字樓大堂", u: 0, v: 2 },
    cv_cyber: { name: "彌敦道寫字樓大堂", u: 0, v: 6 },
    cv_girl: { name: "豉油街", u: 68, v: 78.9 },
    cv_fatb: { name: "通菜街", u: 113.9, v: 68 },
    cv_hong: { name: "砵蘭街", u: -73, v: -38 },
    cv_pill1: { name: "上海街", u: -148.2, v: -55 },
    cv_pill2: { name: "上海街（南）", u: -132.4, v: -89 },
    cv_pill3: { name: "砵蘭街（南）", u: -72.6, v: -84 },
    cv_pill4: { name: "西洋菜南街", u: 58.5, v: -2 },
    cv_pill5: { name: "登打士街（東）", u: 112, v: -55.9 },
    cv_pill6: { name: "上海街", u: -133.5, v: 9 },
    cv_ty_boss: { name: "上海街", u: -132.9, v: -23 },
    cv_mystery: { name: "上海街地盤", u: -151, v: 33 },
    cv_owner: { name: "通菜街（北）", u: 115.9, v: 108 },
    cv_blue: { name: "彌敦道（南）", u: 2.6, v: -102 },
    cv_clerk: { name: "登打士街（東）", u: 144, v: -56.5 },
    cv_cid: { name: "警署對出（南）", u: -0.3, v: 130 },
    cv_yip: { name: "上海街（北）", u: -136.4, v: 151 },
    cv_yip_mrs: { name: "南邊橫街", u: -46, v: -161.4 },
    cv_tommy: { name: "南邊橫街遊戲公司", u: 22, v: -146.5 },
    cv_artshop: { name: "西洋菜南街美術店", u: 57.9, v: 50 },
    cv_boy: { name: "砵蘭街", u: -74.3, v: 50 },
    cv_boy_mum: { name: "砵蘭街（北）", u: -75.9, v: 94 },
    cv_aero: { name: "南邊橫街遊戲公司", u: 14, v: -146.6 },
    cv_slim: { name: "登打士街", u: 92, v: -67 },
    cv_wongyi: { name: "登打士街（西）", u: -46, v: -57.8 },
    cv_yl_boss: { name: "上海街（南）", u: -147.9, v: -77 },
    cv_chingyi: { name: "彌敦道（南）", u: 2.4, v: -126 },
    cv_jp: { name: "彌敦道酒店門口", u: -23.2, v: -180 },
    cv_tallduk: { name: "上海街尾", u: -149.8, v: -141 },
    cv_tsui: { name: "登打士街", u: 80, v: -57.5 },
    cv_tsuibak: { name: "豉油街戲院後面", u: 80, v: 79 },
    cv_beggar: { name: "上海街（北）公園門口", u: -152.4, v: 133 },
    cv_dog: { name: "上海街（北）公園外面", u: -152.2, v: 125 },
    cv_cleaner: { name: "上海街垃圾站", u: -150, v: 77 },
    // ---- 警察任務 12、13 ----
    pol_officer: { name: "通菜街（北）分區警署", u: 115.9, v: 120 },
    pol_watch: { name: "豉油街（東）", u: 130, v: 80 },
    pol_fuk: { name: "上海街（南）", u: -131.6, v: -149 },
};

/** 任務 NPC（全部一直企喺度；撳佢：有任務就接，冇就講 idle） */
export interface QuestNpcDef {
    key: string;
    name: string;        // 可以有 {代號}
    spot: string;        // QUEST_SPOTS
    idle?: string[];     // 冇嘢做嗰陣講嘅說話（原裝「其他」）
}

/** 一句對白：[講嘢嘅人, 內容]；人 = NPC key / "玩家" / "" 旁白 / 其他字（直接顯示，可以有 {代號}） */
export type QuestLine = [string, string];

export interface QuestFoe {
    name: string;
    /** 固定等級（冇就跟玩家等級 + plus） */
    level?: number;
    /** 玩家等級加幾多（可以係負數；最低 Lv1） */
    plus?: number;
    count?: number;
}

export type QuestStep =
    | {
        do: "talk"; npc: string; lines: QuestLine[]; hint?: string; // npc 可以係 "$from"（搵你傳話嗰個）／"$to"（要傳俾邊個）
        /** 要帶齊呢啲物品／錢先講到；講完嗰陣交出（keep = 淨係俾佢睇，唔使交） */
        need?: [string, number][];
        money?: number;
        keep?: boolean;
        /** 未帶齊就撳佢，佢會講（原裝「未完成」對白） */
        missing?: string;
    }
    | { do: "say"; lines: QuestLine[] }
    | { do: "choose"; speaker?: string; options: { text: string; lines?: QuestLine[]; goto?: string }[] }
    | { do: "fight"; at: string; foes: QuestFoe[]; hint: string; before?: QuestLine[]; after?: QuestLine[]; asNpc?: string }
    | { do: "goto"; at: string; hint: string; lines?: QuestLine[] }
    | { do: "wait"; minutes: number; hint: string }
    | { do: "give"; item: string; n?: number; text?: string }
    | { do: "take"; item: string; n?: number; text?: string }
    | { do: "pay"; money: number; failLines?: QuestLine[]; failGoto?: string }
    | { do: "reward"; money?: number; exp?: number; moral?: number; items?: [string, number][] }
    | { do: "join"; society: string }      // 社團代號（soc_hn…）→ 轉職古惑仔入呢個預設社團，由會員做起
    | { do: "promote"; rank: number }      // 古惑仔職銜（0 會員 1 合子 2 三索 3 草頭…）；只會升唔會跌
    | { do: "random"; to: string[] }
    | { do: "hurt"; hp: number; failGoto: string }
    | { do: "mark"; id: string }
    | { do: "label"; name: string }
    | { do: "jump"; to: string }
    | { do: "end"; fail?: boolean; text?: string };

export interface QuestReq {
    role?: "citizen" | "triad" | "police";
    notRole?: "citizen" | "triad" | "police";
    society?: string;      // 社團代號（soc_hn…）
    rank?: number;         // 而家職銜要啱啱係呢級
    minLevel?: number;
    minMoney?: number;     // 身上要有幾多錢先接得
    done?: string[];       // 要做完咗嘅任務（或者 mark 記號）
    notDone?: string[];    // 做完咗呢啲就接唔到（例如二揀一嘅任務）
    item?: string;         // 身上要有呢件嘢
}

export interface OriginalQuestDef {
    id: string;
    name: string;
    giver: string;          // 撳邊個 NPC 接
    req: QuestReq;
    /** 原裝任務編號（QEX_02HH…）同原裝地點，淨係俾人睇 */
    source?: string;
    /** 做完可以再接（例如巡更） */
    repeatable?: boolean;
    steps: QuestStep[];
}

export const QUEST_RULES = {
    TALK_RANGE: 6,          // 喺 NPC 幾近先講到嘢（撳 NPC 本身要 15m 內）
    ARRIVE_RANGE: 6,        // goto／fight 到咗
    FOE_SPAWN_RANGE: 25,    // 行到幾近先出敵人
    FOE_LEASH: 45,          // 行開咁遠敵人就收返（要再嚟過）
    FOES_AT_ONCE: 3,        // 一次最多出幾多個（多過嘅打低一個補一個）
    GAME_DAY_MINUTES: 60,   // 「遊戲時間一日」= 幾多分鐘真實時間（暫定，原裝冇寫）
} as const;

/** 社團代號 → 預設社團 id（professions.ts DEFAULT_SOCIETIES） */
export const SOCIETY_KEY_TO_ID: Record<string, string> = {
    soc_hn: "yiwo", soc_ty: "donglyun", soc_ht: "hungsing", soc_lf: "fukyi", soc_ts: "seihoi",
};
