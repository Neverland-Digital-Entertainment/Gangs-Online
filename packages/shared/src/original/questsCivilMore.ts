/**
 * 原裝市民賺錢任務第二批（Old_GDD/MoneyMission.htm 第一批未做嗰啲）
 *
 * 15 求婚、17–18 未婚媽媽／傑仔失蹤、20 虐待外傭、23 再度會面、24 索取簽名、30 包紥、31 買嘢食、35 賣丸、36＋46 暗殺、
 * 40＋41 買樓搵工、42／43 通緝犯、47–49 畫具、51 卧底資料、52 收藏家的遺願、通風報訊。
 *
 * - 對白、錢、經驗、善惡值、物品照原裝；地點全部搬去旺角。真實機構、公司、名人名改做通稱。
 * - 俾咗錢落你袋先做嘢嘅任務（15、17）會用 mark 記低，放棄咗唔可以再接，費事重複攞錢。
 * - 51 卧底資料、警察任務 12／13 要同其他玩家交易先儲得齊（原裝玩法）。
 */
import { QUEST_RULES } from "./quests.js";
import type { OriginalQuestDef, QuestNpcDef, QuestLine, QuestStep } from "./quests.js";
import { EDO_RELICS } from "./extraItems.js";

const P = (t: string): QuestLine => ["玩家", t];
const by = (who: string) => (t: string): QuestLine => [who, t];
/** 唔做：跳去 "no" 嗰段 */
const no = (text: string): QuestStep[] => [{ do: "label", name: "no" }, { do: "end", fail: true, text }];
/** 遊戲時間一日 */
const nextDay = (hint: string): QuestStep => ({ do: "wait", minutes: QUEST_RULES.GAME_DAY_MINUTES, hint });

/** 「通風報訊」：搵你傳話嘅係街上行嚟行去嘅人（id 以呢個開頭，見 OriginalAmbient） */
export const MESSENGER_ID_PREFIX = "npc_citizen_amb_msg_";
export const MESSENGER_QUEST_ID = "orig_mm_msg";
/** 口信內容（原裝冇寫，暫定） */
export const MESSENGER_TEXTS = [
    "今晚七點老地方見，唔好遲到。", "啲貨聽日先到，叫佢等多日。", "阿媽叫佢返屋企飲湯。", "佢爭我嗰筆錢，唔使咁急還住。",
    "琴晚嗰件事已經搞掂咗，叫佢放心。", "聽日唔使開工，叫佢瞓晏啲。", "近排好多差人巡邏，叫佢小心啲。", "我搵到佢唔見咗嗰條鎖匙喇。",
];

export const CIVIL_MORE_NPCS: QuestNpcDef[] = [
    // 15 求婚
    { key: "cv_lam_mr", name: "林先生", spot: "cv_lam_mr", idle: ["今晚一定要成功…"] },
    // 17 未婚媽媽、18 傑仔失蹤
    { key: "cv_wanny", name: "雲妮", spot: "cv_wanny", idle: ["我好掛住傑仔…"] },
    { key: "cv_director", name: "兒童院院長", spot: "cv_director", idle: ["傑仔好聰明，亦都好開朗，又好肯幫人。"] },
    { key: "cv_kit", name: "傑仔", spot: "cv_kit", idle: ["媽媽…妳喺邊呀…"] },
    // 20 虐待外傭
    { key: "cv_wong_mrs", name: "王太", spot: "cv_wong_mrs", idle: ["隔離屋姓謝嗰家人痴線㗎。"] },
    { key: "cv_maria", name: "Maria", spot: "cv_maria", idle: ["Wu...wu...help..."] },
    // 23 再度會面
    { key: "cv_yin", name: "小賢", spot: "cv_yin", idle: ["有緣一早就見到啦…"] },
    { key: "cv_shing", name: "盛小姐", spot: "cv_shing", idle: ["等我返屋企好好打扮一下先。"] },
    // 24 索取簽名
    { key: "cv_fan", name: "歌迷乙", spot: "cv_fan", idle: ["雙生女孩呀！我好鍾意佢哋！"] },
    { key: "cv_game", name: "雙生女孩Ｇａｍｅ", spot: "cv_game", idle: ["多謝支持！"] },
    { key: "cv_cyber", name: "雙生女孩Ｃｙｂｅｒ", spot: "cv_cyber", idle: ["記得買我哋隻新碟呀！"] },
    // 30 幫女孩包紥、31 買嘢食
    { key: "cv_girl", name: "小女孩", spot: "cv_girl", idle: ["嗚嗚......"] },
    { key: "cv_fatb", name: "肥仔Ｂ", spot: "cv_fatb", idle: ["好肚餓呀....但係我想快啲返屋企打機。"] },
    // 35 賣丸
    { key: "cv_hong", name: "阿康", spot: "cv_hong", idle: ["想再賺錢就再嚟過啦。"] },
    { key: "cv_pill1", name: "派對女子", spot: "cv_pill1", idle: ["今晚去邊度玩好呢？"] },
    { key: "cv_pill2", name: "古惑女", spot: "cv_pill2", idle: ["望咩呀你？"] },
    { key: "cv_pill3", name: "古惑女阿敏", spot: "cv_pill3", idle: ["咪阻住我等人。"] },
    { key: "cv_pill4", name: "夜歸女子", spot: "cv_pill4", idle: ["仲未夠夜呀。"] },
    { key: "cv_pill5", name: "古惑女阿玲", spot: "cv_pill5", idle: ["冇嘢益我就走啦。"] },
    { key: "cv_pill6", name: "{soc_ty@short}古惑仔", spot: "cv_pill6", idle: ["冇你嘅事喇，走啦！"] },
    // 36＋46 暗殺任務
    { key: "cv_ty_boss", name: "{soc_ty@short}草頭", spot: "cv_ty_boss", idle: ["唔該行開，咪阻住我諗嘢。"] },
    { key: "cv_mystery", name: "神秘女子", spot: "cv_mystery", idle: ["……"] },
    // 40＋41 買樓、搵工
    { key: "cv_owner", name: "平民", spot: "cv_owner", idle: ["而家間屋唔放都唔得…."] },
    { key: "cv_blue", name: "藍領人士", spot: "cv_blue", idle: ["公司賺大錢，又升我職加我薪，睇嚟都係時間搬間大屋住下喇。"] },
    { key: "cv_clerk", name: "寫字樓文員", spot: "cv_clerk", idle: ["公司搬咗喺屋企附近，返工真係方便好多。"] },
    // 42／43 通緝犯
    { key: "cv_cid", name: "ＣＩＤ", spot: "cv_cid", idle: ["再搵唔到{real_yip}上頭實詐形喇。"] },
    { key: "cv_yip", name: "{real_yip}", spot: "cv_yip", idle: ["快啲離開呢度。"] },
    { key: "cv_yip_mrs", name: "葉太", spot: "cv_yip_mrs", idle: ["一家人開開心心咪得囉。"] },
    // 47–49 畫具
    { key: "cv_tommy", name: "Tommy", spot: "cv_tommy", idle: ["呢排勁多idea，但係公司鬼咁多嘢做。"] },
    { key: "cv_artshop", name: "美術店老闆", spot: "cv_artshop", idle: ["想要啲乜？隨便揀下啦。"] },
    { key: "cv_boy", name: "男孩", spot: "cv_boy", idle: ["好想學畫畫呀...."] },
    { key: "cv_boy_mum", name: "男孩母親", spot: "cv_boy_mum", idle: ["做乜仔仔咁夜都未返㗎...."] },
    { key: "cv_aero", name: "AERO", spot: "cv_aero", idle: ["超多嘢做，做完beta又到正式版，正式版出咗又有資料片，就嚟忙到返唔到教會喇。"] },
    { key: "cv_slim", name: "瘦良", spot: "cv_slim", idle: ["喂，我趕緊我本書呀，遲下俾你睇下。", "冇工具我都畫到。"] },
    // 51 卧底資料
    { key: "cv_wongyi", name: "王頤", spot: "cv_wongyi", idle: ["就當冇發生過啦。"] },
    { key: "cv_yl_boss", name: "{gc_s10_1}草頭", spot: "cv_yl_boss", idle: ["唔識你，行開。"] },
    // 52 收藏家的遺願
    { key: "cv_chingyi", name: "靜儀", spot: "cv_chingyi", idle: ["爸爸…"] },
    { key: "cv_jp", name: "日本收藏家", spot: "cv_jp", idle: ["唔賣唔賣！"] },
    { key: "cv_tallduk", name: "高佬德", spot: "cv_tallduk", idle: ["你係邊個？"] },
    { key: "cv_tsui", name: "徐仔", spot: "cv_tsui", idle: ["搵我有事？"] },
    { key: "cv_tsuibak", name: "徐伯", spot: "cv_tsuibak", idle: ["我個仔好孝順㗎。"] },
    { key: "cv_beggar", name: "偷文物乞衣", spot: "cv_beggar", idle: ["唓！啲咁嘅爛鬼嘢都唔值錢嘅！"] },
    { key: "cv_cleaner", name: "清潔工人", spot: "cv_cleaner", idle: ["呢度係垃圾堆喎，你行開啦。"] },
    { key: "cv_dog", name: "狗", spot: "cv_dog", idle: ["汪！"] },
];

const LAM = by("cv_lam_mr"), WANNY = by("cv_wanny"), DIR = by("cv_director"), KIT = by("cv_kit");
const WONG = by("cv_wong_mrs"), YIN = by("cv_yin"), SHING = by("cv_shing"), FAN = by("cv_fan");
const GIRL = by("cv_girl"), FATB = by("cv_fatb"), HONG = by("cv_hong"), BOSS = by("cv_ty_boss"), MYS = by("cv_mystery");
const OWNER = by("cv_owner"), BLUE = by("cv_blue"), CLERK = by("cv_clerk");
const CID = by("cv_cid"), YIP = by("cv_yip"), YIPM = by("cv_yip_mrs");
const TOMMY = by("cv_tommy"), ART = by("cv_artshop"), BOY = by("cv_boy"), MUM = by("cv_boy_mum"), AERO = by("cv_aero"), SLIM = by("cv_slim");
const WY = by("cv_wongyi"), YL = by("cv_yl_boss"), OFF = by("pol_officer");
const CHING = by("cv_chingyi"), JP = by("cv_jp"), DUK = by("cv_tallduk"), TSUI = by("cv_tsui"), BAK = by("cv_tsuibak"), BEG = by("cv_beggar"), CLEAN = by("cv_cleaner");

// ==================== 35 賣丸：六個客 ====================

const PILL = "tb_30020";
const PILL_CLIENTS: { npc: string; where: string; lines: QuestLine[] }[] = [
    { npc: "cv_pill1", where: "上海街嘅客", lines: [["cv_pill1", "喂唔該喎，今晚Rave Party有嘢玩囉！"]] },
    { npc: "cv_pill2", where: "上海街南面嘅客", lines: [["cv_pill2", "丸呀..丸呀....我要呀！"], ["", "（古惑女搶走咗啲藥丸）"]] },
    { npc: "cv_pill3", where: "砵蘭街巴士站附近個客", lines: [["cv_pill3", "係喎....本來幫佢買咗啲丸....啱啦，而家啱用喇...."]] },
    { npc: "cv_pill4", where: "西洋菜南街個客", lines: [["cv_pill4", "真係唔該你，今晚可以開夜啲喇。"]] },
    { npc: "cv_pill5", where: "登打士街嘅客", lines: [["cv_pill5", "又有丸到！真係好，賣埋俾啲friend賺番少少先。"]] },
    { npc: "cv_pill6", where: "『{soc_ty@short}』個客", lines: [
        ["cv_pill6", "咁遲㗎，話晒我哋『{soc_ty@short}』都係大客吖，下次再遲唔幫你哋買吖嗱？"], ["cv_pill6", "冇你嘅事喇，走啦！"],
    ] },
];

// ==================== 42／43 通緝犯（兩個入口，揀一條路，另一條就冇得做） ====================

const YIP_DONE: QuestStep[] = [{ do: "mark", id: "orig_mm_42" }, { do: "mark", id: "orig_mm_43" }, { do: "end" }];
const YIP_STEPS: QuestStep[] = [
    { do: "choose", speaker: "cv_yip", options: [{ text: "捉你！" }, { text: "冇事", goto: "help" }] },
    { do: "say", lines: [YIP("哈！連警察都捉我唔到，就憑你？")] },
    { do: "fight", at: "cv_yip", asNpc: "cv_yip", hint: "制服{real_yip}", foes: [{ name: "{real_yip}", plus: 5 }], after: [P("（打咗咁耐都只係跌低....痴線....）")] },
    { do: "give", item: "tb_30126" },
    { do: "talk", npc: "cv_cid", hint: "將{real_yip}嘅鎗拎去警署交俾ＣＩＤ", need: [["tb_30126", 1]], missing: "你有{real_yip}嘅消息？", lines: [
        CID("咦！？呢把係...."), P("{real_yip}嘅鎗，上面有佢指模。"), CID("你知佢喺邊？"), P("我見到佢搭船走咗，碼頭有個袋漏低咗喺度，入面有呢支鎗。"),
        CID("真係？"), P("唔信你拎去鑑証科驗下囉。"), CID("好...."),
    ] },
    nextDay("等鑑証科驗鎗（遊戲時間一日）"),
    { do: "talk", npc: "cv_cid", hint: "返去搵ＣＩＤ", lines: [CID("你上次拎嚟嘅鎗証實咗係{real_yip}嘅，上頭為咗獎勵你提供資料，就俾咗呢啲錢要我哋交俾你。")] },
    { do: "reward", money: 500, exp: 50 },
    ...YIP_DONE,
    { do: "label", name: "help" },
    { do: "say", lines: [YIP("我想你幫我做一樣嘢，我俾番報酬你。"), YIP("將呢包嘢拎去南邊橫街俾我老婆，唔好理入面係乜，只要你照做就會得到應有嘅報酬。")] },
    { do: "choose", speaker: "cv_yip", options: [{ text: "好" }, { text: "唔做", lines: [YIP("算，快啲離開呢度。唔好同人講見過我，如果唔係對你唔客氣。")], goto: "no" }] },
    { do: "give", item: "tb_30037", text: "得到不知名嘅包裹" },
    { do: "talk", npc: "cv_yip_mrs", hint: "將包裹交俾葉太", need: [["tb_30037", 1]], lines: [
        YIPM("哦？老公又搵人拎錢返嚟呀？一早就叫佢唔好咁辛苦㗎啦，我又唔係要大富大貴，一家人開開心心咪得囉，成日都去大陸做嘢唔見人，擔心㗎嘛...."),
        YIPM("真係辛苦你喇，拎罐汽水去飲啦。"),
    ] },
    { do: "give", item: "tb_5" },
    { do: "talk", npc: "cv_yip", hint: "返去搵{real_yip}", lines: [YIP("都算你守信用，呢度係你嘅錢。而家你同我同流合污，如果你報警大家都冇好處，你記住先好。")] },
    { do: "reward", money: 500, exp: 100 },
    ...YIP_DONE,
    ...no("冇理{real_yip}"),
];

// ==================== 51 卧底資料：三個身份各有一份，要同其他玩家換 ====================

const DOSSIER = { lau: "tb_30219", kwan: "tb_30220", cheung: "tb_30221" };
const ALL_DOSSIERS: [string, number][] = [[DOSSIER.lau, 1], [DOSSIER.cheung, 1], [DOSSIER.kwan, 1]];
const dossierQuest = (role: "citizen" | "police" | "triad", mine: string, others: string, finish: QuestStep[]): OriginalQuestDef => ({
    id: `orig_mm_51_${role}`, name: "卧底資料", giver: "cv_wongyi", source: "MoneyMission 51（筲箕灣、杏花村、炮台山）",
    req: { role, notDone: ["citizen", "police", "triad"].filter((r) => r !== role).map((r) => `orig_mm_51_${r}`) },
    steps: [
        { do: "talk", npc: "cv_wongyi", lines: [
            WY("你嚟得啱喇，我有啲緊要嘢俾你。"),
            WY("我呢度有份{gc_s10_1}搵人入警隊做卧底名單嘅一部份。"),
            WY("名單中總共有三個人，劉羽、張備、關飛，呢度只有其中一個人嘅身份資料嘅影印本三份。"),
            WY(others),
        ] },
        { do: "give", item: mine, n: 3 },
        ...finish,
        { do: "end" },
    ],
});
const dossierHint = "搵齊三份唔同嘅卧底資料（同另外兩種身份嘅玩家交易）";

// ==================== 52 收藏家的遺願 ====================

const relic = (i: number): QuestStep => ({ do: "give", item: EDO_RELICS[i].id });
/** 攞到嘅次序（刀、鎧、護足撈亂） */
const R = [0, 13, 1, 10, 2, 14, 3, 11, 4, 15, 5, 12, 6, 7, 8, 9].map(relic);

export const CIVIL_MORE_QUESTS: OriginalQuestDef[] = [
    {
        id: "orig_mm_15", name: "求婚", giver: "cv_lam_mr", source: "MoneyMission 15（西貢）", req: { notDone: ["orig_mm_15_paid"] },
        steps: [
            { do: "talk", npc: "cv_lam_mr", lines: [LAM("我想今晚向女友求婚，但係公司突然有嘢要我做，搞到我冇時間買鑽石介指同花，你可唔可以幫我？")] },
            { do: "choose", options: [{ text: "好，我幫你買" }, { text: "唔得閒", goto: "no" }] },
            { do: "say", lines: [LAM("唔該！呢度有$5,000，麻煩晒你。")] },
            { do: "mark", id: "orig_mm_15_paid" },
            { do: "reward", money: 5000, moral: -5 },
            { do: "talk", npc: "cv_lam_mr", hint: "去金舖買鑽石介指、去雜貨店買花，帶返俾林先生", need: [["tb_30065", 1], ["tb_30066", 1]], missing: "仲未買到呀？咁今晚點算呀…",
                lines: [LAM("麻煩你！啲錢唔駛找喇，當係你嘅報酬啦。")] },
            { do: "reward", exp: 5, moral: 10 },
            { do: "end" },
            ...no("冇幫林先生"),
        ],
    },
    {
        id: "orig_mm_17", name: "未婚媽媽", giver: "cv_wanny", source: "MoneyMission 17（青衣）", req: { notDone: ["orig_mm_17_paid"] },
        steps: [
            { do: "talk", npc: "cv_wanny", lines: [
                WANNY("我真係好後悔…將同男朋友生嘅ＢＢ送咗去兒童院。但係我冇辦法唔咁做，我唔可以俾屋企知，我男朋友又唔肯養…"),
                WANNY("我好掛住傑仔，可唔可以麻煩你幫我去兒童院同佢影張相俾我？只係一張相都得喇…"),
            ] },
            { do: "choose", options: [{ text: "好" }, { text: "唔得閒", goto: "no" }] },
            { do: "say", lines: [WANNY("唔該你…")] },
            { do: "talk", npc: "cv_director", hint: "去兒童院搵院長，幫傑仔影相", lines: [
                DIR("其實傑仔媽媽都好關心傑仔，成日都搵人送錢過嚟，只係唔明點解佢係都唔肯接番傑仔返去。"),
                DIR("傑仔好聰明，亦都好開朗，又好肯幫人，係一個好乖嘅細路仔。呢度係佢張相，你拎去俾佢媽媽啦。"),
            ] },
            { do: "give", item: "tb_30070" },
            { do: "talk", npc: "cv_wanny", hint: "將傑仔嘅近照拎返俾雲妮", need: [["tb_30070", 1]], missing: "影到相未呀？", lines: [
                WANNY("唔該…見到傑仔咁健康我已經好滿足喇。"),
                WANNY("係喇，呢度有啲玩具同生活費，麻煩你幫我拎去俾傑仔吖。"),
            ] },
            { do: "mark", id: "orig_mm_17_paid" },
            { do: "give", item: "tb_30071" },
            { do: "reward", money: 1000, moral: -20 },
            { do: "talk", npc: "cv_director", hint: "將玩具同 $1,000 生活費交俾兒童院院長", need: [["tb_30071", 1]], money: 1000, missing: "傑仔等緊佢媽媽送嘢嚟呀。",
                lines: [DIR("幫我多謝傑仔媽媽吖。呢度有杯西瓜汁係傑仔自己切西瓜整㗎，你收咗佢吖。")] },
            { do: "reward", exp: 10, moral: 25, items: [["tb_15", 1]] },
            { do: "end" },
            ...no("冇幫雲妮"),
        ],
    },
    {
        id: "orig_mm_18", name: "傑仔失蹤", giver: "cv_director", source: "MoneyMission 18（青衣、維園）", req: { done: ["orig_mm_17"] },
        steps: [
            { do: "talk", npc: "cv_director", lines: [DIR("今次麻煩喇，傑仔今朝問我點解出面嘅人有媽媽而佢冇，我答咗佢之後佢好似好唔開心，跟住自己衝咗出去話搵媽媽，到而家都未返，我好擔心佢有事呀，可唔可以麻煩你幫幫忙搵佢返嚟？")] },
            { do: "choose", options: [{ text: "好，我去搵佢" }, { text: "唔得閒", goto: "no" }] },
            { do: "say", lines: [DIR("真係唔該晒你！")] },
            { do: "talk", npc: "cv_wanny", hint: "去問雲妮有冇見過傑仔", lines: [
                WANNY("吓！？傑仔唔見咗？佢冇嚟過呀…點算好…點算好呀…佢會唔會去咗公園呢？佢細個我成日喺兒童院帶佢去玩㗎。"),
                WANNY("傑仔你唔好有事呀…搵到記住話俾我知呀…"),
            ] },
            { do: "talk", npc: "cv_kit", hint: "去公園搵傑仔", lines: [
                P("傑仔。"), KIT("………"), P("傑仔，做乜唔返兒童院呀？"), KIT("我要搵媽媽…"), P("咁你知唔知你媽媽係邊吖？"), KIT("唔知…"),
                P("其實你媽媽去咗外國，好努力咁賺錢去養你，所以將你放低俾院長，等院長照顧你，等你大個仔出嚟做嘢賺到錢就會返嚟㗎喇。"),
                KIT("我唔要錢，我剩係要媽媽…"),
                P("嗱，你想要媽媽好易嘅啫，只要你俾心機讀好啲書，賺多啲錢，咁你媽媽就可以快啲返嚟喇，明未？"),
                KIT("嗯…"), P("咁你知唔知而家要做咩呀？"), KIT("返院長度…"), P("啱喇，咁你記住返去同院長道歉囉喎。"), KIT("哦。"),
            ] },
            { do: "talk", npc: "cv_wanny", hint: "話俾雲妮知傑仔冇事", lines: [WANNY("好彩傑仔冇事，真係多謝你喇。")] },
            { do: "reward", exp: 20, moral: 20 },
            { do: "end" },
            ...no("冇幫院長搵傑仔"),
        ],
    },
    {
        id: "orig_mm_20", name: "虐待外傭", giver: "cv_wong_mrs", source: "MoneyMission 20（元朗巴士站）", req: {},
        steps: [
            { do: "talk", npc: "cv_wong_mrs", lines: [
                WONG("隔離屋姓謝嗰家人痴線㗎，成日打個工人姐姐，頭先仲搵飯搵湯潑佢，冇人性㗎！"), ["cv_maria", "Wu...wu...help..."],
            ] },
            { do: "choose", options: [
                { text: "等我幫你搵警察嚟吖", lines: [WONG("唔該你呀！咁我就喺度照顧住Maria先啦。")] },
                { text: "多一事不如少一事…", lines: [WONG("Maria，我同你去報警，你唔駛驚㗎。")], goto: "no" },
            ] },
            { do: "talk", npc: "cv_desk_cop", hint: "去警署報案", lines: [["cv_desk_cop", "你叫傷者去醫院驗傷先，轉頭我搵埋啲伙計一齊去睇。"]] },
            { do: "talk", npc: "cv_wong_mrs", hint: "返去話俾王太知", lines: [P("警察好快嚟㗎喇，我同你哋去醫院先啦。"), WONG("真係唔該晒你。")] },
            { do: "reward", exp: 5, moral: 3 },
            { do: "end" },
            ...no("冇理呢件事"),
        ],
    },
    {
        id: "orig_mm_23", name: "再度會面", giver: "cv_yin", source: "MoneyMission 23（荃灣、元朗）", req: {},
        steps: [
            { do: "talk", npc: "cv_yin", lines: [
                YIN("當年做銷售員時認識咗盛小姐，後來反而因為自卑所以拒絕咗佢…而家諗番起都好後悔…如果可以再見番佢就好囉…"),
                YIN("可惜我哋冇緣吖，有緣一早就見到啦…"),
            ] },
            { do: "choose", options: [{ text: "不如我幫你去搵吖", lines: [YIN("吓？咁…都好嘅，如果搵唔到都係天意嚟啫。")] }, { text: "（行開）", goto: "no" }] },
            { do: "talk", npc: "cv_shing", hint: "去砵蘭街搵盛小姐", lines: [
                SHING("小賢？估唔到咁多年佢仍然…係喇，不如你幫我約佢今晚出嚟食飯吖？"), SHING("唔該你呀，等我返屋企好好打扮一下先。"),
            ] },
            { do: "talk", npc: "cv_yin", hint: "返去話俾小賢知", lines: [YIN("竟然仲有機會見到佢，真係太好喇！今次真係麻煩晒你，呢度有個護腕係我新買㗎，如果唔介意嘅希望你收咗佢吖。")] },
            { do: "reward", exp: 3, moral: 1, items: [["tb_10002", 1]] },
            { do: "end" },
            ...no("冇幫小賢"),
        ],
    },
    {
        id: "orig_mm_24", name: "索取簽名", giver: "cv_fan", source: "MoneyMission 24（灣仔）", req: {},
        steps: [
            { do: "talk", npc: "cv_fan", lines: [FAN("頭先太多人，搞到我攞唔到雙生女孩嘅簽名，你係咪娛樂公司嘅人呀？係就幫我攞佢哋簽名吖。")] },
            { do: "choose", options: [{ text: "好", lines: [FAN("唔該晒你呀！")] }, { text: "唔得閒", goto: "no" }] },
            { do: "talk", npc: "cv_game", hint: "去寫字樓大堂搵雙生女孩Ｇａｍｅ攞簽名", lines: [["cv_game", "你想要簽名呀？好呀"]] },
            { do: "talk", npc: "cv_cyber", hint: "再搵雙生女孩Ｃｙｂｅｒ攞簽名", lines: [["cv_cyber", "簽名？梗係冇問題啦。"]] },
            { do: "talk", npc: "cv_fan", hint: "將簽名交俾歌迷乙", lines: [FAN("真係得喎！唔該晒你呀！")] },
            { do: "reward", exp: 3 },
            { do: "end" },
            ...no("冇幫歌迷乙"),
        ],
    },
    {
        id: "orig_mm_30", name: "幫女孩包紥", giver: "cv_girl", source: "MoneyMission 30（美孚）", req: {},
        steps: [
            { do: "talk", npc: "cv_girl", lines: [GIRL("嗚嗚......")] },
            { do: "choose", options: [{ text: "小妹妹，咩事喺度喊呀？" }, { text: "（行開）", goto: "no" }] },
            { do: "say", lines: [GIRL("頭先個哥哥玩滑板撞到我呀....好痛呀....嗚嗚...."), P("嗱，你乖乖地留喺度，我去買紗布繃帶幫你包紥呀吓。")] },
            { do: "talk", npc: "cv_girl", hint: "去雜貨店買繃帶紗布，返嚟幫小女孩包紥", need: [["tb_114", 1]], missing: "好痛呀....嗚嗚....",
                lines: [P("嗱，忍一陣痛，好快得㗎喇。"), GIRL("你幫我包紥，我俾個蛋糕仔你吖！")] },
            { do: "reward", items: [["tb_92", 1]] },
            { do: "end" },
            ...no("冇理小女孩"),
        ],
    },
    {
        id: "orig_mm_31", name: "買嘢食", giver: "cv_fatb", source: "MoneyMission 31（長沙灣）", req: {},
        steps: [
            { do: "talk", npc: "cv_fatb", lines: [FATB("好肚餓呀....但係我想快啲返屋企打機，不如咁吖，你幫我去買吖？")] },
            { do: "choose", options: [
                { text: "好", lines: [FATB("嘻嘻，唔該晒。我要想要個中式大餐呀。")] },
                { text: "唔得閒", lines: [FATB("唓，我搵工人姐姐買。")], goto: "no" },
            ] },
            { do: "talk", npc: "cv_fatb", hint: "去茶餐廳買中式大餐（$250）俾肥仔Ｂ", need: [["tb_26", 1]], missing: "好肚餓呀....買到未呀？",
                lines: [FATB("唔該你喎，俾番錢你喇。呀，我唔飲湯喇，俾咗你啦。")] },
            { do: "reward", money: 250, items: [["tb_18", 1]] },
            { do: "end" },
            ...no("冇幫肥仔Ｂ"),
        ],
    },
    {
        id: "orig_mm_35", name: "賣丸", giver: "cv_hong", source: "MoneyMission 35（油麻地；可重複做）", req: {}, repeatable: true,
        steps: [
            { do: "talk", npc: "cv_hong", lines: [HONG("我想請個人幫我手送貨，你制唔制？")] },
            { do: "choose", options: [{ text: "制" }, { text: "唔制", lines: [HONG("咁到你想做嗰陣隨時搵我啦。")], goto: "no" }] },
            { do: "random", to: PILL_CLIENTS.map((c) => c.npc) },
            ...PILL_CLIENTS.flatMap((c): QuestStep[] => [
                { do: "label", name: c.npc },
                { do: "say", lines: [HONG(`好，咁你幫我送去${c.where}度啦。`)] },
                { do: "give", item: PILL },
                { do: "talk", npc: c.npc, hint: `將啲藥丸送去${c.where}度`, need: [[PILL, 1]], lines: c.lines },
                { do: "jump", to: "pay" },
            ]),
            { do: "label", name: "pay" },
            { do: "talk", npc: "cv_hong", hint: "返去搵阿康收錢", lines: [HONG("好，呢度你嘅人工。"), HONG("想再賺錢就再嚟過啦。")] },
            { do: "reward", money: 100 },
            { do: "end" },
            ...no("冇幫阿康"),
        ],
    },
    {
        id: "orig_mm_36", name: "暗殺任務", giver: "cv_ty_boss", source: "MoneyMission 36＋46（旺角、九龍公園附近地盤）", req: {},
        steps: [
            { do: "talk", npc: "cv_ty_boss", lines: [BOSS("唔....我想請你幫我做一件事，但係危險性好高，我希望你可以考慮清楚。")] },
            { do: "choose", options: [
                { text: "好，我做", lines: [BOSS("你肯做就得喇。")] },
                { text: "唔做", lines: [BOSS("好，既然你咁決絕，我都唔勉強你。")], goto: "no" },
            ] },
            { do: "say", lines: [
                BOSS("我想你幫我殺一個人，佢雖然俾我困住咗，但係佢仍然好強，希望你可以幫我解決佢。"),
                BOSS("佢而家喺上海街嘅地盤入面，但係普通人係冇辦法入去或者出嚟。"),
                P("咁點殺佢呀又...."), BOSS("我困得佢入去當然有辦法啦，方法就係...."), BOSS("........"), P("原來係咁，包喺我身上啦！"),
            ] },
            { do: "talk", npc: "cv_mystery", hint: "去上海街地盤搵目標", lines: [MYS("你係邊個？"), P("有人叫我嚟殺你。"), MYS("你....如果我俾著數你，你可唔可以唔殺我？")] },
            { do: "choose", speaker: "cv_mystery", options: [{ text: "冇得傾，死啦！" }, { text: "好，有咩著數？", goto: "deal" }] },
            { do: "fight", at: "cv_mystery", asNpc: "cv_mystery", hint: "解決神秘女子", foes: [{ name: "神秘女子", plus: 3 }] },
            { do: "give", item: "tb_30137" },
            { do: "talk", npc: "cv_ty_boss", hint: "將神秘女子嘅頸鍊交俾{soc_ty@short}草頭", need: [["tb_30137", 1]], missing: "殺咗佢未？",
                lines: [BOSS("做得好，呢度係你嘅報酬，收咗之後唔好再搵我。")] },
            { do: "reward", money: 2000 },
            { do: "end" },
            { do: "label", name: "deal" },
            { do: "say", lines: [MYS("你將呢包錢交俾叫你殺我嗰個人，襯佢唔為意嗰陣就打低佢，咁你就可以將呢包錢據為己有。")] },
            { do: "give", item: "tb_30138" },
            { do: "talk", npc: "cv_ty_boss", hint: "將嗰包錢交俾{soc_ty@short}草頭", need: [["tb_30138", 1]], missing: "殺咗佢未？",
                lines: [BOSS("殺咗佢未？"), P("嗯，呢包錢喺佢身邊搵到。"), BOSS("報紙？你耍我！？哼！")] },
            { do: "fight", at: "cv_ty_boss", asNpc: "cv_ty_boss", hint: "打低{soc_ty@short}草頭", foes: [{ name: "{soc_ty@short}草頭", plus: 3 }] },
            { do: "give", item: "tb_30139" },
            { do: "talk", npc: "cv_mystery", hint: "返去地盤搵神秘女子算帳", lines: [
                P("你竟然用報紙扮錢嚟呃我？"), MYS("哈哈，如果唔係咁樣嘅話你點會肯幫我？"), P("你...."),
                MYS("係咪好想打我？可惜你已經唔可以再入嚟，慢慢谷氣啦你！哈哈哈！"),
            ] },
            { do: "end" },
            ...no("冇接暗殺任務"),
        ],
    },
    {
        id: "orig_mm_40", name: "買樓、搵車", giver: "cv_owner", source: "MoneyMission 40＋41（九龍塘、尖東、九龍灣）", req: {},
        steps: [
            { do: "talk", npc: "cv_owner", lines: [
                OWNER("唉....本來諗住買多間屋收租賺下錢，咁啱竟然同老婆一齊失業，而家間屋唔放都唔得...."),
                OWNER("你可唔可以幫我搵人買左間屋呀？我間屋就喺通菜街呢度咋。"),
            ] },
            { do: "choose", options: [{ text: "好", lines: [OWNER("唔該你呀。")] }, { text: "唔得閒", goto: "no" }] },
            { do: "talk", npc: "cv_blue", hint: "搵個想買樓嘅人（彌敦道南有個藍領人士）", lines: [
                BLUE("唔知邊度會有又靚又大嘅屋呢？"), P("通菜街有人想賣屋。"),
                BLUE("係？咁就好喇！咪住....通菜街喎，遲下公司搬咗過海返工咪好麻煩？不如買咗㗎車先喇。"),
                BLUE("有咩車又平又靚呢？載到成家七個人就最好啦。"),
            ] },
            { do: "talk", npc: "cv_clerk", hint: "搵個肯賣車嘅人（登打士街東有個文員）", lines: [
                CLERK("公司搬咗喺屋企附近，都冇乜機會再用架八人車，不如賣咗佢算喇。"), P("有人想買載得多人嘅車，你可唔可以出讓？"),
                CLERK("當然可以啦，反正架車我都冇用，套現仲實際，價錢唔係問題㗎。"),
            ] },
            { do: "talk", npc: "cv_blue", hint: "返去話俾藍領人士知", lines: [
                BLUE("咁就好喇，二手車夠平，咁層樓都冇問題喇。麻煩你幫我話俾屋主知我會想層樓啦。"), BLUE("呢排心情特別靚。"),
            ] },
            { do: "reward", exp: 50 },
            { do: "talk", npc: "cv_owner", hint: "話俾屋主知有人買樓", lines: [OWNER("咁就好囉，真係麻煩你喇。"), OWNER("終於都解決咗喇。")] },
            { do: "end" },
            ...no("冇幫手搵買家"),
        ],
    },
    {
        id: "orig_mm_42", name: "找通緝犯", giver: "cv_cid", source: "MoneyMission 42（差館、九龍公園）", req: { notDone: ["orig_mm_43"] },
        steps: [
            { do: "talk", npc: "cv_cid", lines: [
                CID("其他伙計出咗去搵頭號通緝犯{real_yip}，但係搵咗幾年都仲未搵到，政府嘅懸紅又過期，更加冇人肯去幫手搵。"),
                CID("再搵唔到{real_yip}上頭實詐形喇。"),
            ] },
            { do: "talk", npc: "cv_yip", hint: "周圍搵{real_yip}（有人話喺上海街北面見過佢）", lines: [YIP("你搵我有事？")] },
            ...YIP_STEPS,
        ],
    },
    {
        id: "orig_mm_43", name: "幫通緝犯存錢", giver: "cv_yip", source: "MoneyMission 43（九龍公園、石峽尾）", req: { notDone: ["orig_mm_42"] },
        steps: [{ do: "talk", npc: "cv_yip", lines: [YIP("你搵我有事？")] }, ...YIP_STEPS],
    },
    {
        id: "orig_mm_47", name: "買畫具", giver: "cv_tommy", source: "MoneyMission 47（遊戲公司、旺角美術店）", req: {},
        steps: [
            { do: "talk", npc: "cv_tommy", lines: [
                TOMMY("呢排勁多idea，本來諗住買套新畫具返去畫出嚟，但係公司鬼咁多嘢做，放得工嚟啲舖頭又收晒，都唔知點好。"),
                TOMMY("呀，不如你幫我買啦，最多我俾番錢你。"),
            ] },
            { do: "choose", options: [
                { text: "好", lines: [TOMMY("唔該晒！西洋菜南街有間美術店，你去嗰邊睇睇吖。")] },
                { text: "唔得閒", lines: [TOMMY("咁算啦，等我得閒先去買。")], goto: "no" },
            ] },
            { do: "talk", npc: "cv_artshop", hint: "去西洋菜南街美術店", lines: [
                ART("隨便睇下想要啲咩？"), P("我想要一套畫畫用工具。"), ART("你想畫咩畫？水彩素描定粉彩？"), P("呀....冇問到㖭，等我返去問一問轉頭再嚟。"),
            ] },
            { do: "talk", npc: "cv_tommy", hint: "返去問 Tommy 想畫咩畫", lines: [TOMMY("係呀，我想畫水彩畫㗎。")] },
            { do: "talk", npc: "cv_artshop", hint: "再去美術店買水彩畫具", lines: [
                P("我想要一套水彩畫工具。"), ART("好嘅，我呢度有三套水彩工具，一套＄１２０，第二套＄３５０，第三套＄１０００，你要邊隻？"),
            ] },
            { do: "choose", speaker: "cv_artshop", options: [
                { text: "＄１２０", goto: "buy_cheap" }, { text: "＄３５０", goto: "buy_mid" }, { text: "＄１０００", goto: "buy_dear" },
                { text: "唔買", lines: [ART("唔買呀？算數。")], goto: "no" },
            ] },
            ...([["cheap", 120, "tb_30140"], ["mid", 350, "tb_30141"], ["dear", 1000, "tb_30142"]] as const).flatMap(([k, money, item]): QuestStep[] => [
                { do: "label", name: `buy_${k}` },
                { do: "pay", money, failLines: [ART("唔夠錢呀？攞夠錢先再嚟過啦。")], failGoto: "no" },
                { do: "say", lines: [ART("多謝！下次有需要再嚟過啦。")] },
                { do: "give", item },
                { do: "jump", to: k },
            ]),
            { do: "label", name: "cheap" },
            { do: "talk", npc: "cv_tommy", hint: "將平價畫具交俾 Tommy", need: [["tb_30140", 1]], keep: true, missing: "仲未買到呀？",
                lines: [TOMMY("呢啲平價嘢好難畫到好畫喎....你留番自己用啦，我自己出去買好過。")] },
            { do: "mark", id: "orig_mm_47_cheap" },
            { do: "end" },
            { do: "label", name: "mid" },
            { do: "talk", npc: "cv_tommy", hint: "將水彩畫具交俾 Tommy", need: [["tb_30141", 1]], missing: "仲未買到呀？",
                lines: [TOMMY("唔該你喎！呢度＄４００，有剩嘅當係俾你做車馬費啦。")] },
            { do: "reward", money: 400 },
            { do: "end" },
            { do: "label", name: "dear" },
            { do: "talk", npc: "cv_tommy", hint: "將貴價畫具交俾 Tommy", need: [["tb_30142", 1]], keep: true, missing: "仲未買到呀？",
                lines: [TOMMY("嘩，你整套咁貴嘅我邊買得起呀？你留番自己用喇，我自己去買好過。")] },
            { do: "mark", id: "orig_mm_47_dear" },
            { do: "end" },
            ...no("冇買到畫具，想買就再搵 Tommy"),
        ],
    },
    {
        id: "orig_mm_48", name: "小孩的夢想", giver: "cv_boy", source: "MoneyMission 48（佐敦；買畫具揀咗貴價嗰套先有）", req: { done: ["orig_mm_47_dear"] },
        steps: [
            { do: "talk", npc: "cv_boy", lines: [BOY("呢張畫我畫㗎，你睇下吖。")] },
            { do: "give", item: "tb_30143" },
            { do: "say", lines: [P("又幾靚喎。"), BOY("先生都話我畫得靚㗎，仲叫我去學畫畫，但係媽咪話我畫得醜樣唔俾我學....")] },
            { do: "choose", options: [{ text: "幫佢", lines: [BOY("如果媽咪肯俾我學就好喇。")] }, { text: "冇得學就算啦", goto: "giveback" }] },
            { do: "talk", npc: "cv_boy_mum", hint: "將男孩嘅畫拎去俾佢媽媽睇", need: [["tb_30143", 1]], lines: [
                P("你個仔畫得都幾靚吖，做乜唔俾佢學畫畫？"),
                MUM("唉....我都知佢有天份，但係我哋屋企實在太窮喇，莫講話學費吖，連畫具都未必有錢買呀...."),
            ] },
            { do: "choose", options: [{ text: "將貴價畫具送俾男孩母親" }, { text: "冇嘢幫到手", goto: "no" }] },
            { do: "talk", npc: "cv_boy_mum", hint: "將貴價畫具送俾男孩母親（雜貨店都有得賣）", need: [["tb_30142", 1]], lines: [
                MUM("咦？呢套係...."), P("係一套畫具嚟㗎。"), MUM("咁點好意思呀，呢套畫具咁名貴...."), P("唔緊要啦，最緊要你個仔學到嘢。"),
                MUM("多謝晒！不過就算有畫具，都冇錢交學費啦...."), MUM("仔呀仔....媽咪真係對你唔住喇...."),
            ] },
            { do: "talk", npc: "cv_aero", hint: "去遊戲公司搵 AERO 諗辦法", lines: [
                AERO("哦？有細路想學畫畫？"), P("嗯，不過佢屋企好窮，冇錢交學費。"),
                AERO("小問題啫，呢度我電話號碼，叫佢星期六日打俾我，等我帶佢返教會等啲兄弟姐妹幫下佢啦。"),
            ] },
            { do: "talk", npc: "cv_boy_mum", hint: "將電話號碼交俾男孩母親", lines: [
                P("呢度有個電話號碼，係教會嘅教友嘅，星期六日打去就會有人免費教你仔仔畫畫㗎喇。"),
                MUM("咁....真係多謝晒呀！我要快啲話俾仔仔聽至得喇！"),
            ] },
            { do: "talk", npc: "cv_boy", hint: "去睇下男孩", lines: [BOY("可以學畫畫喇！好嘢！")] },
            { do: "end" },
            { do: "label", name: "giveback" },
            { do: "take", item: "tb_30143", text: "將幅畫還返俾男孩" },
            ...no("冇幫到男孩"),
        ],
    },
    {
        id: "orig_mm_49", name: "漫畫妄想狂", giver: "cv_slim", source: "MoneyMission 49（新蒲岡；買畫具揀咗平價嗰套先有）", req: { done: ["orig_mm_47_cheap"] },
        steps: [
            { do: "talk", npc: "cv_slim", lines: [
                SLIM("以我而家手畫，真係拍得住漫畫大師，遲下等我有自己嘅漫畫，一定要設計多啲刀刀劍劍去賺大錢，嘿嘿。"),
                SLIM("漫畫社老細話過『工欲善其事，必先利其器』，一定要有套好工具先可以畫到好畫嘅。"),
                SLIM("喂，你幫我整套靚嘢嚟哩，最多俾番錢你啦。"),
            ] },
            { do: "choose", options: [{ text: "將平價畫具俾佢" }, { text: "唔理佢", lines: [SLIM("冇人性，算數，冇工具我都畫到。")], goto: "no" }] },
            { do: "talk", npc: "cv_slim", hint: "將平價畫具交俾瘦良（雜貨店都有得賣）", need: [["tb_30140", 1]], missing: "喂，你幫我整套靚嘢嚟哩。", lines: [
                SLIM("咦？估唔到你都係漫畫家喎，不過呢套嘢個款咁普通，幾錢呀？"),
                P("你係漫畫家都知啦，越普通嘅嘢先越有料嘛，呢套嘢成千銀㗎，不過我好少用就賣俾你啦。"),
                SLIM("你又幾有道理喎，咁好啦，千幾蚊好濕碎啫，但係話晒都二手嘢，半價算啦。"), P("喂....你...."), SLIM("得啦得啦，嗱，呢度＄５００，係咁先啦。"),
            ] },
            { do: "reward", money: 500 },
            { do: "end" },
            ...no("冇理瘦良"),
        ],
    },
    dossierQuest("citizen", DOSSIER.lau, "另外兩個人嘅資料部份一個俾其他集團攞咗，另一個我已經俾咗警方。只要你搵齊三部份，再交番俾我就有報酬。", [
        { do: "talk", npc: "cv_wongyi", hint: `${dossierHint}，交返俾王頤`, need: ALL_DOSSIERS, missing: "只要你搵齊三部份，再交番俾我就有報酬。", lines: [
            WY("你果然守信用拎番返嚟，如果呢份嘢放咗出去就麻煩喇。"), WY("你收咗呢份嘢之後唔好再提呢件事，就當冇發生過啦。"),
        ] },
        { do: "reward", items: [["tb_10008", 1]] },
    ]),
    dossierQuest("police", DOSSIER.kwan, "另外兩個人嘅資料部份一個俾其他集團攞咗，另一個我已經俾咗一個市民。只要你搵齊三部份，再交俾通菜街分區警署嘅警官就得。", [
        { do: "talk", npc: "pol_officer", hint: `${dossierHint}，交俾通菜街分區警署嘅警官`, need: ALL_DOSSIERS, missing: "有咩事？", lines: [
            OFF("你做得好好，呢幾份資料對我哋絕對有用。"), OFF("呢度係頭先收咗個古惑仔嘅嘢，你拎去自己用啦。"),
        ] },
        { do: "reward", items: [["tb_60023", 1]] },
    ]),
    dossierQuest("triad", DOSSIER.cheung, "另外兩個人嘅資料部份一個俾警察攞咗，另一個我已經俾咗一個市民。只要你搵齊三部份，再交俾上海街{gc_s10_1}嘅草頭就會得到報酬。", [
        { do: "talk", npc: "cv_yl_boss", hint: `${dossierHint}，交俾{gc_s10_1}草頭`, need: ALL_DOSSIERS, missing: "唔識你，行開。", lines: [
            YL("你點解會有呢幾份嘢㗎？"), YL("你竟然唔交俾皇氣，雖然唔同集團，但我都好感激你，呢度有份禮物你收佢啦。"),
        ] },
        { do: "reward", items: [["tb_11016", 1]] },
    ]),
    {
        id: "orig_mm_52", name: "收藏家的遺願", giver: "cv_chingyi", source: "MoneyMission 52（北角、中環、啟德、紅磡、旺角、維園、黃竹坑）", req: {},
        steps: [
            { do: "talk", npc: "cv_chingyi", lines: [
                CHING("請問...."), P("哦？咩事？"),
                CHING("係咁嘅，我爸爸本身係收藏家，專門收藏古兵器。"),
                CHING("佢本來有一套『日本江戶時代』武器系列好想要，唔好話香港，就算喺日本都好難搵到。"),
                CHING("佢知道有個日本收藏家嚟咗香港，本來諗住去搵佢，但係可惜佢上個星期心臟病發過咗身。"),
                CHING("我好想完成佢呢個心願，但係嗰位日本收藏家以我唔係收藏家為理由而拒絕咗我，我唔知點好...."),
                CHING("你可唔可以幫我搵呢個日本收藏家買呢套古兵器呀？我幾多錢都肯俾㗎！"),
            ] },
            { do: "choose", options: [
                { text: "好", lines: [CHING("唔該晒！個日本收藏家佢喺彌敦道嘅酒店度住，應該都會喺附近出現㗎。")] },
                { text: "唔得閒", lines: [CHING("哦....咁算啦。")], goto: "no" },
            ] },
            { do: "label", name: "jp" },
            { do: "talk", npc: "cv_jp", hint: "去彌敦道酒店門口搵日本收藏家", lines: [
                JP("你係邊個？"), P("我知你有套『江戶時代系列』嘅古武器收藏，我係嚟向你買嘅。"),
                JP("你都傻嘅！咁有珍藏價值嘅嘢賣俾你啲唔識欣賞嘅人咪棧嘥！"), P("我係幫一個已故嘅收藏家買嘅，希望你通融一下。"),
                JP("唔賣唔賣！過主啦，你哋呢啲人邊識欣賞我國嘅收藏品，咪阻住我去街！"),
            ] },
            { do: "choose", options: [{ text: "攻擊佢" }, { text: "哼！（行開）", goto: "jp_later" }] },
            { do: "fight", at: "cv_jp", asNpc: "cv_jp", hint: "教訓日本收藏家", foes: [{ name: "日本收藏家", plus: 1 }],
                before: [JP("你....你想點呀？"), P("你話唔賣我都冇你乎，但係你扯到種族歧視上我就絕對唔客氣！死啦！")],
                after: [
                    P("呢兩件係....？點解你會帶住啲收藏品喺身？"),
                    JP("其實我係走私文物嘅....本來我已經將一批收藏品交咗俾一個叫高佬德嘅人，今次交埋最後一次貨就收錢，點知就俾你搶咗...."),
                    P("咁個高佬德可以喺邊度搵到佢？"), JP("本來約咗佢喺上海街尾交貨...."),
                ] },
            R[0], R[1],
            { do: "talk", npc: "cv_tallduk", hint: "去上海街尾搵高佬德", lines: [
                P("你係高佬德？"), DUK("你係邊個？"), P("我係代走私㗎仔嚟嘅，佢話要拎番上次啲貨。"),
                DUK("咩話？你哋唔係下話？我放晒出去囉喎！而家先嚟話收番？"), P("冇錯，我哋懷疑啲貨係仿製品，所以要拎返去檢驗一下。"),
                DUK("我唔理你哋咁多，我錢就喺手，你俾埋手上面兩件嘢我交易完就算。"), P("呢兩件我點都唔會俾你，你俾番你啲貨我，遲下我哋再俾你。"),
                DUK("哼！你唔俾吖嘛？我就自己嚟搶！"),
            ] },
            { do: "fight", at: "cv_tallduk", asNpc: "cv_tallduk", hint: "打低高佬德", foes: [{ name: "高佬德", plus: 2 }], after: [
                DUK("可惡...."), P("原來你身上都有，其他嗰啲去咗邊？"), DUK("我俾咗徐仔....佢而家應該運緊啲貨上大陸賣...."), DUK("去登打士街應該搵到佢...."),
            ] },
            R[2], R[3],
            { do: "label", name: "tsui" },
            { do: "talk", npc: "cv_tsui", hint: "去登打士街搵徐仔", lines: [
                TSUI("你係邊個？搵我有事？"), P("我係高佬德派嚟拎番啲文物。"), TSUI("你傻㗎？話俾就俾話拎就拎？當我徐仔死㗎？"),
                P("徐仔哥，呢批嘢對我嚟講真係好重要，你要咩條件你出聲。"), TSUI("哈，咩條件都得？得，我劈你三刀唔死咪俾番你囉。"),
            ] },
            { do: "choose", speaker: "cv_tsui", options: [{ text: "好（受佢三刀；HP 要多過 1,500 先頂得住）" }, { text: "唔好（諗清楚先）", goto: "tsui_later" }] },
            { do: "say", lines: [TSUI("你...."), TSUI("好，你想受吖嘛？我就成全你！"), TSUI("第一刀！")] },
            { do: "hurt", hp: 500, failGoto: "tsui" },
            { do: "say", lines: [TSUI("........"), TSUI("第二刀！")] },
            { do: "hurt", hp: 1000, failGoto: "tsui" },
            { do: "say", lines: [
                TSUI("........"), TSUI("第三刀。"), P("........"), P("點解唔劈落去？"),
                TSUI("你肯捱我三刀，証明你有好重要嘅人令你咁做，雖然我係古惑仔但係我都知咩叫做義氣。"),
                TSUI("呢兩件你拎去啦，其他嘅我俾咗我老豆做生日禮物，你同佢講下睇下佢俾唔俾你啦。"), TSUI("我老豆住喺豉油街戲院後面。"),
            ] },
            R[4], R[5],
            { do: "talk", npc: "cv_tsuibak", hint: "去豉油街戲院後面搵徐伯", lines: [
                BAK("嗚....冇陰公呀...."), P("咩事呀阿伯？"), BAK("嗚....頭先有個乞衣偷咗我啲古董呀...."), P("！！"), P("你就係徐伯？"), BAK("你係...."),
                P("我係徐仔嘅朋友呀，我想拎番啲文物呀。個乞衣係咪偷晒所有文物？"), BAK("咁又唔係....我呢度仲有兩件剩喺度。"),
                P("好，我俾五萬你賣俾我得唔得？"), BAK("嘩，五萬咁多？夠食成年幾兩年囉。"),
            ] },
            { do: "talk", npc: "cv_tsuibak", hint: "攞 $50,000 現金俾徐伯", money: 50000, missing: "唔使急，你攞夠錢先再嚟啦。", lines: [
                P("徐伯，呢度五萬，你數一下吖。"), BAK("唔駛數啦，你係徐仔朋友我信得過你。呢兩件嘢你攞去啦。"),
                BAK("係喇，頭先我喺公園俾個乞衣搶咗其他嗰啲，你去搵佢拎番啦。"),
            ] },
            R[6], R[7],
            { do: "talk", npc: "cv_beggar", hint: "帶 $10,000 去公園門口搵偷文物乞衣", money: 10000, missing: "唓！啲咁嘅爛鬼嘢都唔值錢嘅！", lines: [
                BEG("唓！啲咁嘅爛鬼嘢都唔值錢嘅！"), P("喂，不如咁啦，我用一萬買晒你唔要嘅嘢吖。"), BEG("哈，真係多謝晒喎。"),
                P("得兩件咋！？其他呢？"), BEG("我掉晒喇....冇用嘅嘢留嚟做乜。"), P("咁你掉咗去邊？"),
                BEG("我掉喺出面個垃圾筒之嘛，不過我頭先見到個清潔工人執咗，仲坐咗架垃圾車走㖭。"), BEG("不過我見架車寫住上海街垃圾站咩咁㗎。"),
            ] },
            R[8], R[9],
            { do: "talk", npc: "cv_cleaner", hint: "去上海街垃圾站搵清潔工人", lines: [
                CLEAN("呢度係垃圾堆喎，你行開啦。"), P("想問下頭先公園收咗嗰啲垃圾係咪嚟咗呢度呀？"), CLEAN("係呀，有咩事呀？"),
                P("我頭先跌咗嘢入去呀，你俾我搵下吖。"), CLEAN("喂你...."), P("咦？得兩件嘅？"), CLEAN("係咪呢啲呀？"),
                P("係喇！咦？都係得兩件？仲爭兩件先夠㖭...."), CLEAN("呀！我記得頭先喺公園執垃圾嘅時候有隻狗咬住袋嘢，唔知係咪你想要嘅嘢喎。"),
            ] },
            R[10], R[11], R[12], R[13],
            { do: "talk", npc: "cv_dog", hint: "去公園外面搵隻狗", lines: [["cv_dog", "汪！"], P("係你喇，終於都搵到你喇！"), P("齊晒十六件，可以返去搵靜儀小姐喇。")] },
            R[14], R[15],
            { do: "talk", npc: "cv_chingyi", hint: "將成套『江戶時代系列』十六件交俾靜儀", need: EDO_RELICS.map((r): [string, number] => [r.id, 1]),
                missing: "成套系列嘅珍藏品每一件都唔同：十把刀、三套鎧甲、三對護足。只要你儲齊成套收藏品，我一定會俾番報酬你㗎。", lines: [
                    CHING("終於都儲齊喇....爸爸，你在天之靈都可以安息喇。"),
                    CHING("今次真係多謝晒你，之前雖然話幾錢我都肯買，不過我實際上都冇錢可以買到...."),
                    CHING("不過我唔會要你白行嘅，呢度有把大精鋼斧，係一位收藏家送俾爸爸，不過爸爸就唔係太鍾意，我而家將佢送咗俾你，希望你鍾意。"),
                    CHING("另外呢度有本書，相傳係古代一位武林高手留低，我將佢俾埋你。"),
                    ["", "（你睇完本武功秘笈，學會咗絕技「大殺四方」！喺技能頁「特技」擺落快捷鍵就用得，要揸刀、斧、棒或者爪。）"],
                ] },
            { do: "mark", id: "skill_dasha" },
            { do: "reward", items: [["tb_50020", 1]] },
            { do: "end" },
            { do: "label", name: "jp_later" },
            { do: "wait", minutes: 1, hint: "行開冷靜下，一陣再搵日本收藏家" },
            { do: "jump", to: "jp" },
            { do: "label", name: "tsui_later" },
            { do: "wait", minutes: 1, hint: "補返夠血，一陣再搵徐仔" },
            { do: "jump", to: "tsui" },
            ...no("冇幫靜儀"),
        ],
    },
    {
        id: MESSENGER_QUEST_ID, name: "通風報訊", giver: "$from", source: "MoneyMission 通風報訊（周圍搵名後面有「有口信」嘅人；可重複做）", req: {}, repeatable: true,
        steps: [
            { do: "talk", npc: "$from", lines: [["$from", "唔該等等！我想帶句說話俾{to}，但係我行唔開。佢喺{where}，你可唔可以幫我傳話？"]] },
            { do: "choose", speaker: "$from", options: [{ text: "好" }, { text: "唔得閒", goto: "no" }] },
            { do: "say", lines: [["$from", "你同佢講：「{msg}」講完返嚟搵我，我會喺度等你。"]] },
            { do: "talk", npc: "$to", hint: "將口信帶去俾{to}（{where}）", lines: [P("有人叫我同你講：「{msg}」"), ["$to", "知道喇，唔該你專登嚟話我知。"]] },
            { do: "talk", npc: "$from", hint: "返去搵返叫你傳話嘅人攞報酬", lines: [["$from", "送到喇？唔該晒！呢度少少心意。"]] },
            { do: "reward", money: 100, exp: 50 },
            { do: "end" },
            ...no("冇幫手傳話"),
        ],
    },
];
