// 対象:src/runtime/store.ts。フォリオの stop とストアの提供の終わり(mount したスタンザが止まって外れる)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { createChannel, createStore, type FolioDefinition, html, oneOf, Slot, type StanzaDefinition, defineState, defineEach, defineStore } from "../index.ts";
import { createRoot, mount, provide } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** body に置き場所(#app)を 1 つだけ置く */
const withApp = () => document.body.replaceChildren();
const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

/** fn の実行中と後に知らされた例外(throw、window の error、console.error)のメッセージを集める */
function reported(fn: () => void): string[] {
  const errors: unknown[] = [];
  const onError = (event: Event) => { errors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message); event.preventDefault(); };
  window.addEventListener("error", onError);
  const captured = captureErrors();
  let thrown: unknown;
  try { fn(); } catch (error) { thrown = error; } finally { window.removeEventListener("error", onError); }
  return [thrown, ...errors, ...captured.calls.flat()].filter(Boolean).map(e => String(e instanceof Error ? e.message : e));
}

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

// ---- createRoot のストア検査の対象 ----

// ---- フォリオを止めた後の、mount 済みの defineStore のスタンザ ----

const sharedStore = createStore<{ n: number }, { bump(): void }>("integration-shared");
const sharedChannel = createChannel("shared", { mode: oneOf(["list", "grid"], { default: "list" }) });
const Shown = () => (): StanzaDefinition => {
  const s = defineStore(sharedStore);
  return { view: html(jsx("div", { children: [jsx("output", { class: "shown", children: s.bind.n }), jsx("button", { class: "bump", onClick: s.actions.bump })] })) };
};
const sharedApp = (start: number) => (): FolioDefinition => {
  const [state, actions] = defineState({ n: start }, { bump: st => ({ n: st.n + 1 }) });
  return { kind: "folio", view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx(Clicker(), {}) }) })), stores: [sharedStore.from(state, actions)] };
};

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

/** connect の signal を外に出す、ストアを読むスタンザ */
const Watched = (signals: AbortSignal[], onAbort?: () => void) => (): StanzaDefinition => {
  const s = defineStore(sharedStore);
  return {
    view: html(jsx("div", { class: "watched", children: s.bind.n })),
    connect: ({ signal }) => { signals.push(signal); if (onAbort) signal.addEventListener("abort", onAbort, { once: true }); },
  };
};

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

/** ストアを読み、connect の中でその提供を終わらせるスタンザ */
const Quitter = (off: () => void) => (): StanzaDefinition => {
  const s = defineStore(sharedStore);
  return { view: html(jsx("div", { class: "quitter", children: s.bind.n })), connect: () => { off(); } };
};

test("フォリオとスタンザの mount が共存している間は、mount したスタンザがフォリオのストアを読み、操作できる", async () => {
  withApp();
  track(createRoot(sharedApp(2), document.body));
  const place = host();
  track(mount(Shown(), place));
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "3");
});

test("フォリオを stop すると、mount 済みでそのストアを読むスタンザは止まり、DOM から外れる(その mount の stop() と同じ結果)", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const shown = track(mount(Shown(), place));
  const watched = track(mount(Watched(signals), place));
  assert.equal(place.children.length, 2);
  first.stop();
  assert.equal(place.children.length, 0);
  assert.equal(shown.element.isConnected, false);
  assert.equal(watched.element.isConnected, false);
  assert.equal(signals[0]!.aborted, true);
  // 外れた要素のボタンを押しても、何も起きない(例外にもならない)
  const messages = reported(() => click(shown.element.querySelector(".bump")!));
  assert.deepEqual(messages, []);
});

test("ストアを読むのが入れ子の子スタンザでも、いちばん外の mount の単位がまるごと外れる", async () => {
  withApp();
  const Inner = Shown();
  const Middle = (): StanzaDefinition => {
    return { view: html(jsx("section", { class: "middle", children: jsx(Inner, {}) })) };
  };
  const Outer = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("article", { class: "outer", children: [jsx("button", { class: "outer-inc", onClick: actions.inc }), jsx("output", { class: "outer-n", children: state.bind.n }), jsx(Middle, {})] })) };
  };
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const outer = track(mount(Outer, place));
  assert.equal(text(place, ".shown"), "2");
  first.stop();
  assert.equal(place.children.length, 0);
  // 外の単位ごと止まっている(外れた木の中のボタンも、もう動かない)
  click(outer.element.querySelector(".outer-inc")!);
  assert.equal(text(outer.element, ".outer-n"), "0");
});

test("フォリオの木の中でそのフォリオのストアを読むスタンザは、フォリオの stop で従来どおり止まる(二重に止めても壊れない)", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ n: 1 }, { bump: st => ({ n: st.n + 1 }) });
    return { kind: "folio", view: html(jsx("body", { children: jsx("div", { id: "app", children: jsx(Watched(signals), {}) }) })), stores: [sharedStore.from(state, actions)] };
  };
  const root = track(createRoot(App, document.body));
  const messages = reported(() => { root.stop(); root.stop(); });
  assert.deepEqual(messages, []);
  assert.equal(signals[0]!.aborted, true);
  assert.equal(document.querySelector("#app"), null);   // フォリオが根の直下に置いた #app ごと外れる
  assert.equal(document.body.hasAttribute("data-stanza"), false);
});

test("提供が終わって止まった mount の stop() を、後からもう一度呼んでも壊れない。先に stop した mount があっても、提供の終了は壊れない", async () => {
  withApp();
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const early = mount(Shown(), place);
  const late = mount(Shown(), place);
  early.stop();
  const messages = reported(() => {
    first.stop();
    late.stop();
    late.stop();
    early.stop();
    first.stop();
  });
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
});

test("止まる単位の後片付け(abort のリスナー)が投げても、ほかの単位は止まって外れる", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  // abort のリスナーの例外は、EventTarget が 1 つずつ受けて、捕まえられない例外として知らせる。テストの間だけ自前で受ける
  const saved = process.listeners("uncaughtException");
  const uncaught: unknown[] = [];
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", error => { uncaught.push(error); });
  try {
    const a = track(mount(Watched(signals, () => { throw new Error("後片付けが失敗"); }), place));
    const b = track(mount(Shown(), place));
    const c = track(mount(Watched(signals), place));
    first.stop();
    assert.equal(a.element.isConnected, false);
    assert.equal(b.element.isConnected, false);
    assert.equal(c.element.isConnected, false);
    assert.deepEqual(signals.map(s => s.aborted), [true, true]);
    await flush();
  } finally {
    process.removeAllListeners("uncaughtException");
    for (const listener of saved) process.on("uncaughtException", listener);
  }
  assert.deepEqual(uncaught.map(e => (e as Error).message), ["後片付けが失敗"]);
  // 提供し直して、新しく置ける
  track(createRoot(sharedApp(7), document.body));
  track(mount(Shown(), place));
  assert.equal(text(place, ".shown"), "7");
});

test("stop の後で、別のフォリオが同じストアを提供し直すと、新しく mount したスタンザが新しい値を読み、操作できる(前の mount は外れたまま)", async () => {
  withApp();
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const old = track(mount(Shown(), place));
  first.stop();
  track(createRoot(sharedApp(10), document.body));
  assert.equal(old.element.isConnected, false);
  assert.equal(place.children.length, 0);
  track(mount(Shown(), place));
  assert.equal(text(place, ".shown"), "10");
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "11");
  assert.equal(text(old.element, ".shown"), "2");
});

test("フォリオの stop の後で、外の値のストアで同じストアを提供し直し、新しく mount できる。その提供を終えると、また外れる", async () => {
  withApp();
  track(createRoot(sharedApp(2), document.body)).stop();
  const state = live({ n: 30 });
  const off = track(provide(sharedStore, state, { bump: () => state.set({ n: state.get().n + 1 }) }));
  const place = host();
  track(mount(Shown(), place));
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "31");
  off();
  assert.equal(place.children.length, 0);
  assert.throws(() => mount(Shown(), place), /ストア integration-shared が提供されていません。フォリオの stores に/);
  assert.equal(place.children.length, 0);
});

test("mount したスタンザの操作の中からフォリオを stop しても、その場で外れ、例外にならない", async () => {
  withApp();
  let stopRoot = () => {};
  const Closer = (): StanzaDefinition => {
    const s = defineStore(sharedStore);
    return {
      view: html(jsx("div", { class: "closer", children: [jsx("output", { children: s.bind.n }), jsx("button", { class: "close" })] })),
      connect: ({ signal }) => { document.addEventListener("click", event => { if ((event.target as Element).matches(".close")) stopRoot(); }, { signal }); },
    };
  };
  const root = track(createRoot(sharedApp(2), document.body));
  stopRoot = () => root.stop();
  const place = host();
  track(mount(Closer, place));
  const messages = reported(() => click(place.querySelector(".close")!));
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
});

test("mount の起動中に、そのスタンザが読むストアの提供が終わったら、置いた要素を外す", async () => {
  let off = () => {};
  off = track(provide(sharedStore, live({ n: 5 }), { bump: () => {} }));
  const place = host();
  let mounted: { element: Element; stop(): void } | undefined;
  const messages = reported(() => { mounted = track(mount(Quitter(() => off()), place)); });
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
  assert.equal(mounted!.element.isConnected, false);
  assert.doesNotThrow(() => mounted!.stop());
});

test("mount の起動中に、入れ子の子が読むストアの提供が終わっても、いちばん外の要素を外す", async () => {
  let off = () => {};
  off = track(provide(sharedStore, live({ n: 5 }), { bump: () => {} }));
  const Inner = Quitter(() => off());
  const Outer = (): StanzaDefinition => {
    return { view: html(jsx("section", { class: "outer", children: jsx(Inner, {}) })) };
  };
  const place = host();
  const mounted = track(mount(Outer, place));
  assert.equal(place.children.length, 0);
  assert.equal(mounted.element.isConnected, false);
});

for (const how of ["スタンザに present", "要素に present"] as const) {
  test(`フォリオの描き直しの途中(${how} で置いた子の connect)でフォリオが止まったら、チャネルの値を <html> に書き戻さない`, async () => {
    withApp();
    // 子の connect が、フォリオを止める(ストアの提供も一緒に終わる)
    let root: { stop(): void } | undefined;
    const Inner = Quitter(() => root!.stop());
    const App = (): FolioDefinition => {
      const [st, actions] = defineState({ mode: "grid" as "list" | "grid", open: false }, { open: s => ({ ...s, open: true }) });
      const [shared, sharedActions] = defineState({ n: 5 }, { bump: s => s });
      const child = how === "スタンザに present" ? jsx(Inner, { present: st.bind.open }) : jsx("section", { present: st.bind.open, children: jsx(Inner, {}) });
      return {
        kind: "folio",
        view: html(jsx("body", { children: jsx("div", { id: "app", children: [jsx("button", { class: "open", onClick: actions.open }), child] }) })),
        channels: [sharedChannel.from(st, v => ({ mode: v.mode }))],
        stores: [sharedStore.from(shared, sharedActions)],
      };
    };
    root = track(createRoot(App, document.body));
    assertDev();
    assert.equal(document.documentElement.getAttribute("data-shared-mode"), "grid");
    const messages = reported(() => click(document.querySelector("#app .open")!));
    assert.deepEqual(messages, []);
    assert.equal(document.body.hasAttribute("data-stanza"), false);
    assert.equal(document.querySelector("#app"), null);   // フォリオが根の直下に置いた #app ごと外れる
    assert.equal(document.documentElement.hasAttribute("data-shared-mode"), false);
    await flush();
    assert.deepEqual(devStats().violations, {});
    assert.doesNotThrow(() => root!.stop());
  });
}

// ---- 単位を引き継ぐ場所(present の付いた要素の中、present で置いたスタンザの差し込み口の中) ----

// ---- 提供が終わった時点でまだ読んでいなかった mount ----

// 単位が止まった後は、同じ描き直しで続けて置くはずだった子を起動しない(起動すると、提供の終わったストアを読んで例外になる)
for (const how of ["present の付いた 1 つの要素の中に並べる", "present の付いた要素を 2 つ並べる", "present の付いたスタンザを 2 つ並べる", "present で置いたスタンザの差し込み口の中に並べる", "一覧の行に並べる"] as const) {
  test(`描き直しで置いた子の connect が単位を止めたら、続きの子は起動せず、例外にならずに外れる(${how})`, async () => {
    let off = () => {};
    off = track(provide(sharedStore, live({ n: 5 }), { bump: () => {} }));
    const First = Quitter(() => off());
    const Second = Shown();
    const Frame = (): StanzaDefinition => {
      return { view: html(jsx("section", { class: "frame", children: jsx(Slot, {}) })) };
    };
    const Gate = (): StanzaDefinition => {
      const [state, actions] = defineState({ open: false, items: [] as { id: string }[] }, { open: () => ({ open: true, items: [{ id: "a" }, { id: "b" }] }) });
      const rows = defineEach(state, st => st.items, item => item.id);
      const open = state.bind.open;
      const content =
        how === "present の付いた 1 つの要素の中に並べる" ? [jsx("section", { present: open, children: [jsx(First, {}), jsx(Second, {})] })]
        : how === "present の付いた要素を 2 つ並べる" ? [jsx("section", { present: open, children: jsx(First, {}) }), jsx("section", { present: open, children: jsx(Second, {}) })]
        : how === "present の付いたスタンザを 2 つ並べる" ? [jsx(First, { present: open }), jsx(Second, { present: open })]
        : how === "present で置いたスタンザの差し込み口の中に並べる" ? [jsx(Frame, { present: open, children: [jsx(First, {}), jsx(Second, {})] })]
        : [jsx("ul", { children: rows.map(() => jsx(First, {})) })];
      return { view: html(jsx("div", { class: "gate", children: [jsx("button", { class: "open", onClick: actions.open }), ...content] })) };
    };
    const place = host();
    const mounted = track(mount(Gate, place));
    const messages = reported(() => click(place.querySelector(".open")!));
    assert.deepEqual(messages, []);
    assert.equal(place.children.length, 0);
    assert.equal(mounted.element.isConnected, false);
  });
}
