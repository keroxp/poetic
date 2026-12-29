// 対象:src/render.ts(toDOM)、src/runtime/install.ts、src/runtime/each.ts、src/runtime/events.ts
// <svg> と <math> の中の一覧と条件。テンプレートは中身を content に持ち、行の要素は親の名前空間で作られる。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { html, type Blueprint, type Props, defineEach, defineRef, defineState } from "../index.ts";
import { jsx } from "../jsx-runtime.ts";
import { mount } from "../testing/mount.ts";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

interface Item { id: string; label: string }
interface Group { id: string; items: Item[] }
const item = (id: string, label = id.toUpperCase()): Item => ({ id, label });
const texts = (root: ParentNode, selector: string) => [...root.querySelectorAll(selector)].map(el => el.textContent);

for (const { outer, row, leaf, ns } of [
  { outer: "svg", row: "g", leaf: "text", ns: SVG },
  { outer: "math", row: "mrow", leaf: "mi", ns: MATHML },
]) {
  test(`<${outer}> の中の一覧:表示・追加・削除・並べ替えと、行の中のイベントが動く`, () => {
    let set!: (items: Item[]) => void;
    const picked: string[] = [];
    const S = (): Blueprint => {
      const [state, actions] = defineState({ items: [item("a"), item("b"), item("c")] }, {
        set: (_s, items: Item[]) => ({ items }),
        pick: (s, id: string) => { picked.push(id); return s; },
      });
      const rows = defineEach(state, s => s.items, i => i.id);
      return {
        view: html(jsx(outer, { children: rows.map(r => jsx(row, {
          // このスタンザで click を宣言するのは行の中だけ(種類は content の中から見つける)
          onclick: actions.pick.with(r.bind.id),
          children: jsx(leaf, { children: r.bind.label }),
        })) })),
        connect: ({ use }) => { set = use(actions).set; },
      };
    };
    const { element } = track(mount(S, host()));
    assert.deepEqual(texts(element, leaf), ["A", "B", "C"]);
    for (const el of element.querySelectorAll(`${row}, ${leaf}`)) assert.equal(el.namespaceURI, ns);
    const [a, , c] = element.querySelectorAll(row);

    set([item("c"), item("a", "A2"), item("d")]);
    assert.deepEqual(texts(element, leaf), ["C", "A2", "D"]);
    const after = [...element.querySelectorAll(row)];
    assert.equal(after[0], c);
    assert.equal(after[1], a);
    assert.equal(after[2]!.namespaceURI, ns);

    click(after[2]!.querySelector(leaf)!);
    click(after[0]!.querySelector(leaf)!);
    assert.deepEqual(picked, ["d", "c"]);
  });

  test(`<${outer}> の中の一覧の入れ子:内側の行も親の名前空間で作られ、変更とイベントが動く`, () => {
    let set!: (groups: Group[]) => void;
    const picked: string[] = [];
    const S = (): Blueprint => {
      const [state, actions] = defineState({ groups: [{ id: "x", items: [item("a"), item("b")] }] as Group[] }, {
        set: (_s, groups: Group[]) => ({ groups }),
        pick: (s, at: { group: string; item: string }) => { picked.push(`${at.group}/${at.item}`); return s; },
      });
      const groups = defineEach(state, s => s.groups, g => g.id);
      return {
        view: html(jsx(outer, { children: groups.map(g => jsx(row, {
          class: "group",
          children: g.each(x => x.items, i => i.id).map(i => jsx(leaf, { onclick: actions.pick.with({ group: g.bind.id, item: i.bind.id }), children: i.bind.label })),
        })) })),
        connect: ({ use }) => { set = use(actions).set; },
      };
    };
    const { element } = track(mount(S, host()));
    const shown = () => [...element.querySelectorAll(".group")].map(g => texts(g, leaf));
    assert.deepEqual(shown(), [["A", "B"]]);
    set([{ id: "y", items: [item("c")] }, { id: "x", items: [item("b"), item("d"), item("a")] }]);
    assert.deepEqual(shown(), [["C"], ["B", "D", "A"]]);
    for (const el of element.querySelectorAll(`${row}, ${leaf}`)) assert.equal(el.namespaceURI, ns);
    click(element.querySelectorAll(leaf)[2]!);
    assert.deepEqual(picked, ["x/d"]);
  });

  test(`<${outer}> の中の条件(present)で出し入れする要素も、親の名前空間で作られる`, () => {
    let toggle!: () => void;
    const S = (): Blueprint => {
      const [state, actions] = defineState({ open: false }, { toggle: s => ({ open: !s.open }) });
      return {
        view: html(jsx(outer, { children: jsx(row, { present: state.bind.open, onclick: actions.toggle, children: jsx(leaf, { children: "x" }) }) })),
        connect: ({ use }) => { toggle = use(actions).toggle; },
      };
    };
    const { element } = track(mount(S, host()));
    assert.equal(element.querySelector(row), null);
    toggle();
    assert.equal(element.querySelector(row)!.namespaceURI, ns);
    assert.equal(element.querySelector(leaf)!.namespaceURI, ns);
    click(element.querySelector(leaf)!);
    assert.equal(element.querySelector(row), null);
  });
}

test("行がスタンザの一覧:同じスタンザを <svg>・<foreignObject>・HTML の中に置くと、それぞれの名前空間で作られる", () => {
  const picked: string[] = [];
  const Row = (props: Props<{ label: string; pick: () => void }>): Blueprint =>
    ({ view: html(jsx("a", { onclick: props.pick, children: jsx("title", { children: props.bind.label }) })) });
  let set!: (items: Item[]) => void;
  const S = (): Blueprint => {
    const [state, actions] = defineState({ items: [item("a")] }, {
      set: (_s, items: Item[]) => ({ items }),
      pick: (s, id: string) => { picked.push(id); return s; },
    });
    const list = () => defineEach(state, s => s.items, i => i.id).map(r => jsx(Row, { label: r.bind.label, pick: actions.pick.with(r.bind.id) }));
    return {
      view: html(jsx("div", { children: [
        jsx("p", { children: list() }),
        jsx("svg", { children: [jsx("g", { children: list() }), jsx("foreignObject", { children: list() })] }),
      ] })),
      connect: ({ use }) => { set = use(actions).set; },
    };
  };
  const { element } = track(mount(S, host()));
  set([item("b"), item("a")]);
  for (const [selector, ns] of [["p", HTML], ["g", SVG], ["foreignObject", HTML]] as const) {
    const place = element.querySelector(selector)!;
    assert.deepEqual(texts(place, "title"), ["B", "A"], selector);
    for (const el of place.querySelectorAll("a, title")) assert.equal(el.namespaceURI, ns, selector);
  }
  click(element.querySelector("g a")!);
  assert.deepEqual(picked, ["b"]);
});

test("行がスタンザで、その中にも一覧がある:<svg> の中では内側の行も SVG の要素になる", () => {
  const Leaf = (props: Props<{ label: string }>): Blueprint => ({ view: html(jsx("text", { children: props.bind.label })) });
  const Branch = (props: Props<{ items: Item[] }>): Blueprint => {
    const rows = defineEach(props, p => p.items, i => i.id);
    return { view: html(jsx("g", { children: rows.map(r => jsx(Leaf, { label: r.bind.label })) })) };
  };
  const S = (): Blueprint => {
    const [state] = defineState({ groups: [{ id: "x", items: [item("a"), item("b")] }] as Group[] }, {});
    const groups = defineEach(state, s => s.groups, g => g.id);
    return { view: html(jsx("svg", { children: groups.map(g => jsx(Branch, { items: g.bind.items })) })) };
  };
  const { element } = track(mount(S, host()));
  assert.deepEqual(texts(element, "text"), ["A", "B"]);
  for (const el of element.querySelectorAll("g, text")) assert.equal(el.namespaceURI, SVG);
});

test("<svg> の中の一覧の行にある ref を use で引くと、行の中にあると分かる例外になる", () => {
  let message = "";
  const S = (): Blueprint => {
    const [state] = defineState({ items: [item("a")] }, {});
    const rows = defineEach(state, s => s.items, i => i.id);
    const box = defineRef("text" as "div");
    return {
      view: html(jsx("svg", { children: rows.map(() => jsx("g", { children: jsx("text", { ref: box }) })) })),
      connect: ({ use }) => { try { use(box); } catch (error) { message = (error as Error).message; } },
    };
  };
  track(mount(S, host()));
  assert.match(message, /一覧の行の中にあります/);
});
