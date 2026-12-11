// 対象:src/runtime/mount.ts。mount の props の型(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type Props } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- mount の props の型と、実行時の欠け ----

const Labeled = (props: Props<{ label: string; go: () => void }>): StanzaDefinition => {
  return {
    view: html(jsx("div", { children: [jsx("b", { children: props.bind.label }), jsx("button", { onClick: props.go, children: "go" })] })),
  };
};

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("mount の props:足りないキー、違う型、LiveValue の型の不一致は型エラーになる", () => {
  // 型の確認だけ。この関数は呼ばない(@ts-expect-error の行は、型エラーが無くなると tsc が落ちる)
  const typeOnly = () => {
    const place = host();
    // @ts-expect-error label と go が足りない
    mount(Labeled, place, { props: {} });
    // @ts-expect-error label は string のはず
    mount(Labeled, place, { props: { label: 5, go: () => {} } });
    // @ts-expect-error LiveValue<number> は label(string)に渡せない
    mount(Labeled, place, { props: { label: live(1), go: () => {} } });
    // @ts-expect-error go は関数のはず
    mount(Labeled, place, { props: { label: "x", go: "no" } });
  };
  assert.equal(typeof typeOnly, "function");
  // 正しい形は通り、LiveValue の変更が描画に届く
  const place = host();
  const label = live("ok");
  track(mount(Labeled, place, { props: { label, go: () => {} } }));
  assert.equal(text(place, "b"), "ok");
  label.set("next");
  assert.equal(text(place, "b"), "next");
});
