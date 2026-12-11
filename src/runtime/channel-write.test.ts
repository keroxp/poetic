import { captureErrors, flush, host, live, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { bool, createChannel, createRoot, createStore, defineState, html, oneOf, px, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";

const layout = createChannel("layout", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
});
const dense = createChannel("density", { dense: bool({ default: false }) });
const makeStore = () => createStore({
  initial: { mode: "list" as "list" | "grid", gap: 8 },
  actions: { grid: () => ({ mode: "grid" as const, gap: 40 }) },
});
const mode = () => document.documentElement.getAttribute("data-layout-mode");
const gap = () => document.documentElement.style.getPropertyValue("--layout-gap");

test("createRoot はマウント前にストアと LiveValue の値を <html> に写し、その後の値にも追従する", () => {
  const store = makeStore();
  const density = live({ dense: false });
  const root = track(createRoot({ channels: [layout.from(store, st => st), dense.from(density, st => st)] }));
  assert.equal(mode(), "list");
  assert.equal(gap(), "8px");
  assert.equal(document.body.childElementCount, 0);
  assert.equal(document.documentElement.getAttribute("data-density-dense"), "false");
  store.actions.grid();
  density.set({ dense: true });
  assert.equal(mode(), "grid");
  assert.equal(gap(), "32px");
  assert.equal(document.documentElement.getAttribute("data-density-dense"), "true");

  root.stop();
  assert.equal(mode(), null);
  assert.equal(gap(), "");
  const next = track(createRoot({ channels: [layout.from(store, st => st)] }));
  assert.equal(mode(), "grid");
  next.stop();
  assert.equal(mode(), null);
});

test("stop はチャネルの購読を一度だけ解除し、関係のない属性と CSS 変数を残す", async () => {
  const errors = captureErrors();
  const element = document.documentElement;
  element.setAttribute("data-other", "before");
  element.style.setProperty("--other", "12px");
  let offs = 0;
  let notify: () => void = () => {};
  const value = { mode: "grid" as const, gap: 8 };
  const source = {
    get: () => value,
    subscribe(listener: (next: typeof value) => void) {
      notify = () => listener(value);
      return () => { offs++; };
    },
  };
  const root = track(createRoot({ channels: [layout.from(source, st => st)] }));
  root.stop();
  root.stop();
  notify();
  await flush();
  assert.equal(offs, 1);
  assert.equal(mode(), null);
  assert.equal(gap(), "");
  assert.equal(element.getAttribute("data-other"), "before");
  assert.equal(element.style.getPropertyValue("--other"), "12px");
  assert.deepEqual(errors.calls, []);
  element.setAttribute("data-layout-mode", "list");
  track(createRoot()).stop();
  assert.equal(element.getAttribute("data-layout-mode"), "list");
});

test("重複・無効な書き込み元・不正な初期値は起動前に拒否する。再起動できる", () => {
  const valid = layout.from(makeStore(), st => st);
  assert.throws(() => createRoot({ channels: [valid, valid] }), /2 回書いています/);
  assert.throws(() => createRoot({ channels: [{} as never] }), /channel.from/);
  assert.throws(() => createRoot({ channels: [layout.from({} as never, () => ({ mode: "list", gap: 0 }))] }), /LiveValue/);
  const invalid = dense.from(live(1), () => ({ dense: "bad" as never }));
  document.documentElement.setAttribute("data-layout-mode", "old");
  assert.throws(() => createRoot({ channels: [valid, invalid] }), /真偽値/);
  assert.equal(mode(), "old");
  const root = track(createRoot({ channels: [valid] }));
  assert.equal(mode(), "list");
  root.stop();
  assert.equal(mode(), null);
});

test("購読が途中で失敗すると先に設定した購読を外し、既存の値を保つ", () => {
  let offs = 0;
  const source = {
    get: () => ({ mode: "list" as const, gap: 1 }),
    subscribe: () => () => { offs++; },
  };
  const broken = { get: () => true, subscribe() { throw new Error("subscribe failed"); } };
  document.documentElement.setAttribute("data-layout-mode", "before");
  assert.throws(() => createRoot({ channels: [layout.from(source, st => st), dense.from(broken, value => ({ dense: value }))] }), /subscribe failed/);
  assert.equal(offs, 1);
  assert.equal(mode(), "before");
  assert.equal(gap(), "");
  track(createRoot());
});

test("初期値は購読を始めた時点の変更を反映する", () => {
  const source = {
    value: false,
    get() { return this.value; },
    subscribe(listener: (value: boolean) => void) {
      this.value = true;
      listener(this.value);
    },
  };
  track(createRoot({ channels: [dense.from(source, value => ({ dense: value }))] }));
  assert.equal(document.documentElement.getAttribute("data-density-dense"), "true");
});

test("更新時の不正な値を onError に送り、同じチャネルの前の値を残す", () => {
  const source = live({ mode: "list", gap: 8 });
  const seen: unknown[] = [];
  track(createRoot({
    channels: [layout.from(source, st => ({ mode: st.mode as "list" | "grid", gap: st.gap }))],
    onError: (_, info) => { seen.push(info); },
  }));
  source.set({ mode: "grid", gap: Number.NaN });
  assert.equal(mode(), "list");
  assert.equal(gap(), "8px");
  assert.deepEqual(seen, [{ stanza: "root", phase: "channel" }]);
  source.set({ mode: "grid", gap: 16 });
  assert.equal(mode(), "grid");
  assert.equal(gap(), "16px");
});

test("Stanza の戻り値ではチャネルの書き込み元を指定できない", () => {
  const App = (): StanzaDefinition => {
    const [state] = defineState({ mode: "list" as const, gap: 8 }, {});
    // @ts-expect-error チャネルの元にはインスタンスの状態ハンドルを渡さない
    void layout.from(state, () => ({ mode: "list", gap: 8 }));
    // @ts-expect-error channels を指定できるのは createRoot だけ
    return { view: html(jsx("p", {})), channels: [layout.from(makeStore(), st => st)] };
  };
  const root = track(createRoot());
  const container = host();
  assert.throws(() => root.mount(App, container), /channels は createRoot/);
  assert.equal(container.childElementCount, 0);
  assert.equal(mode(), null);
});
