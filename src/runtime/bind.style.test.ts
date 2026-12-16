// 対象:style={{ "--x": … }}(要素ごとのカスタムプロパティの束縛)。render.ts の検査、bind.ts の書き込み、行・起動の段取り。
// testing/dom.ts を最初に import する。

import { assertDev, devStats, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { css, defineEach, defineName, defineState, html, type StanzaDefinition } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import { renderStanza } from "../render.ts";
import { defOf } from "../define.ts";
import assert from "node:assert/strict";

const registered = (name: string) => css`@property --${name} { syntax: "<number>"; inherits: false; initial-value: 0; }`;
const prop = (el: Element, name: string) => (el as HTMLElement).style.getPropertyValue(name);
/** defineName で番号の付いた名前(--x-3)を、前の部分で引く */
const nameOf = (el: Element, label: string) => [...(el.getAttribute("style") ?? "").matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]!).find(n => n.startsWith(`${label}-`));
const styleOf = (el: Element, label: string) => { const name = nameOf(el, label); return name === undefined ? "" : prop(el, name); };

test("束縛は変わったときだけ style.setProperty で書き、null と undefined は removeProperty で外す", () => {
  const writes: string[] = [];
  const control = { set: (_v: number | null | undefined) => {} };
  const S = (): StanzaDefinition => {
    const x = defineName("x"), fixed = defineName("fixed");
    const [state, actions] = defineState({ v: 1 as number | null | undefined }, { set: (_s, v: number | null | undefined) => ({ v }) });
    return {
      view: html(jsx("div", { style: { [`--${x}`]: state.bind.v, [`--${fixed}`]: 7 }, children: jsx("i", {}) })),
      style: [registered(x), registered(fixed)],
      connect: ({ use }) => { const a = use(actions); control.set = v => a.set(v); },
    };
  };
  const m = track(mount(S, host()));
  const el = m.element as HTMLElement;
  const name = nameOf(el, "--x")!, fixedName = nameOf(el, "--fixed")!;
  const real = el.style.setProperty.bind(el.style);
  el.style.setProperty = (n: string, v: string | null) => { writes.push(`${n}=${v}`); real(n, v); };
  assert.equal(prop(el, name), "1");
  assert.equal(prop(el, fixedName), "7");
  control.set(1);   // 同じ値:書かない
  control.set(2.5);
  assert.equal(prop(el, name), "2.5");
  assert.deepEqual(writes, [`${name}=2.5`]);
  control.set(null);
  assert.equal(prop(el, name), "");
  assert.equal(prop(el, fixedName), "7");
  control.set(0);
  assert.equal(prop(el, name), "0");
  control.set(undefined);
  assert.equal(prop(el, name), "");
});

test("有限の数値以外(文字列・NaN・Infinity)の束縛は、書かずに例外にする", () => {
  const make = (initial: unknown) => (): StanzaDefinition => {
    const v = defineName("v");
    const [state] = defineState({ v: initial }, {});
    return { view: html(jsx("div", { style: { [`--${v}`]: state.bind.v as never } })), style: registered(v) };
  };
  assert.doesNotThrow(() => track(mount(make(1), host())));
  for (const bad of ["1; color: red", Number.NaN, Infinity, true]) {
    assert.throws(() => mount(make(bad), host()), /style の --v-\d+ に有限の数値以外が渡されました/, String(bad));
  }
});

test("行の中の束縛:行ごとに書き、変わった行だけ当て直す(行の段取りで 2 行目以降も効く)", () => {
  type Item = { id: string; x: number };
  const control = { set: (_i: Item[]) => {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as Item[] }, { set: (_s, items: Item[]) => ({ items }) });
    const rows = defineEach(state, s => s.items, i => i.id);
    const x = defineName("x"), w = defineName("w");
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { style: { [`--${x}`]: row.bind.x }, children: jsx("b", { style: { [`--${w}`]: row.bind.x }, children: row.bind.id }) })) })),
      style: [registered(x), registered(w)],
      connect: ({ use }) => { const a = use(actions); control.set = items => a.set(items); },
    };
  };
  const m = track(mount(S, host()));
  control.set([{ id: "a", x: 1 }, { id: "b", x: 2 }, { id: "c", x: 3 }]);
  const lis = () => [...m.element.querySelectorAll("li")];
  const read = (li: Element) => [styleOf(li, "--x"), styleOf(li.querySelector("b")!, "--w")];
  assert.deepEqual(lis().map(read), [["1", "1"], ["2", "2"], ["3", "3"]]);
  control.set([{ id: "a", x: 1 }, { id: "b", x: 20 }, { id: "c", x: 3 }, { id: "d", x: 4 }]);
  assert.deepEqual(lis().map(read), [["1", "1"], ["20", "20"], ["3", "3"], ["4", "4"]]);
});

test("起動の段取り:同じスタンザを 2 つ置いても、2 つ目の束縛が(探さずに)効く", () => {
  const controls: ((v: number) => void)[] = [];
  const Cell = (): StanzaDefinition => {
    const [state, actions] = defineState({ v: 0 }, { set: (_s, v: number) => ({ v }) });
    const v = defineName("v");
    return {
      view: html(jsx("div", { children: jsx("p", { style: { [`--${v}`]: state.bind.v }, children: "p" }) })),
      style: registered(v),
      connect: ({ use }) => { const a = use(actions); controls.push(v => a.set(v)); },
    };
  };
  const Page = (): StanzaDefinition => ({ view: html(jsx("section", { children: [jsx(Cell, {}), jsx(Cell, {})] })) });
  const m = track(mount(Page, host()));
  controls[0]!(5);
  controls[1]!(9);
  assert.deepEqual([...m.element.querySelectorAll("p")].map(p => styleOf(p, "--v")), ["5", "9"]);
});

test("-- で始まらないキー、文字列やオブジェクト以外の style、数値以外の値は描画時の例外", () => {
  const view = (style: unknown) => (): StanzaDefinition => ({ view: html(jsx("p", { style })), style: registered(defineName("x")) });
  const render = (style: unknown) => renderStanza(defOf(view(style)));
  assert.throws(() => render("color: red"), /style 属性は書けません/);
  assert.throws(() => render(1), /style 属性は書けません/);
  assert.throws(() => render(null), /style 属性は書けません/);
  assert.throws(() => render([["--x", 1]]), /style 属性は書けません/);
  assert.throws(() => render({ color: "red" }), /style のキー "color" は書けません/);
  assert.throws(() => render({ "-x": 1 }), /style のキー "-x" は書けません/);
  assert.throws(() => render({ "--x;color": 1 }), /style のキー/);
  assert.throws(() => render({ "--x": "1" }), /style の --x に書けない値です/);
  assert.throws(() => render({ "--x": Number.NaN }), /有限の数値以外/);
  assert.throws(() => renderStanza(defOf((): StanzaDefinition => ({ view: html(jsx("p", { STYLE: { "--x": 1 } })) }))), /style 属性は書けません/);
});

test("束縛した変数が inherits: false の @property で登録されていなければ、描画時の例外", () => {
  const S = (style?: ReturnType<typeof css>) => (): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), ...(style ? { style } : {}) };
  };
  assert.throws(() => renderStanza(defOf(S())), /@property がありません/);
  const T = (): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css`@property --${x} { syntax: "<number>"; inherits: true; initial-value: 0; }` };
  };
  assert.throws(() => renderStanza(defOf(T)), /inherits: false がありません/);
  const U = (): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css`@property --${x} { syntax: "<number>"; initial-value: 0; inherits: false; }` };
  };
  assert.doesNotThrow(() => renderStanza(defOf(U)));
  // 登録のない直書きの名前は、そもそも @property に書けない(defineName の名前だけ)ので、束縛もできない
  const V = (): StanzaDefinition => ({ view: html(jsx("p", { style: { "--raw": 1 } })), style: css`@property --raw { syntax: "<number>"; inherits: false; initial-value: 0; }` });
  assert.throws(() => renderStanza(defOf(V)), /大域/);
});

test("@property の検査:syntax か initial-value がなければ(syntax が * なら initial-value は要らない)例外、大文字でも通る", () => {
  const render = (rule: string) => renderStanza(defOf((): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css`@property --${x} { ${rule} }` };
  }));
  assert.throws(() => render(`inherits: false; initial-value: 0;`), /syntax がありません/);
  assert.throws(() => render(`syntax: "<number>"; inherits: false;`), /initial-value がありません/);
  assert.throws(() => render(`syntax: "<number>"; inherits: false; initial-value: ;`), /initial-value がありません/);
  assert.throws(() => render(`syntax: "<number>"; initial-value: 0;`), /inherits: false がありません/);
  assert.throws(() => render(`syntax: "<number>"; inherits: false; initial-value: foo;`), /initial-value「foo」が syntax <number> に合いません/);
  assert.throws(() => render(`syntax: "<length>"; inherits: false; initial-value: 5;`), /合いません/);
  assert.throws(() => render(`syntax: "<percentage>"; inherits: false; initial-value: 5px;`), /合いません/);
  for (const ok of [`"<number>"; inherits: false; initial-value: -1.5e2`, `"<length>"; inherits: false; initial-value: 0`, `"<length>"; inherits: false; initial-value: 12PX`, `"<percentage>"; inherits: false; initial-value: .5%`, `"<integer>"; inherits: false; initial-value: 3`, `"<color>"; inherits: false; initial-value: red`]) {
    assert.doesNotThrow(() => render(`syntax: ${ok}`), ok);
  }
  assert.doesNotThrow(() => render(`syntax: "*"; inherits: false;`));
  assert.doesNotThrow(() => render(`SYNTAX: "<number>"; INHERITS: FALSE; INITIAL-VALUE: 0;`));
  const upper = renderStanza(defOf((): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css`@PROPERTY --${x} { syntax: "<number>"; inherits: FALSE; initial-value: 0 }` };
  }));
  assert.ok(upper.css);
});

test("css.island の中の @property は登録されないので、検査は理由を書いて例外にする", () => {
  assert.throws(() => renderStanza(defOf((): StanzaDefinition => {
    const x = defineName("x");
    return { view: html(jsx("p", { style: { [`--${x}`]: 1 } })), style: css.island`@property --${x} { syntax: "<number>"; inherits: false; initial-value: 0 }` };
  })), /css\.island の中の @property は登録されません/);
});

test("行の中の一覧(row.each)と、present で出し入れする要素の中でも束縛が効く", async () => {
  type Leaf = { id: string; n: number };
  type Group = { id: string; items: Leaf[] };
  const control = { set: (_g: Group[]) => {}, toggle: (_v: boolean) => {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: [] as Group[], shown: false, n: 4 }, {
      set: (s, groups: Group[]) => ({ ...s, groups }),
      toggle: (s, shown: boolean) => ({ ...s, shown }),
    });
    const groups = defineEach(state, s => s.groups, g => g.id);
    const n = defineName("n");
    return {
      view: html(jsx("div", { children: [
        jsx("ul", { children: groups.map(g => jsx("li", { children: jsx("ol", { children: g.each(x => x.items, i => i.id).map(item => jsx("b", { style: { [`--${n}`]: item.bind.n } })) }) })) }),
        jsx("p", { present: state.bind.shown, style: { [`--${n}`]: state.bind.n } }),
      ] })),
      style: registered(n),
      connect: ({ use }) => { const a = use(actions); control.set = g => a.set(g); control.toggle = v => a.toggle(v); },
    };
  };
  const m = track(mount(S, host()));
  assertDev();
  control.set([{ id: "a", items: [{ id: "x", n: 1 }, { id: "y", n: 2 }] }, { id: "b", items: [{ id: "z", n: 3 }] }]);
  const read = () => [...m.element.querySelectorAll("b")].map(b => styleOf(b, "--n"));
  assert.deepEqual(read(), ["1", "2", "3"]);
  control.set([{ id: "a", items: [{ id: "x", n: 10 }, { id: "y", n: 2 }] }, { id: "b", items: [{ id: "z", n: 3 }, { id: "w", n: 5 }] }]);
  assert.deepEqual(read(), ["10", "2", "3", "5"]);
  assert.equal(m.element.querySelector("p"), null);
  control.toggle(true);
  assert.equal(styleOf(m.element.querySelector("p")!, "--n"), "4");
  await flush();
  assert.deepEqual(devStats().violations, {});
});

test("ランタイムの style の書き込みは、開発時の見張りに違反として数えられない", async () => {
  const control = { set: (_v: number) => {} };
  const S = (): StanzaDefinition => {
    const v = defineName("v");
    const [state, actions] = defineState({ v: 1 }, { set: (_s, v: number) => ({ v }) });
    return {
      view: html(jsx("div", { style: { [`--${v}`]: state.bind.v } })),
      style: registered(v),
      connect: ({ use }) => { const a = use(actions); control.set = n => a.set(n); },
    };
  };
  const m = track(mount(S, host()));
  assertDev();
  control.set(2);
  control.set(null as never);
  control.set(3);
  await flush();
  assert.equal(styleOf(m.element, "--v"), "3");
  assert.deepEqual(devStats().violations, {});
});
