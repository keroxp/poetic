import { click, devStats, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { batch, createChannel, createCommand, createRoot, createStore, defineCommand, defineDerived, defineEach, defineRef, defineState, defineStore, html, num, type ErrorInfo, type LiveValue, type Props, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

test("batch は状態をすぐに更新し、入れ子の処理が終わったところで一度だけ描画して通知する", () => {
  const seen: string[] = [];
  let increment!: () => void;
  let read!: () => number;
  const Counter = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { increment: st => ({ n: st.n + 1 }) });
    const doubled = defineDerived(state, st => ({ n: st.n * 2 }));
    return {
      view: html(jsx("output", { children: doubled.bind.n })),
      connect: ({ use, signal }) => {
        read = () => use(state).get().n;
        increment = use(actions).increment;
        use(state).subscribe(st => seen.push(`state:${st.n}@${document.querySelector("output")?.textContent}`), { signal });
        use(doubled).subscribe(st => seen.push(`derived:${st.n}@${document.querySelector("output")?.textContent}`), { signal });
      },
    };
  };
  const root = track(createRoot());
  const { element } = root.mount(Counter, host());
  const id = element.getAttribute("data-stanza")!;
  const before = devStats().renders[id]!;
  const value = batch(() => {
    increment();
    batch(() => {
      increment();
      assert.equal(read(), 2);
    });
    assert.equal(element.textContent, "0");
    assert.deepEqual(seen, []);
    return 42;
  });
  assert.equal(value, 42);
  assert.equal(element.textContent, "4");
  assert.equal(devStats().renders[id], before + 1);
  assert.deepEqual(seen, ["state:2@4", "derived:4@4"]);
});

test("ストアと親の props の両方を読む子は一度だけ描かれ、通知からは同じ周回の DOM とチャネルが見える", () => {
  const store = createStore({
    initial: { n: 0 },
    actions: { increment: st => ({ n: st.n + 1 }) },
  });
  const channel = createChannel("batch", { n: num({ min: 0, max: 10, default: 0 }) });
  const mapped: number[] = [];
  const root = track(createRoot({ channels: [channel.from(store, st => { mapped.push(st.n); return st; })] }));

  const Child = (props: Props<{ input: number }>): StanzaDefinition => {
    const shared = defineStore(store);
    return { view: html(jsx("div", { children: [
      jsx("b", { children: props.bind.input }),
      jsx("i", { children: shared.bind.n }),
    ] })) };
  };
  let setInput!: (input: number) => void;
  const Parent = (): StanzaDefinition => {
    const [state, actions] = defineState({ input: 0 }, { change: (_, input: number) => ({ input }) });
    return {
      view: html(jsx("section", { children: jsx(Child, { input: state.bind.input }) })),
      connect: ({ use }) => { setInput = use(actions).change; },
    };
  };
  const Other = (): StanzaDefinition => {
    const shared = defineStore(store);
    return { view: html(jsx("output", { children: shared.bind.n })) };
  };
  const parent = root.mount(Parent, host()).element;
  const other = root.mount(Other, host()).element;
  const child = parent.firstElementChild!;
  const id = child.getAttribute("data-stanza")!;
  const before = devStats().renders[id]!;
  const observed: string[] = [];
  store.subscribe(st => {
    const css = document.documentElement.style.getPropertyValue("--batch-n");
    observed.push(`${st.n}@${child.textContent}/${other.textContent}/${css}`);
  });
  batch(() => {
    store.actions.increment();  // 子は親より先に列に積まれる
    setInput(7);
    store.actions.increment();
    setInput(8);
  });
  assert.equal(devStats().renders[id], before + 1);
  assert.deepEqual(mapped, [0, 2]);
  assert.deepEqual(observed, ["2@82/2/2"]);
});

test("委譲リスナーはまとめない。宣言ごとに操作を呼ぶたびに描き、通知する(W38)", () => {
  const order: string[] = [];
  const App = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, {
      inner: st => { order.push(`inner:${st.n}`); return { n: st.n + 1 }; },
      outer: st => { order.push(`outer:${st.n}@${document.querySelector("output")?.textContent}`); return { n: st.n + 1 }; },
    });
    return {
      view: html(jsx("section", { onClick: actions.outer, children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.inner.on({ bubble: true }), children: "+" }),
      ] })),
      connect: ({ use }) => use(state).subscribe(st => order.push(`notify:${st.n}`)),
    };
  };
  const root = track(createRoot());
  const element = root.mount(App, host()).element;
  const id = element.getAttribute("data-stanza")!;
  const before = devStats().renders[id]!;
  click(element.querySelector("button")!);
  assert.equal(element.querySelector("output")?.textContent, "2");
  assert.equal(devStats().renders[id], before + 2);
  // 内側の操作は描いて通知まで終えてから、外側の操作が動く(外側からは描き終えた DOM が見える)
  assert.deepEqual(order, ["inner:0", "notify:1", "outer:1@1", "notify:2"]);
});

test("命令の受け手の中でも、アクションを呼んだ次の行から DOM は最新。自分で batch() で包めば、その内側では古い", () => {
  const remove = createCommand<{ id: string; next: string }>("remove-row");
  const seen: string[] = [];
  const List = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: ["a", "b", "c"] }, { drop: (st, id: string) => ({ items: st.items.filter(i => i !== id) }) });
    const rows = defineEach(state, st => st.items.map(id => ({ id })), item => item.id);
    const field = defineRef("input");
    const cmd = defineCommand(remove);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: [
        jsx("input", { ref: field }),
        jsx("button", { onClick: cmd.send.with({ id: row.bind.id, next: row.bind.id }), children: "×" }),
      ] })) })),
      connect: ({ use, signal }) => {
        const live = use(actions);
        const list = use(rows);
        use(cmd).handle(({ id }) => {
          live.drop(id);
          seen.push(`handler:${document.querySelectorAll("li").length}`);
          batch(() => {
            live.drop("c");
            seen.push(`batch:${document.querySelectorAll("li").length}`);
          });
          seen.push(`after:${document.querySelectorAll("li").length}`);
          list.ref("b", field)?.focus();
        }, { signal });
      },
    };
  };
  const place = host();
  const root = track(createRoot());
  root.mount(List, place);
  click(place.querySelector('[data-key="a"] button')!);
  assert.deepEqual(seen, ["handler:2", "batch:2", "after:1"]);
  assert.equal(document.activeElement, place.querySelector('[data-key="b"] input'));
});

test("mount の LiveValue として受け取ったストアも購読者の通知前に描く", () => {
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  const App = (props: Props<{ value: { n: number } }>): StanzaDefinition => {
    const shared = defineStore(store);
    return { view: html(jsx("div", { children: [
      jsx("b", { children: props.bind.value.bind.n }),
      jsx("i", { children: shared.bind.n }),
    ] })) };
  };
  const root = track(createRoot());
  const observed: string[] = [];
  let element!: Element;
  store.subscribe(st => observed.push(`${st.n}@${element.textContent}`));
  element = root.mount(App, host(), { props: { value: store } }).element;
  const id = element.getAttribute("data-stanza")!;
  const before = devStats().renders[id]!;
  batch(() => { store.actions.increment(); store.actions.increment(); });
  assert.equal(devStats().renders[id], before + 1);
  assert.deepEqual(observed, ["2@22"]);
});

test("use で得た状態、ストア、派生値も公開の通知前に LiveValue の描画に反映する", () => {
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  const observed: string[] = [];
  const readers: Element[] = [];
  let sources!: LiveValue<{ n: number }>[];
  let increment!: () => void;
  const Publisher = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { increment: st => ({ n: st.n + 1 }) });
    const doubled = defineDerived(state, st => ({ n: st.n * 2 }));
    const shared = defineStore(store);
    return {
      view: html(jsx("div", {})),
      connect: ({ use, signal }) => {
        const local = use(state);
        sources = [local, use(shared), use(doubled)];
        increment = use(actions).increment;
        local.subscribe(() => observed.push(readers.map(el => el.textContent).join("/")), { signal });
      },
    };
  };
  const Reader = (props: Props<{ value: { n: number } }>): StanzaDefinition => ({
    view: html(jsx("output", { children: props.bind.value.bind.n })),
  });
  const root = track(createRoot());
  const publisher = root.mount(Publisher, host());
  for (const value of sources) readers.push(root.mount(Reader, host(), { props: { value } }).element);
  batch(() => {
    increment();
    store.actions.increment();
    increment();
    store.actions.increment();
  });
  assert.deepEqual(observed, ["2/2/4"]);
  publisher.stop();
  increment();
  assert.equal(sources[0]!.get().n, 3);
  assert.deepEqual(readers.map(el => el.textContent), ["2", "2", "4"]);
  assert.deepEqual(observed, ["2/2/4"]);
});

test("connect のリスナーからは batch で明示した同期処理だけをまとめる", () => {
  const App = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { increment: st => ({ n: st.n + 1 }) });
    const plain = defineRef("button");
    const grouped = defineRef("button");
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { ref: plain }),
        jsx("button", { ref: grouped }),
      ] })),
      connect: ({ use, signal }) => {
        const increment = use(actions).increment;
        const twice = () => { increment(); increment(); };
        use(plain).addEventListener("click", twice, { signal });
        use(grouped).addEventListener("click", () => batch(twice), { signal });
      },
    };
  };
  const root = track(createRoot());
  const element = root.mount(App, host()).element;
  const id = element.getAttribute("data-stanza")!;
  const [plain, grouped] = element.querySelectorAll("button");
  const before = devStats().renders[id]!;
  click(plain!);
  assert.equal(devStats().renders[id], before + 2);
  click(grouped!);
  assert.equal(devStats().renders[id], before + 3);
  assert.equal(element.querySelector("output")?.textContent, "4");
});

test("コールバックが投げても、先に反映した状態を描画して元の例外を返す", () => {
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  const seen: number[] = [];
  store.subscribe(st => seen.push(st.n));
  const error = new Error("failed");
  assert.throws(() => batch(() => {
    store.actions.increment();
    throw error;
  }), err => err === error);
  assert.deepEqual(seen, [1]);
  store.actions.increment();
  assert.deepEqual(seen, [1, 2]);
});

test("購読から呼んだ focus の失敗がバッチ内の例外やストアの通知を隠さない", () => {
  const focusError = new Error("focus failed");
  let focus!: () => void;
  const App = (): StanzaDefinition => {
    const [state, actions] = defineState({ yes: false }, { focus: () => ({ yes: true }) });
    const field = defineRef("input");
    return {
      view: html(jsx("input", { ref: field })),
      connect: ({ use, signal }) => {
        focus = use(actions).focus;
        use(state).subscribe(st => { if (st.yes) use(field).focus(); }, { signal });
      },
    };
  };
  const errors: [unknown, ErrorInfo][] = [];
  const root = track(createRoot({ onError: (error, info) => { errors.push([error, info]); } }));
  const { element } = root.mount(App, host());
  Object.defineProperty(element, "focus", { value: () => { throw focusError; } });
  const seen: number[] = [];
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  store.subscribe(st => seen.push(st.n));
  const actionError = new Error("action failed");
  assert.throws(() => batch(() => {
    focus();
    store.actions.increment();
    throw actionError;
  }), err => err === actionError);
  assert.deepEqual(errors, [[focusError, { phase: "subscribe", stanza: element.getAttribute("data-stanza") }]]);
  assert.deepEqual(seen, [1]);
});

test("購読で追加された更新は次の周回で、描画を揃えてから通知される", () => {
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  const order: string[] = [];
  const App = (): StanzaDefinition => {
    const shared = defineStore(store);
    return { view: html(jsx("output", { children: shared.bind.n })) };
  };
  const root = track(createRoot());
  const element = root.mount(App, host()).element;
  store.subscribe(st => {
    order.push(`first:${st.n}@${element.textContent}`);
    if (st.n === 1) store.actions.increment();
  });
  store.subscribe(st => order.push(`second:${st.n}@${element.textContent}`));
  store.actions.increment();
  assert.deepEqual(order, ["first:1@1", "second:1@1", "first:2@2", "second:2@2"]);
});

test("await をまたぐ処理は同期部分ごとに反映する", async () => {
  const store = createStore({ initial: { n: 0 }, actions: { increment: st => ({ n: st.n + 1 }) } });
  const seen: number[] = [];
  store.subscribe(st => seen.push(st.n));
  const operation = batch(async () => {
    store.actions.increment();
    await Promise.resolve();
    store.actions.increment();
  });
  assert.deepEqual(seen, [1]);
  await operation;
  assert.deepEqual(seen, [1, 2]);
});
