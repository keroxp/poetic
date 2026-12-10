// 対象:src/runtime/root.ts。フォリオの connect と style、createRoot の起動失敗の巻き戻し、ストアの提供の検査。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, live, sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { createStore, css, type FolioDefinition, html, type StanzaDefinition, defineState, defineRef, defineStore } from "../index.ts";
import { createRoot, mount, provide } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** body に置き場所(#app)を 1 つだけ置く */
const withApp = () => document.body.replaceChildren();
const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- フォリオ自身の connect と style ----

// ---- Slot の中身の持ち主 ----

// ---- 実行時の SVG の xlink:href の束縛 ----

// ---- 描き直しの最中に何度変わっても subscribe は 1 回(RULES 5.1) ----

// ---- mount の props の型と、実行時の欠け ----

// ---- defineTask:replace で捨てた実行と queue の pending ----

// ---- 泡立たないイベント(focus / blur 以外) ----

// ---- 並べ替えは moveBefore があればそれを使う ----

// ---- CSS のシートは同じ定義で使い回される ----

// ---- 条件 × 一覧 × connect の境界 ----

// ---- フォリオと静的な DOM、createRoot の失敗、ストアの検査の対象 ----

const Clicker = () => (): StanzaDefinition => {
  const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("p", { children: [jsx("button", { class: "clicker", onClick: actions.inc, children: "+" }), jsx("output", { class: "clicks", children: state.bind.n })] })) };
};

// ---- フォリオが静的な DOM を自分のものとして扱わない ----

// ---- createRoot の巻き戻し ----

const Failing = () => (): StanzaDefinition => ({ view: html(jsx("p", { class: "failing", children: "x" })), connect: () => { throw new Error("子の connect が失敗"); } });
const failStore = createStore<{ n: number }, { bump(): void }>("integration-fail");
const Reader = () => (): StanzaDefinition => {
  const s = defineStore(failStore);
  return { view: html(jsx("p", { class: "reader", children: s.bind.n })) };
};
/** ストアを提供し、子の connect が失敗するフォリオ */
const failingApp = () => (): FolioDefinition => {
  const [state, actions] = defineState({ n: 1 }, { bump: st => ({ n: st.n + 1 }) });
  return {
    kind: "folio",
    view: html(jsx("body", { children: jsx("div", { id: "app", children: [jsx(Failing(), {}), jsx(Reader(), {})] }) })),
    stores: [failStore.from(state, actions)],
  };
};

// ---- createRoot のストア検査の対象 ----

// ---- フォリオを止めた後の、mount 済みの defineStore のスタンザ ----

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("フォリオの connect は、置いた子(根の直下と、その要素の中)の connect の後に呼ばれる", () => {
  withApp();
  const order: string[] = [];
  const Child = (name: string) => (): StanzaDefinition => ({ view: html(jsx("p", { children: name })), connect: () => { order.push(name); } });
  const Direct = Child("direct");
  const Nested = Child("nested");
  const App = (): FolioDefinition => {
    return {
    kind: "folio",
      view: html(jsx("body", { children: [jsx(Direct, {}), jsx("div", { id: "app", children: jsx(Nested, {}) })] })),
      connect: () => { order.push("folio"); },
    };
  };
  track(createRoot(App, document.body));
  assert.equal(order.length, 3);
  assert.equal(order.at(-1), "folio");
  assert.deepEqual([...order].sort(), ["direct", "folio", "nested"]);
});

test("フォリオの connect で、use(state) が読め、use(ref) が根の直下の要素の取っ手を返す", () => {
  withApp();
  let seen: { n?: number; tag?: string; raw?: Element } = {};
  const App = (): FolioDefinition => {
    const [state] = defineState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    const badge = defineRef("span");
    return {
      kind: "folio",
      view: html(jsx("body", { children: [jsx("span", { ref: badge, class: "badge", children: state.bind.n }), jsx("div", { id: "app", children: jsx("i", {}) })] })),
      connect: ({ use, unsafeElement }) => {
        const raw = unsafeElement(use(badge));
        seen = { n: use(state).get().n, tag: raw.localName, raw };
      },
    };
  };
  track(createRoot(App, document.body));
  assert.equal(seen.n, 3);
  assert.equal(seen.tag, "span");
  assert.equal(seen.raw, document.querySelector(".badge"));
});

test("フォリオの use(actions) で状態を変えると、根の直下の束縛が同期で変わる", () => {
  withApp();
  let inc!: () => void;
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      kind: "folio",
      view: html(jsx("body", { children: jsx("output", { children: state.bind.n }) })),
      connect: ({ use }) => { inc = () => use(actions).inc(); },
    };
  };
  track(createRoot(App, document.body));
  inc();
  inc();
  assert.equal(text(document.body, "output"), "3");
});

test("フォリオの style は @scope で、根(<body>)の data-stanza を起点に包まれる", () => {
  withApp();
  const before = document.adoptedStyleSheets.length;
  const App = (): FolioDefinition => {
    return {
    kind: "folio",
      view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx("i", {}) }) })),
      style: css`:scope { margin: 0; }`,
    };
  };
  track(createRoot(App, document.body));
  const id = document.body.getAttribute("data-stanza")!;
  const rules = document.adoptedStyleSheets.slice(before).map(sheetText);
  assert.equal(rules.length, 1);
  assert.ok(rules[0]!.startsWith("@layer poetic {"), rules[0]);   // いちばん弱いレイヤーに入る
  assert.ok(rules[0]!.includes("@scope"), rules[0]);
  assert.ok(rules[0]!.includes(`[data-stanza="${id}"]`), rules[0]);
  assert.ok(rules[0]!.includes("margin"), rules[0]);
});

test("createRoot が start の中で失敗したら、子の connect の例外がそのまま投げられる", async () => {
  withApp();
  assert.throws(() => createRoot(failingApp(), document.body), /子の connect が失敗/);
});

test("createRoot が失敗したら、置いたノードと body の data-stanza が残らない", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.querySelector("#app"), null);   // フォリオが根の直下に置いた #app ごと外れる
});

test("createRoot が失敗したら、フォリオが stores で提供したストアが解放され、同じストアをもう一度提供できる", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  const state = live({ n: 9 });
  assert.doesNotThrow(() => track(provide(failStore, state, { bump: () => {} })));
});

test("createRoot が失敗しても、直したフォリオでもう一度 createRoot できる", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  const Ok = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx(Clicker(), {}) }) })) };
  };
  withApp();
  assert.doesNotThrow(() => track(createRoot(Ok, document.body)));
});

test("createRoot は、フォリオから辿ったスタンザが defineStore するストアを、フォリオが提供していなければ例外にする", async () => {
  withApp();
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx(Reader(), {}) }) })) };
  };
  assert.throws(() => createRoot(App, document.body), /ストア integration-fail を使っていますが、フォリオ .* が提供していません/);
});

test("mount して止めた defineStore のスタンザがあっても、そのストアと無関係なフォリオの createRoot は通る", async () => {
  const state = live({ n: 1 });
  const off = provide(failStore, state, { bump: () => {} });
  const m = mount(Reader(), host());
  m.stop();
  off();
  withApp();
  const Unrelated = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx(Clicker(), {}) }) })) };
  };
  assert.doesNotThrow(() => track(createRoot(Unrelated, document.body)));
});
