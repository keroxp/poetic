import { captureErrors, click, flush, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, defineState, html, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

const Counter = (): StanzaDefinition => {
  const [state, actions] = defineState({ n: 0 }, { bump: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("button", { onClick: actions.bump, children: state.bind.n })) };
};

test("createRoot はコンポーネントなしで起動し、同じルートから複数の場所に置ける", () => {
  const first = host();
  const second = host();
  first.append(document.createElement("p"));
  const root = track(createRoot());
  assert.equal(second.childElementCount, 0);
  const a = root.mount(Counter, first);
  const b = root.mount(Counter, second);
  assert.equal(first.lastElementChild, a.element);
  assert.equal(second.lastElementChild, b.element);
  click(a.element);
  assert.equal(a.element.textContent, "1");
  assert.equal(b.element.textContent, "0");

  root.stop();
  root.stop();
  assert.deepEqual([...first.children].map(el => el.localName), ["p"]);
  assert.equal(second.childElementCount, 0);
  assert.throws(() => root.mount(Counter, second), /止めたルート/);
  second.append(b.element);
  click(b.element);
  assert.equal(b.element.textContent, "0");
  track(createRoot()).mount(Counter, first);
});

test("createRoot を 2 回呼ぶと例外になり、先に作ったルートは使える", () => {
  const root = track(createRoot());
  assert.throws(() => createRoot(), /ルートは文書に 1 つ/);
  const counter = root.mount(Counter, host());
  click(counter.element);
  assert.equal(counter.element.textContent, "1");
});

test("文書の既存の要素は mount の置き先になり、静的な DOM を維持する", async () => {
  const errors = captureErrors();
  const header = host("header");
  header.textContent = "静的";
  const root = track(createRoot());
  const counter = root.mount(Counter, document.body);
  assert.equal(header.parentElement, document.body);
  assert.equal(counter.element.parentElement, document.body);
  header.textContent = "更新";
  await flush();
  assert.deepEqual(errors.calls, []);
  root.stop();
  assert.equal(header.textContent, "更新");
  assert.equal(header.parentElement, document.body);
});

test("スタンザは mount に渡し、<html> と <body> は静的な HTML に置く", () => {
  assert.throws(() => createRoot(Counter as never), /スタンザは mount/);
  const root = track(createRoot());
  for (const tag of ["html", "body"]) {
    const App = (): StanzaDefinition => ({ view: html(jsx(tag, {})) });
    assert.throws(() => root.mount(App, host()), /静的な HTML/);
  }
});
