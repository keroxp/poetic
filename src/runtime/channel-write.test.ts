// 対象:src/runtime/channel-write.ts。チャネルを <html> に書く・外す(起動、更新、stop、起動失敗の巻き戻し、定義域)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, track } from "../testing/dom.ts";
import { test } from "node:test";
import { createChannel, type FolioDefinition, html, oneOf, px, type StanzaDefinition, bool, defineState } from "../index.ts";
import { createRoot } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const body = (...children: unknown[]) => jsx("body", { children });
const folioOf = (...children: unknown[]) => (): FolioDefinition => ({ kind: "folio", view: html(body(...children)) });

// ---- チャネル ----

const layout = createChannel("lay", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
  dense: bool({ default: false }),
});
const layoutApp = () => (): FolioDefinition => {
  const [state, actions] = defineState({ mode: "list" as "list" | "grid", gap: 8, dense: false }, {
    grid: st => ({ ...st, mode: "grid" as const }),
    gap: st => ({ ...st, gap: 100 }),
    dense: st => ({ ...st, dense: true }),
  });
  return {
    kind: "folio",
    view: html(body(jsx("button", { id: "grid", onClick: actions.grid }), jsx("button", { id: "dense", onClick: actions.dense }),
      jsx("button", { id: "gap", onClick: actions.gap }))),
    channels: [layout.from(state, st => ({ mode: st.mode, gap: st.gap, dense: st.dense }))],
  };
};

/** 既存のコードが持つ状態の代わり:get / subscribe(signal で外れ、解除関数も返す)と、外から値を変える set */
const externalValue = <T,>(initial: T) => {
  let value = initial;
  const listeners = new Set<(v: T) => void>();
  return {
    get: () => value,
    subscribe(listener: (v: T) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      options?.signal?.addEventListener("abort", () => listeners.delete(listener), { once: true });
      return () => listeners.delete(listener);
    },
    set(next: T) { value = next; for (const l of [...listeners]) l(next); },
    get listeners() { return listeners.size; },
  };
};
const liveApp = (theme: ReturnType<typeof externalValue<{ mode: "list" | "grid"; gap: number }>>) =>
  (): FolioDefinition => ({ kind: "folio", view: html(body()), channels: [layout.from(theme, t => ({ mode: t.mode, gap: t.gap, dense: false }))] });

// ---- CSS ----

// ---- 定義域の外 ----
// 起動時の値は renderFolio で整形されて例外になり、rootElement は設定されない。次の createRoot は通る

// ---- 配置の境界と開発時の見張り ----

test("チャネルは、起動した時点で <html> の属性と CSS 変数に書かれる", () => {
  track(createRoot(layoutApp(), document.body));
  const el = document.documentElement;
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  assert.equal(el.getAttribute("data-lay-dense"), "false");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  assert.equal(document.body.hasAttribute("data-lay-mode"), false);
});

test("状態が変わると、チャネルの属性が更新される", () => {
  track(createRoot(layoutApp(), document.body));
  click(document.querySelector("#grid")!);
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.getAttribute("data-lay-dense"), "false");
  click(document.querySelector("#dense")!);
  assert.equal(document.documentElement.getAttribute("data-lay-dense"), "true");
  click(document.querySelector("#gap")!);
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "32px");
});

test("根が <html> のフォリオでも、チャネルは <html> に書かれる", () => {
  const App = (): FolioDefinition => {
    const [state] = defineState({ gap: 5 }, {});
    return { kind: "folio", view: html(jsx("html", {})), channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))] };
  };
  track(createRoot(App, document.documentElement));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "5px");
});

test("数値のチャネルは、範囲外の値を範囲に丸めて書く", () => {
  const App = (): FolioDefinition => {
    const [state] = defineState({ gap: 100 }, {});
    return { kind: "folio", view: html(body()), channels: [layout.from(state, st => ({ mode: "list" as const, gap: st.gap, dense: false }))] };
  };
  track(createRoot(App, document.body));
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "32px");
});

test("stop したとき、書いたチャネルの値(属性と CSS 変数)を <html> から外す", () => {
  const root = track(createRoot(layoutApp(), document.body));
  const el = document.documentElement;
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  root.stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  assert.equal(el.hasAttribute("data-lay-dense"), false);
  assert.equal(el.style.getPropertyValue("--lay-gap"), "");
  assert.deepEqual(el.getAttributeNames(), []);   // チャネルが作った style 属性も残さない
});

test("stop で外すのはフォリオが書いたチャネルの値だけで、もとから <html> にあった属性と style の宣言は残る", () => {
  const el = document.documentElement;
  el.setAttribute("lang", "ja");
  el.setAttribute("data-theme", "dark");
  el.style.setProperty("--mine", "1px");
  const root = track(createRoot(layoutApp(), document.body));
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  root.stop();
  assert.equal(el.getAttribute("lang"), "ja");
  assert.equal(el.getAttribute("data-theme"), "dark");
  assert.equal(el.style.getPropertyValue("--mine"), "1px");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "");
  assert.deepEqual(el.getAttributeNames().sort(), ["data-theme", "lang", "style"]);
});

test("stop でチャネルの値を外しても、開発時の見張りは鳴らない", async () => {
  const errors = captureErrors();
  const root = track(createRoot(layoutApp(), document.body));
  assertDev();
  await flush();
  root.stop();
  await flush();
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("チャネルの from は外の値(LiveValue)も受け取り、起動した時点の値を <html> に書く", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 12 });
  track(createRoot(liveApp(theme), document.body));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "12px");
});

test("外の値が変わると、チャネルだけを書き直す。フォリオは描き直さず、見張りも鳴らない", async () => {
  const errors = captureErrors();
  const theme = externalValue({ mode: "list" as "list" | "grid", gap: 8 });
  const App = liveApp(theme);
  track(createRoot(App, document.body));
  assertDev();
  await flush();
  const before = { ...devStats().renders };
  theme.set({ mode: "grid", gap: 20 });
  await flush();
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "20px");
  assert.deepEqual(devStats().renders, before);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("stop すると外の値の購読を外し、その後に値が変わっても <html> に書かない", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 8 });
  const root = track(createRoot(liveApp(theme), document.body));
  assert.equal(theme.listeners, 1);
  root.stop();
  assert.equal(theme.listeners, 0);
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  theme.set({ mode: "list", gap: 4 });
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "");
});

test("フォリオの状態と外の値を、別々のチャネルに同時に写せる", () => {
  const other = createChannel("liv", { on: bool({ default: false }) });
  const flag = externalValue(true);
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ mode: "list" as "list" | "grid" }, { grid: () => ({ mode: "grid" as const }) });
    return {
      kind: "folio",
      view: html(body(jsx("button", { id: "grid", onClick: actions.grid }))),
      channels: [layout.from(state, st => ({ mode: st.mode, gap: 8, dense: false })), other.from(flag, on => ({ on }))],
    };
  };
  track(createRoot(App, document.body));
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "true");
  click(document.querySelector("#grid")!);
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "true");
  flag.set(false);
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "false");
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
});

test("チャネルの from:外の値の型と map の型が合わなければ型エラー", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 8 });
  // @ts-expect-error mode は "list" | "grid" だけ
  (): FolioDefinition => ({ kind: "folio", view: html(body()), channels: [layout.from(theme, t => ({ mode: "tile", gap: t.gap, dense: false }))] });
  // @ts-expect-error 外の値に gap はない
  (): FolioDefinition => ({ kind: "folio", view: html(body()), channels: [layout.from(externalValue({ mode: "grid" as const }), t => ({ mode: t.mode, gap: t.gap, dense: false }))] });
});

test("stop でチャネルの値を外した後、createRoot し直すと値がまた書かれ、もう一度 stop するとまた外れる", () => {
  const el = document.documentElement;
  track(createRoot(layoutApp(), document.body)).stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  const again = track(createRoot(layoutApp(), document.body));
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  assert.equal(el.getAttribute("data-lay-dense"), "false");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  again.stop();
  assert.deepEqual(el.getAttributeNames(), []);
});

test("createRoot が起動の途中で失敗したら、書いたチャネルの値を <html> から外す", () => {
  // 子の connect はフォリオの最初の描画より先に動くので、チャネルを書いた後で失敗させる(フォリオ自身の connect で投げる)
  const el = document.documentElement;
  let seen: string | null = null;
  const App = (): FolioDefinition => {
    const [state] = defineState({ gap: 5 }, {});
    return {
      kind: "folio",
      view: html(body(jsx("p", { children: "x" }))),
      channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))],
      connect: () => { seen = `${el.getAttribute("data-lay-mode")} ${el.style.getPropertyValue("--lay-gap")}`; throw new Error("フォリオの connect が失敗"); },
    };
  };
  el.setAttribute("lang", "ja");
  assert.throws(() => createRoot(App, document.body), /フォリオの connect が失敗/);
  assert.equal(seen, "grid 5px");   // 失敗の前に、チャネルの値は書かれていた
  assert.deepEqual(el.getAttributeNames(), ["lang"]);
});

test("起動の途中で失敗した巻き戻しでチャネルの値を外しても、開発時の見張りは鳴らない", async () => {
  const errors = captureErrors();
  track(createRoot(layoutApp(), document.body)).stop();   // 見張りを先に動かしておく
  assertDev();
  const App = (): FolioDefinition => {
    const [state] = defineState({ gap: 5 }, {});
    return {
      kind: "folio",
      view: html(body()),
      channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))],
      connect: () => { throw new Error("フォリオの connect が失敗"); },
    };
  };
  assert.throws(() => createRoot(App, document.body), /フォリオの connect が失敗/);
  await flush();
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("stop で外した名前は忘れる:後で利用者のコードが同じ名前の属性と CSS 変数を書いても、チャネルのない次のフォリオの stop では消えない", () => {
  const el = document.documentElement;
  track(createRoot(layoutApp(), document.body)).stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  el.setAttribute("data-lay-mode", "mine");
  el.style.setProperty("--lay-gap", "3px");
  track(createRoot(folioOf(jsx("p", { children: "x" })), document.body)).stop();
  assert.equal(el.getAttribute("data-lay-mode"), "mine");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "3px");
});

test("チャネルと同じ名前の属性がもとから <html> にあった場合、stop では外れる(上書き前の値には戻さない)", () => {
  const el = document.documentElement;
  el.setAttribute("data-lay-mode", "grid");
  el.setAttribute("lang", "ja");
  const root = track(createRoot(layoutApp(), document.body));
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  root.stop();
  assert.equal(el.getAttribute("data-lay-mode"), null);
  assert.equal(el.getAttribute("lang"), "ja");
});

test("stop した後の再起動で、チャネルが新しい値に更新される", () => {
  const App = (mode: "list" | "grid") => (): FolioDefinition => {
    const [state] = defineState({ mode }, {});
    return { kind: "folio", view: html(body()), channels: [layout.from(state, st => ({ mode: st.mode, gap: 1, dense: false }))] };
  };
  track(createRoot(App("list"), document.body)).stop();
  track(createRoot(App("grid"), document.body));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
});

test("同じチャネルを channels に 2 回書くと、定義時に例外になる", () => {
  const App = (): FolioDefinition => {
    const [state] = defineState({ gap: 1 }, {});
    const w = layout.from(state, () => ({ mode: "list" as const, gap: 1, dense: false }));
    return { kind: "folio", view: html(body()), channels: [w, w] };
  };
  assert.throws(() => createRoot(App, document.body), /チャネル lay を channels に 2 回/);
});

test("スタンザに channels を書くと例外になる", () => {
  const S = (): StanzaDefinition => {
    const [state] = defineState({ gap: 1 }, {});
    // @ts-expect-error channels はフォリオだけの欄
    return { view: html(jsx("p", {})), channels: [layout.from(state, () => ({ mode: "list" as const, gap: 1, dense: false }))] };
  };
  assert.throws(() => createRoot(folioOf(jsx(S, {})), document.body), /channels はフォリオ/);
});

test("チャネルの値が定義域の外のとき、起動が例外になる", () => {
  const App = (): FolioDefinition => {
    const [state] = defineState({ mode: "wide" }, {});
    return { kind: "folio", view: html(body()), channels: [layout.from(state, st => ({ mode: st.mode as never, gap: 1, dense: false }))] };
  };
  assert.throws(() => createRoot(App, document.body), /oneOf の候補にない値です: wide/);
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  track(createRoot(folioOf(), document.body));
});

test("操作で状態が定義域の外になると、例外が onError に知らされる(属性は前の値のまま残る)", () => {
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ mode: "list" }, { bad: () => ({ mode: "wide" }) });
    return {
      kind: "folio",
      view: html(body(jsx("button", { onClick: actions.bad }))),
      channels: [layout.from(state, st => ({ mode: st.mode as never, gap: 1, dense: false }))],
    };
  };
  const reported: { message: string; stanza: string; phase: string }[] = [];
  track(createRoot(App, document.body, { onError: (error, info) => { reported.push({ message: (error as Error).message, ...info }); } }));
  click(document.querySelector("button")!);
  assert.equal(reported.length, 1);
  assert.match(reported[0]!.message, /oneOf の候補にない値です: wide/);
  assert.equal(reported[0]!.phase, "render");
  // 描き直しは例外の所で止まるので、属性は前の値のまま残る(状態は進んでいる)
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "list");
});
