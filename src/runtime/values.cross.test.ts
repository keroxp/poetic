// 対象:src/runtime/values.ts。defineDerived の get は、購読していなくても今の値を返す(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState, defineDerived } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("状態が変わった後の use(defineDerived).get() は、購読していなくても今の値を返す", () => {
  let get!: () => { double: number };
  let inc!: () => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    const view = defineDerived(state, st => ({ double: st.n * 2 }));
    return {
      view: html(jsx("p", { children: view.bind.double })),
      connect: ({ use }) => { get = () => use(view).get(); inc = () => use(actions).inc(); },
    };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(get().double, 2);
  inc();
  assert.equal(get().double, 4);
  assert.equal(text(place, "p"), "4");
});
