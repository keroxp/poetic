// Poetic の Vite プラグイン。構文の書き換えも、ビルド時の評価もしない。
// 静的な index.html は Vite がそのまま扱い、スタンザはブラウザで定義ごとに 1 回だけ描かれる(runtime.ts)。
// ここでするのは、"poetic" の import の解決と、JSX の設定(jsxImportSource: "poetic")だけ。
// vite.config から Node が直に読むので、node_modules の中でも動くよう、型を持たない JS で書く(型は vite.d.ts)。

import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.dirname(fileURLToPath(import.meta.url));

export function stanza() {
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
