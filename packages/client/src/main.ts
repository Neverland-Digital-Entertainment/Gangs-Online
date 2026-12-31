import * as BABYLON from "@babylonjs/core";
import * as GUI from "@babylonjs/gui";
import * as Client from "colyseus.js";
import { PlayerData, IEnemyData, EntityType, GAME_CONSTANTS, PRISON_CONSTANTS, attackRangeOf, MELEE_RANGE, MESSENGER_ID_PREFIX } from "@gangs-online/shared";
import "@babylonjs/loaders";
import { GAME_VERSION } from "./version";

// Import our modular systems
import { cameraConfig, config } from "./config";
import { LoadingScreen } from "./systems/LoadingScreen";
import { LoginScreen, LoginResult } from "./systems/LoginScreen"; // Phase 12.1
import { ChatSystem } from "./systems/ChatSystem";
import { UISystem } from "./systems/UISystem";
import { WeaponSystem } from "./systems/WeaponSystem";
import { CombatAnimator } from "./systems/CombatAnimator";
import { SpiritAuraSystem } from "./systems/SpiritAura";
import { OriginalSpecialsUI } from "./ui/OriginalSpecialsUI";
import { DialogueSystem } from "./ui/DialogueSystem"; // Phase 16-2: 對話系統
import { QuestBlueprintUI } from "./ui/QuestBlueprintUI"; // Phase 20: 藍圖任務 UI
import { CoreSystemsUI } from "./ui/CoreSystemsUI"; // Phase 21: 武器升級/社團/地盤/組隊 UI
import { OriginalStatusUI } from "./ui/OriginalStatusUI"; // 原裝狀態欄 + 戰鬥字
import { OriginalSkillsUI } from "./ui/OriginalSkillsUI";
import { bindSkillStore } from "./ui/skillStore";
import { DangerZoneRenderer } from "./ui/DangerZoneRenderer"; // 原裝禁區
import { HomeSceneSystem } from "./systems/HomeSceneSystem"; // 原裝房屋：屋內場景
import { OriginalHousingUI } from "./ui/OriginalHousingUI";
import { showToast } from "./ui/toast";
import { OriginalStocksUI } from "./ui/OriginalStocksUI"; // 原裝股票、入侵
import { VehicleSystem } from "./systems/VehicleSystem"; // 原裝汽車、公共交通
import { QuestGuideSystem } from "./systems/QuestGuideSystem"; // 任務方向、記號、倒數
import { OriginalEconomyUI } from "./ui/OriginalEconomyUI"; // 原裝銀行、大押、醫院、交易
// Phase 9.1: InventorySystem UI 已移除，金錢改為在 HUD 顯示
// Phase 10.1: ShopSystem 已整合到 HUDManager 的 Popup 系統
import { HUDManager } from "./systems/HUDManager"; // Phase 9.1
import { SceneManager } from "./world/SceneManager"; // Phase 15: 取代 CityGenerator
import { MapOverrideSystem } from "./systems/MapOverrideSystem"; // Map Editor P5
import { DebugUISystem } from "./systems/DebugUISystem"; // Phase 15: Debug UI
import { PlayerManager } from "./entities/PlayerManager";
import { EnemyManager } from "./entities/EnemyManager";
import { LootManager } from "./entities/LootManager"; // Phase 8
import { SoundManager } from "./systems/SoundManager"; // Phase 11
import { ParticleSystem } from "./systems/ParticleSystem"; // Phase 11
import { updateFloatingOrigin } from "./utils/floatingOrigin";
import { createEngine, createIsometricCamera, setupScene, updateCameraFollow, updateCameraOrtho, teleportCamera } from "./utils/BabylonUtils";
import { firebaseService } from "./services/FirebaseService"; // Phase 13: 自動登入

/**
 * 主入口 - 遊戲初始化和場景創建
 */

// --- 計算動態 idealWidth ---
// 根據螢幕尺寸動態設定，確保 UI 在任何設備上都有合適的大小
function calculateIdealWidth(): number {
    const screenWidth = window.innerWidth;
    const screenHeight = window.innerHeight;
    const minDimension = Math.min(screenWidth, screenHeight);

    // 使用較小維度作為基準，確保橫屏竪屏都適用
    // 基準：375px (手機) -> 768, 1920px (桌面) -> 1920
    // 公式：minDimension * 2，但限制在 768-1920 範圍內
    return Math.max(768, Math.min(1920, minDimension * 2));
}

// --- 全局 UI Texture 引用（用於 resize 時更新）---
let globalUITexture: GUI.AdvancedDynamicTexture | null = null;
/** 揸車嗰陣畫面拉闊幾多倍（VehicleSystem 決定） */
let cameraScale = 1;

// --- 初始化載入螢幕 ---
console.log("🎮 Initializing Gangs Online...");
const loadingScreen = new LoadingScreen();
loadingScreen.updateText("正在初始化引擎...");

// --- 獲取 Canvas ---
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
if (!canvas) {
    console.error("❌ Canvas element not found!");
    throw new Error("Canvas element 'renderCanvas' not found");
}
console.log("✅ Canvas found:", canvas);

// --- 創建引擎 ---
const engine = createEngine(canvas);
console.log("✅ BabylonJS Engine created");

// --- 創建 Colyseus 客戶端 ---
loadingScreen.updateText("正在連接伺服器...");
const client = new Client.Client(config.serverUrl);
console.log("✅ Colyseus Client created, server:", config.serverUrl);

// --- 檢查伺服器版本（0.7.1）---
const checkServerVersion = async (): Promise<string> => {
    try {
        const httpUrl = config.serverUrl.replace("ws://", "http://").replace("wss://", "https://");
        const response = await fetch(`${httpUrl}/version`, { timeout: 5000 } as any);
        const data = await response.json();
        return data.version;
    } catch (error) {
        console.error("Failed to fetch server version:", error);
        return "unknown"; // 失敗時返回 unknown 而不是阻塞
    }
};

/**
 * 創建遊戲場景
 * @param loginResult - 登入結果（包含 userId 和 characterName）
 */
const createScene = async (loginResult: LoginResult): Promise<BABYLON.Scene> => {
    console.log("🌍 Creating scene...");
    loadingScreen.updateText("正在創建遊戲世界...");

    const scene = new BABYLON.Scene(engine);

    // 設置場景（光照、碰撞等）
    const sunShadow = setupScene(scene);

    // 創建相機
    const camera = createIsometricCamera(scene, engine);

    // Phase 15: 創建場景管理器（取代 CityGenerator）
    const sceneManager = new SceneManager(scene);

    // Phase 15: 創建 Debug UI 系統
    const debugUI = new DebugUISystem(scene);

    // Phase 15: 載入場景（帶進度條）
    loadingScreen.updateText("正在載入場景模型...");
    try {
        await sceneManager.initialize((progress) => {
            loadingScreen.updateProgress(progress);
        });
        console.log("✅ Scene loaded successfully");

        // Map Editor P5: 套用後台地圖編輯（移走/移動/替換/新增）
        try {
            const mapOverrideSystem = new MapOverrideSystem(scene);
            await mapOverrideSystem.apply(sceneManager);
        } catch (overrideError) {
            console.error("❌ Failed to apply map overrides:", overrideError);
        }

        // 大廈、街道道具投影，地面接影（要喺後台編輯套用之後，新增嘅大廈先有影）
        sceneManager.setupShadows(sunShadow);
    } catch (error) {
        console.error("❌ Failed to load scene:", error);
    }

    // --- UI Layer ---
    const uiTexture = GUI.AdvancedDynamicTexture.CreateFullscreenUI("UI");
    // Phase 9.1: 動態設置理想寬度，確保 UI 在不同設備上都有合適的大小
    uiTexture.idealWidth = calculateIdealWidth();
    uiTexture.useSmallestIdeal = true;
    globalUITexture = uiTexture; // 保存引用供 resize 時使用

    // --- 初始化系統 ---
    const uiSystem = new UISystem(uiTexture);
    const weaponSystem = new WeaponSystem();
    const playerManager = new PlayerManager(scene, uiSystem, weaponSystem);
    const enemyManager = new EnemyManager(scene, uiSystem); // 敵人管理系統
    playerManager.setSunShadow(sunShadow);
    enemyManager.setSunShadow(sunShadow);

    // Phase 15: 設定地面 mesh 給 PlayerManager（用於地面偵測）
    playerManager.setGroundMeshes(sceneManager.getTerrainMeshes());
    // Phase 16-2: 設定地面 mesh 給 EnemyManager（用於 NPC 地面偵測）
    enemyManager.setGroundMeshes(sceneManager.getTerrainMeshes());

    // === Phase 11: 初始化音效和粒子系統 ===
    const soundManager = new SoundManager(scene);
    const particleSystem = new ParticleSystem(scene);

    // === Phase 16-2: 初始化對話系統 ===
    const dialogueSystem = new DialogueSystem();

    // Phase 20: 藍圖任務 UI（在連接後初始化）
    let questBlueprintUI: QuestBlueprintUI | null = null;

    let mySessionId: string | null = null;
    let lootManager: LootManager | null = null; // Phase 8
    // Phase 10.1: shopSystem 已整合到 hudManager
    let vehicles: VehicleSystem | null = null; // 原裝汽車、公共交通
    let home: HomeSceneSystem | null = null;   // 原裝房屋
    let hudManager: HUDManager | null = null; // Phase 9.1

    // Phase 11: 自動走路拾取的目標
    let pendingPickup: { lootId: string; x: number; z: number } | null = null;

    // Phase 11: 自動走路攻擊的目標
    let pendingAttack: { targetId: string; targetType: EntityType; x: number; z: number } | null = null;

    try {
        // 顯示版本資訊（版本號統一從 shared 導入）
        loadingScreen.updateText("正在檢查版本...");
        loadingScreen.showVersionInfo(GAME_VERSION);

        // Phase 12.1: 使用登入結果
        const userId = loginResult.userId;
        const characterName = loginResult.characterName;
        const isNewUser = loginResult.isNewUser;
        console.log("Firebase UID:", userId, "Character:", characterName, "New:", isNewUser);

        // 連接遊戲房間
        loadingScreen.updateText("正在連接遊戲房間...");
        // Phase 12.1: 傳送 userId 和 characterName 到伺服器
        const room = await client.joinOrCreate("game_room", {
            userId: userId,
            username: characterName || `玩家${userId.substring(0, 6)}`,
            isNewUser: isNewUser
        });
        mySessionId = room.sessionId;
        console.log("Connected! My ID:", mySessionId);

        // 初始化聊天系統（只保留聊天氣泡功能）
        loadingScreen.updateText("正在準備遊戲介面...");
        const chatSystem = new ChatSystem(room, scene, uiTexture);
        // Phase 9.1: 舊的 createChatInput 已移除，改用 HUD 中的聊天輸入

        // === Phase 8: 初始化戰利品系統 ===
        lootManager = new LootManager(scene, room, soundManager, particleSystem); // Phase 11: 傳入音效和粒子系統
        // Phase 9.1: 舊的 InventorySystem UI 已移除，金錢改為在 HUD 顯示
        // Phase 10.1: ShopSystem 已整合到 HUDManager 的 Popup 系統

        // === Phase 11: 初始化音效系統並播放背景音樂 ===
        await soundManager.initialize();
        // 背景音樂在用戶互動後播放（點擊後）
        const startBGM = () => {
            soundManager.playBGM();
            document.removeEventListener("click", startBGM);
            document.removeEventListener("touchstart", startBGM);
        };
        document.addEventListener("click", startBGM, { once: true });
        document.addEventListener("touchstart", startBGM, { once: true });

        // === Phase 9.1: 初始化 HUD 管理器 ===
        hudManager = new HUDManager(uiTexture);
        await hudManager.initialize(room);

        // Phase 15: 暫時隱藏 HUD（測試模式）
        hudManager.setVisible(false);

        // Phase 20: 初始化藍圖任務 UI
        questBlueprintUI = new QuestBlueprintUI(room);
        const questGuide = new QuestGuideSystem(scene,
            () => playerManager.getEntity(room.sessionId)?.mesh.position ?? null,
            (id) => enemyManager.getEntity(id)?.mesh.position ?? null);
        questBlueprintUI.onTarget = (t) => questGuide.setTarget(t);

        // 瞬移本地玩家：位置以客戶端為準（同撳地圖行路一樣），郁完即刻同步返伺服器，
        // 否則未郁之前其他玩家仍然見到舊位置，下線時亦會存返舊位置
        const teleportLocalPlayer = (x: number, z: number) => {
            playerManager.teleportPlayer(room.sessionId, x, z);
            teleportCamera(camera, new BABYLON.Vector3(x, 0, z));
            room.send("set_position", { x, z });
        };

        // Phase 21: 初始化核心系統 UI（U:武器強化 G:社團 P:組隊 T:地盤 H:回出生點 K:測試套件）
        new CoreSystemsUI(room, teleportLocalPlayer);

        // 而家打到幾遠：近身 3 米；有子彈嘅鎗、弩遠啲（同伺服器一樣嘅計法）
        const myAttackRange = (): number => {
            const p = (room.state as any).players?.get(room.sessionId);
            return p ? attackRangeOf(p) : MELEE_RANGE;
        };
        /**
         * 行去打嘅目的地：停喺射程入面少少，唔好行到貼住目標——伺服器記住嘅位置係目的地，
         * 行到貼住就等於未行到已經俾人埋身打
         */
        const approach = (t: { x: number; z: number }) => {
            const me = playerManager.getEntity(room.sessionId)?.mesh.position;
            const d = me ? Math.hypot(me.x - t.x, me.z - t.z) : 0;
            const keep = Math.min(myAttackRange() - 1, d);
            const k = d > 0 ? keep / d : 0;
            room.send("move", { x: t.x + ((me?.x ?? t.x) - t.x) * k, z: t.z + ((me?.z ?? t.z) - t.z) * k });
        };
        /** 出手；有鎗就企定開火（伺服器記住嘅位置係行緊去嘅目的地，要先改返做而家個位） */
        const sendAttack = (targetId: string, type: EntityType) => {
            const me = playerManager.getEntity(room.sessionId)?.mesh.position;
            if (me && myAttackRange() > MELEE_RANGE) room.send("move", { x: me.x, z: me.z });
            soundManager.playMissSound();
            room.send("attack", { targetId, type });
        };

        // 原裝狀態欄（Q 鍵 / HUD「角色」掣）+ 戰鬥字（扣血、Miss、會心）
        const statusUI = new OriginalStatusUI(room, scene, camera, (id) =>
            playerManager.getEntity(id)?.mesh.position ?? enemyManager.getEntity(id)?.mesh.position ?? null);
        // 原裝十二項技能（S）、道具合成（C）
        bindSkillStore(room);
        // 原裝特技、神打：動作、快捷鍵、光環
        const actorOf = (id: string) => playerManager.getEntity(id) ?? enemyManager.getEntity(id);
        const animator = new CombatAnimator(scene, actorOf);
        const specialsUI = new OriginalSpecialsUI(room, animator, (id, text, color, size) => statusUI.showCombatText(id, text, { color, size }));
        statusUI.spiritText = (p) => specialsUI.spiritText(p);
        // 手上武器跟住裝備換
        window.setInterval(() => (room.state as any).players?.forEach((p: any, sid: string) =>
            playerManager.showWeapon(sid, p.equipment?.get("weapon")?.baseId)), 500);
        new SpiritAuraSystem(room, scene, (sid) => playerManager.getEntity(sid)?.mesh);
        const skillsUI = new OriginalSkillsUI(room, specialsUI);
        statusUI.onSkills = () => skillsUI.toggle("skills");
        if (hudManager) {
            hudManager.onCharacterButton = () => statusUI.toggle();
            hudManager.onSkillsButton = () => skillsUI.toggle("skills");
        }

        // 原裝禁區：地上紅圈
        new DangerZoneRenderer(room, scene);

        // 原裝經濟：E 用設施（銀行、大押、醫院）、Y 交易
        vehicles = new VehicleSystem(room, scene, playerManager, sunShadow);
        home = new HomeSceneSystem(room, scene, playerManager, sunShadow, camera);
        const housingUI = new OriginalHousingUI(room, home, (t) => questGuide.setTarget(t));
        new OriginalEconomyUI(room, scene, () => playerManager.getEntity(room.sessionId)?.mesh.position ?? null, vehicles, specialsUI, housingUI);

        // 原裝手提電腦：股票、入侵
        const stocksUI = new OriginalStocksUI(room);
        statusUI.onLaptop = () => stocksUI.open();

        // Phase 16-3: 連接對話系統和商店系統
        dialogueSystem.setOnOpenShop((npcId, shopId, npcName) => {
            console.log(`🏪 [Dialogue->Shop] Opening shop: ${shopId} for NPC: ${npcId}`);
            if (hudManager) {
                hudManager.showShopPopupV2(npcId, shopId, npcName);
            }
        });

        // 監聽聊天訊息 (Phase 13: 支援多頻道)
        room.onMessage("chat", (msg: { sessionId: string; text: string; type?: string; senderName?: string }) => {
            const entity = playerManager.getEntity(msg.sessionId);
            if (entity) {
                chatSystem.createChatBubble(entity.mesh, msg.text);
            }
            // Phase 13: 同步到 HUD 聊天系統，支援頻道類型
            if (hudManager) {
                const player = (room.state as any).players.get(msg.sessionId);
                const senderName = msg.senderName || player?.name || "Unknown";
                // 轉換頻道類型：GLOBAL -> world, GUILD -> guild, PRIVATE -> private
                let channel = "world";
                if (msg.type === "GUILD") channel = "guild";
                else if (msg.type === "PRIVATE") channel = "private";
                hudManager.addChatMessage(senderName, msg.text, channel);
            }
        });

        // === Phase 11: 監聽通知訊息（用於追蹤拾取的物品）===
        room.onMessage("notification", (msg: string) => {
            console.log("📢 Notification:", msg);
            showToast(msg);

            // 解析拾取訊息並添加到最近獲得列表
            if (hudManager && msg.startsWith("執到")) {
                // 金錢拾取：「執到 $100」
                const moneyMatch = msg.match(/執到 \$(\d+)/);
                if (moneyMatch) {
                    const value = parseInt(moneyMatch[1], 10);
                    hudManager.addRecentlyAcquired(
                        { id: "currency", name: `$${value}`, type: "currency", value },
                        true
                    );
                }
                // 物品拾取：「執到 魚蛋 (Fishball)」
                else {
                    const itemName = msg.replace("執到 ", "");
                    hudManager.addRecentlyAcquired(
                        { id: itemName, name: itemName, type: "consumable", value: 0 },
                        false
                    );
                }
            }
        });

        // Phase 16-2: 處理伺服器發送的對話消息
        room.onMessage("dialogue", (data: { npcId: string; npcName: string; dialogueTree: any }) => {
            console.log(`💬 [Server Dialogue] Opening dialogue with ${data.npcName}`);
            // 如果本地對話系統已經打開，忽略
            if (dialogueSystem.isActive()) return;
            // 如果藍圖任務 UI 正在顯示，忽略
            if (questBlueprintUI && questBlueprintUI.isActive()) return;

            const npcData = (room.state as any).enemies.get(data.npcId);
            const linkedShopId = npcData?.linkedShopId || "";
            dialogueSystem.show(data.npcId, data.npcName, data.dialogueTree, linkedShopId);
        });

        // === Phase 13: 被踢出（帳號在其他地方登入）===
        room.onMessage("kicked", (data: { reason: string }) => {
            console.log("⚠️ Kicked:", data.reason);
            alert(data.reason);
            // 重新載入頁面回到登入畫面
            window.location.reload();
        });

        // 伺服器搬人（例如死咗之後喺醫院重生）：所有人即刻瞬移，唔好由舊位置撞住樓行過去
        room.onMessage("teleport", (data: { sessionId: string; x: number; z: number }) => {
            playerManager.teleportPlayer(data.sessionId, data.x, data.z);
            if (data.sessionId === room.sessionId) {
                teleportCamera(camera, new BABYLON.Vector3(data.x, 0, data.z));
            }
        });

        // Phase 15: 設定場景切換回調（更新其他玩家的可見性）
        sceneManager.setOnSceneSwitch((sceneName, position) => {
            const localInPrison = (sceneName === "Prison");

            // 更新所有其他玩家的可見性
            (room.state as any).players.forEach((player: PlayerData, sessionId: string) => {
                if (sessionId === mySessionId) return; // 跳過自己

                const entity = playerManager.getEntity(sessionId);
                if (entity && entity.mesh) {
                    const playerInPrison = (player as any).inPrison || false;
                    const shouldShow = (localInPrison === playerInPrison);
                    entity.mesh.setEnabled(shouldShow);
                    if (entity.ui?.container) {
                        entity.ui.container.isVisible = shouldShow;
                    }
                }
            });
        });

        // 添加玩家
        (room.state as any).players.onAdd(async (player: PlayerData, sessionId: string) => {
            const isSelf = sessionId === room.sessionId;

            if (isSelf) {
                loadingScreen.updateText("正在載入角色模型...");
            }

            const entity = await playerManager.createPlayer(player, sessionId, isSelf);

            // Phase 15: 如果是本地玩家，瞬移到伺服器載入的位置（從 Firebase 讀取或新玩家預設位置）
            if (isSelf) {
                console.log(`📍 [Phase 15] Teleporting to server position: (${player.x.toFixed(1)}, ${player.z.toFixed(1)})`);
                // 瞬移玩家（不是走路）- 使用伺服器提供的位置
                playerManager.teleportPlayer(sessionId, player.x, player.z);
                // 同時瞬移相機，避免相機從遠處慢慢移過來
                teleportCamera(camera, new BABYLON.Vector3(player.x, 0, player.z));
            }

            // 同步位置
            player.onChange(() => {
                playerManager.updateTarget(sessionId, player.x, player.z);
                playerManager.setRunning(sessionId, !!(player as any).running);
            });

            // 同步血量
            let prevHp = player.hp; // Phase 11: 記錄之前的 HP 用於傷害反饋
            player.listen("hp", (currentHp: number) => {
                playerManager.updateHealth(sessionId, currentHp, player.maxHp);

                // === Phase 11: 傷害反饋效果 ===
                const entity = playerManager.getEntity(sessionId);
                if (entity && currentHp < prevHp && currentHp > 0) {
                    // 被傷害時的效果
                    soundManager.playHitSound();
                    particleSystem.createBloodEffect(entity.mesh.position);
                    particleSystem.flashDamage(entity.mesh);
                } else if (entity && currentHp <= 0 && prevHp > 0) {
                    // 死亡時的效果
                    particleSystem.createDeathEffect(entity.mesh.position);
                }
                prevHp = currentHp;
            });

            // 同步戰鬥狀態
            player.listen("inCombatWith", (targetId: string) => {
                playerManager.updateCombatState(sessionId, !!(targetId && targetId !== ""));
            });

            // Phase 14: 監聽所有玩家的罪惡值變化（更新名字顏色）
            player.listen("evilValue", (evilValue: number) => {
                const isWanted = evilValue > 0;
                const entity = playerManager.getEntity(sessionId);
                if (entity && entity.ui && uiSystem) {
                    uiSystem.setPlayerWantedState(entity.ui, isWanted);
                }
            });

            // Phase 11: 記錄之前的等級用於升級反饋
            let prevLevel = player.level;
            player.listen("level", (newLevel: number) => {
                // === Phase 11: 升級效果 ===
                if (newLevel > prevLevel) {
                    const entity = playerManager.getEntity(sessionId);
                    if (entity) {
                        soundManager.playLevelUpSound();
                        particleSystem.createLevelUpEffect(entity.mesh);
                    }
                }
                prevLevel = newLevel;
            });

            // === Phase 9.1: 同步 HUD（僅限自己的角色）===
            if (isSelf && hudManager) {
                // 初始化 HUD 狀態
                hudManager.updateHP(player.hp, player.maxHp);
                hudManager.updateExp(player.xp, player.maxXp);
                hudManager.updateLevel(player.level);
                hudManager.updateMoney(player.money || 0);

                // 監聽血量變化
                player.listen("hp", (currentHp: number) => {
                    hudManager?.updateHP(currentHp, player.maxHp);
                });

                // 監聽經驗值變化
                player.listen("xp", (currentXP: number) => {
                    hudManager?.updateExp(currentXP, player.maxXp);
                });

                // 監聽等級變化
                player.listen("level", (newLevel: number) => {
                    hudManager?.updateLevel(newLevel);
                });

                // 監聽金錢變化
                player.listen("money", (money: number) => {
                    hudManager?.updateMoney(money);
                    // Phase 10.1: 同步到商店 popup 系統
                    hudManager?.updateShopMoney(money);
                });

                // Phase 10.1: 初始化商店系統的金錢
                hudManager?.updateShopMoney(player.money || 0);

                // Phase 11: 監聽背包變化並同步到 HUD
                const playerInventory = (player as any).inventory;
                const syncInventory = () => {
                    if (hudManager && playerInventory) {
                        const items = Array.from(playerInventory).map((item: any) => ({
                            id: item.id,
                            name: item.name,
                            type: item.type,
                            value: item.value,
                        }));
                        hudManager.updateShopInventory(items);
                    }
                };

                // 初始化背包
                if (playerInventory) {
                    syncInventory();

                    // 監聽背包變化
                    playerInventory.onAdd(() => {
                        syncInventory();
                    });
                    playerInventory.onRemove(() => {
                        syncInventory();
                    });
                    playerInventory.onChange(() => {
                        syncInventory();
                    });
                }

                // Phase 10: 監聽任務狀態變化
                player.listen("activeQuest", (quest: any) => {
                    console.log("📋 Quest state changed:", quest);
                    if (quest) {
                        hudManager?.updateQuestState({
                            id: quest.id,
                            name: quest.name,
                            description: quest.description,
                            currentCount: quest.currentCount,
                            requiredCount: quest.requiredCount,
                            completed: quest.completed,
                            rewardXp: quest.rewardXp,
                            rewardMoney: quest.rewardMoney,
                        });
                    } else {
                        hudManager?.updateQuestState(null);
                    }
                });

                // Phase 10: 初始化任務狀態
                if ((player as any).activeQuest) {
                    const quest = (player as any).activeQuest;
                    hudManager?.updateQuestState({
                        id: quest.id,
                        name: quest.name,
                        description: quest.description,
                        currentCount: quest.currentCount,
                        requiredCount: quest.requiredCount,
                        completed: quest.completed,
                        rewardXp: quest.rewardXp,
                        rewardMoney: quest.rewardMoney,
                    });
                }

                // Phase 13: 監聽幫會狀態變化
                player.listen("guildId", (guildId: string) => {
                    hudManager?.updateGuildState(guildId, (player as any).guildName || "");
                    chatSystem.updateGuildId(guildId);
                });

                player.listen("guildName", (guildName: string) => {
                    hudManager?.updateGuildState((player as any).guildId || "", guildName);
                });

                // Phase 13: 初始化幫會狀態
                const initialGuildId = (player as any).guildId || "";
                const initialGuildName = (player as any).guildName || "";
                if (initialGuildId) {
                    hudManager?.updateGuildState(initialGuildId, initialGuildName);
                    chatSystem.updateGuildId(initialGuildId);
                }

                // Phase 13: 連接 HUD 聊天頻道切換到 ChatSystem
                hudManager?.setOnChatChannelChange((channel) => {
                    chatSystem.setChannel(channel);
                });

                // Phase 14: 監聽罪惡值變化
                player.listen("evilValue", (evilValue: number) => {
                    const isWanted = evilValue > 0;
                    hudManager?.setWanted(isWanted);

                    // 更新自己的名字顏色
                    const entity = playerManager.getEntity(sessionId);
                    if (entity && entity.ui && uiSystem) {
                        uiSystem.setPlayerWantedState(entity.ui, isWanted);
                    }
                });

                // Phase 14: 監聽監獄狀態變化（本地玩家專用 UI + 場景切換）
                // Phase 15: 追蹤初始狀態，避免一開始就觸發釋放邏輯
                let localPrevInPrison: boolean | null = null;
                player.listen("inPrison", async (inPrison: boolean) => {
                    // 初始化時記錄狀態
                    if (localPrevInPrison === null) {
                        localPrevInPrison = inPrison;
                        // 如果初始狀態就在監獄，才需要切換場景
                        if (inPrison) {
                            console.log("🔒 [Phase 15] 初始狀態在監獄，切換場景");
                            const releaseTime = (player as any).prisonReleaseTime || (Date.now() + 30000);
                            hudManager?.showPrisonOverlay(releaseTime);
                            try {
                                const prisonPos = await sceneManager.enterPrison();
                                playerManager.teleportPlayer(sessionId, prisonPos.x, prisonPos.z);
                                teleportCamera(camera, prisonPos);
                                playerManager.setGroundMeshes(sceneManager.getCurrentTerrainMeshes());
                            } catch (error) {
                                console.error("❌ 無法載入監獄場景:", error);
                            }
                        }
                        // 初始狀態不在監獄，不做任何事（保持在主地圖）
                        return;
                    }

                    // 狀態沒有變化，不做任何事
                    if (localPrevInPrison === inPrison) return;
                    localPrevInPrison = inPrison;

                    if (inPrison) {
                        console.log("🔒 [Phase 14] 你被送進監獄了！");
                        // Show prison overlay with countdown
                        const releaseTime = (player as any).prisonReleaseTime || (Date.now() + 30000);
                        hudManager?.showPrisonOverlay(releaseTime);

                        // Phase 15: 切換到監獄場景
                        try {
                            const prisonPos = await sceneManager.enterPrison();
                            playerManager.teleportPlayer(sessionId, prisonPos.x, prisonPos.z);
                            teleportCamera(camera, prisonPos);
                            // 更新可行走地形為監獄地形
                            playerManager.setGroundMeshes(sceneManager.getCurrentTerrainMeshes());
                            console.log(`🔒 [Phase 15] 已切換到監獄場景`);
                        } catch (error) {
                            console.error("❌ 無法載入監獄場景:", error);
                        }
                    } else {
                        console.log("🔓 [Phase 14] 你已從監獄釋放！");
                        hudManager?.hidePrisonOverlay();

                        // Phase 15: 切換回主地圖
                        const releasePos = new BABYLON.Vector3(
                            PRISON_CONSTANTS.RELEASE_X,
                            1,
                            PRISON_CONSTANTS.RELEASE_Z
                        );
                        sceneManager.exitPrison(releasePos);
                        playerManager.teleportPlayer(sessionId, releasePos.x, releasePos.z);
                        teleportCamera(camera, releasePos);
                        // 恢復可行走地形為主地圖地形
                        playerManager.setGroundMeshes(sceneManager.getCurrentTerrainMeshes());
                        console.log(`🔓 [Phase 15] 已切換回主地圖`);
                    }
                });

                // Phase 14: 初始化罪惡值狀態
                const initialEvilValue = (player as any).evilValue || 0;
                if (initialEvilValue > 0) {
                    hudManager?.setWanted(true);
                }
            }

            // Phase 14: 監聽所有玩家的監獄狀態變化（用於顯示/隱藏其他玩家）
            // 這個監聯在 if (isSelf) 區塊外面，所以對所有玩家都有效
            // Phase 15: 本地玩家的場景切換在上面的 isSelf 區塊處理，這裡只處理其他玩家的可見性
            if (!isSelf) {
                let prevInPrison: boolean | null = null;
                player.listen("inPrison", (inPrison: boolean) => {
                    if (prevInPrison === null) {
                        prevInPrison = inPrison;
                    } else {
                        prevInPrison = inPrison;
                    }

                    // 根據本地玩家和其他玩家是否在同一場景來決定可見性
                    const entity = playerManager.getEntity(sessionId);
                    if (entity && entity.mesh) {
                        const localInPrison = sceneManager.isInPrisonScene();
                        // 如果雙方都在監獄或都不在監獄，則顯示；否則隱藏
                        const shouldShow = (localInPrison === inPrison);
                        entity.mesh.setEnabled(shouldShow);
                        if (entity.ui?.container) {
                            entity.ui.container.isVisible = shouldShow;
                        }
                    }
                });
            }
        });

        // 移除玩家
        (room.state as any).players.onRemove((player: PlayerData, sessionId: string) => {
            playerManager.removePlayer(sessionId);
        });

        // --- 敵人事件處理 ---
        const setupEnemySystem = async () => {
            try {
                const enemiesMap = (room.state as any).enemies;

                if (!enemiesMap) {
                    setTimeout(setupEnemySystem, 500);
                    return;
                }

                // 為已存在的敵人創建實體（使用 Promise.allSettled 確保個別失敗不影響其他）
                const enemyCreationPromises: Promise<any>[] = [];
                enemiesMap.forEach((enemy: any, enemyId: string) => {
                    enemyCreationPromises.push(enemyManager.createEnemy(enemy, enemyId));
                });
                const results = await Promise.allSettled(enemyCreationPromises);

                // 統計創建結果
                const succeeded = results.filter(r => r.status === 'fulfilled').length;
                const failed = results.filter(r => r.status === 'rejected').length;
                if (failed > 0) {
                    console.warn(`⚠️ Enemy/NPC creation: ${succeeded} succeeded, ${failed} failed`);
                    results.forEach((result, index) => {
                        if (result.status === 'rejected') {
                            console.error(`❌ Failed to create enemy/NPC:`, result.reason);
                        }
                    });
                } else {
                    console.log(`✅ All ${succeeded} enemies/NPCs created successfully`);
                }

                // 設置新敵人加入的監聽器
                enemiesMap.onAdd(async (enemy: any, enemyId: string) => {
                    if (enemyManager.getEntity(enemyId)) return;
                    try {
                        await enemyManager.createEnemy(enemy, enemyId);
                    } catch (error) {
                        console.error(`❌ Failed to create enemy/NPC ${enemyId}:`, error);
                    }
                });

                // 設置敵人移除的監聽器
                enemiesMap.onRemove((enemy: any, enemyId: string) => {
                    enemyManager.removeEnemy(enemyId);
                });
            } catch (error) {
                console.error("❌ Error setting up enemy system:", error);
                setTimeout(setupEnemySystem, 500);
            }
        };

        // 延遲執行以確保房間狀態完全初始化
        setTimeout(setupEnemySystem, 100);

        // --- Helper: 檢查是否為建築物 (Phase 15: 支援 b_ 和 B_ 開頭) ---
        const isBuildingMesh = (mesh: BABYLON.AbstractMesh): boolean => {
            return mesh.name.startsWith("b_") ||
                   mesh.name.toUpperCase().startsWith("B") ||
                   sceneManager.isBuilding(mesh);
        };

        // --- Helper: 檢查是否為地形 (Phase 15: 支援 T_ 開頭) ---
        const isTerrainMesh = (mesh: BABYLON.AbstractMesh): boolean => {
            return mesh.name.toUpperCase().startsWith("T") ||
                   mesh.name === "ground" ||
                   mesh.name === "road" ||
                   sceneManager.isTerrain(mesh);
        };

        // --- Helper: 找到可互動物件（穿透建築物）---
        const findInteractiveTarget = (x: number, y: number): { type: 'loot' | 'npc' | 'enemy' | 'player' | null, mesh: BABYLON.AbstractMesh | null, id?: string } => {
            // 創建射線
            const ray = scene.createPickingRay(x, y, BABYLON.Matrix.Identity(), camera);

            // 使用 multiPickWithRay 並設定 predicate 跳過建築物
            const pickResults = scene.multiPickWithRay(ray, (mesh) => {
                // Phase 15: 跳過建築物（支援 b_ 和 B_ 開頭）
                if (isBuildingMesh(mesh)) return false;
                // Phase 15: 跳過地形（支援 T_ 開頭）
                if (isTerrainMesh(mesh)) return false;
                return true;
            });

            if (!pickResults) return { type: null, mesh: null };

            for (const pickResult of pickResults) {
                if (!pickResult.hit || !pickResult.pickedMesh) continue;

                // 檢查戰利品
                if (lootManager && lootManager.isLootMesh(pickResult.pickedMesh)) {
                    return { type: 'loot', mesh: pickResult.pickedMesh, id: lootManager.getLootId(pickResult.pickedMesh) || undefined };
                }

                // 找到根節點
                let rootMesh: BABYLON.Node = pickResult.pickedMesh;
                while (rootMesh.parent) {
                    rootMesh = rootMesh.parent;
                }

                if (rootMesh instanceof BABYLON.AbstractMesh && rootMesh.metadata) {
                    // NPC
                    if (rootMesh.metadata.type === "npc") {
                        return { type: 'npc', mesh: rootMesh, id: rootMesh.metadata.id };
                    }
                    // 敵人
                    if (rootMesh.metadata.type === "enemy") {
                        return { type: 'enemy', mesh: rootMesh, id: rootMesh.metadata.id };
                    }
                    // 其他玩家
                    if (rootMesh.metadata.sessionId && rootMesh.metadata.sessionId !== mySessionId) {
                        return { type: 'player', mesh: rootMesh, id: rootMesh.metadata.sessionId };
                    }
                }
            }
            return { type: null, mesh: null };
        };

        // --- Phase 10.1: 滑鼠 hover 時改變 cursor ---
        const canvas = scene.getEngine().getRenderingCanvas();
        scene.onPointerObservable.add((pointerInfo) => {
            if (!canvas) return;
            if (pointerInfo.type !== BABYLON.PointerEventTypes.POINTERMOVE) return;

            const target = findInteractiveTarget(scene.pointerX, scene.pointerY);

            switch (target.type) {
                case 'loot':
                    canvas.style.cursor = "pointer";
                    break;
                case 'npc':
                    // Phase 14: 市民和警察 NPC 可攻擊，顯示攻擊游標
                    if (target.id?.startsWith("npc_citizen_") || target.id?.startsWith("npc_police_")) {
                        canvas.style.cursor = "crosshair";
                    } else {
                        canvas.style.cursor = "pointer";
                    }
                    break;
                case 'enemy':
                case 'player':
                    canvas.style.cursor = "crosshair";
                    break;
                default:
                    canvas.style.cursor = "default";
            }
        });

        // --- 輸入處理：點擊攻擊、拾取戰利品或移動 (Phase 8 更新) ---
        scene.onPointerDown = (evt, pickResult) => {
            if (home?.pointerDown(evt as PointerEvent)) return; // 喺屋企、睇樓
            if (vehicles?.pointerDown()) return; // 揸緊車：撳地圖 = 揸去嗰度
            // Phase 16-2: 對話系統顯示時，只允許點擊 NPC 重新打開對話，其他輸入忽略
            if (dialogueSystem.isActive()) {
                const target = findInteractiveTarget(scene.pointerX, scene.pointerY);
                // 只處理 NPC 點擊
                if (target.type === 'npc' && target.id) {
                    // NPC 點擊處理會在下面執行
                } else {
                    // 忽略其他所有輸入
                    return;
                }
            }

            // 先用 multiPick 找可互動物件（穿透建築物）
            const target = findInteractiveTarget(scene.pointerX, scene.pointerY);

            if (target.type === 'loot' && target.id && target.mesh) {
                const myEntity = playerManager.getEntity(mySessionId!);
                if (myEntity) {
                    // 計算玩家到戰利品的距離
                    const lootPos = target.mesh.position;
                    const dx = myEntity.mesh.position.x - lootPos.x;
                    const dz = myEntity.mesh.position.z - lootPos.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);

                    if (dist <= GAME_CONSTANTS.LOOT_PICKUP_RANGE) {
                        // 在拾取範圍內，直接拾取
                        console.log("📦 Picking up loot:", target.id);
                        room.send("pickup", target.id);
                        pendingPickup = null;
                    } else {
                        // 太遠了，先走過去
                        console.log("🚶 Walking to loot:", target.id, `(距離: ${dist.toFixed(2)})`);
                        pendingPickup = { lootId: target.id, x: lootPos.x, z: lootPos.z };
                        room.send("move", { x: lootPos.x, z: lootPos.z });
                    }
                } else {
                    // 玩家實體不存在，直接嘗試拾取
                    console.log("📦 Picking up loot:", target.id);
                    room.send("pickup", target.id);
                }
                return;
            }

            if (target.type === 'npc' && target.id && hudManager) {
                console.log("👔 Clicked NPC:", target.id);

                // Phase 20: 如果藍圖任務 UI 正在顯示，忽略點擊
                if (questBlueprintUI && questBlueprintUI.isActive()) {
                    return;
                }

                // Phase 16-2: 從 room.state 獲取完整 NPC 數據
                const npcData = (room.state as any).enemies.get(target.id);
                if (!npcData) {
                    console.warn("⚠️ NPC data not found for:", target.id);
                    return;
                }

                // 處理舊的硬編碼 NPC（向後兼容）
                if (target.id === "npc_quest") {
                    hudManager.showPopup("任務", "quest");
                    return;
                } else if (target.id === "npc_shopkeeper") {
                    hudManager.showShopPopup();
                    return;
                }

                // Phase 20: 發送 interact 到伺服器以檢查藍圖任務
                // 伺服器會回應 bpQuestAvailable（如果有任務）或 dialogue（如果有對話樹）
                // 對藍圖任務 NPC (quest_npc_*) 只靠伺服器回應，不走本地 UI
                // 街上「有口信」嘅人（原裝通風報訊）都一樣
                if (target.id.startsWith("quest_npc_") || target.id.startsWith(MESSENGER_ID_PREFIX)) {
                    room.send("interact", { npcId: target.id });
                    return;
                }

                room.send("interact", { npcId: target.id });

                // Phase 16-2: 新的對話系統 - 檢查是否有對話樹
                if (npcData.dialogueTreeJson && npcData.dialogueTreeJson !== "") {
                    try {
                        const dialogueTree = JSON.parse(npcData.dialogueTreeJson);
                        // Phase 16-3: 傳遞 linkedShopId 以支援對話中的 open_shop 動作
                        dialogueSystem.show(target.id, npcData.name, dialogueTree, npcData.linkedShopId);
                        return;
                    } catch (error) {
                        console.error("⚠️ Failed to parse dialogue tree:", error);
                    }
                }

                // Phase 16-2: 根據 npcType 處理不同互動
                const npcType = npcData.npcType;

                if (npcType === 'shop') {
                    // 商店 NPC
                    console.log("🏪 Opening shop");

                    // Phase 16.3: 檢查是否有 linkedShopId（新的動態商店系統）
                    if (npcData.linkedShopId && npcData.linkedShopId !== "") {
                        console.log("🏪 [Phase 16.3] Opening dynamic shop:", npcData.linkedShopId);
                        hudManager.showShopPopupV2(target.id, npcData.linkedShopId, npcData.name || "商店");
                    } else {
                        // 向後兼容：使用舊的商店系統
                        console.log("🏪 [Legacy] Opening static shop");
                        hudManager.showShopPopup();
                    }
                    return;
                } else if (npcType === 'quest') {
                    // 任務 NPC
                    console.log("📜 Opening quest");
                    hudManager.showPopup("任務", "quest");
                    return;
                } else if (npcType === 'citizen' || npcType === 'police' || npcType === 'gangs') {
                    // 可攻擊的 NPC（市民、警察、幫派成員）
                    const myEntity = playerManager.getEntity(mySessionId!);
                    if (myEntity && target.mesh) {
                        const targetPos = target.mesh.position;
                        const dx = myEntity.mesh.position.x - targetPos.x;
                        const dz = myEntity.mesh.position.z - targetPos.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);

                        if (dist <= myAttackRange()) {
                            console.log(`🗡️ Attacking ${npcType} NPC:`, target.id);
                            sendAttack(target.id, "enemy");
                        } else {
                            console.log(`🚶 Walking to ${npcType} NPC:`, target.id);
                            pendingAttack = { targetId: target.id, targetType: "enemy", x: targetPos.x, z: targetPos.z };
                            approach(targetPos);
                        }
                    }
                    return;
                }

                // 未知 NPC 類型，顯示提示
                console.log("ℹ️ NPC has no interaction available");
                return;
            }

            if (target.type === 'enemy' && target.id && target.mesh) {
                const myEntity = playerManager.getEntity(mySessionId!);
                if (myEntity) {
                    const targetPos = target.mesh.position;
                    const dx = myEntity.mesh.position.x - targetPos.x;
                    const dz = myEntity.mesh.position.z - targetPos.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);

                    if (dist <= myAttackRange()) {
                        // 在攻擊範圍內，直接攻擊
                        console.log("🗡️ Attacking enemy:", target.id);
                        sendAttack(target.id, "enemy");
                        pendingAttack = null;
                    } else {
                        // 太遠了，先走過去
                        console.log("🚶 Walking to enemy:", target.id, `(距離: ${dist.toFixed(2)})`);
                        pendingAttack = { targetId: target.id, targetType: "enemy", x: targetPos.x, z: targetPos.z };
                        approach(targetPos);
                    }
                } else {
                    console.log("🗡️ Attacking enemy:", target.id);
                    sendAttack(target.id, "enemy");
                }
                return;
            }

            if (target.type === 'player' && target.id && target.mesh) {
                const myEntity = playerManager.getEntity(mySessionId!);
                if (myEntity) {
                    const targetPos = target.mesh.position;
                    const dx = myEntity.mesh.position.x - targetPos.x;
                    const dz = myEntity.mesh.position.z - targetPos.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);

                    if (dist <= myAttackRange()) {
                        // 在攻擊範圍內，直接攻擊
                        console.log("🗡️ Attacking player:", target.id);
                        sendAttack(target.id, "player");
                        pendingAttack = null;
                    } else {
                        // 太遠了，先走過去
                        console.log("🚶 Walking to player:", target.id, `(距離: ${dist.toFixed(2)})`);
                        pendingAttack = { targetId: target.id, targetType: "player", x: targetPos.x, z: targetPos.z };
                        approach(targetPos);
                    }
                } else {
                    console.log("🗡️ Attacking player:", target.id);
                    sendAttack(target.id, "player");
                }
                return;
            }

            // 點擊地面 -> 移動（支持穿透建筑物）
            // Phase 11: 取消待執行的拾取和攻擊
            pendingPickup = null;
            pendingAttack = null;

            if (pickResult.hit && pickResult.pickedMesh && pickResult.pickedPoint) {
                let targetPoint = null;

                // Phase 15: 如果點擊了建筑物，嘗試找到後面的地形
                if (isBuildingMesh(pickResult.pickedMesh)) {
                    // 優先使用射線穿透找到實際點擊位置的地形
                    const ray = scene.createPickingRay(
                        scene.pointerX,
                        scene.pointerY,
                        BABYLON.Matrix.Identity(),
                        camera
                    );

                    const hits = scene.multiPickWithRay(ray);
                    if (hits) {
                        for (const hit of hits) {
                            // 找到第一個非建築物的地形/物品
                            if (hit.pickedMesh &&
                                !isBuildingMesh(hit.pickedMesh) &&
                                hit.pickedPoint) {
                                targetPoint = hit.pickedPoint;
                                break;
                            }
                        }
                    }

                    // 如果射線沒找到，才用建築物中心投射（備用方案）
                    if (!targetPoint) {
                        const terrainBehind = sceneManager.getTerrainBehindBuilding(
                            pickResult.pickedMesh,
                            camera.position
                        );
                        if (terrainBehind) {
                            targetPoint = terrainBehind;
                        }
                    }
                } else {
                    targetPoint = pickResult.pickedPoint;
                }

                if (targetPoint) {
                    room.send("move", {
                        x: targetPoint.x,
                        z: targetPoint.z,
                    });
                }
            }
        };

        // --- 遊戲迴圈（動畫 & 移動）---
        scene.registerBeforeRender(() => {
            // 更新所有玩家
            playerManager.updateAll();

            // 更新所有敵人
            enemyManager.updateAll();
            vehicles?.update();
            home?.update();
            questGuide.update();

            // Phase 15: 更新建築物遮擋效果（使用 SceneManager）
            if (mySessionId) {
                const myEntity = playerManager.getEntity(mySessionId);
                if (myEntity) {
                    // 相機跟隨
                    updateCameraFollow(camera, { position: home?.focus() ?? vehicles?.focus(myEntity.mesh.position) ?? myEntity.mesh.position });
                    const zoom = home?.cameraZoom() ?? vehicles?.cameraZoom() ?? 1;
                    if (zoom !== cameraScale) { cameraScale = zoom; updateCameraOrtho(camera, scene.getEngine() as BABYLON.Engine, zoom); }

                    // Phase 15: 更新 Debug UI 座標
                    debugUI.setPlayerPosition(myEntity.mesh.position);

                    // Phase 15: 檢查並更新建築物透明度（當玩家在建築物後面時）
                    sceneManager.updateBuildingOcclusion(myEntity.mesh.position, camera);

                    // Phase 11: 自動走路拾取
                    if (pendingPickup) {
                        const dx = myEntity.mesh.position.x - pendingPickup.x;
                        const dz = myEntity.mesh.position.z - pendingPickup.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);

                        if (dist <= GAME_CONSTANTS.LOOT_PICKUP_RANGE) {
                            // 到達拾取範圍，執行拾取
                            console.log("📦 Auto-picking up loot:", pendingPickup.lootId);
                            room.send("pickup", pendingPickup.lootId);
                            pendingPickup = null;
                        }
                    }

                    // Phase 11: 自動走路攻擊（目標行開咗就跟住行）
                    if (pendingAttack) {
                        const live = (pendingAttack.targetType === "player" ? playerManager : enemyManager)
                            .getEntity(pendingAttack.targetId)?.mesh.position;
                        const me = myEntity.mesh.position;
                        if (!live) {
                            pendingAttack = null;
                        } else if (Math.hypot(me.x - live.x, me.z - live.z) <= myAttackRange()) {
                            // 到達攻擊範圍，執行攻擊
                            console.log("🗡️ Auto-attacking:", pendingAttack.targetId);
                            sendAttack(pendingAttack.targetId, pendingAttack.targetType);
                            pendingAttack = null;
                        } else if (Math.hypot(live.x - pendingAttack.x, live.z - pendingAttack.z) > 1.5) {
                            pendingAttack.x = live.x;
                            pendingAttack.z = live.z;
                            approach(live);
                        }
                    }
                }
            }
        });
    } catch (e) {
        console.error("Connection Failed:", e);
    }

    // 要排喺遊戲迴圈（鏡頭跟隨）之後：跟住今幀嘅鏡頭位置更新繪圖原點同陰影範圍
    const focus = new BABYLON.Vector3();
    scene.registerBeforeRender(() => {
        updateFloatingOrigin(scene, camera.position);
        focus.set(camera.position.x - cameraConfig.offset.x, 0, camera.position.z - cameraConfig.offset.z);
        sunShadow.update(focus);
    });

    return scene;
};

// --- 啟動應用 ---
console.log("🚀 Starting application...");

/**
 * 本機開發免登入：網址加 `?devlogin=角色名`（例如 http://localhost:5173/?devlogin=測試員）。
 * 只限 `vite` 開發模式而且主機係 localhost / 127.0.0.1，正式 build 完全唔會生效。
 * userId 用 `dev-<角色名>-<分頁 ID>`，伺服器照收；唔經 Firebase Auth，所以要登入先讀到嘅 Firestore 資料會讀唔到
 * （公開可讀嘅例如地圖擺放就照讀）。
 *
 * 分頁 ID 存喺 sessionStorage：同一分頁重新載入用返同一個，唔同分頁就唔同。伺服器「一個帳號一個連線」
 * 會踢走舊連線，而被踢嘅分頁會自動重新載入再入返嚟——如果兩個分頁共用同一個 userId，就會你踢我、我踢你咁循環。
 */
const getDevLogin = (): LoginResult | null => {
    if (!import.meta.env.DEV) return null;
    if (!["localhost", "127.0.0.1"].includes(window.location.hostname)) return null;
    const name = new URLSearchParams(window.location.search).get("devlogin");
    if (!name) return null;
    let tabId = sessionStorage.getItem("devLoginTab");
    if (!tabId) {
        tabId = Math.random().toString(36).slice(2, 8);
        sessionStorage.setItem("devLoginTab", tabId);
    }
    return { success: true, userId: `dev-${name}-${tabId}`, characterName: name, isNewUser: true };
};

/**
 * 啟動遊戲（處理自動登入）
 */
const startGame = async () => {
    // 本機開發免登入：淨係 vite dev + localhost 先生效，唔會喺 Firebase 開任何帳戶
    const devLogin = getDevLogin();
    if (devLogin) {
        console.log("🧪 Dev login（跳過 Firebase 登入）:", devLogin.characterName);
        // 照樣初始化 Firebase（唔登入），等地圖擺放（map_overrides）照讀得到
        firebaseService.initialize();
        loadingScreen.updateText("正在初始化遊戲...");
        await startScene(devLogin);
        return;
    }

    // Phase 13: 檢查是否已有登入狀態（自動登入）
    loadingScreen.updateText("正在檢查登入狀態...");

    try {
        firebaseService.initialize();
        const existingUser = await firebaseService.waitForAuthReady();

        if (existingUser) {
            // 已登入用戶 - 自動進入遊戲
            console.log("✅ Auto-login: User already authenticated:", existingUser.uid);
            loadingScreen.updateText("正在自動登入...");

            const loginResult: LoginResult = {
                success: true,
                userId: existingUser.uid,
                characterName: "", // 從伺服器載入
                isNewUser: false
            };

            await startScene(loginResult);
        } else {
            // 未登入 - 顯示登入畫面
            loadingScreen.updateText(""); // 清空文字但保留背景

            const loginScreen = new LoginScreen();
            const loginResult = await loginScreen.show();
            console.log("✅ Login successful:", loginResult);

            loadingScreen.updateText("正在初始化遊戲...");
            await startScene(loginResult);
        }
    } catch (error: any) {
        console.error("❌ Startup error:", error);
        loadingScreen.showError(error);
    }
};

/**
 * 啟動遊戲場景
 */
const startScene = async (loginResult: LoginResult) => {
    try {
        const scene = await createScene(loginResult);
        console.log("✅ Scene created successfully!");
        loadingScreen.updateText("即將進入遊戲...");

        // 延遲隱藏載入螢幕，確保一切就緒
        setTimeout(() => {
            loadingScreen.hide();
        }, 1000);

        engine.runRenderLoop(() => {
            scene.render();
        });
        console.log("✅ Render loop started!");
    } catch (error: any) {
        console.error("❌ Failed to create scene:", error);
        console.error("Stack trace:", error.stack);
        loadingScreen.showError(error);
    }
};

// 啟動遊戲
startGame();

// --- 視窗大小調整 ---
const handleResize = () => {
    engine.resize();

    // 更新 UI idealWidth，確保 HUD 在不同設備上都有合適的大小
    if (globalUITexture) {
        globalUITexture.idealWidth = calculateIdealWidth();
    }

    // 更新相機正交邊界，確保畫面不會變形
    const scene = engine.scenes[0];
    if (scene && scene.activeCamera) {
        updateCameraOrtho(scene.activeCamera as BABYLON.FreeCamera, engine, cameraScale);
    }
};

window.addEventListener("resize", handleResize);

// --- 全螢幕切換處理 ---
const handleFullscreenChange = () => {
    // 延遲執行以確保瀏覽器完成全螢幕切換
    setTimeout(() => {
        handleResize();
    }, 100);
};

document.addEventListener("fullscreenchange", handleFullscreenChange);
document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
document.addEventListener("mozfullscreenchange", handleFullscreenChange);
document.addEventListener("MSFullscreenChange", handleFullscreenChange);
