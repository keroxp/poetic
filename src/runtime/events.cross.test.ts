// 対象:src/runtime/events.ts。泡立たないイベントの委譲(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { fire, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("泡立たないイベント(mouseenter、pointerenter、toggle、invalid)も、その要素の操作で受けられる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      seen: (st, v: { name: string }) => ({ log: st.log + v.name + "," }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("i", { class: "enter", onMouseEnter: actions.seen.with({ name: "mouseenter" }) }),
      jsx("i", { class: "penter", onPointerEnter: actions.seen.with({ name: "pointerenter" }) }),
      jsx("details", { class: "tg", onToggle: actions.seen.with({ name: "toggle" }) }),
      jsx("input", { class: "inv", onInvalid: actions.seen.with({ name: "invalid" }) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  fire(place.querySelector(".enter")!, "mouseenter", { bubbles: false });
  fire(place.querySelector(".penter")!, "pointerenter", { bubbles: false });
  fire(place.querySelector(".tg")!, "toggle", { bubbles: false });
  fire(place.querySelector(".inv")!, "invalid", { bubbles: false });
  assert.equal(text(place, "output"), "mouseenter,pointerenter,toggle,invalid,");
});
