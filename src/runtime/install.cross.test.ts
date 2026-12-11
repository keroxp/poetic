// 対象:src/runtime/install.ts。同じ定義の CSS が別の経路で mount し直しても同じシートのまま(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, sheetText, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, html, Slot, type StanzaDefinition } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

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
