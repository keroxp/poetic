// 対象:src/runtime/mount.ts。mount の props の型(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type Props } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- フォリオ自身の connect と style ----

// ---- Slot の中身の持ち主 ----

// ---- 実行時の SVG の xlink:href の束縛 ----

// ---- 描き直しの最中に何度変わっても subscribe は 1 回(RULES 5.1) ----

// ---- mount の props の型と、実行時の欠け ----

const Labeled = (props: Props<{ label: string; go: () => void }>): StanzaDefinition => {
  return {
    view: html(jsx("div", { children: [jsx("b", { children: props.bind.label }), jsx("button", { onClick: props.go, children: "go" })] })),
  };
};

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
