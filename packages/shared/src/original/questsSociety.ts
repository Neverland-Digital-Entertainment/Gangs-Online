/**
 * 原裝五大社團入會／升職任務（Old_GDD/Story.html 第一至三話；網上攻略補返獎勵武器）
 *
 * 原裝地點搬去旺角：
 *   義和社（原洪興，銅鑼灣／跑馬地／北角）→ 西洋菜南街
 *   東聯社（原東英，香港仔）→ 上海街
 *   鴻勝堂（原鴻圖，西環／九龍塘）→ 通菜街
 *   福義會（原福星，佐敦茶餐廳）→ 彌敦道南茶餐廳
 *   四海幫（原四聯，深水埗）→ 砵蘭街
 * 第一話 = 入會（市民先接得）、第二話 = 升合子、第三話 = 升三索（鴻勝堂原裝係直接升草頭）
 */
import type { OriginalQuestDef, QuestNpcDef, QuestLine } from "./quests.js";

const P = (t: string): QuestLine => ["玩家", t];

export const SOCIETY_QUEST_NPCS: QuestNpcDef[] = [
    { key: "hn_boss", name: "{hn_boss}", spot: "hn_home", idle: ["有咩事呀？", "最近{soc_yk}好多小動作，你出入小心啲。"] },
    { key: "hn_dragon", name: "{hn_dragon}", spot: "hn_dragon_home", idle: ["我就睇下你有咩本事。"] },
    { key: "hn_white", name: "{hn_white}", spot: "hn_white_home", idle: ["最近點呀？"] },
    { key: "hn_chicken", name: "{hn_chicken}", spot: "hn_chicken_spot", idle: ["做乜呀？望咩望？"] },
    { key: "ty_yeung", name: "{ty_yeung}", spot: "ty_home", idle: ["呢度係我哋{soc_ty}地頭，冇嘢就唔好周圍行。"] },
    { key: "ty_member", name: "{soc_ty@short}會員仔", spot: "ty_member_spot", idle: ["{ty_yeung}哥今日心情唔好，你咪搞佢。"] },
    { key: "cop", name: "盡責警察", spot: "cop_spot", idle: ["行開啲，唔好喺度阻住條路。"] },
    { key: "ty_prisoner", name: "{soc_ty@short}囚犯", spot: "prison_spot", idle: ["你係邊個？"] },
    { key: "ht_tachi", name: "{ht_tachi}", spot: "ht_home", idle: ["{soc_yk}嘅事查成點？"] },
    { key: "ht_dragon", name: "{soc_ht}龍頭", spot: "ht_mansion", idle: ["{ht_tachi@short}冇睇錯人。"] },
    { key: "lf_ngau", name: "{lf_ngau}", spot: "lf_cafe", idle: ["食咗飯未呀？呢度啲奶茶好正㗎。"] },
    { key: "lf_mei", name: "{lf_mei}", spot: "lf_mei_spot", idle: ["{lf_ngau}又亂咁收人，次次都要我執手尾…"] },
    { key: "lf_small", name: "{lf_small}", spot: "lf_small_spot", idle: ["做做做乜呀？"] },
    { key: "lf_smuggler", name: "走私佬", spot: "lf_dock", idle: ["有貨就講，冇貨就行開。"] },
    { key: "lf_cheung", name: "{lf_cheung}", spot: "lf_cheung_spot", idle: ["{lf_ngau}叫我喺度睇場。"] },
    { key: "lf_member_a", name: "{soc_lf@short}會員阿東", spot: "lf_tape_a", idle: ["收工喇，聽日先講。"] },
    { key: "lf_member_b", name: "{soc_lf@short}會員阿南", spot: "lf_tape_b", idle: ["我喺度等人。"] },
    { key: "ts_man", name: "{ts_man}", spot: "ts_home", idle: ["我哋{soc_ts}係全香港最大社團，有邊個唔驚我哋？"] },
];

export const SOCIETY_QUESTS: OriginalQuestDef[] = [
    // =====================================================================
    // 義和社（原洪興）
    // =====================================================================
    {
        id: "orig_hn_1", name: "入會：{soc_hn}", giver: "hn_boss", source: "QEX_02HH 第一話（銅鑼灣、黃竹坑）",
        req: { role: "citizen" },
        steps: [
            { do: "talk", npc: "hn_boss", lines: [
                ["hn_boss", "哦？你想入{soc_hn@short}？好，不過加入之前想你幫我做一樣嘢先。"],
                P("係呀{hn_boss@call}，我諗住同{hn_chicken}拍住上呀。"),
                ["hn_boss", "呢期{soc_ty}越搞越大，我想你幫我去佢哋地盤挫一挫佢哋銳氣，順便試一試你實力。"],
                P("冇問題，包喺我身上。"),
                ["hn_boss", "佢哋個地盤喺上海街登打士街口，你要搵到拎住『{item_tb_30035}』嘅人，喺佢手上搶佢本名冊返嚟。"],
                P("ＯＫ，等我好消息。"),
            ] },
            { do: "fight", at: "ty_roster_spot", hint: "去上海街（登打士街口）搶名冊", foes: [{ name: "名冊保管員" }],
                before: [["名冊保管員", "想攞我本『{item_tb_30035}』？打得低我先講啦！"]] },
            { do: "give", item: "tb_30035" },
            { do: "talk", npc: "hn_boss", hint: "將名冊交俾{hn_boss}", lines: [
                P("{hn_boss@call}，係咪呢本名冊呀？"),
                ["hn_boss", "冇錯，做得好！從今日開始你就係『{soc_hn}』嘅人，你就同{hn_chicken}一樣由會員做起啦，呢度有把西瓜刀，拎去用住先啦。"],
                P("係嘅，{hn_boss@call}。"),
            ] },
            { do: "take", item: "tb_30035" },
            { do: "join", society: "soc_hn" },
            { do: "reward", exp: 300, items: [["tb_50003", 1]] },
        ],
    },
    {
        id: "orig_hn_2", name: "{soc_hn}：升合子", giver: "hn_boss", source: "QEX_02HH 第二話（跑馬地、北角）",
        req: { role: "triad", society: "soc_hn", rank: 0, done: ["orig_hn_1"] },
        steps: [
            { do: "talk", npc: "hn_boss", lines: [
                ["hn_boss", "你上次搶名冊單嘢{hn_dragon@call}已經知喇，佢話想見一見你，睇下你有冇資格升做合子，你去龍頭府搵佢啦。"],
            ] },
            { do: "talk", npc: "hn_dragon", hint: "去西洋菜南街龍頭府搵{hn_dragon}", lines: [
                ["hn_dragon", "嗯，你嚟咗嗱？我睇過你上次嘅表現，亦都同{hn_boss@short}傾過，覺得應該俾機會你紥職。"],
                ["hn_dragon", "不過唔係話紥就紥，點都要考你少少嘢。{hn_white}已經準備咗啲問題問你，你同佢傾下先啦。"],
            ] },
            { do: "talk", npc: "hn_white", hint: "喺龍頭府門口搵{hn_white}答問題", lines: [
                ["hn_white", "唔好嘥時間，而家即刻開始啦。"],
                ["hn_white", "先問你知唔知{soc_hn@short}總共有幾多級職位？"],
            ] },
            { do: "choose", speaker: "hn_white", options: [{ text: "八級", goto: "hn2_fail" }, { text: "十級" }, { text: "十二級", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "好，下一題。知唔知{soc_hn@short}入面總共有幾多個揸fit人？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "六個", goto: "hn2_fail" }, { text: "十個", goto: "hn2_fail" }, { text: "十二個" }] },
            { do: "say", lines: [["hn_white", "冇錯，繼續啦。知唔知你大佬{hn_boss}係咩職位？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "揸fit人" }, { text: "紅花帥", goto: "hn2_fail" }, { text: "草頭", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "啱喇。咁你知唔知我{hn_white}係咩職位？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "管數人", goto: "hn2_fail" }, { text: "白先生" }, { text: "金牌打手", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "似乎真係得喎。咁你知唔知{hn_dragon@call}嘅龍頭位點得番嚟？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "選出嚟", goto: "hn2_fail" }, { text: "打出嚟", goto: "hn2_fail" }, { text: "世襲" }] },
            { do: "say", lines: [["hn_white", "嗯，好彩你都知。咁你又知唔知你大佬{hn_boss}做揸fit人之前係跟邊個？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "{hn_bigb}" }, { text: "{hn_bigfly}", goto: "hn2_fail" }, { text: "{hn_dragon}", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "哈，{hn_boss@short}都應該同你提過㗎喇。我{hn_white}係白先生，咁我之上除咗龍頭{hn_dragon@call}之外仲有冇職位？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "有" }, { text: "冇", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "嗯。咁呢個職位係乜？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "紅花帥", goto: "hn2_fail" }, { text: "管數人" }, { text: "揸fit人", goto: "hn2_fail" }] },
            { do: "say", lines: [["hn_white", "咁呢個職位有冇人坐正呢？"]] },
            { do: "choose", speaker: "hn_white", options: [{ text: "有", goto: "hn2_fail" }, { text: "冇" }] },
            { do: "say", lines: [["hn_white", "好，基本問題都識答，下一個題目由{hn_dragon@call}出。"]] },
            { do: "talk", npc: "hn_dragon", hint: "返入龍頭府見{hn_dragon}", lines: [
                ["hn_dragon", "嗯，都幾好，不過咪以為答咗幾題問題就可以紥職。"],
                ["hn_dragon", "而家你要做一樣嘢，就係去西洋菜南街南邊搵你同門兄弟{hn_kuku}同佢打番場，如果你贏到佢就紥你職啦。"],
            ] },
            { do: "fight", at: "hn_kuku_spot", hint: "去西洋菜南街（南）同{hn_kuku}打一場", foes: [{ name: "{hn_kuku}" }],
                before: [
                    ["{hn_kuku}", "你終於嚟嗱？雖然我唔算係打手，不過話晒我都跟{hn_bigfly}哥，咪以為我好對付先好呀。"],
                    ["{hn_kuku}", "嚟啦！"],
                ],
                after: [["{hn_kuku}", "果然厲害….你返去{hn_dragon@call}度啦，你有資格紥職喇…."]] },
            { do: "talk", npc: "hn_dragon", hint: "返龍頭府見{hn_dragon}", lines: [
                ["hn_dragon", "好，{hn_boss@short}果然冇睇錯人，你從而家開始就係合子喇，記住繼續為社團效力呀。"],
            ] },
            { do: "promote", rank: 1 },
            { do: "reward", exp: 1000 },
            { do: "end" },
            { do: "label", name: "hn2_fail" },
            { do: "say", lines: [
                ["hn_white", "唉，本來{hn_dragon@call}同{hn_boss@short}都幾睇好你，可惜連咁簡單嘅問題都唔識答，你憑咩可以紥職？"],
                ["hn_white", "你都係返去溫下書先再返嚟啦。"],
            ] },
            { do: "end", fail: true, text: "答錯問題，再搵{hn_boss}重新嚟過" },
        ],
    },
    {
        id: "orig_hn_3", name: "{soc_hn}：升三索", giver: "hn_boss", source: "QEX_02HH 第三話（尖東、跑馬地）",
        req: { role: "triad", society: "soc_hn", rank: 1, done: ["orig_hn_2"] },
        steps: [
            { do: "talk", npc: "hn_boss", lines: [
                ["hn_boss", "你嚟咗嗱？我要你幫我去查一查{soc_yk}近排有咩行動。"],
                ["hn_boss", "佢哋喺登打士街西邊出出入入，你去睇下有咩可以查到啦。"],
            ] },
            { do: "fight", at: "yk_spot", hint: "去登打士街（西）查{soc_yk}", foes: [{ name: "{soc_yk}成員", count: 3 }],
                before: [
                    ["{soc_yk}成員", "喂，你識唔識{soc_hn@short}嘅人呀？"],
                    P("有咩事？"),
                    ["{soc_yk}成員", "我哋要對付{soc_hn@short}三巨頭呀，如果你知就最好精精地講出嚟，如果唔係後果自負呀。"],
                    P("後果自負？我就係{soc_hn@short}嘅人，有種你就嚟啦！"),
                ],
                after: [["", "喺佢哋身上搜到三張相。"]] },
            { do: "give", item: "tb_30165", n: 3 },
            { do: "talk", npc: "hn_boss", hint: "將三張相交俾{hn_boss}", lines: [
                ["", "（將三張相交俾{hn_boss}）"],
                ["hn_boss", "原來佢哋想對付{hn_dragon@call}、{hn_white}同{hn_bigb}，今次真係大件事。"],
                ["hn_boss", "你快啲去龍頭府通知{hn_dragon@call}啦，等佢調派人手睇住。"],
            ] },
            { do: "take", item: "tb_30165", n: 3 },
            { do: "talk", npc: "hn_dragon", hint: "去龍頭府通知{hn_dragon}", lines: [
                ["hn_dragon", "竟然有啲咁嘅事？睇嚟{yk_boss}開始有所行動喇，{hn_white@call}，你點睇？"],
                ["hn_white", "上次嘅調查事件已經驚動咗{soc_yk}，佢哋應該唔會輕舉妄動，只要我哋出入搵多啲兄弟一齊就已經夠喇。"],
                ["hn_dragon", "好，咁就由你安排啦。"],
                ["hn_dragon", "你今次做得好好，我就升你做三索，俾啲心機，做得好嘅一定有機會你紥職嘅。"],
            ] },
            { do: "promote", rank: 2 },
            { do: "talk", npc: "hn_boss", hint: "返去搵{hn_boss}", lines: [
                ["hn_boss", "你終於都升到三索喇，咁呢把{item_tb_80034}都係時候俾你喇。"],
            ] },
            { do: "reward", exp: 2000, items: [["tb_80034", 1]] },
        ],
    },

    // =====================================================================
    // 東聯社（原東英）
    // =====================================================================
    {
        id: "orig_ty_1", name: "入會：{soc_ty}", giver: "ty_yeung", source: "QEX_02TY 第一話（香港仔、灣仔）",
        req: { role: "citizen" },
        steps: [
            { do: "talk", npc: "ty_yeung", lines: [["ty_yeung", "你知唔知呢度係我哋『{soc_ty}』地頭呀？{soc_hn@short}叫你嚟搞事呀？"]] },
            { do: "choose", options: [
                { text: "（呢條友咁鬼惡㗎，都係早走早著…）", goto: "ty1_leave" },
                { text: "（佢就係{ty_yeung}？果然好有威嚴，跟住佢可能會發達喎…）" },
            ] },
            { do: "say", lines: [
                P("我聽人講話{ty_yeung}哥好猛料嘛，咁咪諗住嚟投靠你囉。"),
                ["ty_yeung", "投靠我？你憑咩料可以投靠我呀？做啲嘢嚟睇下先啦。"],
            ] },
            { do: "talk", npc: "ty_member", hint: "同上海街嘅{soc_ty@short}會員仔傾下", lines: [
                ["ty_member", "{ty_yeung}哥本來想搞班{soc_hn@short}仔，最衰前排皇氣請過{ty_yeung}哥飲咖啡，搞到佢而家唔方便蒲頭，點算好呢？"],
            ] },
            { do: "choose", options: [
                { text: "等我去吖，我要做啲嘢俾{ty_yeung}哥睇。" },
                { text: "（搞{soc_hn@short}？咪搞…當聽唔到算。）", goto: "ty1_leave" },
            ] },
            { do: "say", lines: [["ty_member", "你肯去就好呀，唔駛等{ty_yeung}哥諗爆頭吖嘛。聽講{soc_hn@short}個{hn_chicken}好衝動，如果向佢埋手可能會易啲。佢成日喺西洋菜南街信和中心後面出沒。"]] },
            { do: "talk", npc: "hn_chicken", hint: "去西洋菜南街搵{hn_chicken}", lines: [
                P("{hn_chicken}哥，今次大鑊喇！"),
                ["hn_chicken", "咩事？"],
                P("{hn_boss@call}同{soc_ty@short}嗰邊劈友但係唔夠架生，你快啲攞晒你啲架生去幫拖啦。"),
                ["hn_chicken", "咁大鑊？喺邊呀？"],
                P("喺上海街呀。係喇，{hn_chicken}哥你借個手提嚟，等我班多啲兄弟嚟幫手。"),
                ["hn_chicken", "好，咁我攞架生去先，你就去班兄弟幫拖。"],
                ["", "（得到{item_tb_30041}）"],
                ["hn_chicken", "咪住先…你個樣好熟口面喎…你邊度㗎？"],
                P("我…我太子嗰邊㗎。"),
                ["hn_chicken", "哦，唔好企喺度喇，一路行一路打電話啦！"],
                P("（早知講遠啲啦，太子咁近呢頭…好，再搵皇氣『跣』你先，嘿嘿。）"),
            ] },
            { do: "give", item: "tb_30041" },
            { do: "talk", npc: "cop", hint: "將電話交俾彌敦道嘅盡責警察", lines: [
                ["cop", "你喺度鬼鬼鼠鼠做乜？"],
                P("阿Sir，我頭先見到有個短毛仔孭住成袋刀唔知去邊呀。"),
                ["cop", "咁嗰個人喺邊呀？"],
                P("啱啱行過嗰個街口之嘛，我仲執到佢跌出嚟嘅電話呀，唔知幫唔幫到你。"),
                ["cop", "唔該。你都係離開呢頭啦，可能係黑社會開片呀。"],
            ] },
            { do: "take", item: "tb_30041" },
            { do: "talk", npc: "ty_yeung", hint: "返上海街搵{ty_yeung}", lines: [
                P("{ty_yeung}哥，我搵皇氣『跣』阿{hn_chicken}，而家佢冇晒架生又冇電話搵兄弟幫手，可以趁而家去伏佢喇。"),
                ["ty_yeung", "嗯，做得好。睇嚟你都有啲小聰明吓，我最鍾意聰明嘅人。"],
                ["ty_yeung", "我就收你做手下啦，你從今日開始就係『{soc_ty}』嘅人，你就由會員做起啦。呢把西瓜刀你拎去用。"],
            ] },
            { do: "join", society: "soc_ty" },
            { do: "reward", exp: 300, items: [["tb_50003", 1]] },
            { do: "end" },
            { do: "label", name: "ty1_leave" },
            { do: "say", lines: [
                P("唔好意思呀大佬，我咁啱路過啫…我走㗎喇。"),
                ["ty_yeung", "哼！睇路行呀，最憎啲𡃁仔四圍亂咁走。"],
            ] },
            { do: "end", fail: true, text: "你決定做返普通市民" },
        ],
    },
    {
        id: "orig_ty_2", name: "{soc_ty}：升合子", giver: "ty_yeung", source: "QEX_02TY 第二話（北角）",
        req: { role: "triad", society: "soc_ty", rank: 0, done: ["orig_ty_1"] },
        steps: [
            { do: "talk", npc: "ty_yeung", lines: [
                ["ty_yeung", "老大話呢排少會員，想升而家班會員做合子，之後再出去搵一班新嘅返嚟。"],
                ["ty_yeung", "雖然老大話要升人，但係我都唔會咁易就俾你哋升。"],
                ["ty_yeung", "第一樣先睇你實力，你去砵蘭街搵{ty_crow}嘅手下，打低佢返嚟先算啦。"],
            ] },
            { do: "goto", at: "ty_crow_spot", hint: "去砵蘭街搵{ty_crow}手下", lines: [["{ty_crow}手下", "{ty_yeung}哥叫你嚟搵我？佢冇同我講過喎。"]] },
            { do: "choose", options: [{ text: "攻擊{ty_crow}手下" }, { text: "唔打", goto: "ty2_back" }] },
            { do: "fight", at: "ty_crow_spot", hint: "打低{ty_crow}手下", foes: [{ name: "{ty_crow}手下" }] },
            { do: "label", name: "ty2_back" },
            { do: "talk", npc: "ty_yeung", hint: "返上海街搵{ty_yeung}", lines: [
                ["ty_yeung", "哈，其實你打唔打{ty_crow}個手下都冇分別，老大一早已經叫咗我升你職，我只係試下你對社團忠唔忠心啫。"],
                ["ty_yeung", "不過我提醒你，你咪以為咁易升職係好事呀，到時候你立唔到功自己衰咋。"],
            ] },
            { do: "promote", rank: 1 },
            { do: "reward", exp: 1000 },
        ],
    },
    {
        id: "orig_ty_3", name: "{soc_ty}：升三索", giver: "ty_yeung", source: "QEX_02TY 第三話（監獄）",
        req: { role: "triad", society: "soc_ty", rank: 1, done: ["orig_ty_2"] },
        steps: [
            { do: "talk", npc: "ty_yeung", lines: [
                ["ty_yeung", "你嚟得啱喇，我有件事要搵你去做。"],
                ["ty_yeung", "我哋社團以前有個高層成員因為犯事而入咗監，但係佢一直都保管住我哋社團其中一個夾萬嘅鎖匙，所以我想你去探佢監順便攞番條鎖匙。"],
                ["ty_yeung", "佢啱啱調咗去警署羈留，你去警署對面等佢放風，搞掂之後直接返嚟。"],
            ] },
            { do: "talk", npc: "ty_prisoner", hint: "去警署對面搵{soc_ty@short}囚犯", lines: [
                ["ty_prisoner", "你係邊個？"],
                P("係{ty_yeung}哥叫我嚟搵你攞夾萬鎖匙嘅。"),
                ["ty_prisoner", "哦，原來係{ty_yeung}。好，我就俾抽鎖匙你先。"],
            ] },
            { do: "give", item: "tb_30005" },
            { do: "talk", npc: "ty_yeung", hint: "將鎖匙交俾{ty_yeung}", lines: [
                ["ty_yeung", "唔….終於搵齊喇，今次你幫咗社團好大忙，我就升你做三索，俾啲心機，你終會有一日俾老大重用嘅。"],
                ["ty_yeung", "呢度仲有我把專用刀，你攞去用啦，用呢把刀幫社團做多啲大嘢。"],
            ] },
            { do: "take", item: "tb_30005" },
            { do: "promote", rank: 2 },
            { do: "reward", exp: 2000, items: [["tb_80035", 1]] },
        ],
    },

    // =====================================================================
    // 鴻勝堂（原鴻圖）
    // =====================================================================
    {
        id: "orig_ht_1", name: "入會：{soc_ht}", giver: "ht_tachi", source: "QEX_02HT 第一話（西環、九龍塘）",
        req: { role: "citizen" },
        steps: [
            { do: "talk", npc: "ht_tachi", lines: [["ht_tachi", "你有冇興趣加入『{soc_ht}』？你諗清楚至好，我哋勢力唔大，成日要打生打死好辛苦，一般人未必忍受到。"]] },
            { do: "choose", options: [
                { text: "（做得古惑仔都預咗㗎啦）" },
                { text: "（聽落又好似幾恐佈喎….）", goto: "ht1_leave" },
            ] },
            { do: "say", lines: [
                P("（{ht_tachi@short}大哥有實力同『{soc_yk}』鬥，絕對有實力帶起『{soc_ht}』！）"),
                P("{ht_tachi@short}大哥，我信你。我決定幫你打天下。"),
                ["ht_tachi", "好！不過咁，你要先過到老大嗰關先得。你去通菜街豪宅搵佢啦。"],
            ] },
            { do: "talk", npc: "ht_dragon", hint: "去通菜街豪宅見{soc_ht}龍頭", lines: [
                ["ht_dragon", "你想入我社團？冇問題，不過入得『{soc_ht}』嘅人都要有番咁上下料嗰喎。你去上海街西邊嗰塊空地，打得低十個我哋會員我咪俾你加入囉。"],
            ] },
            { do: "fight", at: "ht_garden", hint: "去上海街西邊空地打低十個{soc_ht@short}會員", foes: [{ name: "{soc_ht@short}會員", count: 10, plus: -3 }] },
            { do: "talk", npc: "ht_dragon", hint: "返豪宅見{soc_ht}龍頭", lines: [
                ["ht_dragon", "果然係有啲料，{ht_tachi@short}的確冇睇錯人。從今日起你就係『{soc_ht}』嘅會員喇，你一定要為社團盡力做嘢呀。"],
            ] },
            { do: "join", society: "soc_ht" },
            { do: "reward", exp: 300, items: [["tb_50003", 1]] },
            { do: "end" },
            { do: "label", name: "ht1_leave" },
            { do: "say", lines: [
                P("（咁又真係好可怕喎….聽聞{ht_tachi}連日本『{soc_yk}』都得罪，都係咪搞….）"),
                P("咁….我都係唔加入喇…."),
                ["ht_tachi", "咁我都唔迫你，好自為之。"],
            ] },
            { do: "end", fail: true, text: "你決定做返普通市民" },
        ],
    },
    {
        id: "orig_ht_2", name: "{soc_ht}：升合子", giver: "ht_tachi", source: "QEX_04HT 第二話（尖東）",
        req: { role: "triad", society: "soc_ht", rank: 0, done: ["orig_ht_1"] },
        steps: [
            { do: "talk", npc: "ht_tachi", lines: [
                ["ht_tachi", "我收到風{soc_yk}已經嚟咗香港，而且喺登打士街西邊出沒。"],
                ["ht_tachi", "有會員話見到嗰度有幾個{soc_yk}成員四圍問我嘅嘢，睇嚟佢哋嘅目標係我。"],
                ["ht_tachi", "你幫我睇下係邊個係佢哋嘅幕後主腦。"],
            ] },
            { do: "fight", at: "yk_spot", hint: "去登打士街（西）對付{soc_yk}成員", foes: [{ name: "{soc_yk}成員", count: 10, plus: -3 }],
                before: [
                    ["{soc_yk}成員", "你有冇見過呢個人？佢叫{ht_tachi}。"],
                    ["", "（{soc_yk}成員遞出相片）"],
                    P("你唔駛搵喇！我係佢手下，受死啦！"),
                ] },
            { do: "talk", npc: "ht_tachi", hint: "返通菜街搵{ht_tachi}", lines: [
                P("{ht_tachi@short}大哥，我已經打低晒十個{soc_yk}成員喇。"),
                ["ht_tachi", "你….你一打十？"],
                ["ht_tachi", "…….."],
                ["ht_tachi", "雖然呢啲係我嘅私事，但你都咁賣力，我真係好感動。"],
                ["ht_tachi", "我{ht_tachi}冇乜俾到你，唯有升你職當係報答。"],
            ] },
            { do: "promote", rank: 1 },
            { do: "reward", exp: 1000 },
        ],
    },
    {
        id: "orig_ht_3", name: "{soc_ht}：升草頭", giver: "ht_tachi", source: "QEX_04HT 第三話（跑馬地）",
        req: { role: "triad", society: "soc_ht", rank: 1, done: ["orig_ht_2"] },
        steps: [
            { do: "talk", npc: "ht_tachi", lines: [
                ["ht_tachi", "我哋社團入面有個叫{ht_babai}嘅金牌打手，佢近排成日都唔交數俾龍頭，我懷疑佢虧空公款，你幫我去上海街北邊佢屋企查下。"],
            ] },
            { do: "fight", at: "ht_babai_home", hint: "去上海街（北）{ht_babai}屋企查數", foes: [{ name: "{ht_babai}", plus: 2 }],
                before: [
                    ["{ht_babai}", "咦？你咪{ht_tachi@short}隻頭馬？你嚟做乜呀？"],
                    P("{ht_tachi@short}大哥叫我嚟幫龍頭收番啲錢啫，話晒{ht_babai}哥你都係自己人，唔好搞到咁難睇。"),
                    ["{ht_babai}", "哼！你都識話我係金牌打手，我嘅嘢幾時到到你啲合子理？"],
                    ["{ht_babai}", "莫講話你，就算係紅花帥嘅{ht_tachi@short}我都唔會俾面，何況我一直都唔會承認紅花帥呢個職位。"],
                    P("既然係咁，{ht_babai}哥你唔好怪我喇！"),
                ],
                after: [["", "喺{ht_babai}身上搵到一疊公款。"]] },
            { do: "talk", npc: "ht_tachi", hint: "將公款交俾{ht_tachi}", lines: [
                ["", "（將{ht_babai}嘅公款交俾{ht_tachi}）"],
                P("{ht_tachi@short}大哥，呢啲係{ht_babai}身上搵到嘅。"),
                ["ht_tachi", "嗯，做得好！你能夠打得低{ht_babai}証明你都有一定實力，我升你做草頭，負責社團入面嘅訊息傳遞，以後就大把機會升職㗎。"],
                P("{ht_tachi@short}大哥！"),
                ["ht_tachi", "得啦，我知你想講乜，我升得你職當然係信得過你，呢度仲有一把武器，你拎去用啦。"],
            ] },
            { do: "promote", rank: 3 },
            { do: "reward", exp: 2000, items: [["tb_50013", 1]] },
        ],
    },

    // =====================================================================
    // 福義會（原福星）
    // =====================================================================
    {
        id: "orig_lf_1", name: "入會：{soc_lf}", giver: "lf_ngau", source: "QEX_02LF 第一話（佐敦茶餐廳、旺角）",
        req: { role: "citizen" },
        steps: [
            { do: "talk", npc: "lf_ngau", lines: [
                ["lf_ngau", "喂，你呀，係你呀，你行過嚟。"],
                P("咩事呀大佬，我唔識你喎。"),
                ["lf_ngau", "我{lf_ngau}咁出名你都唔識？算數…我而家想搵你入我哋『{soc_lf}』，你入唔入呀？"],
                P("有冇得揀呀大佬？"),
                ["lf_ngau", "有，有『入』同『俾我哋打一身』俾你揀囉。"],
                P("咁…."),
            ] },
            { do: "choose", options: [{ text: "唔入。", goto: "lf1_no" }, { text: "入。" }] },
            { do: "say", lines: [["lf_ngau", "嗯，有志氣。咁你去通菜街搵{lf_mei}啦，佢負責見新加入嘅會員㗎。"]] },
            { do: "talk", npc: "lf_mei", hint: "去通菜街（南）搵{lf_mei}", lines: [
                ["lf_mei", "{lf_ngau}真係…成日亂咁收人，次次都要我執手尾…咁啦，我問你幾條問題，你答到就可以加入『{soc_lf}』喇。"],
                ["lf_mei", "如果有個下晝你行街，有條友走埋嚟撩交打，你會點做？"],
            ] },
            { do: "choose", speaker: "lf_mei", options: [
                { text: "直行直過當睇唔到，因為日光日白郁手易惹皇氣。", lines: [["lf_mei", "好，忍一時風平浪靜，有機會先覆灼都未遲。"]] },
                { text: "即刻打佢一身。", lines: [["lf_mei", "衝動….算啦，下一題。"]] },
            ] },
            { do: "say", lines: [["lf_mei", "第二題，你同人單挑緊，你開始佔下風，你應該點做？"]] },
            { do: "choose", speaker: "lf_mei", options: [
                { text: "扮走佬匿埋，再搵機會突擊。", lines: [["lf_mei", "冇錯，有勇無謀難成大器。"]] },
                { text: "繼續照打，撐到起唔到身為止。", lines: [["lf_mei", "有勇無謀….最後一題。"]] },
            ] },
            { do: "say", lines: [["lf_mei", "最後一題，如果你手下犯大錯，而上頭要追究責任，你會點做？"]] },
            { do: "choose", speaker: "lf_mei", options: [
                { text: "手下犯錯自己都有責任，點都要撐佢，有鑊齊齊孭。" },
                { text: "自己做嘅嘢自己孭番，抽佢出嚟俾上頭執行家法。", goto: "lf1_fail" },
            ] },
            { do: "say", lines: [["lf_mei", "好！忠義待人，無所不能！你有資格加入『{soc_lf}』喇，從而家起你就係我哋嘅會員。"]] },
            { do: "join", society: "soc_lf" },
            { do: "reward", exp: 300, items: [["tb_50003", 1]] },
            { do: "end" },
            { do: "label", name: "lf1_no" },
            { do: "say", lines: [["lf_ngau", "你….算，你走啦。"]] },
            { do: "end", fail: true, text: "你決定做返普通市民" },
            { do: "label", name: "lf1_fail" },
            { do: "say", lines: [["lf_mei", "你太唔成熟喇，你冇資格加入我哋，你走啦。"]] },
            { do: "end", fail: true, text: "{lf_mei}唔收你，再搵{lf_ngau}重新嚟過" },
        ],
    },
    {
        id: "orig_lf_2", name: "{soc_lf}：升合子", giver: "lf_ngau", source: "QEX_04LF 第二話（銅鑼灣、貨櫃碼頭、旺角）",
        req: { role: "triad", society: "soc_lf", rank: 0, done: ["orig_lf_1"] },
        steps: [
            { do: "talk", npc: "lf_ngau", lines: [["lf_ngau", "{lf_small}想搵人幫手偷車，你去幫下佢啦，佢而家喺砵蘭街呀。"]] },
            { do: "talk", npc: "lf_small", hint: "去砵蘭街（北）搵{lf_small}", lines: [
                ["lf_small", "等等等得你嚟都蚊瞓喇，我我我已經自己搞掂咗喇，你同我去去去上海街尾搵人收貨仲仲仲好啦。"],
            ] },
            { do: "talk", npc: "lf_smuggler", hint: "去上海街尾搵走私佬", lines: [
                P("有架ＭＲⅡ想放走，補品落齊，三年車，你收幾錢？"),
                ["lf_smuggler", "四萬有冇問題？"],
                P("ＯＫ，即時帶你去睇。"),
                ["", "（電話響聲）"],
                ["lf_smuggler", "ＯＫ，明白，拜拜。"],
                ["lf_smuggler", "原來你部車係『{soc_hn}』{hn_boss}嘅，佢啲嘢都係掂唔過。"],
                P("超，你唔好驚個頭跌？"),
                ["lf_smuggler", "咁又唔係咁講喇，聽講好多單大嘢都有佢份㗎。"],
                P("算數…"),
            ] },
            { do: "talk", npc: "lf_small", hint: "返砵蘭街搵{lf_small}", lines: [
                ["lf_small", "話話話知佢九哥吖，我{lf_small}唔赦。"],
                P("咁我幫你去講數啦。"),
                ["lf_small", "唔唔唔唔該。"],
            ] },
            { do: "talk", npc: "hn_boss", hint: "去西洋菜南街（北）同{hn_boss}講數", lines: [
                P("你就係{hn_boss}？車就喺我哋度，俾四萬蚊我就可以贖番。"),
                ["hn_boss", "咁你哋即係認偷車啦？你最好即時將架車俾番我哋。"],
                P("無條件贖車？你當我傻㗎？"),
                ["hn_boss", "我勸你唔好玩嘢，我知你係「{soc_lf@short}」嘅人，你唔係要我自己走上嚟搵你大佬呀？"],
                P("嚇我呀？好！我就一把火燒咗架車，睇你上去快定係我放火快！"),
                ["hn_boss", "……"],
                ["hn_boss", "哈，你哋無非都係要錢啫？四萬似乎貴咗啲喎，兩萬點睇呀？"],
                P("好，兩萬就兩萬，聽日你攞定錢喺呢度等，到時我自然會揸架車過嚟。"),
            ] },
            { do: "talk", npc: "lf_small", hint: "返砵蘭街話俾{lf_small}知", lines: [
                P("搞掂晒，兩萬蚊還車。"),
                ["lf_small", "今次發發發達喇！你快啲講埋俾大佬{lf_ngau}知啦！"],
            ] },
            { do: "talk", npc: "lf_ngau", hint: "返茶餐廳搵{lf_ngau}", lines: [
                ["lf_ngau", "阿細同我講咗喇，做得好，你而家就去西洋菜南街搵{lf_cheung}，叫佢揸架車去收錢啦。"],
            ] },
            { do: "talk", npc: "lf_cheung", hint: "去西洋菜南街（登打士街口）搵{lf_cheung}", lines: [
                P("{lf_cheung}！你做乜成身傷晒？"),
                ["lf_cheung", "係….係{soc_hn@short}嘅人無啦啦打我…."],
                P("{soc_hn@short}！？"),
                ["lf_cheung", "佢….佢走咗冇耐，佢向住戲院走….咳咳…."],
                P("你唔駛講喇，我去幫你報仇。"),
            ] },
            { do: "fight", at: "lf_cinema", hint: "去西洋菜南街戲院門口搵打傷{lf_cheung}嘅人", foes: [{ name: "{soc_hn@short}打手" }],
                before: [P("你打傷咗{lf_cheung}咪駛旨意走！"), ["{soc_hn@short}打手", "哼！{soc_hn}！"]] },
            { do: "talk", npc: "lf_ngau", hint: "返茶餐廳搵{lf_ngau}", lines: [
                ["lf_ngau", "{hn_boss}竟然用啲咁嘅手段！真係可惡！"],
                ["lf_ngau", "今次辛苦你喇，你咁為啲兄弟，如果我唔升你職似乎唔係好合理。"],
                ["lf_ngau", "你而家開始就係{soc_lf@short}嘅合子，你記住俾啲心機，將來有好日子過呀。"],
            ] },
            { do: "promote", rank: 1 },
            { do: "reward", exp: 1000 },
        ],
    },
    {
        id: "orig_lf_3", name: "{soc_lf}：升三索", giver: "lf_mei", source: "QEX_02LF 第三話（旺角、佐敦）",
        req: { role: "triad", society: "soc_lf", rank: 1, done: ["orig_lf_2"] },
        steps: [
            { do: "talk", npc: "lf_mei", lines: [
                ["lf_mei", "你嚟得啱喇，我有嘢要搵你幫我去做。"],
                ["lf_mei", "上頭有個秘密命令要{lf_ngau}同其他揸fit人去做，但係內容極之機密，所以我哋將內容分咗三份文件。"],
                ["lf_mei", "我而家將其中一份嘅三個副本俾你，你要搵其他同社嘅兄弟阿東同阿南交換，之後將三份文件交俾你嘅揸fit人{lf_ngau}就得喇。"],
            ] },
            { do: "give", item: "tb_30036", n: 3 },
            { do: "talk", npc: "lf_member_a", hint: "去彌敦道（登打士街口西）搵阿東交換文件", lines: [
                ["lf_member_a", "{lf_mei}姐叫你嚟㗎？嗱，我呢份同你換一份。"],
                ["", "（同阿東交換咗一份文件）"],
            ] },
            { do: "talk", npc: "lf_member_b", hint: "去彌敦道（西邊）搵阿南交換文件", lines: [
                ["lf_member_b", "等咗你好耐喇，快啲換咗佢，皇氣喺附近巡緊。"],
                ["", "（同阿南交換咗一份文件）"],
            ] },
            { do: "talk", npc: "lf_ngau", hint: "將三份文件交俾{lf_ngau}", lines: [
                ["lf_ngau", "哦？有秘密命令呀？睇嚟都幾大件事喎。"],
                ["lf_ngau", "係喇，頭先{lf_mei}叫你返去搵佢喎。"],
            ] },
            { do: "take", item: "tb_30036", n: 3 },
            { do: "talk", npc: "lf_mei", hint: "返通菜街搵{lf_mei}", lines: [
                ["lf_mei", "幾好，今次各個揸fit人都收到命令喇。"],
                ["lf_mei", "今次負責消息傳遞嘅會員全部升晒做三索，希望你哋以後會更加努力。"],
                ["lf_mei", "另外呢度有把武器俾你，你好好地用啦。"],
            ] },
            { do: "promote", rank: 2 },
            { do: "reward", exp: 2000, items: [["tb_50026", 1]] },
        ],
    },

    // =====================================================================
    // 四海幫（原四聯）
    // =====================================================================
    {
        id: "orig_ts_1", name: "入會：{soc_ts}", giver: "ts_man", source: "QEX_02TS 第一話（深水埗、的士高）",
        req: { role: "citizen" },
        steps: [
            { do: "talk", npc: "ts_man", lines: [
                ["ts_man", "我哋『{soc_ts}』係全香港最大社團，有邊個唔驚我哋？唔驚都打到佢驚呀！"],
                ["ts_man", "我好想搵個拍檔同我拍住上打天下，我見你咁大隻一定好掂啦，同我拍住上哩？"],
            ] },
            { do: "choose", options: [{ text: "唔好。", goto: "ts1_no" }, { text: "好。" }] },
            { do: "say", lines: [
                ["ts_man", "你想加入『{soc_ts}』？得，我哋最講求實力，你試下打我吖。"],
                P("我….我點會係{ts_man}哥嘅對手呀…."),
                ["ts_man", "未打過又點知唔得？因為聽人講過我好好打？"],
                ["ts_man", "戇居！跟得我出去蒲仲點會有空間俾你哋諗呢啲嘢？"],
                ["ts_man", "無論對手幾強都好，我哋都要迎擊，直至摧毀所有敵人為止！呢種未清楚勝負而豁出去嘅所為先至係勇！"],
                P("係！我明白喇{ts_man}哥！"),
                ["ts_man", "好，我同你去一個地方，砵蘭街嗰間的士高，跟我嚟。"],
            ] },
            { do: "fight", at: "ts_disco", hint: "去砵蘭街的士高", foes: [{ name: "{st_brawler}" }],
                before: [
                    ["ts_man", "條{st_brawler}咁串，郁佢啦。不過講明先，唔好旨意我會幫你，要贏就要靠自己。"],
                    ["{st_brawler}", "Guys, do you really want to make trouble?"],
                    P("（持住自己大隻恰我….哼！）"),
                    ["{st_brawler}", "Come on! Beat me!"],
                ],
                after: [P("哼！好打啲啦！")] },
            { do: "talk", npc: "ts_man", hint: "返砵蘭街（南）搵{ts_man}", lines: [
                ["ts_man", "打得好！我都希望有你咁嘅手下幫手，我就俾你加入{soc_ts@short}做會員啦。呢把西瓜刀你拎去用。"],
            ] },
            { do: "join", society: "soc_ts" },
            { do: "reward", exp: 300, items: [["tb_50003", 1]] },
            { do: "end" },
            { do: "label", name: "ts1_no" },
            { do: "say", lines: [["ts_man", "哼！你睇唔起我哋『{soc_ts}』呀？你唔好俾我見你再入砵蘭街，如果唔係打你一身！"]] },
            { do: "end", fail: true, text: "你決定做返普通市民" },
        ],
    },
    {
        id: "orig_ts_2", name: "{soc_ts}：升合子", giver: "ts_man", source: "第二話（四聯，油麻地）",
        req: { role: "triad", society: "soc_ts", rank: 0, done: ["orig_ts_1"] },
        steps: [
            { do: "talk", npc: "ts_man", lines: [["ts_man", "今日我約咗{ts_rival}喺砵蘭街北邊傾地盤嘅嘢，我想你試下去講數。"]] },
            { do: "fight", at: "ts_rival_spot", hint: "去砵蘭街（北）同{ts_rival}講數", foes: [{ name: "{ts_rival}", plus: 2 }],
                before: [
                    ["{ts_rival}", "{ts_man}呢？"],
                    P("我就係代{ts_man}哥嚟嘅，我係{soc_ts@short}嘅會員。"),
                    ["{ts_rival}", "哼！{ts_man}真係太睇少我，搵個會員同我傾？我話你知，呢個街口我要硬，你返去同{ts_man}講啦。"],
                    P("{ts_man}哥叫我嚟得，我就唔會空手而回，你就同我打番場，邊個贏咪邊個攞個地盤囉。"),
                    ["{ts_rival}", "哈！你會員嚟㗎咋，同我鬥？"],
                    P("實力唔係同職位成正比嘅，嚟啦！"),
                ],
                after: [P("都叫你咪睇少我㗎啦。")] },
            { do: "talk", npc: "ts_man", hint: "返砵蘭街（南）搵{ts_man}", lines: [
                ["ts_man", "做得好！我果然冇睇錯人，你真係好有潛質，我就升你做合子，等你繼續為社團賣力啦。"],
            ] },
            { do: "promote", rank: 1 },
            { do: "reward", exp: 1000 },
        ],
    },
    {
        id: "orig_ts_3", name: "{soc_ts}：升三索", giver: "ts_man", source: "第三話（四聯，荔枝角運動場）",
        req: { role: "triad", society: "soc_ts", rank: 1, done: ["orig_ts_2"] },
        steps: [
            { do: "talk", npc: "ts_man", lines: [
                ["ts_man", "我收到消息話{gc_s10_1}、{gc_lw}、{gc_s10_2}、{gc_s10_3}、{gc_s10_4}、{gc_s10_5}、{gc_s10_6}、{gc_s10_7}、{gc_s10_8}、{gc_s10_9}十個社團喺上海街空地傾嘢，我怕佢哋聯合喺埋一齊對付其他社團，你去幫我睇下，必要時搵其他兄弟一齊對付佢哋。"],
            ] },
            { do: "fight", at: "ts_meeting", hint: "去上海街空地睇下十個社團搞乜", foes: [{ name: "細社團成員", count: 10, plus: -3 }],
                before: [
                    ["{gc_s10_1}成員", "我諗大家都知今次嚟係為咗咩事啦，我哋幾個社團仔成日俾啲大社團騎住，今次我哋一定要聯合一齊對付其他社團。"],
                    ["{gc_lw}成員", "但係我哋要點做先？淨係得我哋十個人喺度傾冇用嗰喎。"],
                    ["{gc_s10_9}成員", "我認為先向最大嗰幾個社團埋手先。"],
                    ["{gc_s10_8}成員", "但係以{soc_hn@short}、{soc_ty@short}、{soc_ht@short}、{soc_lf@short}同{soc_ts@short}呢五個社團嘅實力咁強，我哋點夠佢哋嚟呀？"],
                    ["{gc_s10_7}成員", "我哋有十個社團嘛！我哋咁多人加埋我又唔信唔可以搶晒佢哋啲地盤！"],
                    ["{gc_s10_6}成員", "咪住先，我哋盲目咁搶反而俾佢哋五個社團同時反擊咋喎。"],
                    ["{gc_s10_5}成員", "咪就係囉，淨係識講打，諗下方法先得㗎！"],
                    ["{gc_s10_7}成員", "喂！你咁講咩意思呀？"],
                    ["{gc_s10_3}成員", "咪嘈啦！未開始對付人就先內訌，咁點搞呀？"],
                    ["{gc_s10_4}成員", "不如咁啦，我哋先定咗其中一個目標先，以聲東擊西分幾邊搶佢地盤，分散佢哋嘅力量囉。"],
                    ["{gc_s10_2}成員", "好提議！五大社團之中，{soc_ts@short}嘅人最冇腦，個個淨係識得打，就由佢哋開始啦！"],
                    ["{gc_s10_1}成員", "好！就決定咁啦！"],
                    P("（果然俾{ts_man}哥估中咗！既然你哋想對付我哋，就等我話你知{soc_ts@short}唔係好欺負啦！）"),
                ] },
            { do: "talk", npc: "ts_man", hint: "返砵蘭街（南）搵{ts_man}", lines: [
                ["ts_man", "做得好！你竟然可以以一敵十，真係得㗎下。"],
                ["ts_man", "我就將你升為三索，等你有多啲機會為社團做嘢。"],
                ["ts_man", "另外呢度有件武器，俾咗你用啦。"],
            ] },
            { do: "promote", rank: 2 },
            { do: "reward", exp: 2000, items: [["tb_40004", 1]] },
        ],
    },
];
