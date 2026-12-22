import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { checkView } from "poetic/test";
import { defineEach, defineState, html } from "./index.ts";
import { Fragment, jsxDEV } from "./jsx-dev-runtime.ts";

test("ルート要素と子の制約は mount 前にスタンザ名と JSX の位置を添えて通知する", () => {
  const source = { fileName: "panel.tsx", lineNumber: 7, columnNumber: 3 };
  const BadRoot = () => ({ view: html(jsxDEV(Fragment, { children: [jsxDEV("p", {}), jsxDEV("p", {})] }, undefined, true, source)) });
  const Broken = () => {
    const [state] = defineState({ n: 0 }, {});
    return { view: html(jsxDEV("p", { children: ["数", state.bind.n] }, undefined, true, source)) };
  };
  const List = () => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const rows = defineEach(state, s => s.items, item => item.id);
    return { view: html(jsxDEV("ul", { children: ["一覧", rows.map(() => jsxDEV("li", {}))] }, undefined, true, source)) };
  };
  assert.throws(() => checkView(BadRoot), /BadRoot.*panel.tsx:7:3.*ルート要素/);
  assert.throws(() => checkView(Broken), /Broken.*panel.tsx:7:3.*テキストのバインディング/);
  assert.throws(() => checkView(List), /List.*panel.tsx:7:3.*rows.map/);
});

test("例の TSX が公開するスタンザを DOM なしで描く", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const server = await createServer({
    root, configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const { checkView } = await server.ssrLoadModule("/src/check.ts");
    const files = globSync("examples/**/*.tsx", { cwd: root });
    assert.ok(files.length);
    let count = 0;
    for (const file of files) {
      const exports = await server.ssrLoadModule("/" + file.replaceAll("\\", "/"));
      for (const [name, stanza] of Object.entries(exports)) {
        if (/^[A-Z]/.test(name) && typeof stanza === "function") {
          checkView(stanza);
          count++;
        }
      }
    }
    assert.ok(count > 0);
  } finally {
    await server.close();
  }
});
