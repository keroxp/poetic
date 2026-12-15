// 対象:src/runtime/each.ts の stableRows
// 既存の行が並びどおりにテンプレートのすぐ後ろへ続くなら、動かす行を探さない。続いていなければ、前と同じ探し方に戻る。
// 行が動いたかは、置き場所の子の追加(MutationObserver)で数える。
// testing/dom.ts を最初に import する

import { host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const keyed = (initial: string[]) => {
  let set!: (ids: string[]) => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ ids: initial }, { set: (_st, ids: string[]) => ({ ids }) });
    const rows = defineEach(state, st => st.ids.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: [jsx("span", { children: row.bind.id }), jsx("input", {})] })) })),
      connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
    };
  };
  const place = host();
  track(mount(S, place));
  const list = place.querySelector("ul")!;
  const keys = () => [...list.children].map(e => e.getAttribute("data-key") ?? e.tagName);
  const moved = (ids: string[]) => {
    const ob = new MutationObserver(() => {}); ob.observe(list, { childList: true });
    set(ids);
    const m: string[] = [];
    for (const r of ob.takeRecords()) for (const n of r.addedNodes) if (n instanceof Element && initial.includes(n.getAttribute("data-key")!)) m.push(n.getAttribute("data-key")!);
    ob.disconnect(); return m;
  };
  return { list, keys, moved, row: (k: string) => list.querySelector(`li[data-key="${k}"]`)! };
};

test("行の間に外の要素があっても、並びどおりなら既存の行は動かさない", () => {
  const l = keyed(["a", "b", "c"]);
  l.row("a").after(document.createElement("hr"));
  assert.deepEqual(l.moved(["a", "b", "c", "d"]), []);
  assert.deepEqual(l.keys(), ["TEMPLATE", "a", "HR", "b", "c", "d"]);
});
test("外のコードが行の順を変えていたら、次の描き直しで並びに戻す", () => {
  const l = keyed(["a", "b", "c"]);
  l.list.append(l.row("a"));
  l.moved(["a", "b", "c", "d"]);
  assert.deepEqual(l.keys().filter(k => k !== "TEMPLATE"), ["a", "b", "c", "d"]);
});
test("外のコードが行を置き場所の外へ出していたら、置き場所に戻す", () => {
  const l = keyed(["a", "b", "c"]);
  const b = l.row("b"); b.remove(); document.body.append(b);
  l.moved(["a", "b", "c", "d"]);
  assert.deepEqual(l.keys().filter(k => k !== "TEMPLATE"), ["a", "b", "c", "d"]);
  assert.equal(b.parentElement, l.list);
});
test("テンプレートより前へ動かされた行は、後ろへ戻す", () => {
  const l = keyed(["a", "b", "c"]);
  l.list.prepend(l.row("c"));
  l.moved(["a", "b", "c", "x"]);
  assert.deepEqual(l.keys(), ["TEMPLATE", "a", "b", "c", "x"]);
});
test("途中の行を外し、前後に足しても、フォーカスのある行を含め既存の行は動かさない", () => {
  const l = keyed(["a", "b", "c", "d"]);
  (l.row("d").querySelector("input") as HTMLInputElement).focus();
  assert.deepEqual(l.moved(["x", "a", "c", "y", "d", "z"]), []);
  assert.deepEqual(l.keys(), ["TEMPLATE", "x", "a", "c", "y", "d", "z"]);
  assert.equal(document.activeElement, l.row("d").querySelector("input"));
});
