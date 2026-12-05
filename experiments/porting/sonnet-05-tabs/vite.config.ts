import { defineConfig } from "vite";
import { stanza } from "../../../src/vite.ts";
export default defineConfig({
  root: new URL("../../..", import.meta.url).pathname,
  plugins: [stanza({ pages: ["experiments/porting/sonnet-05-tabs/index.page.tsx"] })],
  build: { outDir: "experiments/porting/sonnet-05-tabs/dist", emptyOutDir: true },
});
