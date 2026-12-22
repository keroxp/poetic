// 対象:src/runtime/watch.ts。バインディングの書き換えは違反に数えず、connect の直接の書き込みは数える(状態のテストから移した)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type Blueprint, html, defineState, defineRef } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("開発時の DOM 変更検査:状態のバインディングを書き換えても、ランタイムの書き込みとして違反に数えない", async () => {
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0, t: "a" }, { inc: st => ({ n: st.n + 1, t: "b" }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { title: state.bind.t, children: state.bind.n }),
      jsx("button", { onclick: actions.inc, children: "+" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assertDev();
  const errors = captureErrors();
  click(place.querySelector("button")!);
  await flush();   // MutationObserver の通知は非同期
  assert.equal(text(place, "output"), "1");
  assert.equal(errors.calls.length, 0);
  const { violations } = devStats();
  assert.equal(Object.values(violations).reduce((a, b) => a + b, 0), 0);
});

test("開発時の DOM 変更検査(対):connect から DOM を直接書くと違反として通知される", async () => {
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const out = defineRef("output");
    return {
      view: html(jsx("div", { children: [jsx("output", { ref: out, children: state.bind.n }), jsx("button", { onclick: actions.inc, children: "+" })] })),
      connect: ({ use, unsafeElement }) => { unsafeElement(use(out)).setAttribute("data-x", "1"); },
    };
  };
  const errors = captureErrors();
  track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /再描画以外で DOM が変わりました.*属性 data-x/);
  assert.equal(Object.values(devStats().violations).reduce((a, b) => a + b, 0), 1);
});
