import type { Plugin } from "vite";

/** Poetic の Vite プラグイン。"poetic" の import の解決と、JSX の設定(jsxImportSource: "poetic")をする。 */
export function stanza(): Plugin;
