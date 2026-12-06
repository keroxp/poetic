// Poetic の Vite プラグイン。構文の書き換えも、ビルド時の評価もしない。
// 静的な index.html は Vite がそのまま扱い、スタンザはブラウザで定義ごとに 1 回だけ描かれる(runtime.ts)。
// ここでするのは、"poetic" の import の解決と、JSX の設定(jsxImportSource: "poetic")だけ。

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const SRC = path.dirname(fileURLToPath(import.meta.url));

export function stanza(): Plugin {
  return {
    name: "poetic",
    enforce: "pre",
    config() {
      return {
        resolve: {
          alias: [
            { find: /^poetic\/jsx-runtime$/, replacement: path.join(SRC, "jsx-runtime.ts") },
            { find: /^poetic\/jsx-dev-runtime$/, replacement: path.join(SRC, "jsx-dev-runtime.ts") },
            { find: /^poetic$/, replacement: path.join(SRC, "index.ts") },
          ],
        },
        oxc: { jsx: { runtime: "automatic", importSource: "poetic" } },
      };
    },
  };
}
