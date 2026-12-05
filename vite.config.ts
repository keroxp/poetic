import { defineConfig } from "vite";
import { stanza } from "./stanza/src/vite.ts";

export default defineConfig({
  plugins: [stanza({ pages: ["stanza/poc/01-sidebar/index.page.tsx", "stanza/poc/02-keyed-list/index.page.tsx", "stanza/poc/04-split-panes/index.page.tsx", "stanza/poc/settings-dialog/index.page.tsx", "stanza/poc/file-tree/index.page.tsx", "stanza/poc/mixed-tabs/index.page.tsx", "stanza/poc/split-editor/index.page.tsx", "stanza/poc/doc-library/index.page.tsx"] })],
  build: { outDir: "stanza/dist", emptyOutDir: true },
});
