/** 所有原裝任務同任務 NPC（引擎見 server/systems/OriginalQuests.ts） */
import { QUEST_SPOTS } from "./quests.js";
import type { OriginalQuestDef, QuestNpcDef } from "./quests.js";
import { SOCIETY_QUESTS, SOCIETY_QUEST_NPCS } from "./questsSociety.js";
import { POLICE_QUESTS, POLICE_QUEST_NPCS } from "./questsPolice.js";
import { STORY_QUESTS, STORY_QUEST_NPCS } from "./questsStory.js";
import { CIVIL_QUESTS, CIVIL_QUEST_NPCS } from "./questsCivil.js";
import { CIVIL_MORE_QUESTS, CIVIL_MORE_NPCS } from "./questsCivilMore.js";
import { fillNames, nameOf } from "./names.js";
import { DEFAULT_SOCIETIES } from "./professions.js";

export const ALL_ORIGINAL_QUESTS: OriginalQuestDef[] = [...SOCIETY_QUESTS, ...POLICE_QUESTS, ...STORY_QUESTS, ...CIVIL_QUESTS, ...CIVIL_MORE_QUESTS];
export const ALL_QUEST_NPCS: QuestNpcDef[] = [...SOCIETY_QUEST_NPCS, ...POLICE_QUEST_NPCS, ...STORY_QUEST_NPCS, ...CIVIL_QUEST_NPCS, ...CIVIL_MORE_NPCS];

/** 五個預設社團嘅入會任務：去邊度搵邊個（市民狀態面板用） */
export function joinQuestHints(): { society: string; npc: string; where: string }[] {
    return DEFAULT_SOCIETIES.map((s) => {
        const q = ALL_ORIGINAL_QUESTS.find((x) => x.req.role === "citizen" && x.steps.some((st) => st.do === "join" && nameOf(st.society) === s.name));
        const npc = q ? ALL_QUEST_NPCS.find((n) => n.key === q.giver) : undefined;
        return { society: s.name, npc: npc ? fillNames(npc.name) : "", where: npc ? QUEST_SPOTS[npc.spot]?.name ?? "" : "" };
    });
}
