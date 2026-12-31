/**
 * 房屋貼圖：牆紙、地板、木紋、布料、皮革、畫……全部用 canvas 畫，唔用原裝圖。
 * 每款 1024×1024，四邊接得返。凹凸由顏色深淺計（磚縫暗 = 低）。
 */
type G = CanvasRenderingContext2D;
export const TEX = 1024;
export interface Art {
    /** 一張貼圖蓋幾大（遊戲單位） */
    tile: number;
    rough: number;
    /** 凹凸幾深；負數 = 淺色先係低 */
    bump?: number;
    /** 光滑反光 */
    metal?: number;
    draw: (g: G, glow: G) => void;
    glows?: boolean;
}

export function rng(seed: string): () => number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** 較光／較暗：k = −1..1 */
export function shade(c: string, k: number): string {
    return `rgb(${hex(c).map((v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)).join(",")})`;
}
const fill = (g: G, c: string) => { g.fillStyle = c; g.fillRect(0, 0, TEX, TEX); };
/** 幼細雜點，等顏色唔會死板 */
function noise(g: G, amount: number, r: () => number): void {
    const d = g.getImageData(0, 0, TEX, TEX), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const n = (r() - 0.5) * amount; a[i] += n; a[i + 1] += n; a[i + 2] += n; }
    g.putImageData(d, 0, 0);
}
/** 大塊柔和污漬，四邊接得返 */
function clouds(g: G, c: string, n: number, rad: number, alpha: number, r: () => number): void {
    for (let i = 0; i < n; i++) {
        const x = r() * TEX, y = r() * TEX, q = rad * (0.5 + r());
        for (const dx of [-TEX, 0, TEX]) for (const dy of [-TEX, 0, TEX]) {
            if (x + dx + q < 0 || x + dx - q > TEX || y + dy + q < 0 || y + dy - q > TEX) continue;
            const k = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, q);
            k.addColorStop(0, c); k.addColorStop(1, c.replace(/[\d.]+\)$/, "0)"));
            g.globalAlpha = alpha; g.fillStyle = k; g.fillRect(x + dx - q, y + dy - q, q * 2, q * 2);
        }
    }
    g.globalAlpha = 1;
}
/** 一塊木：紋理沿長邊 */
function board(g: G, x: number, y: number, w: number, h: number, c: string, r: () => number, contrast = 1, vary = 1): void {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = shade(c, (r() - 0.5) * 0.24 * vary); g.fillRect(x, y, w, h);
    const along = w >= h, len = along ? w : h, wide = along ? h : w, lines = Math.max(6, Math.round(wide / 3.2));
    const phase = r() * 9, amp = wide * (0.03 + r() * 0.09);
    for (let i = 0; i < lines; i++) {
        const at = (i + r()) * (wide / lines), dark = r() < 0.72;
        g.strokeStyle = dark ? shade(c, -0.55) : shade(c, 0.35); g.globalAlpha = (0.08 + r() * 0.2) * contrast; g.lineWidth = 0.6 + r() * 1.8;
        g.beginPath();
        for (let s = 0; s <= 8; s++) { const l = (s / 8) * len, q = at + Math.sin(phase + s * 0.8 + i * 0.05) * amp; along ? g.lineTo(x + l, y + q) : g.lineTo(x + q, y + l); }
        g.stroke();
    }
    g.globalAlpha = 1; g.restore();
}
const gap = (g: G, x: number, y: number, w: number, h: number, c = "rgba(20,10,5,0.75)", t = 2) => { g.strokeStyle = c; g.lineWidth = t; g.strokeRect(x, y, w, h); };

/** 長條木地板 */
function planks(g: G, c: string, r: () => number): void {
    const rows = 16, h = TEX / rows;
    for (let i = 0; i < rows; i++) {
        const cut = [Math.floor(r() * 400), 0]; cut[1] = cut[0] + 420 + Math.floor(r() * 180);
        // 由 cut[1] 繞過右邊返左邊嗰塊，兩邊用同一粒種子先接得返
        const wrap = r().toString();
        board(g, cut[0], i * h, cut[1] - cut[0], h, c, r);
        board(g, cut[1] - TEX, i * h, cut[0] + TEX - cut[1], h, c, rng(wrap)); board(g, cut[1], i * h, cut[0] + TEX - cut[1], h, c, rng(wrap));
        gap(g, cut[0], i * h, cut[1] - cut[0], h); gap(g, cut[1], i * h, TEX, h); gap(g, -10, i * h, cut[0] + 10, h);
    }
}
/** 拼花：一格橫一格直 */
function basket(g: G, c: string, r: () => number, n = 8, strips = 4): void {
    const s = TEX / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < strips; k++) {
        const q = s / strips;
        const [x, y, w, h] = (i + j) % 2 ? [i * s, j * s + k * q, s, q] : [i * s + k * q, j * s, q, s];
        board(g, x, y, w, h, c, r); gap(g, x, y, w, h, "rgba(20,10,5,0.55)", 1.5);
    }
}
function tiles(g: G, n: number, color: (i: number, j: number) => string, grout: string, r: () => number, t = 5, vary = 0.05, each?: (x: number, y: number, s: number, i: number, j: number) => void): void {
    const s = TEX / n;
    fill(g, grout);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = i * s + t / 2, y = j * s + t / 2, q = s - t;
        g.fillStyle = shade(color(i, j), (r() - 0.5) * vary * 2); g.fillRect(x, y, q, q);
        each?.(x, y, q, i, j);
        g.fillStyle = "rgba(255,255,255,0.16)"; g.fillRect(x, y, q, 2); g.fillRect(x, y, 2, q);
        g.fillStyle = "rgba(0,0,0,0.14)"; g.fillRect(x, y + q - 2, q, 2); g.fillRect(x + q - 2, y, 2, q);
    }
}
function bricks(g: G, c: string, mortar: string, r: () => number, rows = 20, cols = 6): void {
    fill(g, mortar);
    const h = TEX / rows, w = TEX / cols;
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
        const x = (i + (j % 2 ? 0.5 : 0)) * w, k = rng(`${(i + cols) % cols}/${j}/${c}`);
        if (i === -1 && !(j % 2)) continue;
        g.fillStyle = shade(c, (k() - 0.55) * 0.42); g.fillRect(x + 3, j * h + 3, w - 6, h - 6);
        g.fillStyle = "rgba(0,0,0,0.08)"; for (let q = 0; q < 14; q++) g.fillRect(x + 3 + k() * (w - 10), j * h + 3 + k() * (h - 10), 2 + k() * 6, 1 + k() * 3);
    }
    void r;
}
const star = (g: G, x: number, y: number, a: number, b: number, n: number, rot = 0) => {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) { const t = rot + (i * Math.PI) / n, q = i % 2 ? b : a; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); }
    g.closePath();
};
const disc = (g: G, x: number, y: number, q: number, c?: string) => { g.beginPath(); g.arc(x, y, q, 0, 7); if (c) { g.fillStyle = c; g.fill(); } };

/** 花階磚：四塊拼一朵花 */
function encaustic(g: G, base: string, a: string, b: string, r: () => number): void {
    tiles(g, 8, () => base, "#8d8478", r, 3, 0.05, (x, y, s, i, j) => {
        g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
        const cx = i % 2 ? x : x + s, cy = j % 2 ? y : y + s, ox = i % 2 ? x + s : x, oy = j % 2 ? y + s : y;
        disc(g, cx, cy, s * 0.92, a); disc(g, cx, cy, s * 0.78, base); star(g, cx, cy, s * 0.72, s * 0.3, 8, Math.PI / 8); g.fillStyle = b; g.fill();
        disc(g, cx, cy, s * 0.2, base); disc(g, cx, cy, s * 0.1, a);
        disc(g, ox, oy, s * 0.3, b); disc(g, ox, oy, s * 0.18, base);
        g.restore();
    });
    clouds(g, "rgba(60,40,20,1)", 26, 120, 0.06, r);
}
/** 回紋一格 */
function fret(g: G, x: number, y: number, s: number, flip: boolean): void {
    const q = (v: number) => (flip ? s - v * s : v * s);
    g.beginPath();
    [[0, 1], [0.08, 0.08], [0.92, 0.08], [0.92, 0.78], [0.3, 0.78], [0.3, 0.32], [0.68, 0.32], [0.68, 0.55], [0.5, 0.55]].forEach(([a, b], i) => (i ? g.lineTo(x + q(a), y + b * s) : g.moveTo(x + q(0.08), y + s)));
    g.stroke();
}
const cloud = (g: G, x: number, y: number, s: number) => {
    for (const [dx, dy, q] of [[0, 0, 1], [-0.95, 0.25, 0.7], [0.95, 0.25, 0.7]]) {
        g.beginPath();
        for (let t = 0; t < 12.2; t += 0.25) { const k = s * q * (1 - t / 14); g.lineTo(x + dx * s + Math.cos(t - 1.6) * k * 0.55, y + dy * s + Math.sin(t - 1.6) * k * 0.5); }
        g.stroke();
    }
    g.beginPath(); g.moveTo(x - s * 1.5, y + s * 0.62); g.quadraticCurveTo(x, y + s * 0.95, x + s * 2.1, y + s * 0.55); g.stroke();
};
/** 重複嘅小圖案：交錯排，四邊接得返 */
function scatter(g: G, n: number, fn: (x: number, y: number, k: number) => void): void {
    const s = TEX / n;
    for (let i = -1; i <= n; i++) for (let j = 0; j < n; j++) fn((i + (j % 2 ? 1 : 0.5)) * s, (j + 0.5) * s, ((i + n) % n) * 31 + j);
}
function hexes(g: G, size: number, fn: (path: () => void, k: number) => void): void {
    const cols = Math.round(TEX / (size * 1.5) / 2) * 2, w = TEX / cols, rows = Math.round(TEX / (size * Math.sqrt(3))), h = TEX / rows;
    for (let i = 0; i <= cols; i++) for (let j = -1; j <= rows; j++) {
        const x = i * w, y = (j + (i % 2 ? 0.5 : 0)) * h, a = (w * 2) / 3;
        fn(() => { g.beginPath(); for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos((k * Math.PI) / 3) * a, y + Math.sin((k * Math.PI) / 3) * h * 0.577); g.closePath(); }, (i % cols) * 57 + ((j + rows) % rows) * 13);
    }
}
function circuit(g: G, glow: G, base: string, trace: string, light: string, r: () => number): void {
    fill(g, base); g.lineCap = "round";
    for (let i = 0; i < 90; i++) {
        let x = Math.round(r() * 32) * 32, y = Math.round(r() * 32) * 32;
        const hot = r() < 0.2, pts: [number, number][] = [[x, y]];
        for (let k = 0; k < 4; k++) { const l = (1 + Math.floor(r() * 5)) * 32, d = Math.floor(r() * 8); x += [1, 1, 0, -1, -1, -1, 0, 1][d] * l; y += [0, 1, 1, 1, 0, -1, -1, -1][d] * l; pts.push([x, y]); }
        for (const t of hot ? [g, glow] : [g]) for (const dx of [-TEX, 0, TEX]) for (const dy of [-TEX, 0, TEX]) {
            t.strokeStyle = t.fillStyle = hot ? light : trace; t.lineWidth = hot ? 4 : 6; t.lineCap = "round";
            t.beginPath(); pts.forEach(([a, b]) => t.lineTo(a + dx, b + dy)); t.stroke();
            for (const [a, b] of [pts[0], pts[4]]) disc(t, a + dx, b + dy, 9, hot ? light : trace);
        }
    }
    g.fillStyle = shade(base, -0.4); for (let i = 0; i < 9; i++) g.fillRect(80 + (i % 3) * 330 + r() * 60, 70 + Math.floor(i / 3) * 330 + r() * 60, 90 + r() * 70, 70 + r() * 50);
}
const neon = (g: G, glow: G, c: string, w: number, path: (t: G) => void) => {
    for (const [t, q, a] of [[g, w * 4, 0.25], [g, w, 1], [glow, w * 5, 0.18], [glow, w * 2.2, 0.4], [glow, w, 1]] as [G, number, number][]) { t.strokeStyle = c; t.lineWidth = q; t.globalAlpha = a; t.beginPath(); path(t); t.stroke(); t.globalAlpha = 1; }
};
function metalSheet(g: G, c: string, r: () => number): void {
    fill(g, c);
    for (let i = 0; i < 900; i++) { g.globalAlpha = 0.05 + r() * 0.07; g.fillStyle = r() < 0.5 ? "#fff" : "#000"; g.fillRect(0, r() * TEX, TEX, 1 + r() * 2); }
    g.globalAlpha = 1;
}
const concrete = (g: G, c: string, r: () => number) => { fill(g, c); clouds(g, "rgba(30,30,32,1)", 40, 190, 0.09, r); clouds(g, "rgba(255,255,255,1)", 30, 150, 0.07, r); noise(g, 16, r); };
const stripesV = (g: G, cols: [string, number][]) => { let x = 0; const sum = cols.reduce((s, c) => s + c[1], 0); for (; x < TEX - 1;) for (const [c, w] of cols) { g.fillStyle = c; g.fillRect(x, 0, w + 1, TEX); x += w; } void sum; };
const paintWall = (c: string): Art => ({ tile: 4.6, rough: 0.85, bump: 0.25, draw: (g) => { const r = rng(c); fill(g, c); clouds(g, "rgba(0,0,0,1)", 22, 230, 0.02, r); noise(g, 9, r); } });
const flowerAt = (g: G, x: number, y: number, s: number, c: string, mid: string, n = 5, rot = 0) => { for (let i = 0; i < n; i++) { const t = rot + (i * 2 * Math.PI) / n; disc(g, x + Math.cos(t) * s * 0.6, y + Math.sin(t) * s * 0.6, s * 0.48, c); } disc(g, x, y, s * 0.3, mid); };
const leaf = (g: G, x: number, y: number, l: number, w: number, rot: number, c: string) => { g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.4, -w, l, 0); g.quadraticCurveTo(l * 0.4, w, 0, 0); g.fill(); g.restore(); };
const glyph = (g: G, t: string, x: number, y: number, s: number, c: string, font = `"DFKai-SB","KaiTi","STKaiti",serif`) => { g.fillStyle = c; g.font = `700 ${s}px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, x, y); };

export const ARTS: Record<string, Art> = {
    // ==================== 牆：普通 ====================
    wall_cream: paintWall("#ece4d2"), wall_sky: paintWall("#b9d3e2"), wall_mint: paintWall("#bcd3bd"),
    wall_pinkstripe: { tile: 4.6, rough: 0.85, draw: (g) => { stripesV(g, [["#efd9d6", 40], ["#e0b7b5", 24]]); noise(g, 8, rng("ps")); } },
    wall_beigestripe: { tile: 4.6, rough: 0.85, draw: (g) => { stripesV(g, [["#e9ddc1", 44], ["#dccba5", 16], ["#e9ddc1", 4]]); noise(g, 8, rng("bs")); } },
    wall_flower: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#efe7d4"); scatter(g, 16, (x, y, k) => { leaf(g, x, y, 24, 7, 0.6, "#8aa179"); leaf(g, x, y, 22, 6, 2.5, "#8aa179"); flowerAt(g, x, y, 10, k % 3 ? "#c97f86" : "#7f97b8", "#e6c25c"); }); noise(g, 8, rng("fl")); } },
    wall_rose: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#e8dcc8"); scatter(g, 8, (x, y) => {
        for (const t of [0.5, 2.2, 3.9, 5.4]) leaf(g, x + Math.cos(t) * 22, y + Math.sin(t) * 22, 40, 13, t, "#7d9270");
        disc(g, x, y, 31, "#a94a56"); disc(g, x - 5, y - 4, 25, "#c0626c"); disc(g, x + 4, y + 2, 18, "#b2515c"); disc(g, x - 2, y - 2, 10, "#d58a90");
    }); noise(g, 8, rng("ro")); } },
    wall_check: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#e4dfd2"); g.globalAlpha = 0.35; for (let i = 0; i < 16; i++) { g.fillStyle = "#6f8a78"; g.fillRect(i * 64, 0, 30, TEX); g.fillRect(0, i * 64, TEX, 30); } g.globalAlpha = 0.5; for (let i = 0; i < 16; i++) { g.fillStyle = "#a8564c"; g.fillRect(i * 64 + 45, 0, 4, TEX); g.fillRect(0, i * 64 + 45, TEX, 4); } g.globalAlpha = 1; noise(g, 8, rng("ck")); } },
    wall_brick: { tile: 4.6, rough: 0.9, bump: -1.4, draw: (g) => { const r = rng("brick"); bricks(g, "#9c4f3c", "#b9ada0", r, 32, 8); noise(g, 22, r); } },
    wall_wood: { tile: 4.6, rough: 0.6, bump: 1.2, draw: (g) => { const r = rng("wwood"); for (let i = 0; i < 12; i++) { const w = TEX / 12; board(g, i * w, 0, w, TEX, "#9a6b41", r); gap(g, i * w, -4, w, TEX + 8, "rgba(20,10,5,0.8)", 5); } } },
    // ==================== 牆：Cyber ====================
    wall_circuit: { tile: 4.6, rough: 0.5, glows: true, bump: 0.8, draw: (g, l) => circuit(g, l, "#10262a", "#1f4d4c", "#48ffd2", rng("wc")) },
    wall_neongrid: { tile: 4.6, rough: 0.45, glows: true, draw: (g, l) => { fill(g, "#12121d"); noise(g, 6, rng("ng")); for (let i = 0; i < 6; i++) { const p = (i + 0.5) * (TEX / 6); neon(g, l, "#ff3fa4", 4, (t) => { t.moveTo(p, 0); t.lineTo(p, TEX); }); neon(g, l, "#37d6ff", 4, (t) => { t.moveTo(0, p); t.lineTo(TEX, p); }); } } },
    wall_metal: { tile: 4.6, rough: 0.42, metal: 0.25, bump: 1.2, draw: (g) => { const r = rng("wm"); metalSheet(g, "#9aa1a8", r); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { gap(g, i * 256, j * 256, 256, 256, "#3f444a", 6); for (const [a, b] of [[20, 20], [236, 20], [20, 236], [236, 236]]) { disc(g, i * 256 + a, j * 256 + b, 7, "#5a6067"); disc(g, i * 256 + a - 1, j * 256 + b - 1, 5, "#c9ced3"); } } } },
    wall_hex: { tile: 4.6, rough: 0.5, bump: 1.2, glows: true, draw: (g, l) => { fill(g, "#15181f"); hexes(g, 60, (path, k) => { path(); g.fillStyle = shade("#3a4250", ((k * 7919) % 100) / 400 - 0.12); g.fill(); g.strokeStyle = "#0d0f14"; g.lineWidth = 8; g.stroke(); }); neon(g, l, "#ffa53a", 3, (t) => { t.moveTo(0, 300); t.lineTo(TEX, 300); }); } },
    wall_blueline: { tile: 4.6, rough: 0.45, glows: true, draw: (g, l) => { fill(g, "#1a222e"); noise(g, 6, rng("bl")); for (const [y, w] of [[150, 5], [178, 2], [610, 2], [640, 6], [668, 2], [930, 3]]) neon(g, l, "#3fa9ff", w, (t) => { t.moveTo(0, y); t.lineTo(TEX, y); }); } },
    wall_digital: { tile: 4.6, rough: 0.5, glows: true, draw: (g, l) => { const r = rng("dg"); fill(g, "#07130c"); for (let c = 0; c < 32; c++) { const len = 8 + Math.floor(r() * 20), at = Math.floor(r() * 32); for (let k = 0; k < len; k++) { const y = ((at + k) % 32) * 32 + 16, ch = String.fromCharCode(0x30a1 + Math.floor(r() * 80)), a = k / len; for (const t of [g, l]) { t.globalAlpha = 0.15 + a * 0.85; glyph(t, ch, c * 32 + 16, y, 26, k === len - 1 ? "#d8ffe4" : "#2fe070", "monospace"); t.globalAlpha = 1; } } } } },
    wall_concrete: { tile: 4.6, rough: 0.9, bump: 0.8, draw: (g) => { const r = rng("wcon"); concrete(g, "#a3a19c", r); for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) { gap(g, i * 512, j * 256, 512, 256, "#77756f", 4); for (const [a, b] of [[70, 60], [442, 60], [70, 196], [442, 196]]) { disc(g, i * 512 + a, j * 256 + b, 10, "#6b6963"); disc(g, i * 512 + a, j * 256 + b + 1, 7, "#8a8882"); } } } },
    wall_hazard: { tile: 4.6, rough: 0.8, draw: (g) => { const r = rng("wh"); concrete(g, "#6d7073", r); g.save(); g.beginPath(); g.rect(0, 700, TEX, 110); g.clip(); fill(g, "#d6a31c"); g.fillStyle = "#1c1c1c"; for (let i = -2; i < 18; i++) { g.beginPath(); g.moveTo(i * 64, 700); g.lineTo(i * 64 + 32, 700); g.lineTo(i * 64 - 78, 810); g.lineTo(i * 64 - 110, 810); g.fill(); } g.restore(); clouds(g, "rgba(30,20,10,1)", 30, 90, 0.1, r); } },
    wall_carbon: { tile: 2.3, rough: 0.35, bump: 0.6, draw: (g) => { fill(g, "#1c1e21"); const s = 16; for (let i = 0; i < TEX / s; i++) for (let j = 0; j < TEX / s; j++) { const k = (i + j) % 4 < 2; g.fillStyle = k ? "#2f3338" : "#17191c"; g.fillRect(i * s, j * s, s, s); g.fillStyle = k ? "#454a51" : "#101214"; k ? g.fillRect(i * s, j * s + 5, s, 4) : g.fillRect(i * s + 5, j * s, 4, s); } } },
    wall_violet: { tile: 4.6, rough: 0.5, glows: true, draw: (g, l) => { fill(g, "#1d1430"); noise(g, 6, rng("vi")); for (let i = 0; i < 4; i++) { const x = i * 256 + 128; neon(g, l, i % 2 ? "#ff4fd8" : "#9a5bff", 5, (t) => { t.moveTo(x, 0); t.lineTo(x, 420); t.lineTo(x + 90, 520); t.lineTo(x + 90, 760); t.lineTo(x, 860); t.lineTo(x, TEX); }); } } },
    // ==================== 牆：中國 ====================
    wall_cloud: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#d9c8a0"); g.strokeStyle = "#a5803f"; g.lineWidth = 4; g.lineCap = "round"; scatter(g, 6, (x, y) => cloud(g, x, y, 34)); noise(g, 8, rng("cl")); } },
    wall_fret: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#e3d8bf"); noise(g, 8, rng("fr")); for (const y of [0, 512]) { g.fillStyle = "#8c2f28"; g.fillRect(0, y + 20, TEX, 110); g.strokeStyle = "#d8b45e"; g.lineWidth = 7; for (let i = 0; i < 16; i++) fret(g, i * 64, y + 44, 62, i % 2 === 1); g.fillStyle = "#d8b45e"; g.fillRect(0, y + 28, TEX, 5); g.fillRect(0, y + 117, TEX, 5); } } },
    wall_bamboo: { tile: 4.6, rough: 0.85, draw: (g) => { const r = rng("bam"); fill(g, "#e0e3cb"); for (let i = 0; i < 14; i++) { const x = 30 + r() * 960, w = 9 + r() * 14, c = r() < 0.5 ? "#7f9a62" : "#a5b588"; g.fillStyle = c; g.fillRect(x, 0, w, TEX); g.fillStyle = shade(c, 0.25); g.fillRect(x + 2, 0, w * 0.25, TEX); g.fillStyle = shade(c, -0.4); const st = 128 * (r() < 0.5 ? 1 : 2); for (let y = 0; y < TEX; y += st) g.fillRect(x - 2, y + 40, w + 4, 4); for (let k = 0; k < 9; k++) leaf(g, x + w / 2, 60 + r() * 900, 60 + r() * 40, 8, r() * 6.28, r() < 0.5 ? "#6d8a52" : "#93a874"); } noise(g, 7, r); } },
    wall_plum: { tile: 4.6, rough: 0.85, draw: (g) => { const r = rng("plum"); fill(g, "#ead9d0"); const grow = (x: number, y: number, a: number, l: number, w: number, d: number): void => { const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; g.strokeStyle = "#54382c"; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); if (d === 0) return; for (let k = 0; k < 3; k++) if (r() < 0.8) grow(x + (x2 - x) * (0.4 + k * 0.3), y + (y2 - y) * (0.4 + k * 0.3), a + (r() - 0.5) * 1.9, l * 0.62, w * 0.6, d - 1); for (let k = 0; k < 2; k++) flowerAt(g, x2 + (r() - 0.5) * 40, y2 + (r() - 0.5) * 40, 13 + r() * 6, r() < 0.5 ? "#b8323e" : "#d0616a", "#f0d27a", 5, r()); }; grow(180, 900, -1.2, 250, 15, 3); grow(690, 480, -1.0, 230, 13, 3); noise(g, 7, r); } },
    wall_fuk: { tile: 4.6, rough: 0.8, draw: (g) => { fill(g, "#a02a24"); scatter(g, 6, (x, y) => { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.strokeStyle = "#d7ab4a"; g.lineWidth = 4; g.strokeRect(-46, -46, 92, 92); g.lineWidth = 2; g.strokeRect(-39, -39, 78, 78); g.restore(); glyph(g, "福", x, y + 2, 64, "#e2bb5c"); }); noise(g, 8, rng("fuk")); } },
    wall_coin: { tile: 4.6, rough: 0.8, draw: (g) => { fill(g, "#ddc489"); g.strokeStyle = "#a27a35"; g.lineWidth = 5; const s = TEX / 12; for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) { g.beginPath(); g.arc(i * s, j * s, s * 0.707, 0, 7); g.stroke(); g.save(); g.translate((i + 0.5) * s, (j + 0.5) * s); g.rotate(Math.PI / 4); g.fillStyle = "#b98f45"; g.fillRect(-7, -7, 14, 14); g.restore(); } noise(g, 8, rng("co")); } },
    wall_greybrick: { tile: 4.6, rough: 0.92, bump: -1.2, draw: (g) => { const r = rng("gb"); bricks(g, "#75797a", "#a9a79f", r, 32, 6); noise(g, 18, r); } },
    wall_lattice: { tile: 2.3, rough: 0.55, bump: 1.8, draw: (g) => { const r = rng("la"); fill(g, "#e6dcc4"); const c = "#5b2a1c", bar = (x: number, y: number, w: number, h: number) => board(g, x, y, w, h, c, r); const s = 256; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = i * s, y = j * s; bar(x, y, s, 18); bar(x, y, 18, s); bar(x + 70, y + 70, 134, 14); bar(x + 70, y + 190, 134, 14); bar(x + 70, y + 70, 14, 134); bar(x + 190, y + 70, 14, 134); bar(x + 130, y, 14, 72); bar(x + 130, y + 200, 14, 56); bar(x, y + 130, 72, 14); bar(x + 200, y + 130, 56, 14); } } },
    wall_wave: { tile: 4.6, rough: 0.85, draw: (g) => { fill(g, "#dfe3dc"); const s = 128; for (let j = 0; j < 17; j++) for (let i = -1; i < 9; i++) { const x = (i + (j % 2 ? 0.5 : 0)) * s, y = j * 64 + 64; for (const [q, c] of [[64, "#2f5d7c"], [54, "#dfe3dc"], [44, "#4b7d9b"], [34, "#dfe3dc"], [23, "#2f5d7c"], [12, "#dfe3dc"]] as [number, string][]) disc(g, x, y, q, c); } noise(g, 7, rng("wa")); } },
    wall_shou: { tile: 4.6, rough: 0.8, draw: (g) => { fill(g, "#3d4f43"); scatter(g, 6, (x, y) => { disc(g, x, y, 54, "#c7a052"); disc(g, x, y, 49, "#3d4f43"); disc(g, x, y, 44, "#c7a052"); disc(g, x, y, 42, "#3d4f43"); glyph(g, "壽", x, y + 2, 60, "#d9b767"); }); noise(g, 8, rng("sh")); } },
    // ==================== 地板：普通 ====================
    floor_parquet: { tile: 3.6, rough: 0.5, bump: 0.7, draw: (g) => basket(g, "#a8703f", rng("pq")) },
    floor_oak: { tile: 3.4, rough: 0.55, bump: 0.7, draw: (g) => planks(g, "#b98f5e", rng("oak")) },
    floor_walnut: { tile: 3.4, rough: 0.5, bump: 0.7, draw: (g) => planks(g, "#6a452e", rng("wal")) },
    floor_whitetile: { tile: 4, rough: 0.28, bump: 0.8, draw: (g) => tiles(g, 8, () => "#e3e3df", "#a9a9a4", rng("wt"), 5, 0.03) },
    floor_beigetile: { tile: 4, rough: 0.32, bump: 0.8, draw: (g) => { const r = rng("bt"); tiles(g, 6, () => "#cdb999", "#94846a", r, 6, 0.06); clouds(g, "rgba(255,245,225,1)", 40, 70, 0.14, r); clouds(g, "rgba(110,80,45,1)", 40, 60, 0.08, r); } },
    floor_checker: { tile: 4, rough: 0.3, bump: 0.6, draw: (g) => { const r = rng("cb"); tiles(g, 8, (i, j) => ((i + j) % 2 ? "#26272a" : "#e2dfd6"), "#7d7b75", r, 4, 0.05); clouds(g, "rgba(140,140,140,1)", 40, 60, 0.08, r); } },
    floor_granite: { tile: 4, rough: 0.35, bump: 0.3, draw: (g) => { const r = rng("gr"); fill(g, "#8d8d8c"); noise(g, 90, r); for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? "rgba(40,40,42,0.5)" : "rgba(230,230,228,0.5)"; g.fillRect(r() * TEX, r() * TEX, 2 + r() * 4, 2 + r() * 4); } for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) gap(g, i * 256, j * 256, 256, 256, "#4c4c4c", 4); } },
    floor_beigecarpet: { tile: 2.6, rough: 1, bump: 1, draw: (g) => { const r = rng("bc"); fill(g, "#bfae92"); noise(g, 60, r); clouds(g, "rgba(90,70,45,1)", 30, 120, 0.05, r); } },
    floor_bluecarpet: { tile: 2.6, rough: 1, bump: 1, draw: (g) => { const r = rng("blc"); fill(g, "#34506f"); noise(g, 50, r); clouds(g, "rgba(10,20,40,1)", 30, 120, 0.08, r); } },
    floor_vinyl: { tile: 4, rough: 0.45, draw: (g) => { const r = rng("vy"); tiles(g, 8, (i, j) => ((i + j) % 2 ? "#6f8d78" : "#7d9a85"), "#4f6757", r, 3, 0.04); for (let i = 0; i < 1800; i++) { g.fillStyle = r() < 0.5 ? "rgba(225,232,220,0.4)" : "rgba(35,60,45,0.4)"; g.fillRect(r() * TEX, r() * TEX, 3 + r() * 5, 2 + r() * 3); } } },
    // ==================== 地板：Cyber ====================
    floor_grate: { tile: 2.6, rough: 0.5, metal: 0.2, bump: 1.6, draw: (g) => { fill(g, "#121417"); for (let i = 0; i < 32; i++) { g.fillStyle = "#737a81"; g.fillRect(i * 32, 0, 9, TEX); g.fillStyle = "#a9b0b6"; g.fillRect(i * 32, 0, 3, TEX); } for (let j = 0; j < 8; j++) { g.fillStyle = "#858c93"; g.fillRect(0, j * 128, TEX, 14); } } },
    floor_plate: { tile: 2.6, rough: 0.4, metal: 0.25, bump: 1.3, draw: (g) => { const r = rng("pl"); metalSheet(g, "#7d848b", r); scatter(g, 16, (x, y, k) => { g.save(); g.translate(x, y); g.rotate(Math.floor(k) % 2 ? 0.79 : -0.79); g.fillStyle = "#c4cacf"; g.beginPath(); g.ellipse(0, 0, 23, 6, 0, 0, 7); g.fill(); g.restore(); }); } },
    floor_gloss: { tile: 4, rough: 0.12, bump: 0.4, draw: (g) => { const r = rng("gl"); tiles(g, 4, () => "#1b1c20", "#0b0b0d", r, 5, 0.03); clouds(g, "rgba(120,130,150,1)", 20, 160, 0.05, r); } },
    floor_neontile: { tile: 4, rough: 0.2, glows: true, draw: (g, l) => { fill(g, "#15161c"); for (let i = 0; i < 4; i++) { const p = i * 256 + 128; neon(g, l, "#25e0ff", 5, (t) => { t.moveTo(p, 0); t.lineTo(p, TEX); t.moveTo(0, p); t.lineTo(TEX, p); }); } } },
    floor_bluehex: { tile: 4, rough: 0.25, glows: true, draw: (g, l) => { fill(g, "#101722"); hexes(g, 74, (path, k) => { path(); g.fillStyle = shade("#1b2a40", ((k * 7919) % 100) / 300 - 0.1); g.fill(); }); for (const t of [g, l]) { t.strokeStyle = "#2f8dff"; t.lineWidth = 5; const cols = Math.round(TEX / (74 * 1.5) / 2) * 2, w = TEX / cols, rows = Math.round(TEX / (74 * Math.sqrt(3))), h = TEX / rows; for (let i = 0; i <= cols; i++) for (let j = -1; j <= rows; j++) { t.beginPath(); for (let k = 0; k <= 6; k++) t.lineTo(i * w + Math.cos((k * Math.PI) / 3) * (w * 2) / 3, (j + (i % 2 ? 0.5 : 0)) * h + Math.sin((k * Math.PI) / 3) * h * 0.577); t.globalAlpha = t === l ? 0.6 : 1; t.stroke(); t.globalAlpha = 1; } } } },
    floor_circuit: { tile: 4, rough: 0.35, glows: true, bump: 0.5, draw: (g, l) => circuit(g, l, "#0f1a2b", "#23405c", "#ffb648", rng("fc")) },
    floor_cement: { tile: 4, rough: 0.7, bump: 0.5, draw: (g) => { const r = rng("fce"); concrete(g, "#8b8a86", r); g.strokeStyle = "rgba(50,48,45,0.5)"; g.lineWidth = 1.5; for (let i = 0; i < 5; i++) { let x = 150 + r() * 700, y = 150 + r() * 700; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) g.lineTo((x += (r() - 0.45) * 26), (y += (r() - 0.4) * 26)); g.stroke(); } } },
    floor_hazard: { tile: 4, rough: 0.6, draw: (g) => { const r = rng("fh"); concrete(g, "#5f6265", r); const band = (v: boolean) => { g.save(); g.beginPath(); v ? g.rect(0, 0, 90, TEX) : g.rect(0, 0, TEX, 90); g.clip(); fill(g, "#cf9d1b"); g.fillStyle = "#1d1d1d"; for (let i = -10; i < 20; i++) { g.beginPath(); const p = i * 128; if (v) { g.moveTo(0, p); g.lineTo(90, p + 90); g.lineTo(90, p + 154); g.lineTo(0, p + 64); } else { g.moveTo(p, 0); g.lineTo(p + 90, 90); g.lineTo(p + 154, 90); g.lineTo(p + 64, 0); } g.fill(); } g.restore(); }; band(true); band(false); clouds(g, "rgba(20,20,20,1)", 30, 90, 0.12, r); } },
    floor_glow: { tile: 4, rough: 0.25, glows: true, draw: (g, l) => { fill(g, "#3b3f46"); fill(l, "#000"); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const t of [g, l]) { t.fillStyle = t === g ? "#eef4f7" : "#8a9298"; t.fillRect(i * 256 + 10, j * 256 + 10, 236, 236); } } },
    floor_violet: { tile: 4, rough: 0.2, glows: true, draw: (g, l) => { fill(g, "#1a1228"); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) neon(g, l, (i + j) % 2 ? "#a45bff" : "#ff4fc4", 4, (t) => { t.rect(i * 256 + 34, j * 256 + 34, 188, 188); }); } },
    // ==================== 地板：中國 ====================
    floor_cementred: { tile: 4, rough: 0.5, bump: 0.5, draw: (g) => encaustic(g, "#d8c08a", "#9a3b2c", "#5a4a3c", rng("cr")) },
    floor_cementblue: { tile: 4, rough: 0.5, bump: 0.5, draw: (g) => encaustic(g, "#dcd8c9", "#33567c", "#7d95a8", rng("cbl")) },
    floor_cementgreen: { tile: 4, rough: 0.5, bump: 0.5, draw: (g) => encaustic(g, "#d3cfb2", "#3f6b52", "#a8803f", rng("cg")) },
    floor_herring: { tile: 3.6, rough: 0.85, bump: 1, draw: (g) => { const r = rng("he"); fill(g, "#4b4d4c"); const u = 64; for (let k = -2; k < 18; k++) for (let m = -5; m < 5; m++) { const x = (k + m * 4) * u, y = k * u; for (const [px, py, w, h] of [[x, y, u * 2, u], [x + u * 2, y - u, u, u * 2]] as number[][]) { const xx = ((px % (TEX * 1)) + TEX) % TEX, yy = ((py % TEX) + TEX) % TEX, c = shade("#7d8382", (rng(`${xx}/${yy}`)() - 0.5) * 0.4); for (const dx of [0, -TEX]) for (const dy of [0, -TEX]) { g.fillStyle = c; g.fillRect(xx + dx + 2, yy + dy + 2, w - 4, h - 4); } } } noise(g, 16, r); } },
    floor_redbrick: { tile: 4, rough: 0.85, bump: 1, draw: (g) => { const r = rng("rb"); bricks(g, "#a2543a", "#5d4a40", r, 16, 8); noise(g, 18, r); } },
    floor_rosewood: { tile: 3.6, rough: 0.35, bump: 0.6, draw: (g) => basket(g, "#5c2318", rng("rw"), 6, 5) },
    floor_fretstone: { tile: 5, rough: 0.2, bump: 0.3, draw: (g) => { const r = rng("fs"); fill(g, "#e2dccf"); clouds(g, "rgba(150,135,110,1)", 40, 150, 0.08, r); g.lineWidth = 1.6; for (let i = 0; i < 22; i++) { let x = r() * TEX, y = r() * TEX; const a = r() * 6; g.strokeStyle = `rgba(120,105,85,${0.12 + r() * 0.2})`; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 16; k++) g.lineTo((x += Math.cos(a) * 26 + (r() - 0.5) * 30), (y += Math.sin(a) * 26 + (r() - 0.5) * 30)); g.stroke(); } for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x = i * 512, y = j * 512; g.strokeStyle = "#7d5a34"; g.lineWidth = 6; g.strokeRect(x + 40, y + 40, 432, 432); g.lineWidth = 5; for (let k = 0; k < 9; k++) { fret(g, x + 46 + k * 47, y + 52, 40, k % 2 === 1); fret(g, x + 46 + k * 47, y + 418, 40, k % 2 === 0); } g.lineWidth = 4; g.strokeRect(x + 40, y + 104, 432, 304); gap(g, x, y, 512, 512, "#a39a88", 4); } } },
    floor_square: { tile: 4, rough: 0.8, bump: 0.9, draw: (g) => { const r = rng("sq"); tiles(g, 5, () => "#8d7b68", "#5a5046", r, 8, 0.14); clouds(g, "rgba(40,30,22,1)", 40, 100, 0.1, r); noise(g, 16, r); } },
    floor_octagon: { tile: 4, rough: 0.35, bump: 0.7, draw: (g) => { const r = rng("oc"), s = 128; fill(g, "#7a7466"); for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const x = i * s + s / 2, y = j * s + s / 2; g.save(); g.translate(x, y); g.rotate(Math.PI / 8); g.fillStyle = shade("#ddd3bb", (r() - 0.5) * 0.08); g.beginPath(); for (let k = 0; k < 8; k++) g.lineTo(Math.cos((k * Math.PI) / 4) * 66, Math.sin((k * Math.PI) / 4) * 66); g.fill(); g.restore(); } for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { g.save(); g.translate(i * s, j * s); g.rotate(Math.PI / 4); g.fillStyle = (i + j) % 2 ? "#7c2f27" : "#38403c"; g.fillRect(-24, -24, 48, 48); g.restore(); } } },
    floor_golden: { tile: 5, rough: 0.16, bump: 0.4, draw: (g) => { const r = rng("go"); tiles(g, 4, () => "#6a5a3d", "#2e271b", r, 5, 0.07); clouds(g, "rgba(230,190,110,1)", 40, 120, 0.07, r); } },
    // ==================== 傢俬物料 ====================
    teak: { tile: 1.6, rough: 0.5, bump: 0.35, draw: (g) => { const r = rng("teak"); for (let i = 0; i < 4; i++) board(g, 0, i * 256, TEX, 256, "#a4703f", r, 1.1, 0.15); } },
    walnut: { tile: 1.6, rough: 0.45, bump: 0.35, draw: (g) => { const r = rng("walnut"); for (let i = 0; i < 4; i++) board(g, 0, i * 256, TEX, 256, "#65432c", r, 1.1, 0.15); } },
    rosewood: { tile: 1.6, rough: 0.28, bump: 0.25, draw: (g) => { const r = rng("rose"); for (let i = 0; i < 4; i++) board(g, 0, i * 256, TEX, 256, "#5a2015", r, 1.2, 0.15); } },
    linen: { tile: 0.9, rough: 0.95, bump: 0.9, draw: (g) => weave(g, "#cbbd9f", rng("linen")) },
    velvet: { tile: 1.6, rough: 0.8, bump: 0.2, draw: (g) => { const r = rng("velvet"); fill(g, "#7b2230"); clouds(g, "rgba(255,170,180,1)", 26, 160, 0.09, r); clouds(g, "rgba(20,0,5,1)", 26, 160, 0.14, r); noise(g, 14, r); } },
    brown: { tile: 1.2, rough: 0.42, bump: 0.6, draw: (g) => leather(g, "#6e4226", rng("lb")) },
    black: { tile: 1.2, rough: 0.36, bump: 0.6, draw: (g) => leather(g, "#232325", rng("lk")) },
    bedding: { tile: 1.3, rough: 0.95, bump: 0.3, draw: (g) => { const r = rng("bed"); stripesV(g, [["#8fa6b8", 34], ["#c9d3d8", 20], ["#dfe3e2", 10]]); noise(g, 10, r); } },
    redquilt: { tile: 1.8, rough: 0.9, bump: 0.3, draw: (g) => { const r = rng("rq"); fill(g, "#a5474a"); scatter(g, 6, (x, y, k) => { flowerAt(g, x, y, 34, k % 2 ? "#e4b8a8" : "#d98a86", "#e8cf86", 6); leaf(g, x + 30, y, 40, 11, 0.6, "#6f8557"); leaf(g, x - 30, y, 40, 11, 3.6, "#6f8557"); }); noise(g, 10, r); } },
};
function weave(g: G, c: string, r: () => number): void {
    fill(g, c); const s = 16;
    for (let i = 0; i < TEX / s; i++) for (let j = 0; j < TEX / s; j++) { g.fillStyle = shade(c, ((i + j) % 2 ? 0.1 : -0.14) + (r() - 0.5) * 0.12); (i + j) % 2 ? g.fillRect(i * s, j * s + 2, s, s - 4) : g.fillRect(i * s + 2, j * s, s - 4, s); }
}
function leather(g: G, c: string, r: () => number): void {
    fill(g, c); clouds(g, "rgba(255,255,255,1)", 24, 170, 0.035, r); clouds(g, "rgba(0,0,0,1)", 24, 170, 0.08, r);
    for (let i = 0; i < 5200; i++) { const x = r() * TEX, y = r() * TEX, q = 4 + r() * 6; g.strokeStyle = "rgba(0,0,0,0.16)"; g.lineWidth = 1.4; g.beginPath(); g.arc(x, y, q, r() * 6, r() * 6 + 3); g.stroke(); }
}

/** 畫、鐘面、熒幕…：一張過（唔重複）。寬 × 高（像素） */
export const PICTURES: Record<string, { w: number; h: number; glow?: number; draw: (g: G, w: number, h: number) => void }> = {
    landscape: { w: 768, h: 352, draw: (g, w, h) => {
        const r = rng("shan"); g.fillStyle = "#e6dcc3"; g.fillRect(0, 0, w, h);
        for (let k = 0; k < 4; k++) {
            const y0 = 120 + k * 42, c = ["#b9b9ab", "#94998f", "#666f69", "#3d4643"][k], p = r() * 9;
            const q = g.createLinearGradient(0, y0 - 70, 0, y0 + 90); q.addColorStop(0, c); q.addColorStop(1, "rgba(230,220,195,0)"); g.fillStyle = q;
            g.beginPath(); g.moveTo(0, h);
            for (let x = 0; x <= w; x += 8) g.lineTo(x, y0 - 34 * Math.sin(x / (70 + k * 20) + p) - 26 * Math.abs(Math.sin(x / (34 + k * 9) + p * 2)) + r() * 5);
            g.lineTo(w, h); g.fill();
        }
        g.fillStyle = "#3a3632"; g.fillRect(500, 292, 60, 5); g.beginPath(); g.moveTo(520, 292); g.lineTo(532, 270); g.lineTo(545, 292); g.fill();
        disc(g, 620, 60, 24, "#b5473a"); glyph(g, "江山如畫", 700, 90, 26, "#2b2725"); g.fillStyle = "#a5302a"; g.fillRect(690, 120, 20, 20);
    } },
    calligraphy: { w: 320, h: 576, draw: (g, w, h) => { g.fillStyle = "#7d6241"; g.fillRect(0, 0, w, h); g.fillStyle = "#efe7d2"; g.fillRect(26, 60, w - 52, h - 120); glyph(g, "忍", w / 2, h / 2 - 10, 230, "#16130f"); g.fillStyle = "#b0322a"; g.fillRect(w / 2 + 60, h - 130, 34, 34); } },
    poster: { w: 400, h: 560, draw: (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, "#f2b23a"); q.addColorStop(1, "#c23a2c"); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = "rgba(255,255,255,0.35)"; for (let i = 0; i < 9; i++) g.fillRect(0, 230 + i * 18, w * (0.3 + 0.07 * i), 5); g.fillStyle = "#1b1c20"; g.beginPath(); g.moveTo(40, 370); g.lineTo(60, 330); g.lineTo(140, 318); g.lineTo(185, 280); g.lineTo(280, 280); g.lineTo(325, 322); g.lineTo(368, 334); g.lineTo(372, 372); g.fill(); g.fillStyle = "#9fc4d4"; g.beginPath(); g.moveTo(158, 316); g.lineTo(192, 290); g.lineTo(272, 290); g.lineTo(300, 318); g.fill(); for (const x of [105, 305]) { disc(g, x, 372, 30, "#111"); disc(g, x, 372, 16, "#c9ccd0"); } glyph(g, "極速", w / 2, 130, 130, "#fff"); glyph(g, "深宵賽道", w / 2, 480, 50, "#ffe9a8"); } },
    clock: { w: 256, h: 256, draw: (g) => { disc(g, 128, 128, 128, "#f3efe4"); g.strokeStyle = "#222"; for (let i = 0; i < 60; i++) { const t = (i * Math.PI) / 30, a = i % 5 ? 112 : 100; g.lineWidth = i % 5 ? 2 : 6; g.beginPath(); g.moveTo(128 + Math.cos(t) * a, 128 + Math.sin(t) * a); g.lineTo(128 + Math.cos(t) * 118, 128 + Math.sin(t) * 118); g.stroke(); } g.lineCap = "round"; g.lineWidth = 9; g.beginPath(); g.moveTo(128, 128); g.lineTo(80, 95); g.stroke(); g.lineWidth = 6; g.beginPath(); g.moveTo(128, 128); g.lineTo(190, 70); g.stroke(); disc(g, 128, 128, 8, "#a22"); } },
    tv: { w: 512, h: 384, glow: 0.75, draw: (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, "#28406e"); q.addColorStop(0.6, "#d98a5b"); q.addColorStop(1, "#33302f"); g.fillStyle = q; g.fillRect(0, 0, w, h); const r = rng("sky"); for (let i = 0; i < 24; i++) { const bw = 16 + r() * 26, bh = 60 + r() * 150, x = i * 22; g.fillStyle = "#1c2233"; g.fillRect(x, 300 - bh, bw, bh); g.fillStyle = "#f3d27c"; for (let k = 0; k < 12; k++) g.fillRect(x + 3 + r() * (bw - 6), 304 - bh + r() * (bh - 10), 3, 3); } g.fillStyle = "#151a26"; g.fillRect(0, 300, w, 84); g.fillStyle = "#b32b2b"; g.fillRect(0, 322, w, 40); glyph(g, "本港新聞　今晚天氣良好", w / 2, 343, 26, "#fff", "sans-serif"); } },
    wide: { w: 640, h: 360, glow: 0.8, draw: (g, w, h) => { g.fillStyle = "#1d6b3a"; g.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) if (i % 2) { g.fillStyle = "#23783f"; g.fillRect(i * 80, 0, 80, h); } g.strokeStyle = "#e9efe9"; g.lineWidth = 4; g.strokeRect(30, 40, w - 60, h - 70); g.beginPath(); g.moveTo(w / 2, 40); g.lineTo(w / 2, h - 30); g.stroke(); g.beginPath(); g.arc(w / 2, h / 2 + 5, 56, 0, 7); g.stroke(); const r = rng("ball"); for (let i = 0; i < 14; i++) { const x = 70 + r() * 500, y = 70 + r() * 220; g.fillStyle = i % 2 ? "#e5e8ee" : "#c8362f"; g.fillRect(x, y, 8, 16); disc(g, x + 4, y - 4, 5, "#4a3527"); } g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(20, 12, 170, 28); glyph(g, "主 2 - 1 客  78'", 105, 27, 20, "#fff", "sans-serif"); } },
    desktop: { w: 512, h: 384, glow: 0.7, draw: (g, w, h) => { g.fillStyle = "#1f6f7a"; g.fillRect(0, 0, w, h); g.fillStyle = "#c6c6c2"; g.fillRect(0, h - 30, w, 30); g.fillRect(90, 50, 330, 230); g.fillStyle = "#24407e"; g.fillRect(94, 54, 322, 22); g.fillStyle = "#101418"; g.fillRect(98, 82, 314, 192); g.strokeStyle = "#49e27c"; g.lineWidth = 3; g.beginPath(); const r = rng("chart"); let y = 210; for (let x = 104; x < 408; x += 12) g.lineTo(x, (y = Math.max(95, Math.min(262, y + (r() - 0.56) * 34)))); g.stroke(); g.fillStyle = "#e9e9e4"; for (let i = 0; i < 5; i++) g.fillRect(24, 30 + i * 62, 32, 32); } },
    rug_persian: { w: 1024, h: 728, draw: (g, w, h) => {
        const band = (m: number, c: string) => { g.fillStyle = c; g.fillRect(m, m, w - m * 2, h - m * 2); };
        band(0, "#c9b27c"); band(12, "#6d1f22"); band(74, "#c9b27c"); band(84, "#25324d"); band(110, "#c9b27c"); band(118, "#7a2326");
        for (let i = 0; i < 26; i++) for (const y of [43, h - 43]) { flowerAt(g, 40 + i * 38, y, 11, i % 2 ? "#c9b27c" : "#4c648c", "#e8d9a8", 6); }
        for (let i = 0; i < 17; i++) for (const x of [43, w - 43]) flowerAt(g, x, 60 + i * 38, 11, i % 2 ? "#c9b27c" : "#4c648c", "#e8d9a8", 6);
        const r = rng("persian"); for (let i = 0; i < 90; i++) { const x = 140 + r() * (w / 2 - 150), y = 140 + r() * (h / 2 - 150), c = ["#c9b27c", "#4c648c", "#a85f3f"][i % 3], s = 6 + r() * 7; for (const [a, b] of [[x, y], [w - x, y], [x, h - y], [w - x, h - y]]) flowerAt(g, a, b, s, c, "#e8d9a8", 5); }
        for (const [q, c] of [[230, "#c9b27c"], [218, "#25324d"], [170, "#c9b27c"], [162, "#7a2326"], [100, "#c9b27c"], [92, "#25324d"], [40, "#c9b27c"]] as [number, string][]) { star(g, w / 2, h / 2, q, q * 0.78, 12); g.fillStyle = c; g.fill(); }
        g.globalAlpha = 0.12; g.fillStyle = "#000"; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5); g.globalAlpha = 1;
    } },
    rug_plain: { w: 768, h: 536, draw: (g, w, h) => { const r = rng("rugp"); g.fillStyle = "#c8b894"; g.fillRect(0, 0, w, h); g.strokeStyle = "#8f7a55"; g.lineWidth = 12; g.strokeRect(34, 34, w - 68, h - 68); g.lineWidth = 4; g.strokeRect(54, 54, w - 108, h - 108); for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,250,235,0.18)" : "rgba(90,70,40,0.14)"; g.fillRect(r() * w, r() * h, 3, 2); } } },
    mat: { w: 400, h: 256, draw: (g, w, h) => { const r = rng("mat"); g.fillStyle = "#7a2a22"; g.fillRect(0, 0, w, h); g.strokeStyle = "#caa653"; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32); glyph(g, "出入平安", w / 2, h / 2, 78, "#dcbc6a"); for (let i = 0; i < 5000; i++) { g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.07)"; g.fillRect(r() * w, r() * h, 2, 3); } } },
    kwan: { w: 256, h: 320, glow: 0.12, draw: (g, w, h) => { g.fillStyle = "#8b1a16"; g.fillRect(0, 0, w, h); g.strokeStyle = "#d9b04f"; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20); glyph(g, "忠", w / 2, 95, 100, "#e6c062"); glyph(g, "義", w / 2, 215, 100, "#e6c062"); } },
    view: { w: 512, h: 512, glow: 0.85, draw: (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, "#a9c4d8"); q.addColorStop(1, "#e3e2da"); g.fillStyle = q; g.fillRect(0, 0, w, h); const r = rng("view"); for (let k = 0; k < 2; k++) for (let i = 0; i < 9; i++) { const bw = 50 + r() * 60, bh = 130 + r() * 210 + (k ? -60 : 40), x = i * 60 - 20 + r() * 20, c = shade(["#b7ad9f", "#a8b0b4", "#c0b4a4", "#9da39f"][Math.floor(r() * 4)], k ? -0.18 : 0.2); g.fillStyle = c; g.fillRect(x, h - bh, bw, bh); g.fillStyle = shade("#6d7b85", k ? 0 : 0.35); for (let y = h - bh + 10; y < h; y += 20) for (let z = x + 7; z < x + bw - 8; z += 16) g.fillRect(z, y, 8, 11); } g.fillStyle = "rgba(235,240,245,0.28)"; g.fillRect(0, 0, w, h); } },
};

function canvas(w: number, h: number): [HTMLCanvasElement, G] {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    return [c, c.getContext("2d", { willReadFrequently: true })!];
}
export function paintArt(key: string): { art: Art; color: HTMLCanvasElement; glow: HTMLCanvasElement | null } {
    const art = ARTS[key], [color, g] = canvas(TEX, TEX), [glow, l] = canvas(art.glows ? TEX : 1, art.glows ? TEX : 1);
    if (art.glows) fill(l, "#000");
    art.draw(g, l);
    return { art, color, glow: art.glows ? glow : null };
}
export function paintPicture(key: string): HTMLCanvasElement {
    const p = PICTURES[key], [c, g] = canvas(p.w, p.h);
    p.draw(g, p.w, p.h);
    return c;
}
/** 顏色深淺 → 法線圖（512×512） */
export function normalMap(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
    const n = 512, [c, g] = canvas(n, n);
    g.drawImage(src, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n), a = d.data, h = new Float32Array(n * n);
    for (let i = 0; i < h.length; i++) h[i] = (a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2]) / 765;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const i = y * n + x, dx = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * strength * 2, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * strength * 2;
        const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        a[i * 4] = (-dx * l * 0.5 + 0.5) * 255; a[i * 4 + 1] = (dy * l * 0.5 + 0.5) * 255; a[i * 4 + 2] = (l * 0.5 + 0.5) * 255; a[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return c;
}
