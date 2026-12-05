import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { stanza } from "../../../src/vite.ts";

// root は設定ファイルの場所から決める(vite は cwd 基準で解決するため、cwd が変わっても repo ルートを指す)
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export default defineConfig({
  root: repo,
  plugins: [stanza({ pages: ["experiments/porting/haiku-03-store/index.page.tsx"] })],
  build: { outDir: "experiments/porting/haiku-03-store/dist", emptyOutDir: true },
});
