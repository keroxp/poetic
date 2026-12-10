// 対象:src/runtime/update.ts。描き直しの合流と、変わり続けたときの例外。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { captureErrors, click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type StanzaDefinition, html, type Props, defineState, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** fn の間に出た例外(投げられたもの、window の error イベント、console.error)の文面を集める。イベントの中の例外は happy-dom が window に回す */
function collectErrors(fn: () => void, errors: { calls: unknown[][] }): string {
  const out: string[] = [];
  const onError = (e: Event) => { const ev = e as ErrorEvent; out.push(String(ev.error ?? ev.message)); };
  window.addEventListener("error", onError);
  try { fn(); } catch (e) { out.push(String(e)); }
  finally { window.removeEventListener("error", onError); }
  out.push(...errors.calls.map(c => c.map(String).join(" ")));
  return out.join("\n");
}

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

/** 描き直しの最中に、行の子の connect が親の操作を呼ぶスタンザ。行のキーが n なので、n が変わるたびに子が作り直される。armed を true にしてから押すと、limit 回まで呼び続ける */
function pingPong(limit: number) {
  const log = { armed: false, flips: 0 };
  const Kid = (props: Props<{ next: () => void }>): StanzaDefinition => {
    return {
      view: html(jsx("b", { children: "k" })),
      connect: ({ use }) => { if (log.armed && ++log.flips <= limit) use(props).next(); },
    };
  };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { next: st => ({ n: st.n + 1 }) });
    const rows = defineEach(state, st => [{ id: String(st.n) }], r => r.id);
    return { view: html(jsx("div", { children: [
      jsx("i", { children: state.bind.n }),
      jsx("button", { onClick: actions.next, children: "x" }),
      jsx("p", { children: rows.map(() => jsx(Kid, { next: actions.next })) }),
    ] })) };
  };
  return { S, log };
}

test("subscribe の中で状態を有限回変え続けても、最後の値まで DOM が揃う", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.set.with({ n: 1 }), children: "go" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        use(state).subscribe(({ n }) => { if (n < 50) act.set({ n: n + 1 }); }, { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "50");
});

test("描き直しの最中に状態が変わったら、終わってからもう一度描き、最後の値に揃う", () => {
  const { S, log } = pingPong(3);
  const place = host();
  track(mount(S, place));
  log.armed = true;
  click(place.querySelector("button")!);   // 押した 1 回 + 子の connect が 3 回続けて進める
  assert.equal(log.flips, 4);   // 4 回目の子は connect したが、もう進めない
  assert.equal(text(place, "i"), "4");
  assert.equal(place.querySelectorAll("p > b").length, 1);   // 行は最後のキーの 1 つだけ
});

test("描き直しの最中に何度も変わっても、subscribe は描き終えてから最後の値で 1 回だけ呼ばれる", () => {
  const seen: string[] = [];
  const log = { armed: false, flips: 0 };
  const Kid = (props: Props<{ next: () => void }>): StanzaDefinition => {
    return {
      view: html(jsx("b", { children: "k" })),
      connect: ({ use }) => { if (log.armed && ++log.flips <= 3) use(props).next(); },
    };
  };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { next: st => ({ n: st.n + 1 }) });
    const rows = defineEach(state, st => [{ id: String(st.n) }], r => r.id);
    return {
      view: html(jsx("div", { children: [
        jsx("i", { children: state.bind.n }),
        jsx("button", { onClick: actions.next, children: "x" }),
        jsx("p", { children: rows.map(() => jsx(Kid, { next: actions.next })) }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(({ n }) => seen.push(`${n}@${document.querySelector("i")?.textContent}`), { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  log.armed = true;
  click(place.querySelector("button")!);   // 押した 1 回 + 子の connect が 3 回続けて進める (n は 0 から 4 へ)
  assert.equal(log.flips, 4);
  assert.deepEqual(seen, ["4@4"]);
});

test("描き直しの中で状態が変わり続けると、「変わり続けています」の例外になる", () => {
  const { S, log } = pingPong(Infinity);
  const place = host();
  track(mount(S, place));
  log.armed = true;
  const errors = captureErrors();
  const messages = collectErrors(() => click(place.querySelector("button")!), errors);
  assert.match(messages, /変わり続けています/);
  assert.ok(log.flips >= 100, "上限まで描き直しを繰り返してから止まる");
});

test("subscribe の中で状態を変え続けると、「変わり続けています」の例外になる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use, signal }) => { use(state).subscribe(() => use(actions).inc(), { signal }); },
    };
  };
  const place = host();
  track(mount(S, place));
  const errors = captureErrors();
  const messages = collectErrors(() => click(place.querySelector("button")!), errors);
  assert.match(messages, /変わり続けています/);
});
