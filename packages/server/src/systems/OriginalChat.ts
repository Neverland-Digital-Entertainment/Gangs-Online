/**
 * 原裝通訊頻道（Old_GDD/GameSystem.html「通訊」）
 *
 * 喺聊天框打：
 *   直接打字            直接對話：附近（LOCAL_RANGE 米內）嘅人睇到，頭頂有對白
 *   /p 名 訊息（/電話） 手提電話：私人對話；對方唔喺線就留言，佢上線收到
 *   /w 訊息（/對講機）  對講機：社團頻道；警察嘅係警隊頻道（所有警察）
 *   /s 訊息（/衛星）    衛星通訊：全服，每句 $50
 *   /r 訊息（/謠言）    謠言廣播：全服、唔顯示名，每句 $500
 *   /gm 訊息            求助 GM 頻道
 */
import { Client } from "colyseus";
import { MapSchema } from "@colyseus/schema";
import { Player } from "../rooms/schema/GameState";

export const CHAT_RULES = {
    LOCAL_RANGE: 40,
    SATELLITE_COST: 50,
    RUMOR_COST: 500,
} as const;

interface Ctx {
    players: MapSchema<Player>;
    clients: () => Client[];
    broadcast: (msg: any) => void;
}

/** 留言信箱（手提電話打畀唔喺線嘅人）：名 → 留言；記喺記憶體，伺服器重開會冇 */
const voicemail = new Map<string, { from: string; text: string; time: number }[]>();

const PREFIX = /^\/(p|電話|w|對講機|s|衛星|r|謠言|gm)\s+([\s\S]+)$/i;

/**
 * 處理原裝頻道；處理咗回傳 true（GameRoom 唔使再行舊邏輯），
 * 普通文字（冇前綴、GLOBAL）當直接對話：只畀附近嘅人。
 */
export function routeOriginalChat(ctx: Ctx, client: Client, me: Player, rawText: string, type: string): boolean {
    const text = String(rawText ?? "").trim();
    if (!text) return true;
    const m = PREFIX.exec(text);
    const reply = (t: string) => client.send("notification", t);

    if (!m) {
        if (type !== "GLOBAL") return false; // 舊介面直接揀 GUILD／PRIVATE：照舊邏輯
        // 直接對話：附近先聽到
        ctx.clients().forEach((c) => {
            const p = ctx.players.get(c.sessionId);
            if (p && Math.hypot(p.x - me.x, p.z - me.z) <= CHAT_RULES.LOCAL_RANGE) {
                c.send("chat", { sessionId: client.sessionId, text, type: "LOCAL", senderName: me.name });
            }
        });
        return true;
    }

    const cmd = m[1].toLowerCase();
    const body = m[2].trim();
    switch (cmd) {
        case "s": case "衛星": {
            if (me.money < CHAT_RULES.SATELLITE_COST) { reply(`衛星通訊每句 $${CHAT_RULES.SATELLITE_COST}，你得 $${me.money}`); return true; }
            me.money -= CHAT_RULES.SATELLITE_COST;
            ctx.broadcast({ sessionId: client.sessionId, text: body, type: "GLOBAL", senderName: `[衛星] ${me.name}` });
            return true;
        }
        case "r": case "謠言": {
            if (me.money < CHAT_RULES.RUMOR_COST) { reply(`謠言廣播每句 $${CHAT_RULES.RUMOR_COST}，你得 $${me.money}`); return true; }
            me.money -= CHAT_RULES.RUMOR_COST;
            ctx.broadcast({ sessionId: "RUMOR", text: body, type: "GLOBAL", senderName: "[謠言]" });
            return true;
        }
        case "w": case "對講機": {
            // 原裝「社團頻道會變為警隊頻道，所有警察都可用同一個頻道交談」
            if (me.role === "police") {
                ctx.clients().forEach((c) => {
                    if (ctx.players.get(c.sessionId)?.role === "police") c.send("chat", { sessionId: client.sessionId, text: body, type: "GUILD", senderName: `[警隊] ${me.name}` });
                });
                return true;
            }
            if (!me.guildId) { reply("你未有社團，對講機冇人聽"); return true; }
            ctx.clients().forEach((c) => {
                const p = ctx.players.get(c.sessionId);
                if (p && p.guildId === me.guildId) c.send("chat", { sessionId: client.sessionId, text: body, type: "GUILD", senderName: `[對講機] ${me.name}` });
            });
            return true;
        }
        case "p": case "電話": {
            const sp = body.indexOf(" ");
            if (sp <= 0) { reply("用法：/p 對方名 訊息"); return true; }
            const name = body.slice(0, sp).trim();
            const msg = body.slice(sp + 1).trim();
            let target: Client | undefined;
            ctx.clients().forEach((c) => { if (ctx.players.get(c.sessionId)?.name === name) target = c; });
            const payload = { sessionId: client.sessionId, text: msg, type: "PRIVATE", senderName: `[電話] ${me.name} → ${name}` };
            if (target) {
                target.send("chat", payload);
                client.send("chat", payload);
            } else {
                const box = voicemail.get(name) ?? [];
                box.push({ from: me.name, text: msg, time: Date.now() });
                voicemail.set(name, box.slice(-20));
                reply(`${name} 唔喺線，已經留咗言`);
            }
            return true;
        }
        case "gm": {
            console.log(`🆘 [GM 頻道] ${me.name}：${body}`);
            reply("已經通知 GM");
            return true;
        }
    }
    return false;
}

/** 上線時派留言 */
export function deliverVoicemail(client: Client, me: Player): void {
    const box = voicemail.get(me.name);
    if (!box?.length) return;
    voicemail.delete(me.name);
    for (const v of box) {
        client.send("chat", { sessionId: "VOICEMAIL", text: v.text, type: "PRIVATE", senderName: `[留言] ${v.from}` });
    }
}
