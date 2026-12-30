/**
 * 原裝遠程武器：鎗、弩、機關炮、火箭炮同子彈（Item.dat、Old_GDD/Bullet_Gun.htm）
 *
 * - 每種鎗要自己嘅子彈；一盒有 bullet 發，用晒就冇咗嗰盒
 * - 氣鎗彈、箭：攻擊 +atk；真子彈：攻擊力 +atk2%
 * - 避彈衣（gun −25 至 −50）：減少鎗械傷害百分比
 * - 冇子彈：當赤手空拳打（暫定）
 */
import { OriginalItem } from "./data.js";
import { ITEM_STYLE as S, originalItem } from "./items.js";

type GunClass = "pistol" | "smg" | "shotgun" | "crossbow" | "cannon" | "rocket";

/** 每類武器打到幾遠（米）；原裝冇寫，暫定 */
export const WEAPON_RANGE: Record<GunClass, number> = { pistol: 10, smg: 12, shotgun: 7, crossbow: 12, cannon: 12, rocket: 14 };
export const MELEE_RANGE = 3;            // 同 GAME_CONSTANTS.ATTACK_RANGE 一樣
export const COMBAT_LEASH = 25;          // 自動戰鬥拉開超過幾多米就算完（暫定）

const AIR_PISTOL = ["tb_30014", "tb_30013", "tb_30116"];
const AIR_SMG = ["tb_30146", "tb_30145", "tb_30149"];
const AIR_SHOTGUN = ["tb_30148", "tb_30147", "tb_30150"];
const MM9_PISTOL = ["tb_30017"], MM45 = ["tb_30154"], MM9_SMG = ["tb_30155"], MM762 = ["tb_30015"], MM556 = ["tb_30153"];
const POLICE_38 = ["tb_30156", "tb_30125"];
const ARROWS = ["tb_30157", "tb_30158", "tb_30159", "tb_30160", "tb_30161"];
const ROCKETS = ["tb_30186", "tb_30187"];

/** 遠程武器 → 類別同用得嘅子彈 */
const RANGED: Record<string, { cls: GunClass; ammo: string[] }> = {
    tb_70002: { cls: "pistol", ammo: AIR_PISTOL }, tb_70023: { cls: "pistol", ammo: AIR_PISTOL },
    tb_70025: { cls: "pistol", ammo: AIR_PISTOL }, tb_70027: { cls: "pistol", ammo: AIR_PISTOL },
    tb_70003: { cls: "smg", ammo: AIR_SMG }, tb_70011: { cls: "smg", ammo: AIR_SMG }, tb_70012: { cls: "smg", ammo: AIR_SMG },
    tb_70013: { cls: "smg", ammo: AIR_SMG }, tb_70014: { cls: "smg", ammo: AIR_SMG }, tb_70015: { cls: "smg", ammo: AIR_SMG },
    tb_70016: { cls: "smg", ammo: AIR_SMG }, tb_70004: { cls: "shotgun", ammo: AIR_SHOTGUN },
    tb_70005: { cls: "pistol", ammo: MM9_PISTOL }, tb_70026: { cls: "pistol", ammo: MM9_PISTOL }, tb_70028: { cls: "pistol", ammo: MM9_PISTOL },
    tb_70024: { cls: "pistol", ammo: MM45 },
    tb_70006: { cls: "smg", ammo: MM9_SMG }, tb_70022: { cls: "smg", ammo: MM9_SMG },
    tb_70017: { cls: "smg", ammo: MM762 },
    tb_70018: { cls: "smg", ammo: MM556 }, tb_70019: { cls: "smg", ammo: MM556 }, tb_70020: { cls: "smg", ammo: MM556 }, tb_70021: { cls: "smg", ammo: MM556 },
    tb_70007: { cls: "shotgun", ammo: ["tb_30016"] },
    tb_70010: { cls: "pistol", ammo: POLICE_38 }, tb_70029: { cls: "pistol", ammo: POLICE_38 }, tb_70038: { cls: "pistol", ammo: ["tb_30162"] },
    tb_70034: { cls: "crossbow", ammo: ARROWS }, tb_70035: { cls: "crossbow", ammo: ARROWS },
    tb_70031: { cls: "cannon", ammo: ["tb_30185"] },
    tb_70030: { cls: "rocket", ammo: ROCKETS }, tb_70036: { cls: "rocket", ammo: ROCKETS }, tb_70037: { cls: "rocket", ammo: ROCKETS },
};

const AIR_AMMO = new Set([...AIR_PISTOL, ...AIR_SMG, ...AIR_SHOTGUN]);
const ALL_AMMO = new Set(Object.values(RANGED).flatMap((r) => r.ammo));

export const isRanged = (baseId: string | undefined | null): boolean => !!baseId && !!RANGED[baseId];
/** 火器（避彈衣減到傷害）：弩唔算 */
export const isFirearm = (baseId: string | undefined | null): boolean => isRanged(baseId) && RANGED[baseId!].cls !== "crossbow";
export const isAirGun = (it: OriginalItem): boolean => it.style === S.GUN && RANGED[it.id]?.ammo.some((a) => AIR_AMMO.has(a)) === true;
/** 黑市賣嘅子彈：真子彈、箭、炮彈 */
export const isRealAmmo = (it: OriginalItem): boolean => it.style === S.AMMO && !AIR_AMMO.has(it.id);
/** 係咪子彈（.38 喺原裝表歸入任務道具，都算） */
export const isAmmo = (baseId: string | undefined | null): boolean => !!baseId && ALL_AMMO.has(baseId);

export const ammoFor = (weaponId: string | undefined | null): readonly string[] => (weaponId && RANGED[weaponId]?.ammo) || [];

interface BagItem { baseId?: string; value?: number }
interface Armed { equipment?: { get(slot: string): BagItem | undefined }; inventory?: { forEach(cb: (it: any, i: number) => void): void } }

/** 裝備緊嘅遠程武器用緊邊盒子彈（背包入面第一盒啱用嘅）；冇就 null */
export function loadedAmmo(p: Armed): { index: number; def: OriginalItem; rounds: number } | null {
    const allowed = ammoFor(p.equipment?.get("weapon")?.baseId);
    if (!allowed.length) return null;
    let found: { index: number; def: OriginalItem; rounds: number } | null = null;
    p.inventory?.forEach((it: BagItem, index: number) => {
        if (found || !it?.baseId || !allowed.includes(it.baseId) || !((it.value ?? 0) > 0)) return;
        found = { index, def: originalItem(it.baseId)!, rounds: it.value! };
    });
    return found;
}

/** 而家打到幾遠：有子彈嘅遠程武器先遠，其他 3 米 */
export function attackRangeOf(p: Armed): number {
    const w = p.equipment?.get("weapon")?.baseId;
    return w && RANGED[w] && loadedAmmo(p) ? WEAPON_RANGE[RANGED[w].cls] : MELEE_RANGE;
}

/** 一盒子彈有幾多發 */
export const roundsPerBox = (baseId: string | undefined | null): number => (isAmmo(baseId) ? originalItem(baseId)?.bullet ?? 0 : 0);
