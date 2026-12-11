// 対象:src/runtime/operation.ts。足りない関数の props は「操作 @go がありません」と知らされる。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { captureErrors, click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type Props } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** fn の実行中と後に知らされた例外(throw、window の error、console.error)のメッセージを集める */
function reported(fn: () => void): string[] {
  const errors: unknown[] = [];
  const onError = (event: Event) => { errors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message); event.preventDefault(); };
  window.addEventListener("error", onError);
  const captured = captureErrors();
  let thrown: unknown;
  try { fn(); } catch (error) { thrown = error; } finally { window.removeEventListener("error", onError); }
  return [thrown, ...errors, ...captured.calls.flat()].filter(Boolean).map(e => String(e instanceof Error ? e.message : e));
}

// ---- mount の props の型と、実行時の欠け ----

const Labeled = (props: Props<{ label: string; go: () => void }>): StanzaDefinition => {
  return {
    view: html(jsx("div", { children: [jsx("b", { children: props.bind.label }), jsx("button", { onClick: props.go, children: "go" })] })),
  };
};

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("足りない関数の props は、mount かイベントのどちらかで「操作 @go がありません」と知らされる", () => {
  const place = host();
  const messages = reported(() => {
    // @ts-expect-error go が足りない
    track(mount(Labeled, place, { props: { label: "x" } }));
    const button = place.querySelector("button");
    if (button) click(button);
  });
  assert.ok(messages.some(m => /操作 @go がありません/.test(m)), `例外が知らされない: ${JSON.stringify(messages)}`);
});
