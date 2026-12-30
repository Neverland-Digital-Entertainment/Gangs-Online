/** 自己嘅十二項技能同短暫效果（伺服器有變先傳 "skills" 過嚟），俾狀態欄、技能頁、職業介紹所共用 */
import { Room } from "colyseus.js";
import { SkillBook, normaliseSkills } from "@gangs-online/shared";

type StatName = "str" | "sta" | "sc" | "parry" | "force";
export const skillStore: {
    skills: SkillBook;
    pill: { up: StatName; down: StatName; pct: number; until: number } | null;
    poison: { pct: number; until: number } | null;
    version: number; // 每次更新 +1，介面用嚟決定使唔使重畫
} = { skills: normaliseSkills(), pill: null, poison: null, version: 0 };

export function bindSkillStore(room: Room): void {
    room.onMessage("skills", (m: any) => {
        skillStore.skills = normaliseSkills(m?.skills);
        skillStore.pill = m?.pill ?? null;
        skillStore.poison = m?.poison ?? null;
        skillStore.version++;
    });
    room.send("skills");
}

export interface BagRow { it: any; index: number; count: number }

/** 背包分組：一樣嘅材料、食物疊埋一行（index = 其中一件嘅位置）；裝備、子彈逐件列 */
export function groupBag(p: any, stackable: (it: any) => boolean): BagRow[] {
    const rows: BagRow[] = [];
    const byId = new Map<string, BagRow>();
    p.inventory?.forEach((it: any, index: number) => {
        if (!it) return;
        const same = stackable(it) ? byId.get(it.baseId) : undefined;
        if (same) { same.count++; return; }
        const row = { it, index, count: 1 };
        rows.push(row);
        if (stackable(it)) byId.set(it.baseId, row);
    });
    return rows;
}
