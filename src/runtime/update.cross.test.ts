// 対象:src/runtime/update.ts。再描画の最中に何度状態が変わっても subscribe は 1 回(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type Blueprint, type Props, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- インスタンスが初期化や再描画の途中で止まる場合(レビューの指摘) ----

test("再描画の最中に状態が何度変わっても、subscribe は 1 回だけ、最後の値で呼ばれる", () => {
  const Child = (props: Props<{ bump: () => void }>): Blueprint => {
    return {
      view: html(jsx("i", {})),
      // 親の再描画の最中(子を配置した時)に、親のアクションを 2 回呼ぶ
      connect: ({ use }) => { const p = use(props); p.bump(); p.bump(); },
    };
  };
  const seen: Array<{ show: boolean; n: number }> = [];
  const Parent = (): Blueprint => {
    const [state, actions] = defineState({ show: false, n: 0 }, {
      open: st => ({ ...st, show: true }),
      bump: st => ({ ...st, n: st.n + 1 }),
    });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onclick: actions.open, children: "open" }),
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
