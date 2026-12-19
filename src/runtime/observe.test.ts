// 対象:src/runtime/observe.ts。明示的セレクタ購読 watch。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore, defineState, defineStore, html, watch, type StanzaDefinition } from "../index.ts";
import { collectErrors, mount } from "../testing/mount.ts";

test("watch は選択した値が変わったときだけ effect を呼び、初回は呼ばない", () => {
  const store = createStore({
    initial: { tab: "design", count: 0 },
    actions: {
      inc: st => ({ ...st, count: st.count + 1 }),
      tab: (st, tab: string) => ({ ...st, tab }),
    },
  });
  const log: Array<[string, string]> = [];
  const off = watch(store, s => s.tab, (next, prev) => log.push([next, prev]));

  assert.deepEqual(log, []);
  store.actions.inc();
  assert.deepEqual(log, []);
  store.actions.tab("window");
  assert.deepEqual(log, [["window", "design"]]);
  store.actions.tab("window");
  assert.deepEqual(log, [["window", "design"]]);
  store.actions.tab("shortcuts");
  assert.deepEqual(log, [["window", "design"], ["shortcuts", "window"]]);
  off();
  store.actions.tab("design");
  assert.deepEqual(log, [["window", "design"], ["shortcuts", "window"]]);
});

test("watch の immediate: true は登録時に現在値(prev: undefined)で 1 回呼ぶ", () => {
  const store = createStore({
    initial: { tab: "design" },
    actions: { tab: (_st, tab: string) => ({ tab }) },
  });
  const log: Array<[string, string | undefined]> = [];
  const off = watch(store, s => s.tab, (next, prev) => log.push([next, prev]), { immediate: true });
  assert.deepEqual(log, [["design", undefined]]);
  store.actions.tab("window");
  assert.deepEqual(log, [["design", undefined], ["window", "design"]]);
  off();
});

test("watch は equals で比較方法を指定できる(既定は Object.is)", () => {
  const store = createStore({
    initial: { a: 1, b: 1, c: 0 },
    actions: {
      set: (st, patch: Partial<typeof st>) => ({ ...st, ...patch }),
    },
  });
  const log: Array<{ a: number; b: number }> = [];
  const off = watch(
    store,
    s => ({ a: s.a, b: s.b }),
    next => log.push(next),
    { equals: (p, n) => p.a === n.a && p.b === n.b },
  );
  store.actions.set({ c: 1 });
  assert.deepEqual(log, []);
  store.actions.set({ a: 2 });
  assert.deepEqual(log, [{ a: 2, b: 1 }]);
  off();
});

test("watch の Object.is 既定は NaN と -0/+0 を正しく比較する", () => {
  const store = createStore({
    initial: { n: NaN },
    actions: { set: (_st, n: number) => ({ n }) },
  });
  const log: number[] = [];
  const off = watch(store, s => s.n, next => log.push(next));
  store.actions.set(NaN);
  assert.deepEqual(log, []);
  store.actions.set(0);
  store.actions.set(-0);
  assert.deepEqual(log.length, 2);
  off();
});

test("watch は signal の中断で解除され、すでに中断済みの signal では immediate も実行しない", () => {
  const store = createStore({
    initial: { n: 0 },
    actions: { inc: st => ({ n: st.n + 1 }) },
  });
  const log: number[] = [];
  const aborted = AbortSignal.abort();
  watch(store, s => s.n, n => log.push(n), { signal: aborted, immediate: true });
  assert.deepEqual(log, []);

  const liveLog: number[] = [];
  const ctl = new AbortController();
  watch(store, s => s.n, n => liveLog.push(n), { signal: ctl.signal });
  store.actions.inc();
  assert.deepEqual(liveLog, [1]);
  ctl.abort();
  store.actions.inc();
  assert.deepEqual(liveLog, [1]);
});

test("watch は signal を見ない外部 LiveValue の解除関数も中断時に 1 回だけ呼ぶ", () => {
  const src = live(1);
  let unsubscribes = 0;
  const wrapped = {
    get: () => src.get(),
    subscribe(listener: (v: number) => void) {
      const off = src.subscribe(listener);
      return () => { unsubscribes++; off(); };
    },
  };
  const ctl = new AbortController();
  const seen: number[] = [];
  const off = watch(wrapped, n => n, n => seen.push(n), { signal: ctl.signal });
  src.set(2);
  assert.deepEqual(seen, [2]);
  ctl.abort();
  off();
  src.set(3);
  assert.deepEqual(seen, [2]);
  assert.equal(unsubscribes, 1);
});

test("watch の immediate effect が同期的に状態を変えても、その変化を逃さず受け取る", () => {
  const store = createStore({
    initial: { n: 1 },
    actions: { set: (_st, n: number) => ({ n }) },
  });
  const log: Array<[number, number | undefined]> = [];
  const off = watch(store, s => s.n, (next, prev) => {
    log.push([next, prev]);
    if (next === 1) store.actions.set(2);
  }, { immediate: true });
  assert.deepEqual(log, [[1, undefined], [2, 1]]);
  off();
});

test("watch の immediate effect が投げると購読を外して例外を投げ直す", () => {
  const store = createStore({
    initial: { n: 0 },
    actions: { inc: st => ({ n: st.n + 1 }) },
  });
  let calls = 0;
  assert.throws(() => {
    watch(store, s => s.n, () => { calls++; throw new Error("boom"); }, { immediate: true });
  }, /boom/);
  store.actions.inc();
  assert.equal(calls, 1);
});

test("connect 内で use(store) / use(state) と組み合わせて使え、stop で止まり例外は onError に届く", () => {
  const errors = collectErrors();
  const store = createStore({
    initial: { tab: "a", noise: 0 },
    actions: {
      tab: (st, tab: string) => ({ ...st, tab }),
      noise: st => ({ ...st, noise: st.noise + 1 }),
    },
  });
  const log: string[] = [];
  const S = (): StanzaDefinition => {
    const shared = defineStore(store);
    const [local, actions] = defineState({ step: 0 }, { next: st => ({ step: st.step + 1 }) });
    return {
      view: html(null as never),
      connect: ({ use, signal }) => {
        watch(use(shared), s => s.tab, tab => {
          log.push(`tab:${tab}`);
          if (tab === "bad") throw new Error("bad tab");
        }, { signal, immediate: true });
        watch(use(local), s => s.step, step => log.push(`step:${step}`), { signal });
        signal.addEventListener("abort", () => log.push("abort"), { once: true });
        void actions;
      },
    };
  };
  // S の view は要素が 1 つ必要
  const Panel = (): StanzaDefinition => {
    const shared = defineStore(store);
    const [local, actions] = defineState({ step: 0 }, { next: st => ({ step: st.step + 1 }) });
    return {
      view: html({ kind: "element", tag: "button", props: { onClick: actions.next }, children: [] } as never),
      connect: ({ use, signal }) => {
        watch(use(shared), s => s.tab, tab => {
          log.push(`tab:${tab}`);
          if (tab === "bad") throw new Error("bad tab");
        }, { signal, immediate: true });
        watch(use(local), s => s.step, step => log.push(`step:${step}`), { signal });
      },
    };
  };
  void S;
  const place = host();
  const mounted = track(mount(Panel, place));
  assert.deepEqual(log, ["tab:a"]);
  store.actions.noise();
  assert.deepEqual(log, ["tab:a"]);
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["tab:a", "step:1"]);
  store.actions.tab("bad");
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.info.phase, "subscribe");
  mounted.stop();
  store.actions.tab("b");
  assert.deepEqual(log, ["tab:a", "step:1", "tab:bad"]);
});

test("watch の不正な引数は例外になる", () => {
  const store = createStore({ initial: { n: 0 }, actions: {} });
  assert.throws(() => watch({} as never, x => x, () => {}), /get と subscribe を持つ値/);
  assert.throws(() => watch(store, null as never, () => {}), /監視する値を選ぶ関数/);
  assert.throws(() => watch(store, s => s.n, null as never), /変化時に呼ぶ関数/);
  assert.throws(() => watch(store, s => s.n, () => {}, { equals: "no" as never }), /equals には関数/);
});
