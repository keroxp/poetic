// 対象:src/runtime/error.ts(境界は update / start / state / connect / events / each / when から呼ぶ)
// 例外の境界(W5)と onError のテスト。
// 起動(mountApp / mount)の中の例外は呼び出し元に投げ、起動した後の通知の中の例外は、スタンザごとに閉じ込めて onError に送る。
import { captureErrors, click, host, track } from "../testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createChannel, createStore, html, num, type Blueprint, type ErrorInfo, defineState, defineDerived, defineEach, defineStore } from "../index.ts";
import { collectErrors, createRoot, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import type { PropsHandle as Props } from "../define.ts";

const counter = () => createStore({ initial: { n: 0 }, actions: { set: (_, n: number) => ({ n }) } });

/** ストアを読み、n が bad のとき再描画で投げる(派生の関数が投げる) */
function reader(store: ReturnType<typeof counter>, name: string, bad: number) {
  return (): Blueprint => {
    const s = defineStore(store);
    const d = defineDerived(s, st => {
      if (st.n === bad) throw new Error(`${name} は ${bad} を描けない`);
      return { text: `${name}:${st.n}` };
    });
    return { view: html(jsx("p", { children: d.bind.text })) };
  };
}

const errors = (calls: { error: unknown; info: ErrorInfo }[]) => calls.map(c => `${c.info.phase}:${(c.error as Error).message}`);

test("ストアを読むインスタンスの再描画が投げても、後ろで同じストアを読むスタンザは再描画される", () => {
  const store = counter();
  const got = collectErrors();
  const A = reader(store, "A", 1), B = reader(store, "B", -1);
  const a = track(mount(A, host())), b = track(mount(B, host()));
  store.actions.set(1);
  assert.deepEqual(errors(got), ["render:A は 1 を描けない"]);
  assert.equal(got[0]!.info.stanza, a.element.getAttribute("data-stanza"));
  assert.equal(b.element.textContent, "B:1");
  // 投げたスタンザも、次に変わったら再描画する
  store.actions.set(2);
  assert.equal(a.element.textContent, "A:2");
  assert.equal(got.length, 1);
});

test("subscribe の関数が投げても、残りの関数は呼ばれ、アクションの呼び出し元には投げない", () => {
  const seen: number[] = [];
  const control = { bump() {} };
  const Counter = (): Blueprint => {
    const [st, actions] = defineState({ n: 0 }, { bump: s => ({ n: s.n + 1 }) });
    return {
      view: html(jsx("output", { children: st.bind.n })),
      connect: ({ use, signal }) => {
        use(st).subscribe(() => { throw new Error("listener"); }, { signal });
        use(st).subscribe(v => seen.push(v.n), { signal });
        control.bump = () => use(actions).bump();
      },
    };
  };
  const got = collectErrors();
  const m = track(mount(Counter, host()));
  assert.doesNotThrow(() => control.bump());
  assert.deepEqual(errors(got), ["subscribe:listener"]);
  assert.deepEqual(seen, [1]);
  assert.equal(m.element.textContent, "1");
});

test("use(store).subscribe した関数が投げても、アクションの呼び出し元には投げず、読んだスタンザの例外として通知する", () => {
  const store = counter();
  const Sub = (): Blueprint => {
    const s = defineStore(store);
    return { view: html(jsx("i", {})), connect: ({ use, signal }) => { use(s).subscribe(() => { throw new Error("outside"); }, { signal }); } };
  };
  const got = collectErrors();
  const m = track(mount(Sub, host()));
  assert.doesNotThrow(() => store.actions.set(1));
  assert.deepEqual(errors(got), ["subscribe:outside"]);
  assert.equal(got[0]!.info.stanza, m.element.getAttribute("data-stanza"));
});

test("宣言したイベントのアクションが投げたら onError に送り、ブラウザのイベントのディスパッチには返さない", () => {
  const Btn = (): Blueprint => {
    const [, actions] = defineState({ n: 0 }, { boom: (): { n: number } => { throw new Error("reducer"); } });
    return { view: html(jsx("button", { onclick: actions.boom })) };
  };
  const got = collectErrors();
  const m = track(mount(Btn, host()));
  const windowErrors: unknown[] = [];
  const onWindowError = (e: Event) => { windowErrors.push(e); e.preventDefault(); };
  window.addEventListener("error", onWindowError);
  try { click(m.element.querySelector("button") ?? m.element); }
  finally { window.removeEventListener("error", onWindowError); }
  assert.deepEqual(errors(got), ["event:reducer"]);
  assert.equal(windowErrors.length, 0);
});

test("一覧の行の connect が投げたら、行ごとに 1 回だけ通知し、親の再描画で初期化し直さない。外して配置し直すと初期化し直す", () => {
  const started: string[] = [];
  const Row = (props: Props<{ id: string }>): Blueprint => {
    return {
      view: html(jsx("li", { children: props.bind.id })),
      connect: ({ use }) => { const id = use(props).id; started.push(id); if (id === "b") throw new Error("row b"); },
    };
  };
  const control = { set(_ids: string[]) {}, bump() {} };
  const List = (): Blueprint => {
    const [st, actions] = defineState({ ids: ["a"], n: 0 }, { set: (s, ids: string[]) => ({ ...s, ids }), bump: s => ({ ...s, n: s.n + 1 }) });
    const rows = defineEach(st, s => s.ids.map(id => ({ id })), r => r.id);
    return {
      view: html(jsx("div", { children: [jsx("ul", { children: rows.map(row => jsx(Row, { id: row.bind.id })) }), jsx("output", { children: st.bind.n })] })),
      connect: ({ use }) => { const a = use(actions); control.set = ids => a.set(ids); control.bump = () => a.bump(); },
    };
  };
  const got = collectErrors();
  const m = track(mount(List, host()));
  control.set(["a", "b", "c"]);
  assert.deepEqual(errors(got), ["start:row b"]);
  assert.deepEqual(started, ["a", "b", "c"]);   // b の後ろの行も起動する
  assert.deepEqual([...m.element.querySelectorAll("li")].map(li => li.textContent), ["a", "b", "c"]);
  control.bump();
  control.set(["a", "b", "c", "d"]);
  assert.deepEqual(started, ["a", "b", "c", "d"]);
  assert.equal(got.length, 1);
  control.set(["a"]);
  control.set(["a", "b"]);
  assert.deepEqual(started, ["a", "b", "c", "d", "b"]);
  assert.equal(got.length, 2);
});

test("条件で配置するスタンザの connect が投げたら、配置したまま動かさず、条件が偽になれば外し、真に戻すと初期化し直す", () => {
  let starts = 0;
  const Boom = (): Blueprint => {
    return { view: html(jsx("i", {})), connect: () => { starts++; throw new Error("cond"); } };
  };
  const control = { toggle() {}, bump() {} };
  const View = (): Blueprint => {
    const [st, actions] = defineState({ open: false, n: 0 }, { toggle: s => ({ ...s, open: !s.open }), bump: s => ({ ...s, n: s.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx(Boom, { present: st.bind.open }), jsx("output", { children: st.bind.n })] })),
      connect: ({ use }) => { const a = use(actions); control.toggle = () => a.toggle(); control.bump = () => a.bump(); },
    };
  };
  const got = collectErrors();
  const m = track(mount(View, host()));
  control.toggle();
  assert.equal(starts, 1);
  assert.equal(m.element.querySelectorAll("i").length, 1);
  control.bump();
  assert.equal(starts, 1);
  assert.equal(m.element.querySelectorAll("i").length, 1);   // 2 つ目を配置しない
  assert.equal(m.element.querySelector("output")?.textContent, "1");
  control.toggle();
  assert.equal(m.element.querySelectorAll("i").length, 0);
  control.toggle();
  assert.equal(starts, 2);
  assert.deepEqual(errors(got), ["start:cond", "start:cond"]);
});

const scale = createChannel("sca", { size: num({ min: 0, max: 100, default: 0 }) });

test("チャネルが投げても、同じストアを読むスタンザは再描画される", () => {
  const store = counter();
  const Show = reader(store, "show", -1);
  const got: { error: unknown; info: ErrorInfo }[] = [];
  const root = track(createRoot({
    channels: [scale.from(store, st => { if (st.n === 1) throw new Error("channel"); return { size: st.n }; })],
    onError: (error, info) => { got.push({ error, info }); },
  }));
  const shown = root.mount(Show, host());
  store.actions.set(1);
  assert.deepEqual(errors(got), ["channel:channel"]);
  assert.equal(shown.element.textContent, "show:1");
});

test("起動の中の例外は、onError に送らずに mountApp / mount の呼び出し元に投げる", () => {
  const Bad = (): Blueprint => {
    return { view: html(jsx("i", {})), connect: () => { throw new Error("connect"); } };
  };
  const got = collectErrors();
  assert.throws(() => mount(Bad, host()), /connect/);
  assert.equal(got.length, 0);
});

test("onError が投げても、例外は既定の送り先に回り、呼び出し元には投げない", () => {
  const control = { boom() {} };
  const Boom = (): Blueprint => {
    const [st, actions] = defineState({ n: 0 }, { boom: s => ({ n: s.n + 1 }) });
    return {
      view: html(jsx("output", { children: st.bind.n })),
      connect: ({ use, signal }) => { use(st).subscribe(() => { throw new Error("inner"); }, { signal }); control.boom = () => use(actions).boom(); },
    };
  };
  const captured = captureErrors();
  const root = track(createRoot({ onError: () => { throw new Error("sink"); } }));
  root.mount(Boom, document.body);
  assert.doesNotThrow(() => control.boom());
  assert.equal(captured.calls.length, 1);
  assert.match(String(captured.calls[0]!.at(-1)), /sink/);
});

test("onError を渡さなければ、既定の送り先(reportError がなければ console.error)に送る", () => {
  const control = { boom() {} };
  const Boom = (): Blueprint => {
    const [st, actions] = defineState({ n: 0 }, { boom: s => ({ n: s.n + 1 }) });
    return {
      view: html(jsx("output", { children: st.bind.n })),
      connect: ({ use, signal }) => { use(st).subscribe(() => { throw new Error("default"); }, { signal }); control.boom = () => use(actions).boom(); },
    };
  };
  const captured = captureErrors();
  track(mount(Boom, host()));
  control.boom();
  assert.equal(captured.calls.length, 1);
  assert.match(String(captured.calls[0]![0]), /subscribe で例外が起きました/);
  assert.match(String(captured.calls[0]![1]), /default/);
});

test("createRoot の onError に関数以外を渡すと例外になる", () => {
  assert.throws(() => createRoot({ onError: "x" as never }), /onError には関数/);
});
