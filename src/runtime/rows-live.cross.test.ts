// 対象:src/runtime/rows-live.ts。一覧が空・present で外れているときの use(rows)(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState, defineRef, defineEach } from "../index.ts";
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

/** present={open} の要素の中に一覧がある。connect で use(rows) を取り出す */
function hiddenList(open: boolean, items: string[]) {
  const box: { rows?: { element(key: string): unknown; keyOf(event: Event): string | undefined; ref(key: string, ref: unknown): unknown }; mark?: unknown } = {};
  const S = (): StanzaDefinition => {
    const mark = defineRef("li");
    box.mark = mark;
    const [state] = defineState({ open, items }, { noop: st => st });
    const rows = defineEach(state, st => st.items.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("div", { children: jsx("section", { present: state.bind.open, children: jsx("ul", { children: rows.map(row => jsx("li", { ref: mark, children: row.bind.id })) }) }) })),
      connect: ({ use }) => { box.rows = use(rows) as never; },
    };
  };
  return { S, box };
}

// ---- フォリオと静的な DOM、createRoot の失敗、ストアの検査の対象 ----

// ---- フォリオが静的な DOM を自分のものとして扱わない ----

// ---- createRoot の巻き戻し ----

// ---- createRoot のストア検査の対象 ----

// ---- フォリオを止めた後の、mount 済みの defineStore のスタンザ ----

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("use(rows).element は、一覧が空でも存在しないキーでも undefined を返す", () => {
  const empty = hiddenList(true, []);
  track(mount(empty.S, host()));
  assert.equal(empty.box.rows!.element("a"), undefined);
  const some = hiddenList(true, ["a"]);
  track(mount(some.S, host()));
  assert.equal(some.box.rows!.element("zz"), undefined);
  assert.ok(some.box.rows!.element("a"));
});

test("表に出ている一覧では、use(rows).ref(key, ref) は行の要素を返し、keyOf(event) は行のキーを返す", () => {
  const { S, box } = hiddenList(true, ["a", "b"]);
  const place = host();
  track(mount(S, place));
  assert.equal(box.rows!.ref("b", box.mark), box.rows!.element("b"));
  assert.equal(box.rows!.ref("zz", box.mark), undefined);
  let key: string | undefined;
  place.querySelectorAll("li")[1]!.addEventListener("click", e => { key = box.rows!.keyOf(e); });
  click(place.querySelectorAll("li")[1]!);
  assert.equal(key, "b");
});

test("present で外れている要素の中の一覧でも、use(rows).element(key) は空の一覧と同じく undefined を返す", () => {
  const { S, box } = hiddenList(false, ["a"]);
  track(mount(S, host()));
  assert.equal(box.rows!.element("a"), undefined);
});

test("present で外れている要素の中の一覧でも、use(rows).ref(key, ref) と keyOf(event) は空の一覧と同じく undefined を返す", () => {
  const { S, box } = hiddenList(false, ["a"]);
  track(mount(S, host()));
  assert.equal(box.rows!.ref("a", box.mark), undefined);
  assert.equal(box.rows!.keyOf(new Event("click")), undefined);
});
