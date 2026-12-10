// 対象:src/runtime/install.ts。テンプレートと CSS の差し込み(adoptedStyleSheets、レイヤー poetic、重ねて入らない)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, type FolioDefinition, html, type StanzaDefinition } from "../index.ts";
import { createRoot } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const body = (...children: unknown[]) => jsx("body", { children });

// ---- チャネル ----

// ---- CSS ----

// ---- 定義域の外 ----
// 起動時の値は renderFolio で整形されて例外になり、rootElement は設定されない。次の createRoot は通る

// ---- 配置の境界と開発時の見張り ----

test("フォリオとスタンザの CSS が、文書の adoptedStyleSheets に入る", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`:scope { color: red; }` };
  };
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` };
  };
  const before = document.adoptedStyleSheets.length;
  track(createRoot(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, before + 2);
  const text = document.adoptedStyleSheets.slice(before).map(sheetText).join("");
  assert.match(text, /margin: 0/);
  assert.match(text, /color: red/);
});

test("スタンザとフォリオの CSS はレイヤー poetic に入り、ランタイムはレイヤーの順序を宣言しない(<head> に <style> を置かない)", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`:scope { color: red; }` };
  };
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` };
  };
  const before = document.adoptedStyleSheets.length;
  const styles = document.head.querySelectorAll("style").length;
  track(createRoot(App, document.body));
  const added = document.adoptedStyleSheets.slice(before);
  assert.equal(added.length, 2);
  for (const sheet of added) assert.match(sheetText(sheet), /^@layer poetic \{\n@scope /);
  assert.equal(document.head.querySelectorAll("style").length, styles);
});

test("css.island の CSS は、同じシートでレイヤー poetic の後ろ、レイヤーの外に置く", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: [css`:scope { color: red; }`, css.island`.cm-line { color: blue; }`] };
  };
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(body(jsx(S, {}))) };
  };
  const before = document.adoptedStyleSheets.length;
  track(createRoot(App, document.body));
  const text = document.adoptedStyleSheets.slice(before).map(sheetText).join("\n");
  assert.match(text, /^@layer poetic \{\n@scope [^\n]*\{\n:scope \{ color: red; \}\n\}\n\}\n@scope [^\n]*\{\n\[data-island\] \{\n\.cm-line \{ color: blue; \}\n\}\n\}$/);
});

test("起動し直しても、同じフォリオの CSS は重ねて入らない", () => {
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(body()), style: css`:scope { padding: 0; }` };
  };
  track(createRoot(App, document.body)).stop();
  const count = document.adoptedStyleSheets.length;
  track(createRoot(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, count);
});
