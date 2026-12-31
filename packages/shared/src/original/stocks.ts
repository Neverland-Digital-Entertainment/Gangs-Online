/**
 * 原裝買股票同入侵股票行（Old_GDD/MoneyMission.htm「買股票」、Minigames.html、GamePlay.htm 技能「電腦」）
 *
 * 原裝有寫：用手提電腦買賣股票；老虎機形式入侵股票行，要連續接到 PASS! 先成功；成功後 5 秒內揀一隻股票同升定跌；
 * 有機會被察覺而入獄；電腦技能越高，入侵機會越高，做駭客可以攞技能經驗。
 * 上市公司、股價、手續費、升跌幅度原裝冇寫 → 暫定。公司名全部虛構。
 */
export interface StockDef { id: string; name: string; base: number; vol: number }

/** vol = 每次跳價嘅標準差（比例） */
export const STOCKS: readonly StockDef[] = [
    { id: "0101", name: "港峰實業", base: 68, vol: 0.006 },
    { id: "0108", name: "旺電集團", base: 42, vol: 0.005 },
    { id: "0212", name: "興隆銀行", base: 88, vol: 0.005 },
    { id: "0316", name: "鴻圖地產", base: 31, vol: 0.008 },
    { id: "0388", name: "彌城運輸", base: 18, vol: 0.007 },
    { id: "0425", name: "康草藥業", base: 12, vol: 0.009 },
    { id: "0577", name: "海皇航運", base: 9.5, vol: 0.010 },
    { id: "0680", name: "金碗飲食", base: 4.2, vol: 0.010 },
    { id: "0888", name: "極速網絡", base: 2.8, vol: 0.018 },
    { id: "0999", name: "銀光影業", base: 1.2, vol: 0.016 },
];
export const stockDef = (id: unknown): StockDef | undefined => STOCKS.find((s) => s.id === id);

export const LAPTOP = "tb_30021";
export const MODEM = "tb_30022";

export const STOCK_RULES = {
    // ---- 原裝 ----
    HACK_CHOOSE_MS: 5000,           // 入侵成功之後幾耐內要揀
    // ---- 暫定 ----
    LOT: 100,                       // 一手幾多股
    FEE_RATE: 0.005,                // 買、賣各收幾多手續費
    TICK_MS: 20_000,                // 幾耐跳一次價
    HISTORY: 45,                    // 走勢圖記幾多次
    REVERT: 0.01,                   // 每次向合理價拉返幾多（唔會無限升跌）
    MIN_RATIO: 0.2, MAX_RATIO: 5,   // 股價上下限（相對合理價）
    MAX_COST: 200_000,              // 每隻股票最多落幾多本
    HACK_PASSES: 3,                 // 要連續接到幾多次 PASS!
    HACK_CELLS: 8,                  // 轉輪幾多格
    HACK_LIMIT_MS: 25_000,          // 幾耐內要做到
    HACK_COOLDOWN_MS: 15 * 60_000,
    HACK_MOVE: [0.08, 0.15] as const, // 入侵成功改到幾多（升或者跌）
    HACK_EXP_WIN: 5, HACK_EXP_LOSE: 2,
    CAUGHT_BASE: 0.10,              // 冇失手都有機會俾人發現
    CAUGHT_PER_MISS: 0.12,          // 每失手一次加幾多
} as const;

/** 價錢最細跳幾多（港股式） */
export const stockTick = (price: number): number => (price < 10 ? 0.01 : price < 50 ? 0.05 : 0.1);
export const roundPrice = (p: number): number => { const t = stockTick(p); return Math.round(Math.round(p / t) * t * 100) / 100; };

/** 下一口價；rnd 係標準常態亂數 */
export function nextPrice(s: StockDef, price: number, rnd: number): number {
    const drift = STOCK_RULES.REVERT * Math.log(s.base / price);
    const p = price * Math.exp(drift + s.vol * rnd);
    return Math.max(0.01, roundPrice(Math.min(s.base * STOCK_RULES.MAX_RATIO, Math.max(s.base * STOCK_RULES.MIN_RATIO, p))));
}

/** 買 n 股要俾幾多／賣 n 股收返幾多（連手續費，取整） */
export const buyCost = (price: number, n: number): number => Math.ceil(price * n * (1 + STOCK_RULES.FEE_RATE));
export const sellValue = (price: number, n: number): number => Math.floor(price * n * (1 - STOCK_RULES.FEE_RATE));

/** 手上嘅股票：n 股、總共用咗幾多錢買 */
export type StockBook = Record<string, { n: number; cost: number }>;
export function normaliseStocks(raw: unknown): StockBook {
    const out: StockBook = {};
    for (const s of STOCKS) {
        const x = (raw as any)?.[s.id];
        const n = Math.floor(Number(x?.n)), cost = Math.floor(Number(x?.cost));
        if (n > 0) out[s.id] = { n, cost: cost > 0 ? cost : 0 };
    }
    return out;
}

// ==================== 入侵（老虎機） ====================

/** wheel[i] = 第 i 格係咪 PASS!；轉輪每 cellMs 轉一格 */
export interface HackChallenge { wheel: boolean[]; cellMs: number; passes: number; limitMs: number }

/** 電腦技能越高，PASS! 越多、轉得越慢 */
export function makeHack(lv: number, rand: () => number = Math.random): HackChallenge {
    const n = STOCK_RULES.HACK_CELLS;
    const passCells = Math.min(4, 1 + Math.floor(lv / 25));
    const wheel = Array<boolean>(n).fill(false);
    // 平均擺開，唔好全部黐埋
    const off = Math.floor(rand() * n);
    for (let i = 0; i < passCells; i++) wheel[(off + Math.round((i * n) / passCells)) % n] = true;
    return { wheel, cellMs: Math.round(130 + Math.min(lv, 99) * 1.2), passes: STOCK_RULES.HACK_PASSES, limitMs: STOCK_RULES.HACK_LIMIT_MS };
}
export const hackCell = (c: HackChallenge, t: number): number => Math.floor(Math.max(0, t) / c.cellMs) % c.wheel.length;

/**
 * 核對玩家每次撳停嘅時間（由開始計，毫秒）：連續 passes 次 PASS! 先成功，失手就由頭計過。
 * 回傳失手次數；時間亂嚟（倒轉、太密、超時、快過伺服器時鐘）當失敗。
 */
export function checkHack(c: HackChallenge, hits: unknown, elapsedMs: number): { ok: boolean; misses: number } {
    const t = Array.isArray(hits) ? hits.map(Number) : [];
    let streak = 0, misses = 0, last = -Infinity;
    if (t.length > 200) return { ok: false, misses: 0 };
    for (const x of t) {
        if (!Number.isFinite(x) || x < 0 || x - last < 150 || x > c.limitMs || x > elapsedMs + 250) return { ok: false, misses };
        last = x;
        if (c.wheel[hackCell(c, x)]) { if (++streak >= c.passes) return { ok: true, misses }; }
        else { streak = 0; misses++; }
    }
    return { ok: false, misses };
}

/** 俾人發現嘅機會 */
export const caughtChance = (lv: number, misses: number): number =>
    Math.min(0.9, (STOCK_RULES.CAUGHT_BASE + STOCK_RULES.CAUGHT_PER_MISS * misses) * (1 - Math.min(lv, 99) / 150));
