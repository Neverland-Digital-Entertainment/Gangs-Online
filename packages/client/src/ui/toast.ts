/** 伺服器通知：畫面上面一條條出，過幾秒自己收；同一句唔會疊住出 */
let stack: HTMLDivElement | null = null;
const live = new Map<string, { el: HTMLDivElement; timer: number }>();

export function showToast(text: string): void {
    if (!text) return;
    if (!stack) {
        stack = document.createElement("div");
        stack.id = "toasts";
        stack.setAttribute("role", "status");
        stack.style.cssText = `position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:990;display:flex;flex-direction:column;gap:6px;
            align-items:center;width:min(520px,calc(100vw - 24px));pointer-events:none;`;
        document.body.appendChild(stack);
    }
    // 寬畫面：讓開右邊嘅面板
    const wide = window.innerWidth >= 900;
    stack.style.left = wide ? `${(window.innerWidth - 400 + 230) / 2}px` : "50%";
    stack.style.width = wide ? `${Math.min(520, window.innerWidth - 650)}px` : "calc(100vw - 24px)";
    const ms = Math.min(9000, 2600 + text.length * 90); // 長句留耐啲
    const old = live.get(text);
    const remove = () => { live.get(text)?.el.remove(); live.delete(text); };
    if (old) { window.clearTimeout(old.timer); old.timer = window.setTimeout(remove, ms); return; }
    const el = document.createElement("div");
    el.style.cssText = `background:rgba(10,10,15,0.88);color:#FFE27a;padding:7px 14px;border-radius:6px;border:1px solid rgba(255,215,0,0.35);
        font:14px/1.45 "Microsoft JhengHei",sans-serif;text-align:center;`;
    el.textContent = text;
    stack.appendChild(el);
    live.set(text, { el, timer: window.setTimeout(remove, ms) });
    if (live.size > 4) { const [first] = live; window.clearTimeout(first[1].timer); first[1].el.remove(); live.delete(first[0]); }
}
