import { EngineStore } from "@babylonjs/core";
import { AdvancedDynamicTexture, InputText } from "@babylonjs/gui";

/** 有冇 Babylon GUI 輸入框（例如聊天）正在輸入：快捷鍵要讓路 */
export function isTypingInGui(): boolean {
    const scene = EngineStore.LastCreatedScene;
    return !!scene?.textures.some(
        (t) => t instanceof AdvancedDynamicTexture && t.focusedControl instanceof InputText
    );
}
