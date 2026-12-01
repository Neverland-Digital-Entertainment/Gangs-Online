/**
 * 本機開發用嘅記憶體 Firestore（LOCAL_FIRESTORE=1 先用）
 *
 * 只實作伺服器用到嘅部分：collection().doc().get/set(merge)/update（含 "a.b" 路徑）/delete、
 * collection().get()/limit()/add()/where("==")、runTransaction、FieldValue.delete/serverTimestamp/increment/arrayUnion/arrayRemove。
 * 資料淨係喺記憶體，伺服器重開就冇；唔會連正式 Firestore。
 */

const DELETE = Symbol("delete");
const TIMESTAMP = Symbol("serverTimestamp");
interface Increment { __inc: number }
interface ArrayOp { __union?: unknown[]; __remove?: unknown[] }

export const MemoryFieldValue = {
    delete: () => DELETE,
    serverTimestamp: () => TIMESTAMP,
    increment: (n: number): Increment => ({ __inc: n }),
    arrayUnion: (...v: unknown[]): ArrayOp => ({ __union: v }),
    arrayRemove: (...v: unknown[]): ArrayOp => ({ __remove: v }),
};

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** 寫入前處理特別值（刪除、時間戳、加減、陣列操作） */
function resolve(current: any, value: any): any {
    if (value === TIMESTAMP) return { _seconds: Math.floor(Date.now() / 1000), toDate: undefined, __ts: Date.now() };
    if (isObj(value) && "__inc" in value) return (typeof current === "number" ? current : 0) + value.__inc;
    if (isObj(value) && ("__union" in value || "__remove" in value)) {
        let arr: unknown[] = Array.isArray(current) ? [...current] : [];
        const key = (x: unknown) => JSON.stringify(x);
        for (const u of value.__union ?? []) if (!arr.some((a) => key(a) === key(u))) arr.push(u);
        for (const r of value.__remove ?? []) arr = arr.filter((a) => key(a) !== key(r));
        return arr;
    }
    return value;
}

function setPath(obj: Record<string, any>, path: string, value: any): void {
    const parts = path.split(".");
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!isObj(o[parts[i]])) o[parts[i]] = {};
        o = o[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (value === DELETE) delete o[last];
    else o[last] = resolve(o[last], value);
}

function deepMerge(target: Record<string, any>, src: Record<string, any>): void {
    for (const [k, v] of Object.entries(src)) {
        if (v === DELETE) delete target[k];
        else if (isObj(v) && !("__inc" in v) && !("__union" in v) && !("__remove" in v)) {
            if (!isObj(target[k])) target[k] = {};
            deepMerge(target[k], v);
        } else target[k] = resolve(target[k], v);
    }
}

/** 時間戳讀返出嚟要有 toDate() */
function hydrate(v: any): any {
    if (Array.isArray(v)) return v.map(hydrate);
    if (isObj(v)) {
        if ("__ts" in v) return { toDate: () => new Date(v.__ts), toMillis: () => v.__ts, seconds: v._seconds };
        const o: Record<string, any> = {};
        for (const [k, x] of Object.entries(v)) o[k] = hydrate(x);
        return o;
    }
    return v;
}

type Store = Map<string, Map<string, Record<string, any>>>;

class DocSnapshot {
    constructor(readonly id: string, private raw: Record<string, any> | undefined, readonly ref: DocRef) {}
    get exists() { return this.raw !== undefined; }
    data() { return this.raw === undefined ? undefined : hydrate(clone(this.raw)); }
    get(field: string) { return field.split(".").reduce((o: any, k) => (o == null ? undefined : o[k]), this.data()); }
}

class DocRef {
    constructor(private store: Store, readonly path: string, readonly id: string) {}
    private col() {
        if (!this.store.has(this.path)) this.store.set(this.path, new Map());
        return this.store.get(this.path)!;
    }
    async get() { return new DocSnapshot(this.id, clone(this.col().get(this.id)), this); }
    async set(data: Record<string, any>, opts?: { merge?: boolean }) {
        const cur = opts?.merge ? clone(this.col().get(this.id) ?? {}) : {};
        deepMerge(cur, data);
        this.col().set(this.id, cur);
    }
    async update(data: Record<string, any>) {
        const cur = this.col().get(this.id);
        if (!cur) throw new Error(`No document to update: ${this.path}/${this.id}`);
        for (const [k, v] of Object.entries(data)) setPath(cur, k, v);
    }
    async delete() { this.col().delete(this.id); }
    collection(name: string) { return new CollectionRef(this.store, `${this.path}/${this.id}/${name}`); }
}

class Query {
    constructor(protected store: Store, readonly path: string,
        protected filters: [string, string, any][] = [], protected max = Infinity) {}
    where(field: string, op: string, value: any) {
        return new Query(this.store, this.path, [...this.filters, [field, op, value]], this.max);
    }
    orderBy() { return this; }
    limit(n: number) { return new Query(this.store, this.path, this.filters, n); }
    async get() {
        const col = this.store.get(this.path) ?? new Map();
        const pick = (o: any, f: string) => f.split(".").reduce((x: any, k) => (x == null ? undefined : x[k]), o);
        const docs = [...col.entries()]
            .filter(([, d]) => this.filters.every(([f, op, v]) => {
                const x = pick(d, f);
                if (op === "==") return x === v;
                if (op === "!=") return x !== v;
                if (op === "array-contains") return Array.isArray(x) && x.includes(v);
                if (op === "in") return Array.isArray(v) && v.includes(x);
                return true;
            }))
            .slice(0, this.max)
            .map(([id, d]) => new DocSnapshot(id, clone(d), new DocRef(this.store, this.path, id)));
        return { docs, empty: docs.length === 0, size: docs.length, forEach: (fn: (d: DocSnapshot) => void) => docs.forEach(fn) };
    }
}

let autoId = 0;

class CollectionRef extends Query {
    doc(id?: string) { return new DocRef(this.store, this.path, id ?? `mem_${Date.now().toString(36)}_${(autoId++).toString(36)}`); }
    async add(data: Record<string, any>) { const ref = this.doc(); await ref.set(data); return ref; }
}

export class MemoryFirestore {
    private store: Store = new Map();
    collection(name: string) { return new CollectionRef(this.store, name); }
    /** 簡化交易：照次序直接執行（單一伺服器行程，冇並發衝突） */
    async runTransaction<T>(fn: (txn: any) => Promise<T>): Promise<T> {
        const txn = {
            get: (ref: DocRef) => ref.get(),
            set: (ref: DocRef, data: any, opts?: any) => { ref.set(data, opts); return txn; },
            update: (ref: DocRef, data: any) => { ref.update(data); return txn; },
            delete: (ref: DocRef) => { ref.delete(); return txn; },
        };
        return fn(txn);
    }
    batch() {
        const ops: (() => Promise<void>)[] = [];
        const b = {
            set: (ref: DocRef, d: any, o?: any) => { ops.push(() => ref.set(d, o)); return b; },
            update: (ref: DocRef, d: any) => { ops.push(() => ref.update(d)); return b; },
            delete: (ref: DocRef) => { ops.push(() => ref.delete()); return b; },
            commit: async () => { for (const op of ops) await op(); },
        };
        return b;
    }
}
