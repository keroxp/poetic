import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { stanza } from "../../../src/vite.ts";
export default defineConfig({
  root: fileURLToPath(new URL("../../..", import.meta.url)),
  plugins: [stanza({ pages: ["experiments/porting/haiku-05-tabs/index.page.tsx"] })],
  build: { outDir: "experiments/porting/haiku-05-tabs/dist", emptyOutDir: true },
});
