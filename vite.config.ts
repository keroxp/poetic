import { defineConfig } from "vite";
import { stanza } from "./stanza/src/vite.ts";

export default defineConfig({
  plugins: [stanza({ pages: ["stanza/poc/01-sidebar/index.page.tsx"] })],
  build: { outDir: "stanza/dist", emptyOutDir: true },
});
