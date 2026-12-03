import { defineConfig } from "vite";
import { stanza } from "../../src/vite.ts";
export default defineConfig({
  root: new URL("../../..", import.meta.url).pathname,
  plugins: [stanza({ pages: ["stanza/poc-port/sonnet-05-tabs/index.page.tsx"] })],
  build: { outDir: "stanza/poc-port/sonnet-05-tabs/dist", emptyOutDir: true },
});
