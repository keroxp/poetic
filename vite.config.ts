import { defineConfig } from "vite";
import { stanza } from "./src/vite.ts";

export default defineConfig({
  plugins: [stanza({ pages: ["examples/sidebar/index.page.tsx", "examples/keyed-list/index.page.tsx", "examples/split-panes/index.page.tsx", "examples/settings-dialog/index.page.tsx", "examples/file-tree/index.page.tsx", "examples/mixed-tabs/index.page.tsx", "examples/split-editor/index.page.tsx", "examples/doc-library/index.page.tsx", "examples/rich-text/index.page.tsx", "examples/panels/index.page.tsx", "examples/animations/index.page.tsx", "examples/tasks/index.page.tsx"] })],
  build: { outDir: "dist", emptyOutDir: true },
});
