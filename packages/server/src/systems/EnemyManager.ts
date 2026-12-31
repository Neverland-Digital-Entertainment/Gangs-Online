import { MapSchema } from "@colyseus/schema";
import { Enemy, Player } from "../rooms/schema/GameState";
import { GAME_CONSTANTS, maxHpForLevel, streetToWorld } from "@gangs-online/shared";
import { enemyHitsPlayer } from "./OriginalCombat";

/**
 * EnemyManager - 獨立的敵人管理系統
 * 負責：
 * 1. 生成敵人
 * 2. 敵人 AI（偵測、追逐、攻擊）
 * 3. 敵人重生
 */
export class EnemyManager {
    private enemies: MapSchema<Enemy>;
    private players: MapSchema<Player>;
    private enemyIdCounter: number = 0;

    constructor(enemies: MapSchema<Enemy>, players: MapSchema<Player>) {
        this.enemies = enemies;
        this.players = players;
    }

    /**
     * 初始化：生成初始敵人
     */
    initialize(): void {
        console.log(`🧟 Spawning ${GAME_CONSTANTS.ENEMY_SPAWN_COUNT} enemies...`);
        for (let i = 0; i < GAME_CONSTANTS.ENEMY_SPAWN_COUNT; i++) {
            this.spawnEnemy();
        }
    }

    /**
     * 生成一個敵人
     */
    spawnEnemy(): Enemy {
        const enemy = new Enemy();
        // 使用 mob_thug 前綴方便任務系統匹配
        enemy.id = `mob_thug_${this.enemyIdCounter++}`;
        // 彌敦道行人路（舊值喺原點附近 = 地圖以外）
        const pos = streetToWorld(0.5 + Math.random() * 2, -60 + Math.random() * 120);
        enemy.x = pos.x;
        enemy.z = pos.z;
        enemy.name = "街頭混混";
        enemy.level = 1;
        enemy.maxHp = maxHpForLevel(enemy.level); // 原裝等級表
        enemy.hp = enemy.maxHp;
        enemy.state = "idle";

        this.enemies.set(enemy.id, enemy);
        console.log(`🧟 Spawned enemy: ${enemy.id} at (${enemy.x.toFixed(2)}, ${enemy.z.toFixed(2)})`);

        return enemy;
    }

    /**
     * 移除敵人
     */
    removeEnemy(enemyId: string): void {
        if (this.enemies.has(enemyId)) {
            this.enemies.delete(enemyId);
            console.log(`💀 Enemy ${enemyId} removed`);
        }
    }

    /**
     * AI 更新迴圈（每幀調用）
     * @param deltaTime - 時間差（毫秒）
     */
    update(deltaTime: number): void {
        // 收集需要移除的死亡敵人
        const deadEnemies: string[] = [];

        this.enemies.forEach((enemy, enemyId) => {
            // Phase 9: 跳過 NPC（NPC 是靜態的，不需要 AI）
            if (enemy.type === 'npc') {
                return;
            }

            // Phase 21: 跳過地盤守衛（守衛由 TerritorySystem 的駐守 AI 管理）
            if (enemy.territoryId) {
                return;
            }

            if (enemy.hp <= 0) {
                // 收集死亡敵人 ID，稍後移除
                deadEnemies.push(enemyId);
                return;
            }

            // 尋找最近的活著的玩家
            const nearestPlayer = this.findNearestPlayer(enemy);

            if (nearestPlayer) {
                const distance = this.calculateDistance(enemy, nearestPlayer);

                if (distance < GAME_CONSTANTS.ENEMY_DETECT_RANGE) {
                    // 在偵測範圍內
                    if (distance > GAME_CONSTANTS.ATTACK_RANGE - 0.5) {
                        // 追逐模式
                        this.chasePlayer(enemy, nearestPlayer, distance);
                    } else {
                        // 攻擊模式
                        this.attackPlayer(enemy, nearestPlayer);
                    }
                } else {
                    // 閒置模式
                    enemy.state = "idle";
                }
            } else {
                // 沒有玩家，閒置
                enemy.state = "idle";
            }
        });

        // 清理所有死亡的敵人（避免在迭代中修改 Map）
        deadEnemies.forEach((enemyId) => {
            console.log(`🧹 Auto-removing dead enemy: ${enemyId}`);
            this.removeEnemy(enemyId);
        });
    }

    /**
     * 尋找最近的玩家（原裝冇安全區，全地圖都可以打）
     */
    private findNearestPlayer(enemy: Enemy): Player | null {
        let nearestPlayer: Player | null = null;
        let minDistance = Infinity;

        this.players.forEach((player) => {
            if (player.hp <= 0 || player.inPrison || player.driving || player.riding) return; // 喺車入面打唔到；跳過死亡同坐緊監嘅玩家

            const distance = this.calculateDistance(enemy, player);
            if (distance < minDistance) {
                minDistance = distance;
                nearestPlayer = player;
            }
        });

        return nearestPlayer;
    }

    /**
     * 計算距離
     */
    private calculateDistance(entity1: { x: number; z: number }, entity2: { x: number; z: number }): number {
        const dx = entity1.x - entity2.x;
        const dz = entity1.z - entity2.z;
        return Math.sqrt(dx * dx + dz * dz);
    }

    /**
     * 追逐玩家
     */
    private chasePlayer(enemy: Enemy, player: Player, distance: number): void {
        enemy.state = "chase";

        // 計算移動方向
        const dx = player.x - enemy.x;
        const dz = player.z - enemy.z;

        // 正規化並移動
        enemy.x += (dx / distance) * GAME_CONSTANTS.ENEMY_SPEED;
        enemy.z += (dz / distance) * GAME_CONSTANTS.ENEMY_SPEED;
    }

    /**
     * 攻擊玩家
     */
    private attackPlayer(enemy: Enemy, player: Player): void {
        enemy.state = "attack";

        // 玩家已經同呢隻敵人自動戰鬥：還手由 GameRoom 戰鬥迴圈負責，唔好再多打一次
        if (player.inCombatWithEnemy === enemy.id) return;

        // 隨機機率攻擊（避免每幀都造成傷害）
        if (Math.random() < GAME_CONSTANTS.ENEMY_ATTACK_CHANCE) {
            const res = enemyHitsPlayer(enemy, player); // 原裝公式
            player.hp -= res.damage;
            console.log(`🧟 ${enemy.name} attacked ${player.name}: ${res.hit ? res.damage : "Miss"} HP: ${player.hp}/${player.maxHp}`);

            if (player.hp <= 0) {
                player.hp = 0;
                console.log(`💀 Player ${player.name} was killed by ${enemy.name}`);
            }
        }
    }

    /**
     * 敵人受到傷害
     * @returns 是否死亡
     */
    takeDamage(enemyId: string, damage: number): boolean {
        const enemy = this.enemies.get(enemyId);
        if (!enemy) return false;

        enemy.hp -= damage;
        console.log(`🗡️ Enemy ${enemyId} took ${damage} damage! HP: ${enemy.hp}/${enemy.maxHp}`);

        if (enemy.hp <= 0) {
            enemy.hp = 0;
            return true; // 死亡
        }

        return false; // 仍然存活
    }
}
