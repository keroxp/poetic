// 対象:src/runtime/install.ts。テンプレートと CSS の差し込み(adoptedStyleSheets、レイヤー poetic、重ねて入らない)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { devStats, sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, defineName, html, type StanzaDefinition } from "../index.ts";
import { mountApp } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import { checkRegistered } from "./install.ts";
import { captureErrors } from "../testing/dom.ts";
import assert from "node:assert/strict";

const body = (...children: unknown[]) => jsx("div", { children });

test("親子のスタンザの CSS が、文書の adoptedStyleSheets に入る", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`:scope { color: red; }` };
  };
  const App = (): StanzaDefinition => {
    return { view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` };
  };
  const before = document.adoptedStyleSheets.length;
  track(mountApp(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, before + 2);
  const text = document.adoptedStyleSheets.slice(before).map(sheetText).join("");
  assert.match(text, /margin: 0/);
  assert.match(text, /color: red/);
});

test("スタンザの CSS はレイヤー poetic に入り、ランタイムはレイヤーの順序を宣言しない(<head> に <style> を置かない)", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`:scope { color: red; }` };
  };
  const App = (): StanzaDefinition => {
    return { view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` };
  };
  const before = document.adoptedStyleSheets.length;
  const styles = document.head.querySelectorAll("style").length;
  track(mountApp(App, document.body));
  const added = document.adoptedStyleSheets.slice(before);
  assert.equal(added.length, 2);
  for (const sheet of added) assert.match(sheetText(sheet), /^@layer poetic \{\n@scope /);
  assert.equal(document.head.querySelectorAll("style").length, styles);
});

test("css.island の CSS は、同じシートでレイヤー poetic の後ろ、レイヤーの外に置く", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: [css`:scope { color: red; }`, css.island`.cm-line { color: blue; }`] };
  };
  const App = (): StanzaDefinition => {
    return { view: html(body(jsx(S, {}))) };
  };
  const before = document.adoptedStyleSheets.length;
  track(mountApp(App, document.body));
  const text = document.adoptedStyleSheets.slice(before).map(sheetText).join("\n");
  assert.match(text, /^@layer poetic \{\n@scope [^\n]*\{\n:scope \{ color: red; \}\n\}\n\}\n@scope [^\n]*\{\n\[data-island\] \{\n\.cm-line \{ color: blue; \}\n\}\n\}$/);
});

test("起動し直しても、同じスタンザの CSS は重ねて入らない", () => {
  const App = (): StanzaDefinition => {
    return { view: html(body()), style: css`:scope { padding: 0; }` };
  };
  track(mountApp(App, document.body)).stop();
  const count = document.adoptedStyleSheets.length;
  track(mountApp(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, count);
});

// ---- 開発時:束縛したカスタムプロパティの @property を、ブラウザが受け付けたか(happy-dom は @property を残さないので、シートを差し替えて確かめる)
const property = (name: string, inherits = false) => ({ name, syntax: '"<number>"', inherits });
const nested = (...rules: unknown[]) => ({ cssRules: [{ cssRules: [{ cssRules: rules }] }] });   // @layer > @scope > 入れ子

test("@property が捨てられていれば、スタンザの名前と変数の名前を書いて違反として知らせる(例外にはしない)", () => {
  const errors = captureErrors();
  try {
    checkRegistered(nested(), "Pane", ["--x-1"], () => true);   // 規則が残っていない
    checkRegistered(nested(property("--y-2", true)), "Pane", ["--y-2"], () => true);   // inherits が true
  } finally { errors.restore(); }
  assert.equal(errors.calls.length, 2);
  assert.match(String(errors.calls[0]![0]), /\[stanza\] Pane: style の --x-1 の @property をブラウザが捨てました\(syntax と initial-value を確かめます。規則が残っていません\)/);
  assert.match(String(errors.calls[1]![0]), /--y-2.*inherits が false でもありません/);
  assert.equal(devStats().violations.Pane, 2);
});

test("@property が残っていれば(@layer・@scope・入れ子の中でも)知らせない。残らない環境では確かめない", () => {
  const errors = captureErrors();
  try {
    checkRegistered(nested(property("--x-1"), property("--z-3")), "Pane", ["--x-1", "--z-3"], () => true);
    checkRegistered(nested(), "Pane", ["--x-1"], () => false);   // happy-dom のように @property を残さない環境
  } finally { errors.restore(); }
  assert.equal(errors.calls.length, 0);
  assert.equal(devStats().violations.Pane ?? 0, 0);
});

test("この環境(happy-dom)は @property を残さないので、束縛したスタンザを置いても確認は飛ばされる", () => {
  const S = (): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css`@property --${x} { syntax: "<number>"; inherits: false; }` };
  };
  const errors = captureErrors();
  try { track(mountApp(S, document.body)); } finally { errors.restore(); }
  assert.equal(errors.calls.length, 0);
});
