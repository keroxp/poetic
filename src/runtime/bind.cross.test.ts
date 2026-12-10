// 対象:src/runtime/bind.ts。SVG の名前空間と xlink:href の束縛(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

// ---- フォリオ自身の connect と style ----

// ---- Slot の中身の持ち主 ----

// ---- 実行時の SVG の xlink:href の束縛 ----

const XLINK = "http://www.w3.org/1999/xlink";

function svgUse(initial: string) {
  return (): StanzaDefinition => {
    const [state, actions] = defineState({ href: initial }, { set: (_st, v: { href: string }) => ({ href: v.href }) });
    return {
      view: html(jsx("div", { children: [
        jsx("svg", { children: jsx("use", { "xlink:href": state.bind.href }) }),
        jsx("button", { class: "a", onClick: actions.set.with({ href: "#b" }), children: "b" }),
        jsx("button", { class: "bad", onClick: actions.set.with({ href: "javascript:alert(1)" }), children: "bad" }),
      ] })),
    };
  };
}

/**
 * Element の属性の書き込み・削除の呼び出しを記録する(finally の restore で戻す)。
 * happy-dom は、仕様と違い SVG 要素への setAttribute("xlink:href", v) でも xlink 名前空間の属性を作る。
 * そのため結果の属性を見るだけでは、runtime が NS 版(setAttributeNS / removeAttributeNS)を使ったかを区別できない。呼び出しで確かめる。
 */
function recordAttrCalls() {
  const proto = (window as unknown as { Element: { prototype: Record<string, (...a: unknown[]) => unknown> } }).Element.prototype;
  const names = ["setAttribute", "setAttributeNS", "removeAttribute", "removeAttributeNS"] as const;
  const originals = Object.fromEntries(names.map(n => [n, proto[n]!]));
  const calls: Array<{ method: string; args: unknown[] }> = [];
  for (const n of names) {
    proto[n] = function (this: Element, ...args: unknown[]) {
      if (this.localName === "use") calls.push({ method: n, args });
      return originals[n]!.apply(this, args);
    };
  }
  return { calls, restore: () => { for (const n of names) proto[n] = originals[n]!; } };
}
const isXlinkPlain = (c: { args: unknown[] }) => String(c.args[0]).toLowerCase() === "xlink:href";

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

test("<svg> の中は SVG の名前空間で作り、<foreignObject> の中は HTML の名前空間に戻す", () => {
  const S = (): StanzaDefinition => {
    return { view: html(jsx("div", { children: jsx("svg", { children: jsx("foreignObject", { children: jsx("p", { children: jsx("b", { children: "x" }) }) }) }) })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(place.querySelector("svg")!.namespaceURI, "http://www.w3.org/2000/svg");
  assert.equal(place.querySelector("foreignObject")!.namespaceURI, "http://www.w3.org/2000/svg");
  assert.equal(place.querySelector("p")!.namespaceURI, "http://www.w3.org/1999/xhtml");
  assert.equal(place.querySelector("b")!.namespaceURI, "http://www.w3.org/1999/xhtml");
});

test("SVG の <use xlink:href> の束縛は、名前空間付きの属性として書かれ、変わると書き換わる", () => {
  const rec = recordAttrCalls();
  try {
    const place = host();
    track(mount(svgUse("#a"), place));
    const use = place.querySelector("use")!;
    assert.equal(use.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(use.getAttributeNS(XLINK, "href"), "#a");
    assert.equal(use.hasAttribute("href"), false);
    click(place.querySelector("button.a")!);
    assert.equal(use.getAttributeNS(XLINK, "href"), "#b");
    const writes = rec.calls.filter(c => c.method === "setAttributeNS" && c.args[0] === XLINK);
    assert.ok(writes.length >= 1, "setAttributeNS で書かれていない");
    assert.equal(rec.calls.some(c => c.method === "setAttribute" && isXlinkPlain(c)), false, "setAttribute(\"xlink:href\") で書かれた");
  } finally { rec.restore(); }
});

test("SVG の xlink:href の束縛が許可されない URL になると、名前空間付きで属性が外れる", () => {
  const rec = recordAttrCalls();
  try {
    const place = host();
    track(mount(svgUse("#a"), place));
    const use = place.querySelector("use")!;
    click(place.querySelector("button.bad")!);
    assert.equal(use.hasAttributeNS(XLINK, "href"), false);
    assert.equal(use.hasAttribute("xlink:href"), false);
    assert.ok(rec.calls.some(c => c.method === "removeAttributeNS" && c.args[0] === XLINK && c.args[1] === "href"), "removeAttributeNS で外れていない");
    assert.equal(rec.calls.some(c => c.method === "removeAttribute" && isXlinkPlain(c)), false, "removeAttribute(\"xlink:href\") で外された");
    click(place.querySelector("button.a")!);
    assert.equal(use.getAttributeNS(XLINK, "href"), "#b");
  } finally { rec.restore(); }
});
