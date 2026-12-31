/** 馬路格（roadGrid.ts）：查一點係咪揸得車、搵最近嘅路、尋路。全部用街道座標 u/v */
import { ROAD_GRID as G } from "./roadGrid.js";

export { ROAD_GRID } from "./roadGrid.js";

const table: Record<string, number> = {};
"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".split("").forEach((c, i) => { table[c] = i; });
const N = G.cols * G.rows;
const cells = new Uint8Array(N);
{   // base64 → 每格一個 bit
    const s = G.bits;
    for (let i = 0; i < N; i++) {
        const six = table[s[Math.floor(i / 6)]] ?? 0;
        cells[i] = (six >> (5 - (i % 6))) & 1;
    }
}
const colOf = (u: number) => Math.floor((u - G.u0) / G.cell);
const rowOf = (v: number) => Math.floor((v - G.v0) / G.cell);
const at = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < G.cols && r < G.rows && cells[r * G.cols + c] === 1;
const centre = (i: number): [number, number] => [G.u0 + ((i % G.cols) + 0.5) * G.cell, G.v0 + (Math.floor(i / G.cols) + 0.5) * G.cell];

export const isRoad = (u: number, v: number): boolean => at(colOf(u), rowOf(v));

/** 最近嘅馬路格中心；maxDist 米內冇就 null */
export function nearestRoad(u: number, v: number, maxDist = 60): { u: number; v: number; d: number } | null {
    if (isRoad(u, v)) return { u, v, d: 0 };
    const c0 = colOf(u), r0 = rowOf(v), R = Math.ceil(maxDist / G.cell);
    let best: { u: number; v: number; d: number } | null = null;
    for (let k = 1; k <= R; k++) {
        if (best && best.d < (k - 1) * G.cell) break;
        for (let a = -k; a <= k; a++) for (const [c, r] of [[c0 + a, r0 - k], [c0 + a, r0 + k], [c0 - k, r0 + a], [c0 + k, r0 + a]]) {
            if (!at(c, r)) continue;
            const [x, y] = centre(r * G.cols + c);
            const d = Math.hypot(x - u, y - v);
            if (d <= maxDist && (!best || d < best.d)) best = { u: x, v: y, d };
        }
    }
    return best;
}

/** 兩點之間成條直線都喺馬路 */
export function roadClear(a: readonly [number, number], b: readonly [number, number]): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let i = 0; i <= n; i++) if (!isRoad(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false;
    return true;
}

/** 沿馬路由 a 去 b（A*，貼近路邊會貴啲，唔會剷上行人路），回傳要經過嘅轉彎位；去唔到就 null */
export function findRoadPath(from: readonly [number, number], to: readonly [number, number]): [number, number][] | null {
    const s = nearestRoad(from[0], from[1]), e = nearestRoad(to[0], to[1]);
    if (!s || !e) return null;
    const start = rowOf(s.v) * G.cols + colOf(s.u), goal = rowOf(e.v) * G.cols + colOf(e.u);
    const cost = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const gc = goal % G.cols, gr = Math.floor(goal / G.cols);
    const h = (i: number) => { const dx = Math.abs((i % G.cols) - gc), dy = Math.abs(Math.floor(i / G.cols) - gr); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    // 二元堆
    const heap: number[] = [], key: number[] = [];
    const push = (i: number, k: number) => {
        let p = heap.length; heap.push(i); key.push(k);
        while (p > 0) { const q = (p - 1) >> 1; if (key[q] <= k) break; heap[p] = heap[q]; key[p] = key[q]; p = q; }
        heap[p] = i; key[p] = k;
    };
    const pop = (): number => {
        const top = heap[0], li = heap.pop()!, lk = key.pop()!;
        if (heap.length) {
            let p = 0;
            for (;;) {
                let q = 2 * p + 1;
                if (q >= heap.length) break;
                if (q + 1 < heap.length && key[q + 1] < key[q]) q++;
                if (key[q] >= lk) break;
                heap[p] = heap[q]; key[p] = key[q]; p = q;
            }
            heap[p] = li; key[p] = lk;
        }
        return top;
    };
    cost[start] = 0;
    push(start, h(start));
    while (heap.length) {
        const i = pop();
        if (i === goal) break;
        if (closed[i]) continue;
        closed[i] = 1;
        const c = i % G.cols, r = Math.floor(i / G.cols);
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            if ((!dr && !dc) || !at(c + dc, r + dr)) continue;
            if (dr && dc && !(at(c + dc, r) && at(c, r + dr))) continue; // 唔好切角
            const j = (r + dr) * G.cols + c + dc;
            const edge = at(c + dc - 1, r + dr) && at(c + dc + 1, r + dr) && at(c + dc, r + dr - 1) && at(c + dc, r + dr + 1) ? 1 : 1.5;
            const g = cost[i] + (dr && dc ? 1.414 : 1) * edge;
            if (g < cost[j]) { cost[j] = g; prev[j] = i; push(j, g + h(j)); }
        }
    }
    if (start !== goal && prev[goal] < 0) return null;
    const pts: [number, number][] = [[e.u, e.v]];
    for (let i = prev[goal]; i >= 0; i = prev[i]) pts.push(centre(i));
    pts.push([s.u, s.v]);
    pts.reverse();
    // 拉直：行得直線就跳過中間嘅點
    const out: [number, number][] = [];
    for (let i = 0; i < pts.length - 1;) {
        let j = pts.length - 1;
        while (j > i + 1 && !roadClear(pts[i], pts[j])) j--;
        out.push(pts[j]);
        i = j;
    }
    return out;
}

const LANE_OFFSET = 3;      // 靠左行幾多米
const STEP = 1.5;           // 路線每點隔幾遠

/** 揸車路線：findRoadPath 再靠左（香港揸左邊）、轉彎修圓；每點隔大約 STEP 米，第一點 = 起點 */
export function drivePath(from: readonly [number, number], to: readonly [number, number]): [number, number][] | null {
    const raw = findRoadPath(from, to);
    if (!raw) return null;
    const base: [number, number][] = [[from[0], from[1]]];
    for (const q of raw) {
        const [a, b] = base[base.length - 1];
        const n = Math.ceil(Math.hypot(q[0] - a, q[1] - b) / STEP);
        for (let i = 1; i <= n; i++) base.push([a + ((q[0] - a) * i) / n, b + ((q[1] - b) * i) / n]);
    }
    const n = base.length;
    if (n < 4) return base;
    const left = base.map((_, i): [number, number] => {
        const a = base[Math.max(0, i - 1)], b = base[Math.min(n - 1, i + 1)];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
    });
    const room = base.map((p, i) => {
        let k = 0;
        while (k < LANE_OFFSET && isRoad(p[0] + left[i][0] * (k + 0.5), p[1] + left[i][1] * (k + 0.5))) k += 0.5;
        return k * Math.min(1, i / 6, (n - 1 - i) / 6); // 起點同終點唔郁，慢慢移過去
    });
    // 一路拉直一路拉去左邊；郁完唔喺馬路就唔郁，所以唔會剷上行人路，亦唔會突然跳位
    const q = base.map((p): [number, number] => [p[0], p[1]]);
    for (let k = 0; k < 60; k++) {
        const pull = k < 45 ? 0.12 : 0; // 最後淨係修圓
        for (let i = 1; i < n - 1; i++) {
            const tx = base[i][0] + left[i][0] * room[i], ty = base[i][1] + left[i][1] * room[i];
            const x = q[i][0] * 0.4 + (q[i - 1][0] + q[i + 1][0]) * 0.3, y = q[i][1] * 0.4 + (q[i - 1][1] + q[i + 1][1]) * 0.3;
            const nx = x + (tx - x) * pull, ny = y + (ty - y) * pull;
            if (isRoad(nx, ny)) { q[i][0] = nx; q[i][1] = ny; }
        }
    }
    // 拉直之後有啲點會迫埋一齊，抽走
    return q.filter((p, i) => i === 0 || i === n - 1 || Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) > 0.4);
}
