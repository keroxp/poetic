// 対象:src/runtime/update.ts。描き直しの最中に何度状態が変わっても subscribe は 1 回(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type Props, defineState } from "../index.ts";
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

test("描き直しの最中に状態が何度変わっても、subscribe は 1 回だけ、最後の値で呼ばれる", () => {
  const Child = (props: Props<{ bump: () => void }>): StanzaDefinition => {
    return {
      view: html(jsx("i", {})),
      // 親の描き直しの最中(子を置いた時)に、親の操作を 2 回呼ぶ
      connect: ({ use }) => { const p = use(props); p.bump(); p.bump(); },
    };
  };
  const seen: Array<{ show: boolean; n: number }> = [];
  const Parent = (): StanzaDefinition => {
    const [state, actions] = defineState({ show: false, n: 0 }, {
      open: st => ({ ...st, show: true }),
      bump: st => ({ ...st, n: st.n + 1 }),
    });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.open, children: "open" }),
        jsx(Child, { present: state.bind.show, bump: actions.bump }),
      ] })),
      connect: ({ use }) => { use(state).subscribe(v => { seen.push({ ...v }); }); },
    };
  };
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
  assert.deepEqual(seen, [{ show: true, n: 2 }]);
});
