// 対象:src/runtime/update.ts。renders の数え上げ:描き直しの回数(connect のテストから移した)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, click, devStats, flush, host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const idOf = (m: { element: Element }): string => m.element.getAttribute("data-stanza")!;

// ---- connect の呼ばれ方 ----

// ---- 要素の取っ手 ----

// ---- ref の誤用 ----

// ---- 島 ----

// ---- 他のスタンザのハンドル ----

// ---- connect の外で use を呼ぶ ----

// ---- 開発時の見張り ----

// ---- 取っ手で value を書けない input(RULES.md 8 章) ----

test("renders:スタンザごとに、最初の描画と、状態が変わるたびの描き直しを数える", async () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("button", { onClick: actions.inc, children: state.bind.n })) };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  const id = idOf(mounted);
  assert.equal(devStats().renders[id], 1);
  click(mounted.element);
  click(mounted.element);
  assert.equal(devStats().renders[id], 3);
});

test("renders:同じ値への再設定(同じ参照を返すアクション)は描き直さず、数も増えない", async () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { keep: st => st });
    return { view: html(jsx("button", { onClick: actions.keep, children: state.bind.n })) };
  };
  const mounted = track(mount(S, host()));
  assertDev();
  click(mounted.element);
  click(mounted.element);
  assert.equal(devStats().renders[idOf(mounted)], 1);
});

test("renders:親が描き直しても、束縛の値が変わらない子は描き直さない", () => {
  const Child = (props: import("../index.ts").Props<{ label: string }>): StanzaDefinition => {
    return { view: html(jsx("i", { children: props.bind.label })) };
  };
  let childId = "";
  const Parent = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0, label: "L" }, { inc: st => ({ ...st, n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("button", { onClick: actions.inc, children: state.bind.n }), jsx(Child, { label: state.bind.label })] })),
    };
  };
  const place = host();
  const mounted = track(mount(Parent, place));
  assertDev();
  childId = place.querySelector("i")!.closest("[data-stanza]")!.getAttribute("data-stanza")!;
  const before = devStats().renders[childId];
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(devStats().renders[idOf(mounted)], 3);
  assert.equal(devStats().renders[childId], before);
});

test("renders:LiveValue の props が変わると、mount したスタンザが描き直され、数が増える", () => {
  const S = (props: import("../index.ts").Props<{ title: string }>): StanzaDefinition => {
    return { view: html(jsx("h1", { children: props.bind.title })) };
  };
  const title = live("A");
  const mounted = track(mount(S, host(), { props: { title } }));
  assertDev();
  const before = devStats().renders[idOf(mounted)]!;
  title.set("B");
  assert.equal(mounted.element.textContent, "B");
  assert.equal(devStats().renders[idOf(mounted)], before + 1);
});
