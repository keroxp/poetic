import assert from "node:assert/strict";
import { test } from "node:test";
import { transformStanza } from "./vite.ts";
import { createRoot, defOf, html, registerStanza, useState, type Root, type RootTools } from "./define.ts";
import { oneOf, Channel } from "./channel.ts";
import { jsx } from "./jsx-runtime.ts";
import { renderPage } from "./render.ts";

const fail = (message: string): never => { throw new Error(message); };
const page = (body: string) => `import { createRoot, html } from "poetic";\n${body}`;
/** プラグインが ID を差し込んだ後の形で createRoot を呼ぶ */
const root = createRoot as unknown as (id: string, fn: (tools: RootTools) => void) => Root;

test("ページは export default createRoot(…) で、プラグインが ID を第 1 引数に差し込む", () => {
  const out = transformStanza(page("export default createRoot(({ write }) => { html(<html />); });"), "/p/index.page.tsx", "p/index.page.tsx", fail);
  assert.match(out, /export default createRoot\("p\/index\.page\.tsx#default", \(\{ write \}\) =>/);
});

test("ページが createRoot でない、または定義関数が html を呼ばないときはエラーにする", () => {
  const run = (code: string) => () => transformStanza(page(code), "/p/index.page.tsx", "p/index.page.tsx", fail);
  assert.throws(run("export default 1;"), /export default createRoot/);
  assert.throws(run("export default function Page() { html(<html />); }"), /export default createRoot/);
  assert.throws(run("export default createRoot(() => { });"), /html/);
  assert.throws(run("export default createRoot(() => html(<html />));"), /定義関数 1 つ/);
  assert.throws(run("export default createRoot(async () => { html(<html />); });"), /同期関数/);
});

test("write はルートの定義関数の引数で受け取り、<html> に書き出す", () => {
  const ch = Channel("t", { mode: oneOf(["a", "b"], { default: "a" }) });
  const value = root("t/index.page.tsx#default", ({ write }) => {
    const [state] = useState({ mode: "b" as "a" | "b" }, {});
    write(ch, state, st => ({ mode: st.mode }));
    html(jsx("html", { lang: "ja", children: jsx("body", {}) }));
  });
  assert.match(renderPage(value).html, /<html lang="ja" data-stanza="t\/index\.page\.tsx#default" data-t-mode="b">/);

  const twice = root("t/twice.page.tsx#default", ({ write }) => {
    const [state] = useState({ mode: "a" as const }, {});
    write(ch, state, st => st);
    write(ch, state, st => st);
  });
  assert.throws(() => defOf(twice), /1 回だけ/);
});

test("ルートの html は <html>、スタンザは <html> を根にできない", () => {
  const notHtml = root("t/div.page.tsx#default", () => { html(jsx("div", {})); });
  assert.throws(() => defOf(notHtml), /<html> 要素 1 つ/);

  const stanza = function Stanza() { html(jsx("html", {})); };
  registerStanza("t#Stanza", stanza, false);
  assert.throws(() => defOf(stanza), /createRoot のルートだけ/);

  const bad = root("t/bad.page.tsx#default", () => { html(jsx("html", {})); html(jsx("html", {})); });
  assert.throws(() => defOf(bad), /html は 1 回だけ/);
});
