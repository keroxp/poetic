import { click, fire, flush, host, live, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore, defineEach, defineHandler, defineRef, defineStore, html, Island,
  type HandlerRef, type Props, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";
import { collectErrors, createRoot, mount } from "../testing/mount.ts";
import { checkView } from "../check.ts";

test("defineHandler は発火時にインスタンスごとの props とストアを読み、その場で描画する", () => {
  const store = createStore({ initial: { n: 0 }, actions: { add: st => ({ n: st.n + 1 }) } });
  const calls: string[] = [];
  let received: MouseEvent | undefined;
  const Row = (props: Props<{ id: string; open(id: string, pinned: boolean): void }>): StanzaDefinition => {
    const counter = defineStore(store);
    const output = defineRef("input");
    const open = defineHandler<MouseEvent>(({ use }, event) => {
      received = event;
      const p = use(props);
      p.open(p.id, event.detail >= 2);
      const current = use(counter);
      const n = current.get().n;
      current.actions.add();
      use(output).value = String(n);
      calls.push(use(output).value);
    });
    return { view: html(jsx("div", { children: [
      jsx("input", { ref: output }), jsx("button", { onClick: open, children: counter.bind.n }),
    ] })) };
  };
  const id = live("a");
  const a = track(mount(Row, host(), { props: { id, open: (id, pinned) => calls.push(id + pinned) } }));
  const b = track(mount(Row, host(), { props: { id: "b", open: id => calls.push(id) } }));
  id.set("new");
  store.actions.add();
  assert.deepEqual(calls, []);
  const event = new MouseEvent("click", { bubbles: true, detail: 2 });
  a.element.querySelector("button")!.dispatchEvent(event);
  assert.equal(received, event);
  assert.equal(b.element.textContent, "2");
  click(b.element.querySelector("button")!);
  assert.deepEqual(calls, ["newtrue", "1", "b", "2"]);
});

test("キーの再利用、行の削除、present の付け直しと停止で配達が重ならない", () => {
  const calls: string[] = [];
  const signals: AbortSignal[] = [];
  const Row = (props: Props<{ name: string; shown: boolean }>): StanzaDefinition => {
    const hit = defineHandler(({ use, signal }) => {
      calls.push(use(props).name);
      signals.push(signal);
    });
    return { view: html(jsx("li", { children: jsx("button", { present: props.bind.shown, onClick: hit }) })) };
  };
  type Item = { id: string; name: string; shown: boolean };
  const store = createStore({ initial: { items: [] as Item[] }, actions: { set: (_, items: Item[]) => ({ items }) } });
  const List = (): StanzaDefinition => {
    const rows = defineEach(defineStore(store), s => s.items, row => row.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx(Row, { name: row.bind.name, shown: row.bind.shown })) })) };
  };
  const mounted = track(mount(List, host()));
  const set = (name: string, shown = true) => store.actions.set([{ id: "x", name, shown }]);
  const button = () => mounted.element.querySelector("button")!;
  set("a");
  const first = button();
  click(first);
  set("b");
  assert.equal(first, button());
  click(first);
  set("b", false);
  click(first);
  set("c");
  click(button());
  store.actions.set([]);
  assert.equal(signals[0]!.aborted, true);
  set("d");
  const last = button();
  click(last);
  mounted.stop();
  click(last);
  assert.deepEqual(calls, ["a", "b", "c", "d"]);
  assert.ok(signals.every(s => s.aborted));
});

test("IME とキーに応じて既定動作と伝播を同期的に止め、.on の bubble も尊重する", () => {
  const calls: string[] = [];
  const App = (): StanzaDefinition => {
    const outer = defineHandler(() => calls.push("outer"));
    const key = defineHandler<KeyboardEvent>((_, event) => {
      if (!event.isComposing && event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        calls.push("enter");
      }
    });
    return { view: html(jsx("div", { onKeyDown: outer, children: jsx("input", { onKeyDown: key.on({ bubble: true }) }) })) };
  };
  const parent = host();
  const place = document.createElement("div");
  parent.append(place);
  parent.addEventListener("keydown", () => calls.push("native"));
  const field = track(mount(App, place)).element.querySelector("input")!;
  assert.equal(fire(field, "keydown", { key: "Enter", isComposing: true }), true);
  assert.equal(fire(field, "keydown", { key: "Enter" }), false);
  assert.deepEqual(calls, ["outer", "native", "enter"]);
});

test("ハンドラの例外と Promise の拒否を event の例外として知らせる", async () => {
  const errors = collectErrors();
  const App = (): StanzaDefinition => {
    const sync = defineHandler(() => { throw new Error("sync"); });
    const asyncHit = defineHandler(async () => { throw new Error("async"); });
    return { view: html(jsx("button", { onClick: sync, onContextMenu: asyncHit.on({ prevent: true }) })) };
  };
  const { element } = track(mount(App, host()));
  click(element);
  assert.equal(fire(element, "contextmenu"), false);
  await flush();
  assert.deepEqual(errors.map(({ error, info }) => [String(error), info.phase]), [["Error: sync", "event"], ["Error: async", "event"]]);
});

test("定義外、関数以外、別のスタンザのハンドラを拒む", () => {
  assert.throws(() => defineHandler(() => {}), /defineHandler/);
  assert.throws(() => checkView(() => ({ view: html(jsx("button", { onClick: defineHandler(null as never) })) })), /関数/);
  let foreign!: HandlerRef<Event>;
  checkView(() => {
    foreign = defineHandler(() => {});
    return { view: html(jsx("button", {})) };
  });
  assert.throws(() => checkView(() => ({ view: html(jsx("button", { onClick: foreign })) })), /別のスタンザ/);
});

test("島に mount したハンドラの preventDefault は、bubble で要求した外への配達を妨げない", () => {
  const calls: string[] = [];
  const Inner = (): StanzaDefinition => {
    const drag = defineHandler<DragEvent>((_, event) => {
      calls.push("inner");
      event.preventDefault();
    });
    return { view: html(jsx("button", { onDragOver: drag.on({ bubble: true }) })) };
  };
  const Outer = (): StanzaDefinition => {
    const island = defineRef(Island);
    const drag = defineHandler<DragEvent>((_, event) => calls.push(event.defaultPrevented ? "prevented" : "outer"));
    return {
      view: html(jsx("div", { onDragOver: drag, children: jsx(Island, { ref: island }) })),
      connect: ({ use, unsafeElement }) => {
        const target = document.createElement("div");
        unsafeElement(use(island)).append(target);
        track(mount(Inner, target));
      },
    };
  };
  const { element } = track(mount(Outer, host()));
  assert.equal(fire(element.querySelector("button")!, "dragover"), false);
  assert.deepEqual(calls, ["inner", "prevented"]);
});

test("ルートを作り直しても Promise の拒否はイベントを受けたルートに届く", async () => {
  const calls: string[] = [];
  const App = (): StanzaDefinition => {
    const hit = defineHandler(async () => { throw new Error("late"); });
    return { view: html(jsx("button", { onClick: hit })) };
  };
  const first = track(createRoot({ onError: (error, info) => calls.push(`first ${info.phase} ${error}`) }));
  click(first.mount(App, host()).element);
  first.stop();
  track(createRoot({ onError: () => calls.push("second") }));
  await flush();
  assert.deepEqual(calls, ["first event Error: late"]);
});

test("委譲先の別のリスナーが伝播を止めても同じ根の操作は bubble で外側に届く", () => {
  const calls: string[] = [];
  const App = (props: Props<{ inner(): void; outer(): void }>): StanzaDefinition => ({
    view: html(jsx("div", { onClick: props.outer, children: jsx("button", { onClick: props.inner.on({ bubble: true }) }) })),
  });
  const place = host();
  place.addEventListener("click", e => e.stopPropagation());
  const props = { inner: () => calls.push("inner"), outer: () => calls.push("outer") };
  const { element } = track(mount(App, place, { props }));
  click(element.querySelector("button")!);
  assert.deepEqual(calls, ["inner", "outer"]);
});
