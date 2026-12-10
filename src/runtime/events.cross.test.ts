// 対象:src/runtime/events.ts。泡立たないイベントの委譲(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { fire, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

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

// ---- フォリオが静的な DOM を自分のものとして扱わない ----

// ---- createRoot の巻き戻し ----

// ---- createRoot のストア検査の対象 ----

// ---- フォリオを止めた後の、mount 済みの defineStore のスタンザ ----

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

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
