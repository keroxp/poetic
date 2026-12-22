// 対象:src/runtime/root.ts。親スタンザの connect と style、mount の起動失敗のロールバック。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, html, type Blueprint, defineState, defineRef } from "../index.ts";
import { createRoot, mountApp } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** body にマウント先(#app)を 1 つだけ置く */
const withApp = () => document.body.replaceChildren();
const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

const Clicker = () => (): Blueprint => {
  const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("p", { children: [jsx("button", { class: "clicker", onclick: actions.inc, children: "+" }), jsx("output", { class: "clicks", children: state.bind.n })] })) };
};

test("親スタンザの connect は、配置した子(ルート要素の直下と、その要素の中)の connect の後に呼ばれる", () => {
  withApp();
  const order: string[] = [];
  const Child = (name: string) => (): Blueprint => ({ view: html(jsx("p", { children: name })), connect: () => { order.push(name); } });
  const Direct = Child("direct");
  const Nested = Child("nested");
  const App = (): Blueprint => {
    return {
      view: html(jsx("div", { children: [jsx(Direct, {}), jsx("div", { id: "app", children: jsx(Nested, {}) })] })),
      connect: () => { order.push("parent"); },
    };
  };
  track(mountApp(App, document.body));
  assert.equal(order.length, 3);
  assert.equal(order.at(-1), "parent");
  assert.deepEqual([...order].sort(), ["direct", "nested", "parent"]);
});

test("親スタンザの connect で、use(state) が読め、use(ref) がルート要素の直下にある要素の要素ハンドルを返す", () => {
  withApp();
  let seen: { n?: number; tag?: string; raw?: Element } = {};
  const App = (): Blueprint => {
    const [state] = defineState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    const badge = defineRef("span");
    return {
      view: html(jsx("div", { children: [jsx("span", { ref: badge, class: "badge", children: state.bind.n }), jsx("div", { id: "app", children: jsx("i", {}) })] })),
      connect: ({ use, unsafeElement }) => {
        const raw = unsafeElement(use(badge));
        seen = { n: use(state).get().n, tag: raw.localName, raw };
      },
    };
  };
  track(mountApp(App, document.body));
  assert.equal(seen.n, 3);
  assert.equal(seen.tag, "span");
  assert.equal(seen.raw, document.querySelector(".badge"));
});

test("親スタンザの use(actions) で状態を変えると、ルート要素の直下のバインディングが同期で変わる", () => {
  withApp();
  let inc!: () => void;
  const App = (): Blueprint => {
    const [state, actions] = defineState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: jsx("output", { children: state.bind.n }) })),
      connect: ({ use }) => { inc = () => use(actions).inc(); },
    };
  };
  track(mountApp(App, document.body));
  inc();
  inc();
  assert.equal(text(document.body, "output"), "3");
});

test("親スタンザの style は @scope で、スタンザのルート要素の data-stanza を起点に包まれる", () => {
  withApp();
  const before = document.adoptedStyleSheets.length;
  const App = (): Blueprint => {
    return {
      view: html(jsx("div", { children: jsx("div", { id: "app", children: jsx("i", {}) }) })),
      style: css`:scope { margin: 0; }`,
    };
  };
  track(mountApp(App, document.body));
  const id = document.body.lastElementChild!.getAttribute("data-stanza")!;
  const rules = document.adoptedStyleSheets.slice(before).map(sheetText);
  assert.equal(rules.length, 1);
  assert.ok(rules[0]!.startsWith("@layer poetic {"), rules[0]);   // いちばん弱いレイヤーに入る
  assert.ok(rules[0]!.includes("@scope"), rules[0]);
  assert.ok(rules[0]!.includes(`[data-stanza="${id}"]`), rules[0]);
  assert.ok(rules[0]!.includes("margin"), rules[0]);
});

test("子の connect が失敗しても同じルートから配置し直せる", () => {
  const Broken = (): Blueprint => ({
    view: html(jsx("p", {})),
    connect: () => { throw new Error("子の connect が失敗"); },
  });
  const App = (): Blueprint => ({ view: html(jsx("div", { children: jsx(Broken, {}) })) });
  const target = host();
  const root = track(createRoot());
  assert.throws(() => root.mount(App, target), /子の connect が失敗/);
  assert.equal(target.childElementCount, 0);
  assert.equal(root.mount(Clicker(), target).element.parentElement, target);
});
