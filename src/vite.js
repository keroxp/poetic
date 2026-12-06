// Poetic の Vite プラグイン。構文の書き換えも、ビルド時の評価もしない。
// 静的な index.html は Vite がそのまま扱い、スタンザはブラウザで定義ごとに 1 回だけ描かれる(runtime.ts)。
// ここでするのは、"poetic" の import の解決と、JSX の設定(jsxImportSource: "poetic")だけ。
// 利用側の vite.config から `import { stanza } from "poetic/vite"` で読むので、型を外さずに Node が読める JS で書く
// (Node は node_modules の中の .ts を読まない)。型は vite.d.ts。

import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.dirname(fileURLToPath(import.meta.url));

/** @returns {import("vite").Plugin} */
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
