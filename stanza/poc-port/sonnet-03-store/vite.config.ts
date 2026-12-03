import { resolve } from "node:path";
import { defineConfig } from "vite";
import { stanza } from "../../src/vite.ts";

const root = resolve(import.meta.dirname, "../../..");
export default defineConfig({
  root,
  plugins: [stanza({ pages: ["stanza/poc-port/sonnet-03-store/index.page.tsx"] })],
  build: { outDir: resolve(root, "stanza/poc-port/sonnet-03-store/dist"), emptyOutDir: true },
});
