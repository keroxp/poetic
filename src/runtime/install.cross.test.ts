// 対象:src/runtime/install.ts。同じ定義の CSS が別の経路で mount し直しても同じシートのまま(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, html, Slot, type StanzaDefinition } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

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

test("同じ定義の CSS は、別の経路で mount し直しても同じシートのまま(増えず、書き換わらない)", () => {
  const Frame = (): StanzaDefinition => {
    return { view: html(jsx("section", { children: jsx(Slot, {}) })) };
  };
  const Owner = (): StanzaDefinition => {
    return {
      view: html(jsx("div", { children: jsx(Frame, { children: jsx("i", { class: "slotted" }) }) })),
      style: css`i { color: blue; }`,
    };
  };
  const Outer = (): StanzaDefinition => {
    return { view: html(jsx("main", { children: jsx(Owner, {}) })) };
  };
  const before = document.adoptedStyleSheets.length;
  track(mount(Outer, host()));
  assert.equal(document.adoptedStyleSheets.length, before + 1);
  const sheet = document.adoptedStyleSheets.at(-1)!;
  const rules = () => sheetText(sheet);
  const first = rules();
  assert.ok(first.includes("[data-slot-owner="), first);   // 差し込み口の持ち主は、差し込み口の中にもスコープする
  track(mount(Owner, host()));
  assert.equal(document.adoptedStyleSheets.length, before + 1);
  assert.equal(document.adoptedStyleSheets.at(-1), sheet);
  assert.deepEqual(rules(), first);
});
