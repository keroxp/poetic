// 対象:src/runtime/support.ts。対応ブラウザの下限を、createRoot で調べて分かる例外にする(W20)。
// testing/dom.ts を最初に import する。

import { host, track } from "../testing/dom.ts";
import { test, afterEach } from "node:test";
import { createRoot, mountApp } from "../testing/mount.ts";
import { html, type StanzaDefinition } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";
import { resetSupportCheck } from "./support.ts";
import assert from "node:assert/strict";

afterEach(() => resetSupportCheck());

const App = (): StanzaDefinition => ({ view: html(jsx("p", { children: "ok" })) });

test("必須の機能がそろっていれば、createRoot も mount も通る", () => {
  const place = host();
  track(mountApp(App, place));
  assert.equal(place.querySelector("p")!.textContent, "ok");
});

test("AbortSignal.any がなければ、createRoot が対応ブラウザの下限を書いた例外を投げる(ルートは作られない)", () => {
  const any = AbortSignal.any;
  Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true });
  try {
    assert.throws(() => createRoot(), /対応外です.*AbortSignal\.any.*Chrome \/ Edge 120、Firefox 146、Safari 17\.4/);
  } finally {
    Object.defineProperty(AbortSignal, "any", { value: any, configurable: true });
  }
  track(createRoot());   // 失敗したルートは active を残さない
});

test("@scope を捨てるブラウザ(古い Firefox / Safari)では、@scope の名前で例外にする", () => {
  const original = CSSStyleSheet.prototype.replaceSync;
  CSSStyleSheet.prototype.replaceSync = function (css: string) { original.call(this, css.replace(/@scope[^{]*\{[^}]*\}\s*\}?/g, "")); };
  try {
    assert.throws(() => createRoot(), /使えない機能: @scope\(Chrome \/ Edge 118、Firefox 146、Safari 17\.4\)/);
  } finally {
    CSSStyleSheet.prototype.replaceSync = original;
  }
});

test("moveBefore がなくても(insertBefore に落ちるので)例外にしない", () => {
  const proto = Element.prototype as unknown as { moveBefore?: unknown };
  const saved = proto.moveBefore;
  delete proto.moveBefore;
  try {
    assert.doesNotThrow(() => track(createRoot()));
  } finally {
    if (saved !== undefined) proto.moveBefore = saved;
  }
});

test("型セレクタで始まる入れ子を捨てるブラウザ(Chrome 112〜119)では、入れ子の名前で例外にする。残るブラウザと、入れ子を読めない実装は通す", () => {
  const original = CSSStyleSheet.prototype.replaceSync;
  /** 入れ子の規則の数を、書き方ごとに決めて返すシート(bare:a { b {} }、amp:a { & b {} }) */
  const engine = (bare: number, amp: number) => function (this: CSSStyleSheet, css: string) {
    original.call(this, css);
    const count = css.startsWith("a { b") ? bare : css.startsWith("a { &") ? amp : undefined;
    if (count !== undefined) Object.defineProperty(this, "cssRules", { value: [{ cssRules: { length: count } }], configurable: true });
  };
  try {
    CSSStyleSheet.prototype.replaceSync = engine(0, 1);   // Chrome 118〜119:& は読むが、型セレクタで始まる入れ子は捨てる
    assert.throws(() => createRoot(), /使えない機能: CSS の入れ子\(Chrome \/ Edge 120、Firefox 117、Safari 17\.2\)/);
    CSSStyleSheet.prototype.replaceSync = engine(1, 1);   // Chrome 120 以降
    track(createRoot()).stop();
    CSSStyleSheet.prototype.replaceSync = engine(0, 0);   // 入れ子を読めない実装(happy-dom):判断しない
    track(createRoot()).stop();
  } finally {
    CSSStyleSheet.prototype.replaceSync = original;
  }
});
