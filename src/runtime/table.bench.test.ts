// 対象:src/runtime/table.ts
// 一覧の描き直しの計測(W34 の基準)。1000 件の一覧で、カーソルだけが変わる更新を 1 回描く時間を見る。
// testing/dom.ts を最初に import する

import { host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type Props, defineState, defineDerived, defineEach } from "../index.ts";
import { collectErrors, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

interface Line { id: string; title: string; level: number }
const lines = (n: number): Line[] => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, title: `見出し ${i}`, level: i % 3 }));

function outline(n: number) {
  const control = { move(_cursor: number) {}, edit(_id: string, _title: string) {} };
  const Outline = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: lines(n), cursor: 0 }, {
      move: (st, cursor: number) => ({ ...st, cursor }),
      edit: (st, patch: { id: string; title: string }) => ({ ...st, items: st.items.map(i => i.id === patch.id ? { ...i, title: patch.title } : i) }),
    });
    const rows = defineEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("div", {
        children: [
          jsx("p", { "data-testid": "status", children: state.bind.cursor }),
          jsx("ul", { children: rows.map(row => jsx("li", { "data-level": row.bind.level, children: row.bind.title })) }),
        ],
      })),
      connect: ({ use }) => {
        const live = use(actions);
        control.move = cursor => live.move(cursor);
        control.edit = (id, title) => live.edit({ id, title });
      },
    };
  };
  return { Outline, control };
}

/** 中央値(ms)。 */
function median(run: () => void, times: number): number {
  const samples: number[] = [];
  for (let i = 0; i < times; i++) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)]!;
}

// ---- 行と状態を比べる束縛(選択) ----

function selectable(n: number) {
  const control = {
    select(_id: string) {}, setItems(_items: Line[]) {}, setMulti(_k: string) {},
  };
  const List = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: lines(n), current: "l0", mode: "a" }, {
      select: (st, current: string) => ({ ...st, current }),
      setItems: (st, items: Line[]) => ({ ...st, items }),
      setMode: (st, mode: string) => ({ ...st, mode }),
    });
    const rows = defineEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", {
        children: rows.map(row => jsx("li", {
          "data-active": row.bind.id.is(state.bind.current),
          "data-other": row.bind.id.is(state.bind.current).not(),
          children: row.bind.title,
        })),
      })),
      connect: ({ use }) => {
        const live = use(actions);
        control.select = id => live.select(id);
        control.setItems = items => live.setItems(items);
        control.setMulti = mode => live.setMode(mode);
      },
    };
  };
  return { List, control };
}

const active = (el: Element) => [...el.querySelectorAll("li")].filter(li => li.getAttribute("data-active") === "true").map(li => li.getAttribute("data-key"));

// ---- 計算の回数 ----

// ---- 例外と派生の古い値(レビューの指摘) ----

test("計測:1000 件の一覧で、カーソルを 1 回動かす", () => {
  const { Outline, control } = outline(1000);
  const el = host();
  track(mount(Outline, el));
  const status = () => el.querySelector("[data-testid=status]")!.textContent;
  assert.equal(el.querySelectorAll("li").length, 1000);
  let cursor = 0;
  const ms = median(() => { control.move(++cursor); }, 30);
  assert.equal(status(), "30");
  console.log(`  カーソル移動(1000 件): 中央値 ${ms.toFixed(2)} ms`);
  // 1 行の編集:変わった行の文字だけが変わる
  control.edit("l5", "編集後");
  assert.equal(el.querySelectorAll("li")[5]!.textContent, "編集後");
  assert.equal(el.querySelectorAll("li")[6]!.textContent, "見出し 6");
  const editMs = median(() => { control.edit("l7", `x${performance.now()}`); }, 30);
  console.log(`  1 行の編集(1000 件): 中央値 ${editMs.toFixed(2)} ms`);
});

test("選択:状態の値と行のキーを比べる束縛が、前と後の 2 行だけ変わる", () => {
  const { List, control } = selectable(1000);
  const el = host();
  track(mount(List, el));
  assert.deepEqual(active(el), ["l0"]);
  control.select("l5");
  assert.deepEqual(active(el), ["l5"]);
  control.select("l999");
  assert.deepEqual(active(el), ["l999"]);
  const lis = el.querySelectorAll("li");
  assert.equal(lis[5]!.getAttribute("data-active"), "false");
  assert.equal(lis[5]!.getAttribute("data-other"), "true");
  assert.equal(lis[999]!.getAttribute("data-other"), "false");
  // 存在しないキーなら、どの行も選ばれない。戻せば戻る
  control.select("none");
  assert.deepEqual(active(el), []);
  control.select("l0");
  assert.deepEqual(active(el), ["l0"]);
  const ms = median(() => { control.select(Math.random() < 0.5 ? "l1" : "l2"); }, 30);
  console.log(`  選択の移動(1000 件): 中央値 ${ms.toFixed(2)} ms`);
});

test("選択:行の追加・削除・並べ替えのあとも、選択が正しい", () => {
  const { List, control } = selectable(5);
  const el = host();
  track(mount(List, el));
  control.select("l3");
  control.setItems(lines(5).slice(1).reverse());   // l0 を消し、並びを逆にする
  assert.deepEqual(active(el), ["l3"]);
  control.setItems([...lines(5), { id: "new", title: "新", level: 0 }]);
  assert.deepEqual(active(el), ["l3"]);
  control.select("new");
  assert.deepEqual(active(el), ["new"]);
  control.setItems(lines(2));   // 選ばれた行が消える
  assert.deepEqual(active(el), []);
  control.setItems([...lines(2), { id: "new", title: "新", level: 0 }]);   // 同じキーが戻ると、また選ばれる
  assert.deepEqual(active(el), ["new"]);
});

test("選択:項目の中身が変わった行の文字は、選択と別に変わる", () => {
  const { List, control } = selectable(5);
  const el = host();
  track(mount(List, el));
  control.select("l2");
  control.setItems(lines(5).map(i => i.id === "l2" ? { ...i, title: "変更" } : i));
  assert.deepEqual(active(el), ["l2"]);
  assert.equal(el.querySelectorAll("li")[2]!.textContent, "変更");
  assert.equal(el.querySelectorAll("li")[1]!.textContent, "見出し 1");
});

test("派生は 1 回の描き直しで 1 回だけ計算する。束縛がいくつあっても 1 回", () => {
  let calls = 0;
  const control = { bump() {}, other() {} };
  const View = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1, other: 0 }, { bump: st => ({ ...st, n: st.n + 1 }), other: st => ({ ...st, other: st.other + 1 }) });
    const view = defineDerived(state, st => { calls++; return { double: st.n * 2, triple: st.n * 3 }; });
    return {
      view: html(jsx("div", { children: [jsx("a", { children: view.bind.double }), jsx("b", { children: view.bind.triple }), jsx("i", { children: view.bind.double })] })),
      connect: ({ use }) => { const live = use(actions); control.bump = () => live.bump(); control.other = () => live.other(); },
    };
  };
  const el = host();
  track(mount(View, el));
  const first = calls;
  control.bump();
  assert.equal(calls - first, 1);
  assert.equal(el.querySelector("a")!.textContent, "4");
  assert.equal(el.querySelector("b")!.textContent, "6");
  assert.equal(el.querySelector("i")!.textContent, "4");
});

test("一覧の関数は、出どころが変わらなければ呼ばない。項目が同じ行は当て直さない", () => {
  let calls = 0;
  const control = { other() {}, replace(_id: string) {} };
  const List = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: lines(3), other: 0 }, {
      other: st => ({ ...st, other: st.other + 1 }),
      replace: (st, id: string) => ({ ...st, items: st.items.map(i => i.id === id ? { ...i } : i) }),
    });
    const rows = defineEach(state, st => { calls++; return st.items; }, i => i.id);
    return {
      view: html(jsx("div", { children: [jsx("p", { children: state.bind.other }), jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.title })) })] })),
      connect: ({ use }) => { const live = use(actions); control.other = () => live.other(); control.replace = id => live.replace(id); },
    };
  };
  const el = host();
  track(mount(List, el));
  const first = calls;
  const lis = [...el.querySelectorAll("li")];
  control.other();
  assert.equal(calls, first + 1);   // 状態が変わったので 1 回(items の配列は同じ)
  assert.equal(el.querySelector("p")!.textContent, "1");
  control.replace("l1");
  assert.deepEqual([...el.querySelectorAll("li")], lis);   // 同じ行の要素を使い回す
});

// ---- 例外と派生の古い値(レビューの指摘) ----

test("描き直しの途中で子の connect が投げても、閉じ込めて知らせ、同じ描き直しの残りの条件は置かれる", () => {
  let fail = true;
  const control = { open() {}, bump() {} };
  const Boom = (): StanzaDefinition => {
    return { view: html(jsx("i", {})), connect: () => { if (fail) { fail = false; throw new Error("boom"); } } };
  };
  const View = (): StanzaDefinition => {
    const [st, actions] = defineState({ open: false, n: 0 }, { open: s => ({ ...s, open: true }), bump: s => ({ ...s, n: s.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("section", { present: st.bind.open, children: jsx(Boom, {}) }), jsx("p", { present: st.bind.open }), jsx("output", { children: st.bind.n })] })),
      connect: ({ use }) => { const live = use(actions); control.open = () => live.open(); control.bump = () => live.bump(); },
    };
  };
  const el = host();
  const errors = collectErrors();
  track(mount(View, el));
  control.open();
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]!.error), /boom/);
  assert.equal(errors[0]!.info.phase, "start");
  assert.ok(el.querySelector("p"));
  // 起動に失敗した子は置いたまま、親の描き直しで起動し直さない
  control.bump();
  assert.equal(errors.length, 1);
  assert.ok(el.querySelector("section > i"));
});

test("同じ描き直しの中で親の状態が変わったら、あとから起動する兄弟の子は新しい派生の値を読む", () => {
  const seen: number[] = [];
  const control = { open() {} };
  const Inc = (props: Props<{ inc: () => void }>): StanzaDefinition => {
    return {
      view: html(jsx("i", {})),
      connect: ({ use }) => { use(props).inc(); },
    };
  };
  const Read = (props: Props<{ v: number }>): StanzaDefinition => {
    return {
      view: html(jsx("b", { children: props.bind.v })),
      connect: ({ use }) => { seen.push(use(props).v); },
    };
  };
  const Parent = (): StanzaDefinition => {
    const [st, actions] = defineState({ open: false, n: 0 }, { open: s => ({ ...s, open: true }), inc: s => ({ ...s, n: s.n + 1 }) });
    const d = defineDerived(st, s => ({ v: s.n }));
    return {
      view: html(jsx("div", { children: jsx("section", { present: st.bind.open, children: [jsx(Inc, { inc: actions.inc }), jsx(Read, { v: d.bind.v })] }) })),
      connect: ({ use }) => { const live = use(actions); control.open = () => live.open(); },
    };
  };
  const el = host();
  track(mount(Parent, el));
  control.open();
  assert.deepEqual(seen, [1]);
  assert.equal(el.querySelector("b")!.textContent, "1");
});
