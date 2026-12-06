import type { Plugin } from "vite";

/** Poetic の Vite プラグイン。"poetic" の import をこのパッケージのソースへ向け、JSX の取り込み元を "poetic" にする */
export function stanza(): Plugin;
