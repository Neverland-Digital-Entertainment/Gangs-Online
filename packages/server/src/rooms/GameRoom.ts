import { Room, Client } from "colyseus";
import { GameState, Player, Item, Enemy } from "./schema/GameState";
import { AttackResult, IPlayerInput, GAME_CONSTANTS, EntityType, getRankTitle, IQuestDef, ChatMessageType, IChatMessage, EVIL_VALUE_CONSTANTS, IPurchaseRequest, IPurchaseResponse, DEATH_CONSTANTS, RUN_SECONDS, normaliseSkills, PROFESSION_RULES, attackRangeOf, loadedAmmo, COMBAT_LEASH } from "@gangs-online/shared";
import { EnemyManager } from "../systems/EnemyManager";
import { ProgressionSystem } from "../systems/ProgressionSystem";
import { LootSystem } from "../systems/LootSystem"; // Phase 8
import { ShopSystem } from "../systems/ShopSystem"; // Phase 9
import { NPCManager } from "../systems/NPCManager"; // Phase 9
import { QuestManager } from "../systems/QuestManager"; // Phase 10
import { QuestBlueprintManager } from "../systems/QuestBlueprintManager"; // Phase 20
import { initializeFirebase } from "../services/FirebaseService"; // Phase 12
import { npcService } from "../services/NPCService"; // Phase 16-2
import { shopService } from "../services/ShopService"; // Phase 16-3
import { purchaseService } from "../services/PurchaseService"; // Phase 16-3
import { savePlayer, loadPlayer } from "../data/persistence"; // Phase 12
import { guildService } from "../services/GuildService"; // Phase 13
import { societyService } from "../services/SocietyService"; // 原裝社團
import { chatService } from "../services/ChatService"; // Phase 13
import { EvilValueSystem } from "../systems/EvilValueSystem"; // Phase 14
import { PrisonSystem } from "../systems/PrisonSystem"; // Phase 14
import { coreSystems } from "../systems/CoreSystemsExtension"; // Phase 21: 武器升級/社團/地盤/組隊
import { initOriginalStats, migrateToOriginal, gainExp, gainFightExp, setFightExpHook, expForKill, allocateStat, combatText,
    playerHitsPlayer, playerHitsEnemy, enemyHitsPlayer, specialHitsPlayer, specialHitsEnemy } from "../systems/OriginalCombat"; // 原裝戰鬥同成長
import { equipItem, unequipItem, useOriginalItem, canCarry, cloneItem, makeOriginalItemById } from "../systems/OriginalItems"; // 原裝物品同裝備
import { onPlayerKill, onNpcKill, PoliceDispatch, becomeSocietyMember, leaveSocietyToCitizen } from "../systems/OriginalLaw"; // 原裝善惡值、通緝、警察出動
import { DangerZoneSystem } from "../systems/OriginalDangerZones"; // 原裝禁區
import { bankDeposit, bankWithdraw, pawnSell, hospitalTreat, TradeManager } from "../systems/OriginalEconomy"; // 原裝銀行、大押、醫院、交易
import { routeOriginalChat, deliverVoicemail } from "../systems/OriginalChat"; // 原裝通訊頻道
import { SocietyFounding } from "../systems/OriginalSocietyFounding"; // 原裝建立社團
import { SocietyWarSystem } from "../systems/OriginalSocietyWar"; // 原裝社團戰
import { ClubhouseSystem } from "../systems/OriginalClubhouse"; // 原裝社團會所
import { UnderworldSystem, giveStarterKit } from "../systems/OriginalUnderworld"; // 原裝追殺令、保護費、六合彩、新手禮物
import { PoliceGmSystem } from "../systems/OriginalPoliceGm"; // 原裝搜身、保釋、放犯、GM 模式
import { JobsSystem } from "../systems/OriginalJobs"; // 原裝搏擊會、速遞、大細、魚蝦蟹
import { OriginalQuestSystem } from "../systems/OriginalQuests"; // 原裝任務（入會、升職…）
import { AmbientNpcSystem } from "../systems/OriginalAmbient"; // 原裝街頭 32 市民 + 32 古惑仔
import { DownlineSystem } from "../systems/OriginalDownline"; // 原裝傳銷（手下）
import { SkillsSystem } from "../systems/OriginalSkills"; // 原裝十二項技能、合成、小遊戲
import { SpecialsSystem, Foe } from "../systems/OriginalSpecials"; // 原裝特技、神打、武館弟子
import { StocksSystem, market } from "../systems/OriginalStocks"; // 原裝股票、入侵
import { VehiclesSystem } from "../systems/OriginalVehicles"; // 原裝汽車
import { TransportSystem } from "../systems/OriginalTransport"; // 原裝地鐵、巴士、的士
import { HousingSystem } from "../systems/OriginalHousing"; // 原裝房屋
import { ShopsSystem, boxItems, boxDeposit, boxWithdraw, normaliseAmmo } from "../systems/OriginalShops"; // 原裝商店、黑市、保險箱

/** 自動戰鬥判射程留少少位：雙方都郁緊，位置會差少少 */
const RANGE_GRACE = 0.5;

/** 喺車入面做唔到嘅嘢（要落車先） */
const NOT_IN_CAR = new Set([
    "move", "set_position", "attack", "interact", "pickup", "buy", "openShop", "purchase", "bankDeposit", "bankWithdraw", "pawnSell", "hospitalTreat",
    "craft", "trainStart", "shopBuy", "blackMarketCode", "blackMarketEnter", "safeBox", "safeDeposit", "safeWithdraw", "tradeRequest", "tradeRespond",
    "clubhouseEnter", "clubhouseRent", "clubhouseDeployGuard", "fightClubJoin", "courierAccept", "sicBo", "fishPrawnCrab", "fortuneDraw", "frisk",
    "prisonBail", "prisonRelease", "protectionCollect", "bountyIssue", "bountyTake", "guardDeploy", "warJoin", "warAssault", "warRevive",
    "carBuy", "carSell", "carTune", "carLook", "ride", "hackStart", "special", "moveLearn", "spiritPray",
    "estateBuy", "estateBuyResale", "estateSell", "estateQuickSell", "homeView", "homeShop", "homePassword", "homeEnter", "homeLock", "homeKeyCopy",
]);

export class GameRoom extends Room<GameState> {
    maxClients = 50;
    // 已經倒地、等緊喺醫院重生嘅玩家（避免重複處理死亡）
    private pendingRespawns = new Set<string>();
    // PvP 先出手記錄：「被打者|出手者」→ 到期時間；被打者反殺出手者算自衛
    private aggressions = new Map<string, number>();
    private policeDispatch!: PoliceDispatch;
    private dangerZones!: DangerZoneSystem;
    private trades!: TradeManager;
    private founding!: SocietyFounding;
    private wars!: SocietyWarSystem;
    private clubhouse!: ClubhouseSystem;
    private underworld!: UnderworldSystem;
    private policeGm!: PoliceGmSystem;
    private jobs!: JobsSystem;
    private origQuests!: OriginalQuestSystem;
    private ambient!: AmbientNpcSystem;
    private downline!: DownlineSystem;
    private skills!: SkillsSystem;
    private specials!: SpecialsSystem;
    private stocks!: StocksSystem;
    private vehicles!: VehiclesSystem;
    private transport!: TransportSystem;
    private shops = new ShopsSystem();
    private housing!: HousingSystem;
    private lastPoliceTick = 0;
    private enemyManager!: EnemyManager; // 敵人管理系統
    private progressionSystem!: ProgressionSystem; // 進度系統 (Phase 7)
    private lootSystem!: LootSystem; // 戰利品系統 (Phase 8)
    private shopSystem!: ShopSystem; // 商店系統 (Phase 9)
    private npcManager!: NPCManager; // NPC 管理系統 (Phase 9)
    private questManager!: QuestManager; // 任務管理系統 (Phase 10)
    private questBlueprintManager!: QuestBlueprintManager; // 藍圖任務管理系統 (Phase 20)
    private evilValueSystem!: EvilValueSystem; // 罪惡值系統 (Phase 14)
    private prisonSystem!: PrisonSystem; // 監獄系統 (Phase 14)

    onCreate(options: any) {
        console.log("Gangs Online: Room Created");
        this.setState(new GameState());

        // 喺車入面：有啲嘢要落車先做得
        const listen = this.onMessage.bind(this) as (type: string, cb: (client: Client, msg: any) => void) => unknown;
        (this as any).onMessage = (type: string, cb: (client: Client, msg: any) => void) => listen(type, !NOT_IN_CAR.has(type) ? cb : (client, msg) => {
            const p = this.state.players.get(client.sessionId);
            if (!p || !this.vehicles.inCar(p)) return cb(client, msg);
            if (p.driving && type !== "move" && type !== "set_position") client.send("notification", "落車先");
        });

        // Phase 12: 初始化 Firebase
        initializeFirebase();

        // 初始化敵人管理系統
        this.enemyManager = new EnemyManager(this.state.enemies, this.state.players);
        this.enemyManager.initialize();

        // 初始化進度系統 (Phase 7)
        this.progressionSystem = new ProgressionSystem();

        // 初始化戰利品系統 (Phase 8)
        this.lootSystem = new LootSystem(this);

        // 初始化商店系統 (Phase 9)
        this.shopSystem = new ShopSystem();

        // 初始化 NPC 管理系統 (Phase 9, Phase 14: 從 Firebase 載入)
        this.npcManager = new NPCManager(this.state.enemies);
        // 原裝：通緝或善惡值 ≤ −1000 就派警察
        this.policeDispatch = new PoliceDispatch(this.state.enemies, this.state.players);
        this.npcManager.policeTargetOf = (id) => this.policeDispatch.targetOf(id);
        // NPC 初始化是非同步的，使用 Promise 鏈確保順序初始化
        this.initializeAsyncSystems();

        // 初始化任務管理系統 (Phase 10)
        this.questManager = new QuestManager();
        // 任務 NPC 現在從 Firebase 載入，不需要手動生成

        // 初始化藍圖任務管理系統 (Phase 20)
        this.questBlueprintManager = new QuestBlueprintManager();

        // 初始化罪惡值系統 (Phase 14)
        this.evilValueSystem = new EvilValueSystem();

        // 初始化監獄系統 (Phase 14)
        this.prisonSystem = new PrisonSystem(this.evilValueSystem);

        // 原裝建立社團
        this.founding = new SocietyFounding(this.state.players, () => this.clients,
            (text) => this.broadcast("chat", { sessionId: "SYSTEM", text }));

        // 原裝傳銷：手下打鬥經驗上線分成；唔喺線嘅上線每 30 秒寫入數據庫
        this.downline = new DownlineSystem(this.state.players, () => this.clients);
        this.skills = new SkillsSystem({
            players: this.state.players,
            clientOf: (sid) => this.clients.find((c) => c.sessionId === sid),
            delay: (fn, ms) => { this.clock.setTimeout(fn, ms); },
        });
        this.clock.setInterval(() => this.skills.tick(), 1000);
        // 原裝特技、神打、武館弟子
        this.specials = new SpecialsSystem({
            players: this.state.players, enemies: this.state.enemies,
            clientOf: (sid) => this.clients.find((c) => c.sessionId === sid),
            broadcast: (type, msg) => this.broadcast(type, msg),
            delay: (fn, ms) => { this.clock.setTimeout(fn, ms); },
            gain: (p, id, n) => this.skills.gain(p, id, n),
            strike: (p, f, power, n) => {
                if (f.kind === "player") this.dealDamage(p, f.p, specialHitsPlayer(p, f.p, power, n));
                else this.resolveEnemyHit(p, f.e, specialHitsEnemy(p, f.e, power, n));
            },
            fire: (p, targetId) => this.fireRound(p, targetId),
            foes: (p) => this.foesAround(p),
        });
        this.specials.spawnDisciples();
        this.clock.setInterval(() => this.specials.tick(), 1000);
        // 原裝股票、入侵
        void market.load();
        this.stocks = new StocksSystem({
            clientOf: (sid) => this.clients.find((c) => c.sessionId === sid),
            gain: (p, id, n) => this.skills.gain(p, id, n),
            jail: (p) => this.prisonSystem.sendToPrison(p),
            announce: (text) => this.broadcast("chat", { sessionId: "SYSTEM", text }),
        });
        // 原裝汽車、公共交通
        this.vehicles = new VehiclesSystem({
            players: this.state.players, cars: this.state.cars,
            send: (p, type, msg) => this.clients.find((c) => c.sessionId === p.sessionId)?.send(type, msg),
        });
        this.transport = new TransportSystem({
            players: this.state.players,
            broadcast: (type, msg) => this.broadcast(type, msg),
            delay: (fn, ms) => { this.clock.setTimeout(fn, ms); },
        });
        setFightExpHook((pl, amount) => this.downline.onFightExp(pl, amount));
        this.clock.setInterval(() => { void this.downline.flush(); }, 30_000);

        // 原裝搏擊會、速遞公司、大細、魚蝦蟹
        this.jobs = new JobsSystem(this.state.players, this.state.enemies,
            (pl, type, msg) => this.clients.find((c) => c.sessionId === pl.sessionId)?.send(type, msg),
            (type, msg) => this.broadcast(type, msg));

        // 原裝任務（入會、升職…）：任務 NPC 開服就企喺固定位
        this.origQuests = new OriginalQuestSystem(this.state.players, this.state.enemies,
            (pl, type, msg) => this.clients.find((c) => c.sessionId === pl.sessionId)?.send(type, msg),
            (type, msg) => this.broadcast(type, msg),
            { removed: (p, i) => coreSystems.weaponEnhance.onInventoryRemoved(p, i), hold: (id, on) => this.ambient?.hold(id, on), pause: (id, ms) => this.ambient?.pause(id, ms) });
        this.origQuests.spawnNpcs();

        // 原裝街頭 NPC：32 市民 + 32 古惑仔，沿行人路行
        this.ambient = new AmbientNpcSystem(this.state.enemies, this.state.players);
        this.ambient.spawnAll();

        // 原裝搜身、保釋、放犯、GM 模式
        this.policeGm = new PoliceGmSystem({
            players: this.state.players,
            clients: () => this.clients,
            release: (p) => {
                this.prisonSystem.releasePlayer(p);
                this.broadcast("teleport", { sessionId: p.sessionId, x: p.x, z: p.z });
            },
            teleport: (p, x, z) => { p.x = x; p.z = z; this.broadcast("teleport", { sessionId: p.sessionId, x, z }); },
            onItemRemoved: (p, i) => coreSystems.weaponEnhance.onInventoryRemoved(p, i),
        });

        // 原裝追殺令、收保護費、六合彩
        this.underworld = new UnderworldSystem(this.state.players, this.state.enemies,
            (text) => this.broadcast("chat", { sessionId: "SYSTEM", text }));
        this.underworld.setNotifier((pl, text) => this.clients.find((c) => c.sessionId === pl.sessionId)?.send("notification", text));
        void this.underworld.load();

        // 原裝社團會所
        this.clubhouse = new ClubhouseSystem(this.state.players, this.state.enemies, (type, msg) => this.broadcast(type, msg));

        // 原裝社團戰
        this.wars = new SocietyWarSystem({
            players: this.state.players,
            clients: () => this.clients,
            territory: coreSystems.territory,
            clubhouse: this.clubhouse,
            announce: (text) => this.broadcast("chat", { sessionId: "SYSTEM", text }),
            teleport: (p, x, z) => { p.x = x; p.z = z; this.broadcast("teleport", { sessionId: p.sessionId, x, z }); },
            sendToHospital: (p) => this.respawnAtHospital(p),
            sendToPrison: (p, ms) => this.prisonSystem.sendToPrison(p, ms),
        });

        // 原裝交易
        this.trades = new TradeManager(this.state.players, (sid) => this.clients.find((c) => c.sessionId === sid),
            (p, i) => coreSystems.weaponEnhance.onInventoryRemoved(p, i));

        // 原裝房屋
        this.housing = new HousingSystem({
            players: this.state.players,
            send: (p, type, msg) => this.clients.find((c) => c.sessionId === p.sessionId)?.send(type, msg),
            teleport: (p, x, z) => { p.x = x; p.z = z; this.broadcast("teleport", { sessionId: p.sessionId, x, z }); },
            onItemRemoved: (p, i) => coreSystems.weaponEnhance.onInventoryRemoved(p, i),
            persist: (p) => { if (p.firebaseUid) void savePlayer(p, p.firebaseUid); },
        });

        // 原裝禁區：定時轉，有警察把守，入去被捕
        this.dangerZones = new DangerZoneSystem(this.state, this.prisonSystem, () => this.clients,
            (text) => this.broadcast("chat", { sessionId: "SYSTEM", text }));

        // 設置 NPC Manager 的引用 (Phase 14)
        this.npcManager.setReferences(
            this.state.players,
            this.evilValueSystem,
            this.prisonSystem
        );

        // 設置 AI 更新迴圈（每 50ms 執行一次 = 20 FPS）
        this.setSimulationInterval((deltaTime) => {
            this.enemyManager.update(deltaTime);
            this.vehicles.tick(deltaTime); // 原裝汽車

            // Phase 21: 地盤守衛 AI / 練功模式重生
            coreSystems.update();
            this.clubhouse.update(); // 原裝會所：離開判定、攻會所守衛 AI
            this.policeGm.update(); // 原裝 GM 無敵
            this.jobs.update(); // 原裝搏擊會對手、速遞送貨
            this.origQuests.update(); // 原裝任務：行到地點、任務敵人 AI
            this.ambient.update(); // 原裝街頭 NPC 行路、重生

            // 原裝警察出動（每秒一次）
            const nowMs = Date.now();
            if (nowMs - this.lastPoliceTick >= 1000) {
                this.lastPoliceTick = nowMs;
                this.policeDispatch.tick(nowMs);
                this.dangerZones?.tick(nowMs);
                this.tickRunning();
                this.tickPoliceSalary(nowMs);
                void this.founding.tick(nowMs);
                this.wars.tick(nowMs);
                this.underworld.tick(nowMs);
                this.shops.tick(this.state.players);
                this.housing.tick(); // 收樓款、俾人搬走咗嘅玩家
                market.tick(nowMs);
            }

            // 死亡總掣：任何死因（PvP、敵人、守衛、巡邏 AI…）HP 跌到 0 都會喺呢度處理，
            // 唔使每條攻擊路徑自己排重生
            this.state.players.forEach((player) => {
                if (player.hp <= 0 && !player.inPrison && !this.pendingRespawns.has(player.sessionId)) {
                    this.handlePlayerDeath(player);
                }
            });

            // Phase 14: 警察 AI 更新
            this.npcManager.updatePoliceAI(deltaTime);
            // 被遠程武器打緊嘅敵人追埋嚟（要排喺所有 AI 之後）
            this.chaseShooters();

            // Phase 14: 監獄釋放檢查
            this.state.players.forEach((player) => {
                if (this.prisonSystem.canBeReleased(player)) {
                    this.prisonSystem.releasePlayer(player);
                    const client = this.clients.find((c) => c.sessionId === player.sessionId);
                    if (client) {
                        client.send("notification", "你已經服完刑期，重獲自由！");
                        client.send("prisonRelease", {});
                    }
                }
            });

            // Phase 14: 清理死亡的市民 NPC
            // 街頭 NPC（_amb_）由 AmbientNpcSystem 自己重生
            const deadNPCs = this.npcManager.removeDeadNPCs().filter((id) => !id.includes("_amb_"));
            deadNPCs.forEach(() => {
                // 1 分鐘後重生市民
                this.clock.setTimeout(() => {
                    this.npcManager.respawnCitizen();
                }, 60000);
            });
        });

        // Handle Movement
        this.onMessage("move", (client, input: IPlayerInput) => {
            const player = this.state.players.get(client.sessionId);
            if (player && player.hp > 0) { // Can only move if alive
                // Phase 14: 檢查監獄移動限制
                if (player.inPrison) {
                    if (!this.prisonSystem.validatePrisonMovement(player, input.x, input.z)) {
                        client.send("notification", "你還在監獄裡，不能離開！");
                        return;
                    }
                }
                const to = player.home ? this.housing.clamp(player, input.x, input.z) : input;
                player.x = to.x;
                player.z = to.z;
            }
        });

        // 原裝：分配能力點數 { stat: "str"|"sta"|"sc"|"parry"|"force", amount }
        this.onMessage("allocateStat", (client, input: { stat: string; amount: number }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            const err = allocateStat(player, input?.stat, input?.amount ?? 1);
            if (err) client.send("notification", err);
        });

        // 原裝裝備：背包第 index 件裝上身（同位有嘢就互換）
        this.onMessage("equipItem", (client, input: { index: number }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0) return;
            const err = equipItem(player, input?.index, (i) => coreSystems.weaponEnhance.onInventoryRemoved(player, i));
            client.send("notification", err ?? "已經裝備");
        });

        // 原裝裝備：卸下某個裝備位，放返入背包
        this.onMessage("unequipItem", (client, input: { slot: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            const err = unequipItem(player, input?.slot);
            if (err) client.send("notification", err);
        });

        // 原裝：丟棄背包第 index 件，放落地（任何人可以執）
        this.onMessage("dropItem", (client, input: { index: number }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0) return;
            const it = player.inventory.at(input?.index);
            if (!it) return;
            const dropped = cloneItem(it);
            player.inventory.deleteAt(input.index);
            coreSystems.weaponEnhance.onInventoryRemoved(player, input.index);
            this.lootSystem.dropLoot(player.x, player.z, dropped, DEATH_CONSTANTS.DROP_LIFETIME_MS);
            client.send("notification", `丟咗 ${dropped.name}`);
        });

        // 原裝行／跑：{ on: boolean }；冇氣跑唔到
        this.onMessage("setRun", (client, input: { on: boolean }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            if (input?.on && player.vp <= 0) { client.send("notification", "冇氣，跑唔到"); return; }
            player.running = !!input?.on;
        });

        // ===== 原裝經濟：銀行、大押、醫院（要行近設施）=====
        const econ = (name: string, fn: (p: Player, input: any) => string) =>
            this.onMessage(name, (client, input: any) => {
                const player = this.state.players.get(client.sessionId);
                if (!player || player.hp <= 0 || player.inPrison) return;
                const text = fn(player, input);
                if (text) client.send("notification", text);
            });
        econ("bankDeposit", (p, i) => bankDeposit(p, i?.amount));
        econ("bankWithdraw", (p, i) => bankWithdraw(p, i?.amount));
        econ("pawnSell", (p, i) => pawnSell(p, i?.index, (idx) => coreSystems.weaponEnhance.onInventoryRemoved(p, idx)));
        econ("hospitalTreat", (p, i) => hospitalTreat(p, i?.id));

        // ===== 原裝技能、合成、小遊戲 =====
        this.onMessage("skills", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (player) this.skills.send(player);
        });
        econ("craft", (p, i) => this.skills.craft(p, i, (idx) => coreSystems.weaponEnhance.onInventoryRemoved(p, idx)));
        const train = (name: string, fn: (p: Player, input: any) => void) =>
            this.onMessage(name, (client, input: any) => {
                const player = this.state.players.get(client.sessionId);
                if (player && player.hp > 0 && !player.inPrison) fn(player, input);
            });
        train("trainStart", (p, i) => this.skills.trainStart(p, i?.skill));
        train("trainAnswer", (p, i) => this.skills.trainAnswer(p, i?.answer));
        train("trainQuit", (p) => this.skills.trainQuit(p));

        // ===== 原裝特技、神打 =====
        this.onMessage("specials", (client) => { const p = this.state.players.get(client.sessionId); if (p) this.specials.send(p); });
        econ("special", (p, i) => this.specials.use(p, i?.id));
        econ("moveLearn", (p, i) => this.specials.learn(p, i?.id));
        train("moveSlot", (p, i) => this.specials.setSlot(p, i?.slot, i?.id));
        econ("spiritPray", (p, i) => this.specials.pray(p, i?.id, (idx) => coreSystems.weaponEnhance.onInventoryRemoved(p, idx)));

        // ===== 原裝股票、入侵 =====
        train("stockList", (p) => this.stocks.list(p));
        econ("stockBuy", (p, i) => this.stocks.trade(p, true, i?.id, i?.lots));
        econ("stockSell", (p, i) => this.stocks.trade(p, false, i?.id, i?.lots));
        econ("hackStart", (p) => this.stocks.hackStart(p));
        train("hackAnswer", (p, i) => this.stocks.hackAnswer(p, i?.hits));
        econ("hackChoose", (p, i) => this.stocks.hackChoose(p, i?.id, i?.up));

        // ===== 原裝汽車、公共交通 =====
        train("garage", (p) => this.vehicles.garage(p));
        econ("carBuy", (p, i) => this.vehicles.buy(p, i?.model, i?.color));
        econ("carSell", (p, i) => this.vehicles.sell(p, i?.uid));
        econ("carTune", (p, i) => this.vehicles.tune(p, i?.uid, i?.part));
        econ("carLook", (p, i) => this.vehicles.look(p, i?.uid, i?.part, i?.option));
        econ("carTakeOut", (p, i) => this.vehicles.takeOut(p, i?.uid));
        econ("carStore", (p) => this.vehicles.store(p));
        econ("carExit", (p) => this.vehicles.exit(p));
        econ("carEnter", (p) => this.vehicles.enter(p));
        train("drive", (p, i) => this.vehicles.drive(p, i?.x, i?.z));
        econ("ride", (p, i) => this.transport.ride(p, i));

        // ===== 原裝商店、黑市、保險箱 =====
        econ("shopBuy", (p, i) => this.shops.buy(p, i?.shop, i?.baseId, i?.qty));

        // ===== 原裝房屋 =====
        train("estateInfo", (p) => this.housing.estate(p));
        const estate = (name: string, fn: (p: Player, i: any) => string) => econ(name, (p, i) => { const text = fn(p, i); this.housing.estate(p); return text; });
        estate("estateBuy", (p, i) => this.housing.buy(p, i?.building));
        estate("estateBuyResale", (p, i) => this.housing.buyResale(p, i?.flat, i?.price));
        estate("estateSell", (p, i) => this.housing.list(p, i?.flat, i?.price));
        estate("estateQuickSell", (p, i) => this.housing.quickSell(p, i?.flat));
        econ("homeView", (p, i) => this.housing.view(p, i));
        econ("homeShop", (p, i) => this.housing.shop(p, i?.id));
        train("homeLobby", (p, i) => this.housing.lobby(p, i?.building));
        econ("homePassword", (p, i) => this.housing.password(p, i?.building, i?.code));
        econ("homeEnter", (p, i) => this.housing.enter(p, i?.flat));
        econ("homeLeave", (p) => this.housing.leave(p));
        econ("homeLock", (p, i) => this.housing.changeLock(p, i?.flat));
        econ("homeKeyCopy", (p, i) => this.housing.copyKey(p, i?.targetId, i?.flat));
        econ("homeDecor", (p, i) => this.housing.decor(p, i));
        train("homeCabinet", (p, i) => this.housing.sendCabinet(p, i?.kind === "shoes" ? "shoes" : "clothes"));
        econ("homeCabinetUse", (p, i) => this.housing.cabinet(p, i));
        this.onMessage("blackMarketCode", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0 || player.inPrison) return;
            const r = this.shops.buyCode(player);
            client.send("notification", r.text);
            if (r.code) client.send("blackMarketCode", { code: r.code, until: r.until });
        });
        this.onMessage("blackMarketEnter", (client, i: any) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0 || player.inPrison) return;
            client.send("notification", this.shops.enter(player, i?.code));
            client.send("blackMarketDoor", { inside: this.shops.isInside(player) });
        });
        const sendBox = (client: Client, p: Player) => client.send("safeBox", { items: boxItems(p) });
        this.onMessage("safeBox", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (player) sendBox(client, player);
        });
        const boxMsg = (name: string, fn: (p: Player, index: unknown) => string) =>
            this.onMessage(name, (client, i: any) => {
                const player = this.state.players.get(client.sessionId);
                if (!player || player.hp <= 0 || player.inPrison) return;
                client.send("notification", fn(player, i?.index));
                sendBox(client, player);
            });
        boxMsg("safeDeposit", (p, i) => boxDeposit(p, i, (idx) => coreSystems.weaponEnhance.onInventoryRemoved(p, idx)));
        boxMsg("safeWithdraw", (p, i) => boxWithdraw(p, i));
        if (process.env.ENABLE_TEST_TOOLS === "true" || process.env.NODE_ENV !== "production") {
            // 測試：攞錢、攞指定原裝物品
            this.onMessage("testGive", (client, i: { money?: number; items?: string[] }) => {
                const player = this.state.players.get(client.sessionId);
                if (!player) return;
                if (i?.money) player.money = Math.max(0, player.money + Math.floor(i.money));
                for (const id of (i?.items ?? []).slice(0, 50)) { const it = makeOriginalItemById(id); if (it) player.inventory.push(it); }
            });
            // 測試：清走入侵冷卻
            this.onMessage("testHackReady", (client) => { const p = this.state.players.get(client.sessionId); if (p) this.stocks.resetCooldown(p); });
            // 測試：直接學特技、儲滿特技棒
            this.onMessage("testSpecial", (client, i: any) => { const p = this.state.players.get(client.sessionId); if (p) this.specials.testSet(p, i); });
            // 測試：直接設定技能等級
            this.onMessage("testSkill", (client, i: { id: string; lv: number }) => {
                const player = this.state.players.get(client.sessionId);
                if (!player) return;
                player.skills = normaliseSkills({ ...player.skills, [String(i?.id)]: { lv: i?.lv, exp: 0 } });
                this.skills.send(player);
            });
        }

        // ===== 原裝交易 =====
        const tradeMsg = (client: Client, err: string | null) => { if (err) client.send("notification", err); };
        this.onMessage("tradeRequest", (client, i: any) => tradeMsg(client, this.trades.request(client.sessionId, String(i?.targetId))));
        this.onMessage("tradeRespond", (client, i: any) => tradeMsg(client, this.trades.respond(client.sessionId, String(i?.fromId), !!i?.accept)));
        this.onMessage("tradeOffer", (client, i: any) => tradeMsg(client, this.trades.offer(client.sessionId, i?.items, i?.money)));
        this.onMessage("tradeLock", (client) => this.trades.lock(client.sessionId));
        this.onMessage("tradeConfirm", (client) => tradeMsg(client, this.trades.confirm(client.sessionId)));
        this.onMessage("tradeCancel", (client) => this.trades.cancel(client.sessionId));

        // Phase 15: Handle set_position (客戶端載入地圖後設定起始位置)
        this.onMessage("set_position", (client, input: { x: number; z: number }) => {
            const player = this.state.players.get(client.sessionId);
            if (player) {
                console.log(`📍 [Phase 15] Setting player ${client.sessionId} position to (${input.x.toFixed(1)}, ${input.z.toFixed(1)})`);
                const to = this.housing.moved(player, input.x, input.z);
                player.x = to.x;
                player.z = to.z;
            }
        });

        // Handle Attack (支援攻擊玩家或敵人) - Phase 14: 增加紅名系統, Phase 15: 移除安全區檢查
        this.onMessage("attack", (client, payload: { targetId: string; type: EntityType }) => {
            const attacker = this.state.players.get(client.sessionId);

            if (!attacker || attacker.hp <= 0) {
                console.log(`❌ Attack failed: attacker not found or dead`);
                return; // 攻擊者不存在或已死亡
            }

            // Phase 14: 檢查是否在監獄中
            if (attacker.inPrison) {
                client.send("notification", "你在監獄裡不能攻擊！");
                return;
            }
            if (attacker.home) { client.send("notification", "屋企入面唔好打交"); return; }


            if (payload.type === "player") {
                // 攻擊玩家（PVP）
                this.handlePlayerVsPlayer(client, attacker, payload.targetId);
            } else if (payload.type === "enemy") {
                // 診斷：檢查敵人是否存在
                const enemy = this.state.enemies.get(payload.targetId);
                if (!enemy) {
                    console.log(`❌ Attack failed: enemy ${payload.targetId} not found on server!`);
                    console.log(`Current enemies:`, Array.from(this.state.enemies.keys()));
                    return;
                }

                // Phase 21: 地盤守衛攻擊規則（保護期檢查）
                if (coreSystems.isGuard(payload.targetId)) {
                    const blocked = coreSystems.canAttackGuard(attacker, payload.targetId);
                    if (blocked) {
                        client.send("notification", blocked);
                        return;
                    }
                    this.handlePlayerVsEnemy(client, attacker, payload.targetId);
                    return;
                }

                // 原裝：打市民同一般敵人一樣自動戰鬥；殺咗先扣善惡值同通緝（見 onNpcKill）

                // Phase 9: 檢查是否攻擊商店或任務 NPC（不能攻擊）
                // （原裝任務 NPC、有口信嘅人唔喺 npcManager 度，直接睇實體）
                const npcType = enemy.type === "npc" ? enemy.npcType : "";
                if (npcType === "shop" || npcType === "quest") {
                    client.send("notification", `唔好打${enemy.name.replace(/（.*）$/, "")}！佢係好人嚟㗎！`);
                    return;
                }

                // 原裝：打警察同樣自動戰鬥（警察會還手）；殺咗善惡值 −50、通緝

                console.log(`✅ Attacking enemy ${payload.targetId}, HP: ${enemy.hp}/${enemy.maxHp}`);
                // 攻擊敵人（PVE） - Phase 10: 傳入 client 用於任務更新
                this.handlePlayerVsEnemy(client, attacker, payload.targetId);
            }
        });

        // --- Phase 13: Enhanced Chat Handler with Channels ---
        this.onMessage("chat", (client, payload: { text: string; type?: ChatMessageType; targetId?: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;

            // 支援舊格式（純字串）和新格式（物件）
            const text = typeof payload === "string" ? payload : payload.text;
            const chatType: ChatMessageType = typeof payload === "string" ? "GLOBAL" : (payload.type || "GLOBAL");
            const targetId = typeof payload === "string" ? undefined : payload.targetId;

            // 原裝 GM 模式指令、禁言
            if (this.policeGm.handleCommand(player, client, text)) return;
            if (this.policeGm.isMuted(player)) { client.send("notification", "你被禁言緊，用唔到任何頻道"); return; }

            // 原裝通訊頻道：直接對話（附近）、/p 電話、/w 對講機、/s 衛星 $50、/r 謠言 $500、/gm
            if (routeOriginalChat({ players: this.state.players, clients: () => this.clients,
                broadcast: (m) => this.broadcast("chat", m) }, client, player, text, chatType)) {
                return;
            }

            const chatMessage: IChatMessage = {
                senderId: player.firebaseUid || client.sessionId,
                senderName: player.name,
                text: text,
                type: chatType,
                targetId: targetId,
                timestamp: Date.now()
            };

            // 根據頻道類型廣播
            switch (chatType) {
                case "GLOBAL":
                    // 全服廣播
                    this.broadcast("chat", {
                        sessionId: client.sessionId,
                        text: text,
                        type: "GLOBAL",
                        senderName: player.name
                    });
                    break;

                case "GUILD":
                    // 幫會頻道：只廣播給同幫會成員
                    if (player.guildId) {
                        this.clients.forEach((c) => {
                            const p = this.state.players.get(c.sessionId);
                            if (p && p.guildId === player.guildId) {
                                c.send("chat", {
                                    sessionId: client.sessionId,
                                    text: text,
                                    type: "GUILD",
                                    senderName: player.name
                                });
                            }
                        });
                    }
                    break;

                case "PRIVATE":
                    // 私聊：只發送給目標玩家和自己
                    if (targetId) {
                        const targetClient = this.clients.find((c) => {
                            const p = this.state.players.get(c.sessionId);
                            return p && (p.firebaseUid === targetId || c.sessionId === targetId);
                        });
                        if (targetClient) {
                            targetClient.send("chat", {
                                sessionId: client.sessionId,
                                text: text,
                                type: "PRIVATE",
                                senderName: player.name
                            });
                        }
                        // 也發送給自己
                        client.send("chat", {
                            sessionId: client.sessionId,
                            text: text,
                            type: "PRIVATE",
                            senderName: player.name
                        });
                    }
                    break;
            }

            // 儲存到 Firebase（非同步，不阻塞）
            chatService.saveMessage(chatMessage);
        });

        // --- Phase 13: Guild Handlers ---
        // 原裝建立社團：Lv70 籌組 → 24 小時內 20 人支持 → 時間到先結算（見 OriginalSocietyFounding）
        this.onMessage("createGuild", (client, payload: { name: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            const err = this.founding.start(player, payload?.name);
            client.send("notification", err ?? `開始籌組「${payload?.name}」，等人支持`);
        });
        // 原裝社團戰：約戰、取消、投票、否戰後攻會所、參戰、急救
        const warPlayer = (client: Client) => this.state.players.get(client.sessionId);
        this.onMessage("warList", async (client) => {
            const p = warPlayer(client);
            if (p) client.send("warList", await this.wars.list(p));
        });
        this.onMessage("warDeclare", async (client, payload: { territoryId: string; battlefieldId: string }) => {
            const p = warPlayer(client);
            if (p) client.send("notification", await this.wars.declare(p, payload?.territoryId, payload?.battlefieldId));
        });
        this.onMessage("warCancel", async (client, payload: { warId: string }) => {
            const p = warPlayer(client);
            if (p) client.send("notification", await this.wars.cancel(p, payload?.warId));
        });
        this.onMessage("warVote", (client, payload: { warId: string; accept: boolean }) => {
            const p = warPlayer(client);
            if (p) client.send("notification", this.wars.vote(p, payload?.warId, !!payload?.accept));
        });
        this.onMessage("warAssault", async (client, payload: { warId: string; yes: boolean }) => {
            const p = warPlayer(client);
            if (p) client.send("notification", await this.wars.assault(p, payload?.warId, !!payload?.yes));
        });
        this.onMessage("warJoin", (client, payload: { warId: string; join: boolean }) => {
            const p = warPlayer(client);
            if (p) client.send("notification", this.wars.join(p, payload?.warId, !!payload?.join));
        });
        this.onMessage("warRevive", (client, payload: { targetId: string }) => {
            const p = warPlayer(client);
            if (!p) return;
            const target = String(payload?.targetId);
            client.send("notification", this.skills.revive(p, target, () => this.wars.canRevive(p, target), () => this.wars.revive(p, target)));
        });
        if (process.env.ENABLE_TEST_TOOLS === "true" || process.env.NODE_ENV !== "production") {
            this.onMessage("testWarAdvance", () => this.wars.testAdvance());
        }

        // 原裝傳銷：徵召手下、答應、會所秘書處攞手下經驗
        this.onMessage("downlineInvite", (client, m: { targetId: string }) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", this.downline.invite(p, m?.targetId));
        });
        this.onMessage("downlineRespond", async (client, m: { fromId: string; accept: boolean }) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", await this.downline.respond(p, m?.fromId, !!m?.accept));
        });
        this.onMessage("downlineCollect", (client) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", this.downline.collect(p));
        });

        // 原裝搏擊會、速遞公司、大細、魚蝦蟹
        const job = (client: Client, run: (p: Player) => string) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", run(p));
        };
        this.onMessage("fightClubJoin", (client) => job(client, (p) => this.jobs.fightClubJoin(p)));
        // 原裝求簽
        this.onMessage("fortuneDraw", (client) => {
            const p = this.state.players.get(client.sessionId);
            if (!p) return;
            const r = this.jobs.drawFortune(p);
            client.send("notification", r.text);
            if (r.lot) client.send("fortuneResult", r.lot);
        });
        this.onMessage("fightClubContinue", (client, m: { yes: boolean }) => job(client, (p) => this.jobs.fightClubContinue(p, !!m?.yes)));
        this.onMessage("courierList", (client) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("courierList", this.jobs.courierList(p));
        });
        this.onMessage("courierAccept", (client, m: { index: number }) => job(client, (p) => this.jobs.courierAccept(p, m?.index)));
        this.onMessage("courierCancel", (client) => job(client, (p) => this.jobs.courierCancel(p)));
        this.onMessage("sicBo", (client, m: { bet: string; amount: number }) => job(client, (p) => this.jobs.sicBo(p, m?.bet, m?.amount)));
        this.onMessage("fishPrawnCrab", (client, m: { pick: number; amount: number }) => job(client, (p) => this.jobs.fishPrawnCrab(p, m?.pick, m?.amount)));

        // 原裝警察：搜身；警署：保釋、放犯
        this.onMessage("frisk", (client, m: { targetId: string }) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", this.policeGm.frisk(p, m?.targetId));
        });
        this.onMessage("prisonList", (client) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("prisonList", this.policeGm.prisonList(p));
        });
        this.onMessage("prisonBail", (client, m: { targetId: string }) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", this.policeGm.bail(p, m?.targetId));
        });
        this.onMessage("prisonRelease", (client, m: { targetId: string }) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("notification", this.policeGm.policeRelease(p, m?.targetId));
        });
        if (process.env.ENABLE_TEST_TOOLS === "true" || process.env.NODE_ENV !== "production") {
            // 測試用：直接轉職業（police／triad／citizen）
            this.onMessage("testSetRole", (client, m: { role: string }) => {
                const p = this.state.players.get(client.sessionId);
                if (p && ["police", "triad", "citizen"].includes(m?.role)) { p.role = m.role as any; p.rank = 0; }
            });
            // 測試用：即刻入獄
            this.onMessage("testJail", (client) => {
                const p = this.state.players.get(client.sessionId);
                if (p) this.prisonSystem.sendToPrison(p);
            });
        }

        // 原裝追殺令、收保護費、六合彩
        const uw = (client: Client, run: (p: Player) => Promise<string> | string) => {
            const p = this.state.players.get(client.sessionId);
            if (!p) return;
            void Promise.resolve(run(p)).then((text) => { if (text) client.send("notification", text); });
        };
        this.onMessage("bountyIssue", (client, m: { targetName: string; reward: number }) => uw(client, (p) => this.underworld.issueBounty(p, m?.targetName, m?.reward)));
        this.onMessage("bountyTake", (client, m: { id: string }) => uw(client, (p) => this.underworld.takeBounty(p, m?.id)));
        this.onMessage("bountyList", (client) => {
            const p = this.state.players.get(client.sessionId);
            if (p) client.send("bountyList", this.underworld.listBounties(p));
        });
        this.onMessage("protectionCollect", (client, m: { npcId: string; amount: number }) => uw(client, (p) => this.underworld.collectProtection(p, m?.npcId, m?.amount)));
        this.onMessage("mark6Info", (client) => client.send("mark6Info", this.underworld.mark6Info()));
        this.onMessage("mark6Buy", (client, m: { numbers?: number[]; quickPick?: boolean }) => uw(client, (p) => this.underworld.buyMark6(p, m?.numbers, !!m?.quickPick)));
        this.onMessage("mark6Claim", (client, m: { index: number }) => uw(client, (p) => this.underworld.claimMark6(p, m?.index)));
        if (process.env.ENABLE_TEST_TOOLS === "true" || process.env.NODE_ENV !== "production") {
            this.onMessage("testMark6Draw", () => { void this.underworld.testDraw(); });
            // 測試用：喺身邊擺一個舖頭 NPC（本機數據庫冇舖頭）
            this.onMessage("testSpawnShopNpc", (client) => {
                const p = this.state.players.get(client.sessionId);
                if (!p) return;
                const npc = new Enemy();
                npc.id = `npc_testshop_${Date.now().toString(36)}`;
                npc.x = p.x + 1.5; npc.z = p.z;
                npc.name = "測試士多老闆";
                npc.type = "npc"; npc.npcType = "shop"; npc.state = "idle";
                npc.hp = 9999; npc.maxHp = 9999; npc.attack = 0;
                this.state.enemies.set(npc.id, npc);
                client.send("notification", `測試：擺咗 ${npc.name}（${npc.id}）`);
            });
        }

        // 原裝社團會所：租用、進入、改密碼、停租、會所守衛
        const club = (client: Client, run: (p: Player) => Promise<string> | string) => {
            const p = this.state.players.get(client.sessionId);
            if (!p) return;
            void Promise.resolve(run(p)).then(async (text) => {
                if (text) client.send("notification", text);
                client.send("clubhouseInfo", await this.clubhouse.info(p));
            });
        };
        this.onMessage("clubhouseInfo", (client) => club(client, () => ""));
        this.onMessage("clubhouseRent", (client, m: { password: string }) => club(client, (p) => this.clubhouse.rent(p, m?.password)));
        this.onMessage("clubhouseEnter", (client, m: { password: string }) => club(client, (p) => this.clubhouse.enter(p, m?.password)));
        this.onMessage("clubhouseLeave", (client) => club(client, (p) => { this.clubhouse.leave(p); return "離開咗會所"; }));
        this.onMessage("clubhousePassword", (client, m: { password: string }) => club(client, (p) => this.clubhouse.setPassword(p, m?.password)));
        this.onMessage("clubhouseStop", (client) => club(client, (p) => this.clubhouse.stop(p)));
        this.onMessage("clubhouseDeployGuard", (client, m: { guardId: string }) => club(client, (p) => this.clubhouse.deployGuard(p, m?.guardId)));
        this.onMessage("clubhouseRecallGuard", (client, m: { guardId: string }) => club(client, (p) => this.clubhouse.recallGuard(p, m?.guardId)));

        this.onMessage("supportSociety", (client, payload: { name: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            client.send("notification", this.founding.support(player, payload?.name));
        });
        this.onMessage("societyFoundingList", (client) => {
            client.send("societyFoundingList", this.founding.list());
        });

        this.onMessage("joinGuild", async (client, payload: { guildId: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || !player.firebaseUid) {
                client.send("notification", "請先登入才能加入幫會");
                return;
            }

            if (player.role === "police") {
                client.send("notification", "警察唔可以加入社團");
                return;
            }
            const result = await guildService.joinGuild(payload.guildId, player.firebaseUid);
            if (result.success && result.guildName) {
                player.guildId = payload.guildId;
                player.guildName = result.guildName;
                becomeSocietyMember(player); // 原裝：入社團就係古惑仔
                client.send("notification", `成功加入幫會「${result.guildName}」！`);
                client.send("guildUpdate", { guildId: payload.guildId, guildName: result.guildName, role: "成員" });

                // 儲存更新
                if (player.firebaseUid) {
                    savePlayer(player, player.firebaseUid);
                }
            } else {
                client.send("notification", result.error || "加入幫會失敗");
            }
        });

        this.onMessage("leaveGuild", async (client) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || !player.firebaseUid) {
                client.send("notification", "請先登入");
                return;
            }

            const guildName = player.guildName;
            const guildId = player.guildId;
            // 原裝：龍頭唔可以直接退會（要先讓位或者解散）
            if (player.societyRole === "龍頭" || await guildService.isGuildLeader(guildId, player.firebaseUid)) {
                client.send("notification", "龍頭要先讓位或者解散社團先可以離開");
                return;
            }
            const result = await guildService.leaveGuild(player.firebaseUid);
            if (result.success) {
                // 原裝：離開社團，社團戶口收取總資產（現金 + 存款）嘅 10%
                const tax = Math.floor((player.money + player.bank) * 0.1);
                if (tax > 0) {
                    const fromCash = Math.min(player.money, tax);
                    player.money -= fromCash;
                    player.bank -= tax - fromCash;
                    await societyService.addFunds(guildId, tax);
                    client.send("notification", `離開社團：社團收咗你總資產嘅 10%（$${tax}）`);
                }
                player.societyRole = "";
                player.guildId = "";
                player.guildName = "";
                leaveSocietyToCitizen(player); // 原裝：變回普通市民
                client.send("notification", `已離開幫會「${guildName}」`);
                client.send("guildUpdate", { guildId: "", guildName: "", role: "" });

                // 儲存更新
                if (player.firebaseUid) {
                    savePlayer(player, player.firebaseUid);
                }
            } else {
                client.send("notification", result.error || "離開幫會失敗");
            }
        });

        this.onMessage("getGuildList", async (client) => {
            const guilds = await guildService.getGuildList();
            client.send("guildList", guilds);
        });

        this.onMessage("getGuildInfo", async (client, payload: { guildId: string }) => {
            const guild = await guildService.getGuild(payload.guildId);
            if (guild) {
                client.send("guildInfo", guild);
            } else {
                client.send("notification", "幫會不存在");
            }
        });

        this.onMessage("getChatHistory", async (client, payload: { type: ChatMessageType; targetId?: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;

            let history: IChatMessage[] = [];

            switch (payload.type) {
                case "GLOBAL":
                    history = await chatService.getGlobalChatHistory();
                    break;
                case "GUILD":
                    if (player.guildId) {
                        history = await chatService.getGuildChatHistory(player.guildId);
                    }
                    break;
                case "PRIVATE":
                    if (payload.targetId && player.firebaseUid) {
                        history = await chatService.getPrivateChatHistory(player.firebaseUid, payload.targetId);
                    }
                    break;
            }

            client.send("chatHistory", { type: payload.type, messages: history });
        });

        // --- PHASE 8: PICKUP ITEM HANDLER ---
        this.onMessage("pickup", (client, lootId: string) => {
            const player = this.state.players.get(client.sessionId);
            const loot = this.state.lootItems.get(lootId);

            if (player && loot && player.hp > 0) {
                // 檢查距離
                // 原裝：警察唔可以執地上嘅物品
                if (player.role === "police") {
                    client.send("notification", "警察唔可以執地上嘅嘢");
                    return;
                }
                if (this.lootSystem.isInPickupRange(player.x, player.z, loot.x, loot.z)) {
                    // 添加到背包
                    if (loot.item.type === 'currency') {
                        // 金錢直接加到 money
                        player.money += loot.item.value;
                        client.send("notification", `執到 $${loot.item.value}`);
                    } else {
                        // 原裝：超過負重上限唔執得
                        const tooHeavy = canCarry(player, loot.item.baseId);
                        if (tooHeavy) {
                            client.send("notification", tooHeavy);
                            return;
                        }
                        // 消耗品加到背包
                        const newItem = new Item();
                        newItem.id = loot.item.id;
                        newItem.name = loot.item.name;
                        newItem.type = loot.item.type;
                        newItem.value = loot.item.value;
                        // Phase 21: 複製武器/材料欄位
                        newItem.baseId = loot.item.baseId;
                        newItem.enhanceLevel = loot.item.enhanceLevel;
                        player.inventory.push(newItem);
                        client.send("notification", `執到 ${loot.item.name}`);
                    }

                    // 從世界中移除
                    this.state.lootItems.delete(lootId);
                }
            }
        });

        // --- PHASE 8: USE ITEM HANDLER ---
        this.onMessage("useItem", (client, itemIndex: number) => {
            const player = this.state.players.get(client.sessionId);

            if (player && player.hp > 0 && itemIndex >= 0 && itemIndex < player.inventory.length) {
                // 原裝回復品（補 HP／氣）
                const msg = useOriginalItem(player, itemIndex, (i) => coreSystems.weaponEnhance.onInventoryRemoved(player, i));
                if (msg) {
                    client.send("notification", msg);
                    this.skills.send(player); // 自製藥、中毒嘅效果要顯示
                    return;
                }

                const item = player.inventory.at(itemIndex);

                if (item && item.type === 'consumable') {
                    // 恢復 HP
                    const healAmount = item.value;
                    player.hp = Math.min(player.hp + healAmount, player.maxHp);

                    // 從背包中移除
                    player.inventory.deleteAt(itemIndex);

                    client.send("notification", `食咗 ${item.name}，回復 ${healAmount} HP`);
                }
            }
        });

        // --- PHASE 9: BUY ITEM HANDLER (Legacy) ---
        this.onMessage("buy", (client, itemId: string) => {
            const player = this.state.players.get(client.sessionId);
            if (player && player.hp > 0) {
                this.shopSystem.handlePurchase(client, player, itemId);
            }
        });

        // --- PHASE 16-3: NEW SHOP PURCHASE HANDLER ---
        this.onMessage("purchase", async (client, request: IPurchaseRequest) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0) {
                client.send("purchaseResult", {
                    success: false,
                    message: "無法購買",
                } as IPurchaseResponse);
                return;
            }

            // 檢查玩家是否在監獄中
            if (player.inPrison) {
                client.send("purchaseResult", {
                    success: false,
                    message: "你在監獄裡不能購物！",
                } as IPurchaseResponse);
                return;
            }

            try {
                const result = await purchaseService.handlePurchase(client, player, request);
                client.send("purchaseResult", result);
            } catch (error) {
                console.error("[GameRoom] Purchase error:", error);
                client.send("purchaseResult", {
                    success: false,
                    message: "購買失敗，請稍後再試",
                } as IPurchaseResponse);
            }
        });

        // --- PHASE 16-3: OPEN SHOP HANDLER ---
        this.onMessage("openShop", (client, payload: { npcId: string; shopId: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0) {
                return;
            }

            try {
                // 獲取商店資料
                const shop = shopService.getShop(payload.shopId);
                if (!shop) {
                    client.send("notification", "找不到這家商店");
                    return;
                }

                // 獲取商店中的所有商品
                const items: any[] = [];
                shop.itemList.forEach((itemConfig) => {
                    const item = shopService.getItem(itemConfig.itemId);
                    if (item) {
                        items.push(item);
                    }
                });

                // 發送商店數據給客戶端
                client.send("shopData", {
                    shop,
                    items,
                });

                console.log(`🏪 [GameRoom] Sent shop data for ${shop.name} to player ${player.name}`);
            } catch (error) {
                console.error("[GameRoom] Failed to send shop data:", error);
                client.send("notification", "無法載入商店資料");
            }
        });

        // --- PHASE 10: QUEST HANDLERS ---
        this.onMessage("acceptQuest", (client, questId: string) => {
            console.log("📋 [Server] acceptQuest received, questId:", questId);
            const player = this.state.players.get(client.sessionId);
            console.log("📋 [Server] Player found:", player ? player.name : "NOT FOUND");
            if (player && player.hp > 0) {
                // 原裝轉職任務（tb_ 開頭）：暫時喺邊度都接得（未擺社團大佬／警署 NPC）
                if (typeof questId === "string" && questId.startsWith("tb_")) {
                    this.questManager.acceptQuest(client, player, questId);
                    return;
                }
                // 檢查是否靠近任務 NPC
                const questNpc = this.state.enemies.get("npc_quest");
                console.log("📋 [Server] questNpc:", questNpc ? `found at (${questNpc.x}, ${questNpc.z})` : "NOT FOUND");
                if (questNpc) {
                    const dist = Math.sqrt(
                        Math.pow(player.x - questNpc.x, 2) + Math.pow(player.z - questNpc.z, 2)
                    );
                    console.log("📋 [Server] Distance:", dist, "Max allowed:", GAME_CONSTANTS.SHOP_INTERACTION_RANGE);
                    if (dist <= GAME_CONSTANTS.SHOP_INTERACTION_RANGE) {
                        console.log("📋 [Server] Calling questManager.acceptQuest...");
                        this.questManager.acceptQuest(client, player, questId);
                    } else {
                        console.log("📋 [Server] Too far from NPC!");
                        client.send("notification", "離任務 NPC 太遠了！");
                    }
                } else {
                    console.log("📋 [Server] ERROR: npc_quest not found in enemies!");
                    console.log("📋 [Server] Available enemies:", Array.from(this.state.enemies.keys()));
                }
            }
        });

        this.onMessage("completeQuest", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (player && player.hp > 0) {
                // 原裝轉職任務：暫時喺邊度都交得
                if (player.activeQuest?.id?.startsWith("tb_")) {
                    this.questManager.completeQuest(client, player, (type, data) => this.broadcast(type, data));
                    return;
                }
                // 檢查是否靠近任務 NPC
                const questNpc = this.state.enemies.get("npc_quest");
                if (questNpc) {
                    const dist = Math.sqrt(
                        Math.pow(player.x - questNpc.x, 2) + Math.pow(player.z - questNpc.z, 2)
                    );
                    if (dist <= GAME_CONSTANTS.SHOP_INTERACTION_RANGE) {
                        this.questManager.completeQuest(client, player, (type, data) =>
                            this.broadcast(type, data)
                        );
                    } else {
                        client.send("notification", "離任務 NPC 太遠了！");
                    }
                }
            }
        });

        this.onMessage("abandonQuest", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (player) {
                this.questManager.abandonQuest(client, player);
            }
        });

        this.onMessage("getQuestInfo", (client) => {
            // 發送可用任務信息到客戶端
            const quest = this.questManager.getFirstAvailableQuest();
            if (quest) {
                client.send("questInfo", quest);
            }
        });

        // --- PHASE 20: BLUEPRINT QUEST HANDLERS ---
        this.onMessage("bpQuestAccept", (client, payload: { blueprintId: string }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player || player.hp <= 0) return;
            if (this.origQuests.isQuest(String(payload?.blueprintId))) { this.origQuests.accept(player, String(payload.blueprintId)); return; }
            this.questBlueprintManager.startQuest(client, player, payload.blueprintId);
        });

        // 測試工具：原裝任務而家要去邊（production 停用）
        if (process.env.ENABLE_TEST_TOOLS === "true" || process.env.NODE_ENV !== "production") {
            this.onMessage("testQuestWhere", (client) => {
                const p = this.state.players.get(client.sessionId);
                if (p) client.send("testQuestWhere", this.origQuests.debugWhere(p));
            });
            // 測試：當做咗某啲任務
            this.onMessage("testQuestDone", (client, i: { ids?: string[] }) => {
                const p = this.state.players.get(client.sessionId);
                if (p) p.origQuestsDone = [...new Set([...p.origQuestsDone.split(",").filter(Boolean), ...(i?.ids ?? []).map(String)])].join(",");
            });
        }

        this.onMessage("bpQuestDialogueNext", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            if (this.origQuests.inDialog(player)) { this.origQuests.next(player); return; }
            this.questBlueprintManager.handleDialogueNext(client, player);
        });

        this.onMessage("bpQuestChoice", (client, payload: { optionIndex: number }) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            if (this.origQuests.inChoice(player)) { this.origQuests.choose(player, payload?.optionIndex); return; }
            this.questBlueprintManager.handleChoice(client, player, payload.optionIndex);
        });

        this.onMessage("bpQuestAbandon", (client) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) return;
            if (this.origQuests.abandon(player)) return;
            this.questBlueprintManager.abandonQuest(client, player);
        });

        // Phase 16-2: NPC 互動（對話）
        this.onMessage("interact", (client, payload: { npcId: string }) => {
          try {
            const player = this.state.players.get(client.sessionId);
            if (!player) {
                console.log(`❌ [Interact] Player not found for session ${client.sessionId}`);
                return;
            }

            const npc = this.state.enemies.get(payload.npcId);
            if (!npc || npc.type !== "npc") {
                console.log(`❌ [Interact] NPC ${payload.npcId} not found or not an NPC (found: ${!!npc}, type: ${npc?.type})`);
                client.send("notification", `[DEBUG] NPC not found or type mismatch: id=${payload.npcId}, found=${!!npc}, type=${npc?.type}`);
                return;
            }

            // 檢查距離
            const dx = player.x - npc.x;
            const dz = player.z - npc.z;
            const distance = Math.sqrt(dx * dx + dz * dz);

            // TODO: 使用 npcData.interactionRadius，現在先用預設值
            const interactionRadius = 15.0;

            if (distance > interactionRadius) {
                client.send("notification", "太遠了，請靠近一點！");
                return;
            }

            // 原裝任務 NPC
            if (this.origQuests.interact(player, payload.npcId)) return;

            // Phase 20: 檢查是否有藍圖任務可接
            // 先查找 NPC 模板 ID：優先從藍圖生成的任務 NPC 映射表查找，再從 npcService 查找
            const questNpcTemplateId = this.questBlueprintManager.getQuestNPCTemplateId(payload.npcId);
            const npcInstance = npcService.getInstance(payload.npcId);
            const npcTemplateId = questNpcTemplateId || npcInstance?.templateId || "";
            console.log(`📋 [Interact] NPC ${payload.npcId} → templateId: ${npcTemplateId || 'none'} (questNpc: ${!!questNpcTemplateId}, npcService: ${!!npcInstance})`);

            if (npcTemplateId) {
                const { blueprintId: availableBpId, reason } = this.questBlueprintManager.getAvailableQuestForNPC(npcTemplateId, player);
                if (availableBpId) {
                    const bpName = this.questBlueprintManager.getBlueprintName(availableBpId);
                    console.log(`📋 [Interact] Blueprint quest available: ${bpName} (${availableBpId})`);
                    client.send("bpQuestAvailable", {
                        blueprintId: availableBpId,
                        questName: bpName,
                    });
                    return;
                }
                console.log(`📋 [Interact] No available blueprint quest for template ${npcTemplateId}: ${reason}`);
            }

            // 從 NPCService 獲取 NPC 數據（包含對話樹）
            const npcData = npcService.getNPC(payload.npcId);
            if (!npcData) {
                // 藍圖生成的任務 NPC 不在 npcService 中，這是正常的
                if (questNpcTemplateId) {
                    const { reason } = this.questBlueprintManager.getAvailableQuestForNPC(npcTemplateId, player);
                    client.send("notification", `${npc.name} 目前沒有任務給你。[${reason}]`);
                } else {
                    console.log(`❌ [Interact] NPC data not found for ${payload.npcId}`);
                }
                return;
            }

            // 發送對話數據到客戶端
            if (npcData.dialogueTree) {
                console.log(`💬 [Interact] Player ${player.name} starts dialogue with ${npc.name}`);
                client.send("dialogue", {
                    npcId: payload.npcId,
                    npcName: npc.name,
                    dialogueTree: npcData.dialogueTree,
                });
            } else if (npcData.dialogue) {
                // 向後兼容：簡單對話文本
                console.log(`💬 [Interact] Player ${player.name} talks to ${npc.name}: ${npcData.dialogue}`);
                client.send("notification", `${npc.name}: ${npcData.dialogue}`);
            } else {
                console.log(`❌ [Interact] NPC ${npc.name} has no dialogue`);
                client.send("notification", `${npc.name} 沒有什麼想說的...`);
            }
          } catch (error: any) {
            console.error(`❌ [Interact] Error:`, error);
            client.send("notification", `[ERROR] ${error?.message || error}`);
          }
        });

        // Auto-Combat Loop (runs every ATTACK_INTERVAL) - 0.7.1: 添加 PvE 支援
        this.clock.setInterval(() => {
            this.state.players.forEach((player) => {
                if (player.hp <= 0) return; // 跳過死亡玩家
                // 坐緊監：唔可以打人（入獄前嘅戰鬥狀態一律清走）
                if (player.inPrison) {
                    player.inCombatWith = "";
                    player.inCombatWithEnemy = "";
                    return;
                }

                // PvP 戰鬥：雙方各自要喺自己武器射程內先打到；拉開太遠就停手
                if (player.inCombatWith) {
                    const target = this.state.players.get(player.inCombatWith);
                    if (!target || target.hp <= 0 || target.inPrison) {
                        player.inCombatWith = "";
                    } else {
                        const d = Math.hypot(player.x - target.x, player.z - target.z);
                        if (d > COMBAT_LEASH) {
                            player.inCombatWith = "";
                            if (target.inCombatWith === player.sessionId) target.inCombatWith = "";
                        } else if (d <= attackRangeOf(player) + RANGE_GRACE && !this.specials.isBusy(player)) { // 出緊特技唔打普通攻擊
                            this.dealDamage(player, target);
                        }
                    }
                }

                // PvE 戰鬥（0.7.1）：玩家同敵人各自要喺射程內；遠程武器打緊，敵人會追埋嚟（chaseShooters）
                if (player.inCombatWithEnemy) {
                    const enemy = this.state.enemies.get(player.inCombatWithEnemy);
                    if (!enemy || enemy.hp <= 0) {
                        player.inCombatWithEnemy = "";
                        return;
                    }
                    const d = Math.hypot(player.x - enemy.x, player.z - enemy.z);
                    if (d > COMBAT_LEASH) {
                        player.inCombatWithEnemy = "";
                        this.clients.find((c) => c.sessionId === player.sessionId)?.send("notification", `離開咗 ${enemy.name}，停手`);
                        return;
                    }
                    if (d <= attackRangeOf(player) + RANGE_GRACE && !this.specials.isBusy(player) && this.strikeEnemy(player, enemy)) return; // 打死咗
                    // 敵人反擊（原裝公式）；市民唔還手，敵人要埋到身先打到
                    if (enemy.npcType === "citizen" || d > GAME_CONSTANTS.ATTACK_RANGE + RANGE_GRACE) return;
                    const back = enemyHitsPlayer(enemy, player);
                    player.hp = Math.max(0, player.hp - back.damage);
                    this.broadcast("combatText", { targetId: player.sessionId, text: combatText(back), from: enemy.id });
                    if (player.hp <= 0) {
                        console.log(`💀 Player ${player.name} was killed by ${enemy.name}`);
                        this.handlePlayerDeath(player);
                    }
                }
            });
        }, GAME_CONSTANTS.ATTACK_INTERVAL);
    }

    /**
     * 處理玩家對玩家的攻擊（PVP） - Phase 15: 移除安全區檢查
     */
    private handlePlayerVsPlayer(client: Client, attacker: Player, targetSessionId: string): void {
        const target = this.state.players.get(targetSessionId);

        if (target && target.hp > 0) {

            // Phase 14: 檢查目標是否在監獄中
            if (target.inPrison) {
                client.send("notification", "對方在監獄裡！");
                return;
            }
            if (this.vehicles.inCar(target)) {
                client.send("notification", "佢喺車入面，打唔到");
                return;
            }

            // 原裝：警察只可以攻擊通緝犯
            if (attacker.role === "police" && !this.evilValueSystem.isWanted(target)) {
                client.send("notification", "警察只可以攻擊通緝犯");
                return;
            }

            // 原裝：殺人先通緝；記低邊個先出手，被打者反殺算自衛
            if (!this.evilValueSystem.isWanted(target)) {
                this.aggressions.set(`${target.sessionId}|${attacker.sessionId}`, Date.now() + 60_000);
            }

            // Check if not already in combat
            if (!attacker.inCombatWith && !target.inCombatWith) {
                // Calculate Distance
                const dx = attacker.x - target.x;
                const dz = attacker.z - target.z;
                const dist = Math.sqrt(dx * dx + dz * dz);

                // Validate Range
                if (dist <= attackRangeOf(attacker)) {
                    // START AUTO-COMBAT
                    attacker.inCombatWith = target.sessionId;
                    target.inCombatWith = attacker.sessionId;

                    console.log(`Combat started: ${attacker.sessionId} vs ${target.sessionId}`);

                    // Immediately deal first damage from both sides（被打嗰個要夠射程先還到手）
                    this.dealDamage(attacker, target);
                    if (target.hp > 0 && dist <= attackRangeOf(target)) this.dealDamage(target, attacker);
                } else {
                    console.log(`Attack failed: Target out of range (${dist.toFixed(2)}m > ${attackRangeOf(attacker)}m)`);
                }
            }
        }
    }

    /**
     * 處理玩家對敵人的攻擊（PVE）- 0.7.1: 改為自動戰鬥模式
     * Phase 10: 添加 client 參數用於任務更新
     */
    private handlePlayerVsEnemy(client: Client, attacker: Player, enemyId: string): void {
        const enemy = this.state.enemies.get(enemyId);

        if (enemy && enemy.hp > 0) {
            // 打緊同一個就由自動戰鬥繼續；打緊玩家唔可以轉打敵人
            if (attacker.inCombatWithEnemy === enemyId || attacker.inCombatWith) return;

            const dist = Math.hypot(attacker.x - enemy.x, attacker.z - enemy.z);
            const range = attackRangeOf(attacker);
            if (dist > range) {
                console.log(`Attack failed: Enemy out of range (${dist.toFixed(2)}m > ${range}m)`);
                return;
            }
            // 開始自動戰鬥（可以轉目標），即刻打第一下
            attacker.inCombatWithEnemy = enemyId;
            this.strikeEnemy(attacker, enemy);
        }
    }

    // 每個玩家上次出手時間：轉目標唔可以連環打第一下
    private lastStrike = new Map<string, number>();

    /**
     * 玩家打敵人一下（原裝公式：命中、會心、傷害）；遠程武器會用一發子彈。
     * @returns 打死咗（已經結算、移除）
     */
    private strikeEnemy(player: Player, enemy: Enemy): boolean {
        const now = Date.now();
        if (now - (this.lastStrike.get(player.sessionId) ?? 0) < 500) return false;
        this.lastStrike.set(player.sessionId, now);

        const dead = this.resolveEnemyHit(player, enemy, playerHitsEnemy(player, enemy));
        this.fireRound(player, enemy.id);
        return dead;
    }

    /** 群攻特技可以連帶打埋嘅人：身邊嘅敵人、對住我打緊嘅玩家、社團戰對手（市民、警察、路人唔會掃到） */
    private foesAround(p: Player): Foe[] {
        const out: Foe[] = [];
        this.state.enemies.forEach((e, id) => {
            if (e.type !== "enemy" || e.hp <= 0) return;
            if (coreSystems.isGuard(id) && coreSystems.canAttackGuard(p, id)) return;
            out.push({ kind: "enemy", e });
        });
        const war = this.wars.fightingWarOf(p);
        this.state.players.forEach((t) => {
            if (t === p || t.hp <= 0 || t.inPrison || this.vehicles.inCar(t)) return;
            const rival = !!war && this.wars.fightingWarOf(t) === war && t.guildId !== p.guildId;
            if (t.inCombatWith === p.sessionId || rival) out.push({ kind: "player", p: t });
        });
        return out;
    }

    /** 打中（或者打唔中）敵人一下之後嘅結算；回傳有冇打死 */
    private resolveEnemyHit(player: Player, enemy: Enemy, res: AttackResult): boolean {
        if (res.hit) this.skills.onHit(player);
        this.broadcast("combatText", { targetId: enemy.id, text: combatText(res), from: player.sessionId });
        console.log(`🗡️ ${player.name} hits ${enemy.name}: ${combatText(res)} HP: ${enemy.hp}/${enemy.maxHp}`);
        if (!(res.damage > 0 && this.enemyManager.takeDamage(enemy.id, res.damage))) return false;
        this.onEnemyKilled(player, enemy);
        return true;
    }

    /** 原裝鎗、弩：每下用一發子彈（冇打中都用），打晒嗰盒就冇咗；叫 client 畫子彈軌跡 */
    private fireRound(player: Player, targetId: string): void {
        const ammo = loadedAmmo(player);
        if (!ammo) return;
        const box = player.inventory.at(ammo.index)!;
        box.value -= 1;
        this.broadcast("shot", { from: player.sessionId, to: targetId });
        if (box.value > 0) return;
        player.inventory.deleteAt(ammo.index);
        coreSystems.weaponEnhance.onInventoryRemoved(player, ammo.index);
        const client = this.clients.find((c) => c.sessionId === player.sessionId);
        client?.send("notification", loadedAmmo(player) ? `${ammo.def.name} 打晒，換另一盒` : `冇晒子彈（${ammo.def.name}），要行埋去打`);
    }

    /** 打死敵人／NPC：守衛專屬結算；法律、經驗、組隊分享、跌嘢、任務，再移除同排重生 */
    private onEnemyKilled(player: Player, enemy: Enemy): void {
        const enemyId = enemy.id;
        const client = this.clients.find((c) => c.sessionId === player.sessionId);
        player.inCombatWithEnemy = "";
        console.log(`💀 Enemy ${enemyId} was killed by ${player.name}`);

        // Phase 21: 地盤守衛擊殺走專屬結算（練功/佔領雙模式）
        if (coreSystems.isGuard(enemyId)) {
            if (client) coreSystems.handleGuardKill(client, player, enemyId);
            return;
        }
        this.broadcast("chat", { sessionId: "SYSTEM", text: `${player.name} 擊敗了 ${enemy.name}！` });
        this.applyNpcKillLaw(player, enemy);

        // 獎勵經驗值
        const xpGained = expForKill(player, enemy.level, false);
        const newLevel = gainFightExp(player, xpGained);
        if (newLevel !== null) {
            this.broadcast("chat", { sessionId: "SYSTEM", text: `🎉 ${player.name} 升職了！現在是 ${getRankTitle(newLevel)} (Lv${newLevel})` });
        }
        // Phase 21: 組隊經驗分享（範圍內隊員各得全額經驗）
        coreSystems.sharePartyXp(player, xpGained, enemy.x, enemy.z);
        // Phase 8: 掉落戰利品
        this.lootSystem.spawnLoot(enemy.x, enemy.z);
        // Phase 10 / 20: 更新任務進度
        if (client) {
            this.questManager.updateKillProgress(client, player, enemyId);
            this.questBlueprintManager.updateKillProgress(client, player, enemyId, npcService.getInstance(enemyId)?.templateId);
        }
        this.enemyManager.removeEnemy(enemyId);
        if (this.specials.isDisciple(enemyId)) this.specials.onDiscipleKilled(enemyId);
        // 1 分鐘後重生街頭混混（測試敵人、街頭 NPC、市民、警察唔喺呢度重生）
        if (enemyId.startsWith("mob_thug_") && !enemyId.startsWith("mob_thug_test_") && !enemyId.startsWith("mob_thug_amb_")) {
            this.clock.setTimeout(() => this.enemyManager.spawnEnemy(), 60000);
        }
    }

    // 上個 tick 完嗰陣，打緊交嘅敵人企喺邊
    private chasePos = new Map<string, { x: number; z: number }>();

    /**
     * 被遠程武器打緊嘅敵人會追埋嚟：好多敵人（街頭古惑仔、被動守衛、警察）嘅 AI 本身唔識追，
     * 自己識郁嘅（今個 tick 位置變咗）就唔加多一步。
     */
    private chaseShooters(): void {
        const next = new Map<string, { x: number; z: number }>();
        this.state.players.forEach((p) => {
            const e = p.inCombatWithEnemy ? this.state.enemies.get(p.inCombatWithEnemy) : undefined;
            if (!e || e.hp <= 0 || e.npcType === "citizen" || next.has(e.id)) return;
            const last = this.chasePos.get(e.id);
            const d = Math.hypot(p.x - e.x, p.z - e.z);
            const stood = !last || (last.x === e.x && last.z === e.z);
            if (stood && p.hp > 0 && d > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                e.x += ((p.x - e.x) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.z += ((p.z - e.z) / d) * GAME_CONSTANTS.ENEMY_SPEED;
                e.state = "chase";
            }
            next.set(e.id, { x: e.x, z: e.z });
        });
        this.chasePos = next;
    }

    /**
     * 造成傷害（玩家對玩家）。死亡由 handlePlayerDeath 統一處理。
     */
    dealDamage(attacker: Player, target: Player, special?: AttackResult) {
        const res = special ?? playerHitsPlayer(attacker, target);
        if (res.hit) this.skills.onHit(attacker);
        if (!special) this.fireRound(attacker, target.sessionId); // 特技自己計子彈
        target.hp = Math.max(0, target.hp - res.damage);
        this.broadcast("combatText", { targetId: target.sessionId, text: combatText(res), from: attacker.sessionId });
        console.log(`${attacker.name} → ${target.name}: ${combatText(res)} HP: ${target.hp}/${target.maxHp}`);

        if (target.hp <= 0) {
            // 雙方停手
            attacker.inCombatWith = "";
            console.log(`Player ${target.sessionId} was killed by ${attacker.sessionId}`);
            // 原裝法律：殺無辜（唔係自衛）→ 善惡值 −5、通緝；市民殺通緝犯 → 賞金
            const selfDefense = (this.aggressions.get(`${attacker.sessionId}|${target.sessionId}`) ?? 0) > Date.now();
            // 原裝追殺令：接咗任務嘅人殺目標 → 攞酬金、唔算犯法
            const bounty = this.underworld.bountyKill(attacker, target);
            const lawMsg = bounty > 0 ? `執行追殺令：殺咗 ${target.name}，攞到酬金 $${bounty}` : onPlayerKill(attacker, target, selfDefense);
            if (lawMsg) this.clients.find((c) => c.sessionId === attacker.sessionId)?.send("notification", lawMsg);
            // 原裝：打低玩家都有經驗（比打 NPC 多 10%）
            const lv = gainFightExp(attacker, expForKill(attacker, target.level, true));
            if (lv !== null) {
                this.broadcast("chat", { sessionId: "SYSTEM", text: `🎉 ${attacker.name} 升到 Lv${lv}！` });
            }
            this.handlePlayerDeath(target);
        }
    }

    /**
     * 原裝跑步扣氣（每秒）：每級可以連續跑 RUN_SECONDS 秒（試算表），即每秒扣 氣上限 / 可跑秒數；
     * 唔跑就回氣（暫定：一分鐘回滿）。冇氣自動變返行。
     */
    private tickRunning(): void {
        this.state.players.forEach((p) => {
            if (p.maxVp <= 0) return;
            if (p.running) {
                const secs = RUN_SECONDS[Math.min(Math.max(p.level, 1), RUN_SECONDS.length) - 1] || 180;
                p.vp = Math.max(0, p.vp - p.maxVp / secs);
                if (p.vp <= 0) {
                    p.running = false;
                    this.clients.find((c) => c.sessionId === p.sessionId)?.send("notification", "冇氣喇，變返行");
                }
            } else if (p.vp < p.maxVp) {
                p.vp = Math.min(p.maxVp, p.vp + p.maxVp / 60);
            }
        });
    }

    /** 原裝：警察有定時薪金（暫定每 30 分鐘發 等級 × $50） */
    private lastSalary = new Map<string, number>();
    private tickPoliceSalary(now: number): void {
        this.state.players.forEach((p, sid) => {
            if (p.role !== "police") return;
            const last = this.lastSalary.get(sid);
            if (last === undefined) { this.lastSalary.set(sid, now); return; }
            if (now - last < PROFESSION_RULES.POLICE_SALARY_INTERVAL_MS) return;
            this.lastSalary.set(sid, now);
            const pay = PROFESSION_RULES.POLICE_SALARY_PER_LEVEL * Math.max(1, p.level);
            p.money += pay;
            this.clients.find((c) => c.sessionId === sid)?.send("notification", `出糧：警察薪金 $${pay}`);
        });
    }

    /** 殺 NPC 嘅原裝法律結算：市民 −5、警察 −50（通緝），殺警察 1% 跌警棍／警鎗 */
    private applyNpcKillLaw(killer: Player, npc: Enemy): void {
        const { message, dropBaseId } = onNpcKill(killer, npc);
        if (message) this.clients.find((c) => c.sessionId === killer.sessionId)?.send("notification", message);
        if (dropBaseId) {
            const it = makeOriginalItemById(dropBaseId);
            if (it) this.lootSystem.dropLoot(npc.x, npc.z, it, DEATH_CONSTANTS.DROP_LIFETIME_MS);
        }
    }

    /**
     * 玩家死亡（原裝規則）：
     *   有通緝 → 送監獄（唔跌嘢）
     *   冇通緝 → 隨機跌一件物品或一成現金喺死亡位置，倒地一陣之後喺醫院重生，HP = 1
     * 所有死因都經呢度；模擬迴圈會接住冇直接叫呢度嘅死因（守衛、巡邏 AI 等）。
     */
    private handlePlayerDeath(player: Player): void {
        if (this.pendingRespawns.has(player.sessionId) || player.inPrison) return;
        // 原裝 GM 無敵
        if (this.policeGm?.invincible.has(player.sessionId)) { player.hp = player.maxHp; return; }
        // 原裝社團戰：戰場被打低躺喺原地，唔送醫院
        if (this.wars?.onDowned(player)) return;
        // 原裝搏擊會：擂台輸咗獎金沒收，唔送醫院
        if (this.jobs?.onDowned(player)) return;

        player.hp = 0;
        player.inCombatWith = "";
        player.inCombatWithEnemy = "";
        this.specials?.endSpirit(player); // 即刻送監獄會補返血，等 tick 就睇唔到佢死過
        const client = this.clients.find((c) => c.sessionId === player.sessionId);

        if (this.evilValueSystem.isWanted(player)) {
            // 有通緝：直接送監獄（PrisonSystem 會補返血、計刑期）
            this.prisonSystem.sendToPrison(player);
            client?.send("notification", "你被打倒咗，通緝犯要坐監！");
            return;
        }

        const dropped = this.dropOnDeath(player);
        client?.send("notification", dropped ? `你被打倒咗，跌咗 ${dropped}` : "你被打倒咗");

        this.pendingRespawns.add(player.sessionId);
        this.clock.setTimeout(() => {
            this.pendingRespawns.delete(player.sessionId);
            const p = this.state.players.get(player.sessionId);
            if (!p || p.inPrison) return;
            this.respawnAtHospital(p);
        }, DEATH_CONSTANTS.RESPAWN_DELAY_MS);
    }

    /**
     * 死亡跌嘢：有物品又有現金就一半一半機會；只有其中一樣就跌嗰樣。
     * 跌喺死亡位置，任何人都可以執。
     * @returns 跌咗咩（俾通知用），冇嘢跌就 null
     */
    private dropOnDeath(player: Player): string | null {
        const cash = Math.floor(player.money * DEATH_CONSTANTS.CASH_DROP_RATIO);
        const hasItem = player.inventory.length > 0;
        if (cash <= 0 && !hasItem) return null;

        const dropCash = cash > 0 && (!hasItem || Math.random() < 0.5);
        const item = new Item();
        if (dropCash) {
            player.money -= cash;
            item.id = `money_${Date.now()}`;
            item.name = "港幣";
            item.type = "currency";
            item.value = cash;
        } else {
            const index = Math.floor(Math.random() * player.inventory.length);
            const src = player.inventory.at(index)!;
            item.id = src.id;
            item.name = src.name;
            item.type = src.type;
            item.value = src.value;
            item.baseId = src.baseId;
            item.enhanceLevel = src.enhanceLevel;
            item.failCount = src.failCount;
            player.inventory.deleteAt(index);
            // 跌咗嘅如果係裝備緊嘅武器，要卸下；後面物品嘅 index 亦要修正
            coreSystems.weaponEnhance.onInventoryRemoved(player, index);
        }
        this.lootSystem.dropLoot(player.x, player.z, item, DEATH_CONSTANTS.DROP_LIFETIME_MS);
        const what = dropCash ? `$${cash}` : item.name;
        console.log(`💸 [Death] ${player.name} 跌咗 ${what}`);
        return what;
    }

    /** 喺醫院重生（HP = 1），並叫所有 client 即刻瞬移，唔好由死亡位置行過去 */
    private respawnAtHospital(player: Player): void {
        const { x, z } = DEATH_CONSTANTS.HOSPITAL;
        player.hp = DEATH_CONSTANTS.HOSPITAL_HP;
        player.poison = null;
        player.x = x;
        player.z = z;
        this.broadcast("teleport", { sessionId: player.sessionId, x, z });
        this.clients.find((c) => c.sessionId === player.sessionId)
            ?.send("notification", "你喺醫院醒返，生命值得返 1");
        console.log(`🏥 [Death] ${player.name} 喺醫院重生`);
    }

    /**
     * 初始化異步系統（NPC、商店、購買服務）
     * 這些服務需要從 Firebase 載入數據，所以是異步的
     */
    private async initializeAsyncSystems(): Promise<void> {
        console.log("📦 [GameRoom] Starting async systems initialization...");

        try {
            // 依序初始化各個服務
            console.log("📦 [GameRoom] Initializing NPC Manager...");
            await this.npcManager.initialize();
            console.log(`✅ [GameRoom] NPC Manager initialized - ${this.state.enemies.size} NPCs in state`);

            console.log("📦 [GameRoom] Initializing Shop Service...");
            await shopService.initialize();
            console.log("✅ [GameRoom] Shop Service initialized");

            console.log("📦 [GameRoom] Initializing Purchase Service...");
            await purchaseService.initialize();
            console.log("✅ [GameRoom] Purchase Service initialized");

            // Phase 20: 初始化藍圖任務管理系統
            console.log("📦 [GameRoom] Initializing Quest Blueprint Manager...");
            await this.questBlueprintManager.initialize();
            // 根據藍圖 Start 節點的位置生成任務 NPC
            this.questBlueprintManager.spawnQuestNPCs(this.npcManager);
            console.log("✅ [GameRoom] Quest Blueprint Manager initialized");

            // Phase 21: 初始化核心系統擴展（武器升級/社團/地盤/組隊）
            console.log("📦 [GameRoom] Initializing Core Systems Extension (Phase 21)...");
            await coreSystems.initialize(this, this.progressionSystem);
            console.log("✅ [GameRoom] Core Systems Extension initialized");

            console.log("✅ [GameRoom] All async systems initialized successfully!");
        } catch (error) {
            console.error("❌ [GameRoom] Failed to initialize async systems:", error);
        }
    }

    async onJoin(client: Client, options: any) {
        // Phase 12.1: 取得 Firebase UID、角色名和新用戶標記
        const firebaseUid = options.userId || "";
        const characterName = options.username || "";
        const isNewUser = options.isNewUser === true;

        // 原裝 GM「鎖戶口」
        const lockedUntil = await this.policeGm.lockedUntil(firebaseUid);
        if (lockedUntil) throw new Error(`戶口被鎖，到 ${new Date(lockedUntil).toLocaleString("zh-HK", { hour12: false })}`);

        console.log(`Player joining (UID: ${firebaseUid}, Name: ${characterName}, New: ${isNewUser})`);

        // Phase 13: 單一帳號登入 - 踢掉舊的連線
        if (firebaseUid) {
            for (const existingClient of this.clients) {
                const existingPlayer = this.state.players.get(existingClient.sessionId);
                if (existingPlayer && existingPlayer.firebaseUid === firebaseUid) {
                    console.log(`[GameRoom] 踢掉舊連線: ${existingClient.sessionId} (UID: ${firebaseUid})`);
                    // 先儲存舊玩家資料
                    await savePlayer(existingPlayer, firebaseUid);
                    // 發送通知給舊客戶端
                    existingClient.send("kicked", { reason: "帳號已在其他地方登入" });
                    // 踢掉舊連線
                    existingClient.leave(4000); // 4000 = custom close code for duplicate login
                    break;
                }
            }
        }

        const player = new Player();
        player.sessionId = client.sessionId;
        player.firebaseUid = firebaseUid; // Phase 12: 儲存 Firebase UID

        // Phase 12.1: 嘗試從 Firebase 載入已儲存的玩家資料
        let loaded = false;
        if (firebaseUid && !isNewUser) {
            loaded = await loadPlayer(player, firebaseUid, this.questManager.getQuestDefinitions());
        }

        // Phase 20: 從 persistence 載入已完成的藍圖任務
        if (firebaseUid && loaded) {
            await this.loadBlueprintQuestState(player, firebaseUid);
        }

        if (!loaded) {
            // 新玩家：使用客戶端提供的角色名稱
            player.name = characterName || `玩家${client.sessionId.substring(0, 6)}`;
            // Phase 15: 新玩家生成在旺角地圖的指定位置
            player.x = GAME_CONSTANTS.SPAWN_X;
            player.z = GAME_CONSTANTS.SPAWN_Z;
            player.inCombatWith = "";
            player.inCombatWithEnemy = "";

            // 原裝：用 Model.2GC 模板起始屬性、HP、氣、經驗表
            initOriginalStats(player);

            // === Phase 8: 初始化背包系統 ===
            player.money = 0;
            // 原裝：「玩家登記後可以獲得一件隨機的武器及金錢」
            const starter = giveStarterKit(player);
            this.clock.setTimeout(() => client.send("notification", `新手禮物：${starter} 同 $${player.money}`), 1500);

            // Phase 12.1: 新玩家立即儲存
            if (firebaseUid) {
                savePlayer(player, firebaseUid);
            }

            console.log(`New player created: ${player.name} (UID: ${firebaseUid})`);
        } else {
            // 已載入的玩家：確保戰鬥狀態清空
            player.inCombatWith = "";
            player.inCombatWithEnemy = "";
            // 舊存檔未有原裝屬性：補返
            if (!player.modelId) migrateToOriginal(player);
            normaliseAmmo(player);
            console.log(`Returning player loaded: ${player.name} (UID: ${firebaseUid})`);
        }

        // Phase 21: 載入社團職級與貢獻度
        await coreSystems.onPlayerJoin(player);

        this.state.players.set(client.sessionId, player);
        // 原裝手提電話：派離線時收到嘅留言
        deliverVoicemail(client, player);
        // 原裝：舊存檔有玩家社團但未係古惑仔 → 補返
        if (player.guildId && player.role !== "police" && player.role !== "triad") becomeSocietyMember(player);
        // 原裝社團戰：九點半至十點上線，問參唔參戰
        this.wars.onJoin(player, client);
        // 原裝追殺令：過咗期嘅退錢
        this.underworld.onJoin(player);
        // 原裝傳銷：讀定上線鏈
        this.downline.onJoin(player);
        // 原裝任務：做緊嘅任務由嗰步再嚟
        this.origQuests.onJoin(player);
    }

    /**
     * Phase 20: 載入藍圖任務狀態
     */
    private async loadBlueprintQuestState(player: Player, firebaseUid: string): Promise<void> {
        const db = (await import("../services/FirebaseService")).getFirestore();
        if (!db) return;

        try {
            const doc = await db.collection("players").doc(firebaseUid).get();
            if (!doc.exists) return;

            const saved = doc.data() as any;

            // 載入已完成的藍圖任務
            if (saved.completedBlueprintIds && Array.isArray(saved.completedBlueprintIds)) {
                this.questBlueprintManager.setPlayerCompleted(firebaseUid, saved.completedBlueprintIds);
            }

            // 載入進行中的藍圖任務
            if (saved.activeBlueprintQuest && saved.activeBlueprintQuest.blueprintId) {
                const bpState = saved.activeBlueprintQuest;

                // 驗證：只恢復 task 節點（kill/collect 等有進度的任務）
                // 對話/選擇/條件等節點無法有意義地恢復（客戶端 UI 已丟失）
                const canRestore = this.questBlueprintManager.canRestoreState(
                    bpState.blueprintId,
                    bpState.currentNodeId || ""
                );

                if (canRestore) {
                    this.questBlueprintManager.restorePlayerState(player.sessionId, {
                        blueprintId: bpState.blueprintId,
                        currentNodeId: bpState.currentNodeId || "",
                        taskProgress: bpState.taskProgress || 0,
                        variables: bpState.variables || {},
                    });

                    // 恢復 Player schema 字段
                    player.activeBlueprintId = bpState.blueprintId;
                    player.activeBlueprintName = this.questBlueprintManager.getBlueprintName(bpState.blueprintId);
                    player.activeTaskType = bpState.activeTaskType || "";
                    player.activeTaskTarget = bpState.activeTaskTarget || "";
                    player.activeTaskDesc = bpState.activeTaskDesc || "";
                    player.activeTaskCurrent = bpState.taskProgress || 0;
                    player.activeTaskRequired = bpState.activeTaskRequired || 0;

                    console.log(`[Phase 20] Restored blueprint quest for ${player.name}: ${player.activeBlueprintName} (node: ${bpState.currentNodeId})`);
                } else {
                    console.log(`[Phase 20] Discarded stale blueprint quest state for ${player.name}: bp=${bpState.blueprintId}, node=${bpState.currentNodeId} (not a task node, cannot restore)`);
                    // 清除 Firebase 中的過期狀態
                    db.collection("players").doc(firebaseUid).set(
                        { activeBlueprintQuest: null },
                        { merge: true }
                    ).catch((e: any) => console.error("[Phase 20] Failed to clear stale quest state:", e));
                }
            }
        } catch (error) {
            console.error("[Phase 20] Failed to load blueprint quest state:", error);
        }
    }

    /**
     * Phase 20: 儲存藍圖任務狀態
     */
    private async saveBlueprintQuestState(player: Player, firebaseUid: string): Promise<void> {
        const db = (await import("../services/FirebaseService")).getFirestore();
        if (!db) return;

        try {
            const completedIds = this.questBlueprintManager.getPlayerCompleted(firebaseUid);
            const activeState = this.questBlueprintManager.getPlayerState(player.sessionId);

            const updateData: any = {
                completedBlueprintIds: completedIds,
            };

            if (activeState) {
                updateData.activeBlueprintQuest = {
                    blueprintId: activeState.blueprintId,
                    currentNodeId: activeState.currentNodeId,
                    taskProgress: activeState.taskProgress,
                    variables: activeState.variables,
                    activeTaskType: player.activeTaskType,
                    activeTaskTarget: player.activeTaskTarget,
                    activeTaskDesc: player.activeTaskDesc,
                    activeTaskRequired: player.activeTaskRequired,
                };
            } else {
                updateData.activeBlueprintQuest = null;
            }

            await db.collection("players").doc(firebaseUid).set(updateData, { merge: true });
            console.log(`[Phase 20] Saved blueprint quest state for ${player.name}`);
        } catch (error) {
            console.error("[Phase 20] Failed to save blueprint quest state:", error);
        }
    }

    async onLeave(client: Client, consented: boolean) {
        const leavingPlayer = this.state.players.get(client.sessionId);
        // 原裝交易：離開就取消
        this.trades?.cancel(client.sessionId, "對方離開咗");
        // 原裝社團戰：離線當敗陣
        if (leavingPlayer) this.wars?.onLeave(leavingPlayer);
        this.clubhouse?.onLeave(client.sessionId);
        this.jobs?.onLeave(client.sessionId);
        this.shops.onLeave(client.sessionId);
        this.housing.onLeave(client.sessionId);
        this.skills.onLeave(client.sessionId);
        this.specials.onLeave(client.sessionId);
        this.stocks.onLeave(client.sessionId);
        if (leavingPlayer) this.vehicles.onLeave(leavingPlayer);
        this.lastStrike.delete(client.sessionId);
        this.origQuests?.onLeave(client.sessionId);

        if (leavingPlayer) {
            // If player was in combat, end combat for opponent
            if (leavingPlayer.inCombatWith) {
                const opponent = this.state.players.get(leavingPlayer.inCombatWith);
                if (opponent) {
                    opponent.inCombatWith = "";
                }
            }

            // Phase 12: 儲存玩家資料到 Firebase
            if (leavingPlayer.firebaseUid) {
                // Phase 20: 儲存藍圖任務狀態
                await this.saveBlueprintQuestState(leavingPlayer, leavingPlayer.firebaseUid);
                await savePlayer(leavingPlayer, leavingPlayer.firebaseUid);
            }

            // Phase 20: 清除藍圖任務運行時狀態
            this.questBlueprintManager.clearPlayerState(client.sessionId);
        }

        // Phase 21: 清理隊伍狀態
        coreSystems.onPlayerLeave(client.sessionId, leavingPlayer);

        this.state.players.delete(client.sessionId);
    }
}
