import { click, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, createStore, defineEach, defineStore, html, type Props, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

test("ストアの値と操作を props で渡し、子で一覧・条件・イベントに使える", () => {
  const store = createStore({
    initial: { items: [{ id: "a" }], open: false },
    actions: {
      toggle: state => ({ ...state, open: !state.open }),
      add: (state, id: string) => ({ ...state, items: [...state.items, { id: state.items.some(item => item.id === id) ? id + "-copy" : id }] }),
    },
  });
  const List = (props: Props<{ items: { id: string }[]; open: boolean; toggle(): void; add(id: string): void }>): StanzaDefinition => {
    const rows = defineEach(props, st => st.items, item => item.id);
    return { view: html(jsx("div", { children: [
      jsx("button", { onClick: props.toggle }),
      jsx("ul", { present: props.bind.open, children: rows.map(row =>
        jsx("li", { onClick: props.add.with(row.bind.id), children: row.bind.id })) }),
    ] })) };
  };
  const App = (): StanzaDefinition => {
    const handle = defineStore(store);
    return { view: html(jsx("main", { children: jsx(List, {
      items: handle.bind.items, open: handle.bind.open, toggle: handle.actions.toggle, add: handle.actions.add,
    }) })) };
  };
  const root = track(createRoot());
  const mounted = root.mount(App, host());
  assert.equal(mounted.element.querySelector("li"), null);
  click(mounted.element.querySelector("button")!);
  assert.equal(mounted.element.querySelector("li")?.textContent, "a");
  store.actions.add("b");
  assert.equal(mounted.element.querySelectorAll("li").length, 2);
  click(mounted.element.querySelector("li")!);
  assert.deepEqual(store.get().items.map(item => item.id), ["a", "b", "a-copy"]);
});

test("入れ子のスタンザもルートの停止でストアの変更から切り離される", () => {
  const store = createStore({ initial: { n: 0 }, actions: { bump: state => ({ n: state.n + 1 }) } });
  const Reader = (): StanzaDefinition => {
    const state = defineStore(store);
    return { view: html(jsx("output", { children: state.bind.n })) };
  };
  const App = (): StanzaDefinition => ({ view: html(jsx("section", { children: jsx(Reader, {}) })) });
  const root = track(createRoot());
  const mounted = root.mount(App, host());
  store.actions.bump();
  assert.equal(mounted.element.textContent, "1");
  root.stop();
  store.actions.bump();
  assert.equal(mounted.element.textContent, "1");
  assert.equal(mounted.element.isConnected, false);
  assert.equal(store.get().n, 2);
});
