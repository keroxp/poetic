// 対象:src/runtime/island-html.ts と handle.ts の islandOf。Island の setHTML / setTrustedHTML が、Sanitizer 既定と同じ方針で消すこと。
// ブラウザの Element.setHTML がなければ簡易な消し方に落ちる。ここでは落ちた先を調べ、あれば使う方も差し替えて調べる。

import "../testing/dom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { islandOf } from "./handle.ts";
import type { IslandElement } from "../index.ts";

function island(): IslandElement {
  const el = document.createElement("div");
  // happy-dom に setHTML があっても、ここでは簡易な消し方を調べる
  Object.defineProperty(el, "setHTML", { value: undefined, configurable: true });
  return islandOf(el) as unknown as IslandElement;
}

const DIRTY = `<p onclick="x()" class="a">本文<script>alert(1)</script><a href=" JavaScript:alert(1)">a</a><a href="https://example.com/">b</a><img src="x" onerror="y()"><iframe src="https://example.com/"></iframe><style>p{}</style></p>`;

test("setHTML は script、イベント属性、javascript: の URL、フレームを消し、安全な属性と要素は残す", () => {
  const el = island();
  el.setHTML(DIRTY);
  const html = el.innerHTML;
  assert.doesNotMatch(html, /<script|<iframe|<style|onclick|onerror|javascript:/i);
  assert.match(html, /class="a"/);
  assert.match(html, /href="https:\/\/example.com\/"/);
  assert.match(html, /<img src="x">/);
});

test("setHTML は前の中身を置き換える", () => {
  const el = island();
  el.setHTML("<b>1</b>");
  el.setHTML("<i>2</i>");
  assert.equal(el.innerHTML, "<i>2</i>");
});

test("制御文字や空白を挟んだ javascript: も消す。template の中身も見る", () => {
  const el = island();
  el.setHTML(`<a href="java&#9;script:alert(1)">x</a><template><b onclick="z()">t</b></template>`);
  assert.doesNotMatch(el.innerHTML, /href=|onclick/);
});

test("SVG の animate / set で href を javascript: に書き換える抜け道と、javascript で始まるだけの相対 URL", () => {
  const el = island();
  el.setHTML(`<svg><a><animate attributeName="href" values="javascript:alert(1)"/><set attributeName="href" to="javascript:alert(1)"/><foreignObject><p>f</p></foreignObject><use href="#a"/><text>x</text></a></svg><a href="javascripting.html">ok</a>`);
  assert.doesNotMatch(el.innerHTML, /animate|<set|javascript:|foreignObject|<use/i);
  assert.match(el.innerHTML, /href="javascripting.html"/);
});

test("setTrustedHTML の既定は setHTML と同じ消し方", () => {
  const el = island();
  el.setTrustedHTML(DIRTY as never);
  assert.doesNotMatch(el.innerHTML, /<script|onclick|onerror|javascript:/i);
});

test("setTrustedHTML は { sanitize: false } のときだけそのまま入れる", () => {
  const el = island();
  el.setTrustedHTML("<b onclick=\"x()\">太字</b>" as never, { sanitize: false });
  assert.equal(el.innerHTML, "<b onclick=\"x()\">太字</b>");
});

test("ブラウザの Element.setHTML があれば、それに任せる(Sanitizer があれば、消す要素の一覧だけの設定を渡す)", () => {
  const configs: unknown[] = [];
  class FakeSanitizer {
    config: { removeElements: string[] };
    constructor(config: { removeElements: string[] }) { this.config = config; }
  }
  (globalThis as { Sanitizer?: unknown }).Sanitizer = FakeSanitizer;
  try {
    const el = document.createElement("div");
    const calls: string[] = [];
    Object.defineProperty(el, "setHTML", { value(html: string, options?: { sanitizer: unknown }) { calls.push(html); configs.push(options?.sanitizer); }, configurable: true });
    const island = islandOf(el) as unknown as IslandElement;
    island.setHTML("<b>x</b>");
    island.setTrustedHTML("<i>y</i>" as never);
    assert.deepEqual(calls, ["<b>x</b>", "<i>y</i>"]);
    assert.equal(configs[0] instanceof FakeSanitizer, true);
    assert.equal(configs[1], configs[0]);   // 1 回だけ作る
    const config = (configs[0] as FakeSanitizer).config;
    assert.deepEqual(Object.keys(config), ["removeElements"]);   // 許可の一覧は渡さない
    assert.equal(config.removeElements.includes("iframe"), true);
  } finally {
    delete (globalThis as { Sanitizer?: unknown }).Sanitizer;
  }
});
