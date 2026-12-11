import { click, devStats, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, createStore, defineDerived, defineEach, defineStore, html, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

type Item = { id: string; label: string };
const counter = () => createStore({
  initial: { n: 5, items: [] as Item[] },
  actions: {
    bump: state => ({ ...state, n: state.n + 1 }),
    add: (state, id: string) => ({ ...state, items: [...state.items, { id, label: id }] }),
    replace: (state, items: Item[]) => ({ ...state, items }),
    noop: state => state,
  },
});

const reader = (store: ReturnType<typeof counter>) => (): StanzaDefinition => {
  const state = defineStore(store);
  const view = defineDerived(state, st => ({ label: `全${st.n}件` }));
  const rows = defineEach(state, st => st.items, item => item.id);
  return {
    view: html(jsx("section", { children: [
      jsx("output", { children: view.bind.label }),
      jsx("button", { onClick: state.actions.bump, children: "+" }),
      jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) }),
    ] })),
  };
};

test("名前や提供処理なしで、別々に mount したスタンザが同じストアを読み、操作できる", () => {
  const store = counter();
  const Show = reader(store);
  const root = track(createRoot());
  const mounts = [root.mount(Show, host()), root.mount(Show, host())];
  click(mounts[0]!.element.querySelector("button")!);
  const labels = mounts.map(m => m.element.querySelector("output")?.textContent);
  assert.deepEqual(labels, ["全6件", "全6件"]);
  assert.equal(store.get().n, 6);
});

test("ストアを作るたびに状態は独立する", () => {
  const a = counter(), b = counter();
  const root = track(createRoot());
  const showA = root.mount(reader(a), host());
  const showB = root.mount(reader(b), host());
  a.actions.bump();
  assert.equal(showA.element.querySelector("output")?.textContent, "全6件");
  assert.equal(showB.element.querySelector("output")?.textContent, "全5件");
});

test("ストアから作る一覧は通知で更新され、同じキーの要素を保つ", () => {
  const store = counter();
  store.actions.add("a");
  const root = track(createRoot());
  const show = root.mount(reader(store), host());
  const a = show.element.querySelector("li");
  store.actions.replace([{ id: "b", label: "B" }, { id: "a", label: "A" }]);
  const rows = [...show.element.querySelectorAll("li")];
  assert.deepEqual(rows.map(el => el.textContent), ["B", "A"]);
  assert.equal(rows[1], a);
});

test("ストアが同じ状態を返した場合、通知せず描き直さない", () => {
  const store = counter();
  const root = track(createRoot());
  const show = root.mount(reader(store), host());
  const id = show.element.getAttribute("data-stanza")!;
  const before = devStats().renders[id];
  let calls = 0;
  const off = store.subscribe(() => { calls++; });
  store.actions.noop();
  off();
  assert.equal(calls, 0);
  assert.equal(devStats().renders[id], before);
});

test("connect の use(store) は get / subscribe / actions を持ち、停止で購読も外れる", () => {
  const store = counter();
  const notified: number[] = [];
  const Show = (): StanzaDefinition => {
    const state = defineStore(store);
    return {
      view: html(jsx("output", { children: state.bind.n })),
      connect: ({ use, signal }) => {
        const view = use(state);
        assert.equal(view.get().n, 5);
        view.subscribe(st => notified.push(st.n), { signal });
        view.actions.bump();
      },
    };
  };
  const root = track(createRoot());
  const mounted = root.mount(Show, host());
  assert.equal(mounted.element.textContent, "6");
  mounted.stop();
  store.actions.bump();
  assert.deepEqual(notified, [6]);
  assert.equal(mounted.element.textContent, "6");
});

test("ルートを停止してもストアの状態は残り、再起動で引き続き読める", () => {
  const store = counter();
  const Show = reader(store);
  const root = track(createRoot());
  const old = root.mount(Show, host());
  store.actions.bump();
  root.stop();
  store.actions.bump();
  assert.equal(old.element.isConnected, false);
  assert.equal(old.element.querySelector("output")?.textContent, "全6件");
  const next = track(createRoot()).mount(Show, host());
  assert.equal(next.element.querySelector("output")?.textContent, "全7件");
});

test("既に中断された signal では購読しない", () => {
  const store = counter();
  let calls = 0;
  const off = store.subscribe(() => { calls++; }, { signal: AbortSignal.abort() });
  store.actions.bump();
  assert.equal(calls, 0);
  off();
});
