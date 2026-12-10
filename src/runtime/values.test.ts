// 対象:src/runtime/values.ts。defineDerived:束縛、with の引数、浅く比べて変わったときだけ subscribe。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type StanzaDefinition, html, defineState, defineDerived } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("defineDerived の値を束縛でき、状態が変わると再計算される", () => {
  let runs = 0;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ first: "A", last: "B", next: "Long" }, { setFirst: (st, first: string) => ({ ...st, first }) });
    const view = defineDerived(state, st => { runs++; return { full: `${st.first} ${st.last}`, long: st.first.length > 1 }; });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: view.bind.full }),
      jsx("p", { "data-long": view.bind.long, hidden: view.bind.long.not(), children: "p" }),
      jsx("button", { onClick: actions.setFirst.with(state.bind.next), children: "go" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "A B");
  assert.equal(place.querySelector("p")!.hasAttribute("hidden"), true);
  const before = runs;
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "Long B");
  assert.equal(place.querySelector("p")!.getAttribute("data-long"), "true");
  assert.equal(place.querySelector("p")!.hasAttribute("hidden"), false);
  // 再計算の回数(キャッシュの有無)は仕様にないので固定しない。DOM が最新になることだけを見る
  void before;
});

test("defineDerived の値は .with(束縛) の引数にも使える", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 2, log: "" }, { say: (st, v: string) => ({ ...st, log: v }), bump: st => ({ ...st, n: st.n + 1 }) });
    const view = defineDerived(state, st => ({ label: `n=${st.n}` }));
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { id: "say", onClick: actions.say.with(view.bind.label), children: "s" }),
      jsx("button", { id: "bump", onClick: actions.bump, children: "b" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#bump")!);
  click(place.querySelector("#say")!);
  assert.equal(text(place, "output"), "n=3");
});

test("use(defineDerived) は get で今の値を返し、浅く比べて変わったときだけ subscribe が呼ばれる", () => {
  const seen: Array<{ big: boolean }> = [];
  let first: unknown;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    const view = defineDerived(state, st => ({ big: st.n >= 10 }));
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "a", onClick: actions.set.with({ n: 5 }), children: "a" }),
        jsx("button", { id: "b", onClick: actions.set.with({ n: 20 }), children: "b" }),
        jsx("button", { id: "c", onClick: actions.set.with({ n: 30 }), children: "c" }),
        jsx("output", { children: view.bind.big }),
      ] })),
      connect: ({ use, signal }) => {
        first = use(view).get();
        use(view).subscribe(v => seen.push(v), { signal });
      },
    };
  };
  const place = host();
  track(mount(S, place));
  assert.deepEqual(first, { big: false });
  click(place.querySelector("#a")!);
  assert.deepEqual(seen, []);
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [{ big: true }]);
  click(place.querySelector("#c")!);
  assert.deepEqual(seen, [{ big: true }]);
});

test("use(defineDerived).subscribe は signal の中断で解除される", () => {
  const seen: number[] = [];
  const ac = new AbortController();
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    const view = defineDerived(state, st => ({ big: st.n >= 10 }));
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "b", onClick: actions.set.with({ n: 20 }), children: "b" }),
        jsx("button", { id: "s", onClick: actions.set.with({ n: 1 }), children: "s" }),
      ] })),
      connect: ({ use }) => { use(view).subscribe(v => seen.push(v.big ? 1 : 0), { signal: ac.signal }); },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [1]);
  ac.abort();
  click(place.querySelector("#s")!);
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [1]);
});
