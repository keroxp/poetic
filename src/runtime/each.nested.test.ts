// 対象:src/runtime/each.ts
// 行の中の一覧(row.each)。同じスタンザの中で一覧を入れ子にし、内側の行から外側の行と状態を束縛する。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)

import { click, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type Props, type StanzaDefinition, defineState, defineEach, defineInitial, defineRef } from "../index.ts";
import { collectErrors, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import type { RowsLive } from "../define.ts";
import assert from "node:assert/strict";

interface Leaf { id: string; label: string; done?: boolean }
interface Group { id: string; title: string; open?: boolean; items: Leaf[] }
const leaf = (id: string, label = id.toUpperCase(), done = false): Leaf => ({ id, label, done });
const group = (id: string, items: Leaf[], title = id.toUpperCase()): Group => ({ id, title, items });

/** 見出しと項目の一覧。項目は見出しの行の中の一覧(row.each) */
function sections(initial: Group[]) {
  const control = {
    set(_groups: Group[]) {}, select(_id: string) {},
    outer: undefined as RowsLive | undefined,
    inner: undefined as RowsLive<readonly [string, string]> | undefined,
    picked: [] as string[],
  };
  const Sections = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: initial, current: "" }, {
      set: (st, groups: Group[]) => ({ ...st, groups }),
      select: (st, current: string) => ({ ...st, current }),
      pick: (st, at: { group: string; item: string }) => { control.picked.push(`${at.group}/${at.item}`); return st; },
    });
    const groups = defineEach(state, st => st.groups, g => g.id);
    let items!: ReturnType<typeof innerOf>;
    const innerOf = (g: Parameters<Parameters<typeof groups.map>[0]>[0]) => g.each(x => x.items, i => i.id);
    return {
      view: html(jsx("div", {
        children: groups.map(g => {
          items = innerOf(g);
          return jsx("section", {
            "data-group": g.bind.id,
            children: [
              jsx("h2", { children: g.bind.title }),
              jsx("ul", {
                children: items.map(i => jsx("li", {
                  "data-active": i.bind.id.is(state.bind.current),
                  "data-done": i.bind.done,
                  children: [
                    jsx("span", { class: "label", children: i.bind.label }),
                    jsx("small", { children: g.bind.title }),
                    jsx("button", { onclick: actions.pick.with({ group: g.bind.id, item: i.bind.id }), children: "pick" }),
                  ],
                })),
              }),
            ],
          });
        }),
      })),
      connect: ({ use }) => {
        const live = use(actions);
        control.set = list => live.set(list);
        control.select = id => live.select(id);
        control.outer = use(groups);
        control.inner = use(items);
      },
    };
  };
  return { Sections, control };
}

const sectionsOf = (root: ParentNode) => [...root.querySelectorAll("section")];
const labels = (root: ParentNode) => sectionsOf(root).map(s => [s.querySelector("h2")!.textContent, ...[...s.querySelectorAll(".label")].map(l => l.textContent)]);

test("行の中の一覧が、外側の行ごとに自分の項目で描かれる", () => {
  const { Sections } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [leaf("z")])]);
  const m = track(mount(Sections, host()));
  assert.deepEqual(labels(m.element), [["A", "X", "Y"], ["B", "Z"]]);
  // 内側の行から、外側の行の欄を束縛できる
  assert.deepEqual([...m.element.querySelectorAll("small")].map(s => s.textContent), ["A", "A", "B"]);
});

test("内側のキーは外側の行の中で一意ならよい(別の行に同じキーがあってよい)", () => {
  const { Sections } = sections([group("a", [leaf("x", "1")]), group("b", [leaf("x", "2")])]);
  const m = track(mount(Sections, host()));
  assert.deepEqual(labels(m.element), [["A", "1"], ["B", "2"]]);
});

test("内側の項目が変わると、その行だけが書き直され、ほかの要素は同じまま", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [leaf("z")])]);
  const m = track(mount(Sections, host()));
  const before = [...m.element.querySelectorAll("li")];
  const sectionsBefore = sectionsOf(m.element);
  control.set([group("a", [leaf("x"), leaf("y", "Y2")]), group("b", [leaf("z")])]);
  assert.deepEqual(labels(m.element), [["A", "X", "Y2"], ["B", "Z"]]);
  assert.deepEqual([...m.element.querySelectorAll("li")], before);
  assert.deepEqual(sectionsOf(m.element), sectionsBefore);
});

test("内側の行を足す・外す・並べ替えると、同じキーの行は同じ要素のまま", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y"), leaf("w")])]);
  const m = track(mount(Sections, host()));
  const [x, y, w] = m.element.querySelectorAll("li");
  control.set([group("a", [leaf("w"), leaf("v"), leaf("x")])]);
  assert.deepEqual(labels(m.element), [["A", "W", "V", "X"]]);
  const after = [...m.element.querySelectorAll("li")];
  assert.equal(after[0], w);
  assert.equal(after[2], x);
  assert.ok(!after.includes(y!));
});

test("外側の行を並べ替えても、内側の行は同じ要素のまま付いていく", () => {
  const { Sections, control } = sections([group("a", [leaf("x")]), group("b", [leaf("y")]), group("c", [leaf("z")])]);
  const m = track(mount(Sections, host()));
  const li = (label: string) => [...m.element.querySelectorAll("li")].find(l => l.querySelector(".label")!.textContent === label);
  const [x, y, z] = [li("X"), li("Y"), li("Z")];
  control.set([group("c", [leaf("z")]), group("a", [leaf("x")]), group("b", [leaf("y")])]);
  assert.deepEqual(labels(m.element), [["C", "Z"], ["A", "X"], ["B", "Y"]]);
  assert.equal(li("X"), x);
  assert.equal(li("Y"), y);
  assert.equal(li("Z"), z);
});

test("外側の行の欄が変わると、それを読む内側の行の束縛も書き直される", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")])]);
  const m = track(mount(Sections, host()));
  const items = [leaf("x"), leaf("y")];
  control.set([{ id: "a", title: "甲", items }]);
  assert.deepEqual([...m.element.querySelectorAll("small")].map(s => s.textContent), ["甲", "甲"]);
  // 内側の項目の配列が同じでも、外側の行の欄を読む束縛は追従する
  control.set([{ id: "a", title: "乙", items }]);
  assert.deepEqual([...m.element.querySelectorAll("small")].map(s => s.textContent), ["乙", "乙"]);
  assert.equal(m.element.querySelector("h2")!.textContent, "乙");
});

test("内側の行の is(状態) は、状態が変わると前と後の行だけが変わる", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [leaf("z")])]);
  const m = track(mount(Sections, host()));
  const active = () => [...m.element.querySelectorAll("li")].map(li => li.getAttribute("data-active"));
  assert.deepEqual(active(), ["false", "false", "false"]);
  control.select("z");
  assert.deepEqual(active(), ["false", "false", "true"]);
  control.select("x");
  assert.deepEqual(active(), ["true", "false", "false"]);
});

test("項目を別の外側の行へ移すと、移した先で作り直される(キーは外側の行の中でだけ一意)", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [])]);
  const m = track(mount(Sections, host()));
  const y = m.element.querySelectorAll("li")[1];
  control.set([group("a", [leaf("x")]), group("b", [leaf("y")])]);
  assert.deepEqual(labels(m.element), [["A", "X"], ["B", "Y"]]);
  assert.notEqual(sectionsOf(m.element)[1]!.querySelector("li"), y);
  assert.ok(!y!.isConnected);
});

test("内側の行のイベントは、内側と外側の行の値を引数にして呼ばれる", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [leaf("x")])]);
  const m = track(mount(Sections, host()));
  const buttons = () => m.element.querySelectorAll("button");
  click(buttons()[2]!);
  click(buttons()[1]!);
  control.set([group("b", [leaf("x")]), group("a", [leaf("y"), leaf("x")])]);
  click(buttons()[0]!);
  click(buttons()[1]!);
  assert.deepEqual(control.picked, ["b/x", "a/y", "b/x", "a/y"]);
});

test("use(内側の一覧) は外側からのキーの列で行を引き、keyOf はキーの列を返す。外側の keyOf は外側のキー", () => {
  const { Sections, control } = sections([group("a", [leaf("x"), leaf("y")]), group("b", [leaf("x")])]);
  const m = track(mount(Sections, host()));
  const inner = control.inner!;
  const outer = control.outer!;
  const bx = sectionsOf(m.element)[1]!.querySelector("li")!;
  assert.ok(inner.element(["b", "x"])!.contains(bx) && bx.contains(bx.querySelector("button")));
  assert.ok(!inner.element(["a", "x"])!.contains(bx));
  assert.equal(inner.element(["a", "q"]), undefined);
  assert.equal(inner.element(["q", "x"]), undefined);
  assert.throws(() => inner.element(["x"] as never), /2 個のキーで引きます/);
  let seen: unknown[] = [];
  bx.addEventListener("click", event => { seen = [inner.keyOf(event), outer.keyOf(event)]; });
  click(bx.querySelector("button")!);
  assert.deepEqual(seen, [["b", "x"], "b"]);
});

test("3 段の入れ子:いちばん内側の行が、2 つ外の行まで束縛できる", () => {
  interface Leaf3 { id: string; name: string }
  interface Mid { id: string; name: string; leaves: Leaf3[] }
  interface Top { id: string; name: string; mids: Mid[] }
  const control = { set(_t: Top[]) {}, path: undefined as RowsLive<readonly [string, string, string]> | undefined };
  const Tree = (): StanzaDefinition => {
    const [state, actions] = defineState({ tops: [] as Top[] }, { set: (_st, tops: Top[]) => ({ tops }) });
    const tops = defineEach(state, st => st.tops, t => t.id);
    let leaves!: { map: Function } & object;
    return {
      view: html(jsx("div", {
        children: tops.map(t => jsx("section", {
          children: jsx("div", {
            children: t.each(x => x.mids, m => m.id).map(mid => {
              const ls = mid.each(x => x.leaves, l => l.id);
              leaves = ls;
              return jsx("article", {
                children: jsx("ol", {
                  children: ls.map(l => jsx("li", {
                    children: [jsx("i", { children: t.bind.name }), jsx("b", { children: mid.bind.name }), jsx("span", { children: l.bind.name })],
                  })),
                }),
              });
            }),
          }),
        })),
      })),
      connect: ({ use }) => {
        const live = use(actions);
        control.set = list => live.set(list);
        control.path = use(leaves as never);
      },
    };
  };
  const m = track(mount(Tree, host()));
  const text = () => [...m.element.querySelectorAll("li")].map(li => li.textContent);
  control.set([{ id: "t", name: "T", mids: [{ id: "m", name: "M", leaves: [{ id: "l1", name: "1" }, { id: "l2", name: "2" }] }, { id: "n", name: "N", leaves: [{ id: "l1", name: "3" }] }] }]);
  assert.deepEqual(text(), ["TM1", "TM2", "TN3"]);
  const kept = m.element.querySelectorAll("li")[2];
  control.set([{ id: "t", name: "U", mids: [{ id: "n", name: "N", leaves: [{ id: "l1", name: "3" }] }, { id: "m", name: "M", leaves: [{ id: "l2", name: "2" }] }] }]);
  assert.deepEqual(text(), ["UN3", "UM2"]);
  assert.equal(m.element.querySelectorAll("li")[0], kept);
  const um2 = [...m.element.querySelectorAll("li")][1]!;
  assert.ok(control.path!.element(["t", "m", "l2"])!.contains(um2));
  assert.equal(control.path!.element(["t", "n", "l2"]), undefined);
});

test("内側の行の present と、内側の一覧の defineInitial", () => {
  const control = { set(_g: Group[]) {}, init: undefined as { get(key: readonly [string, string]): boolean | undefined } | undefined };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: [group("a", [leaf("x", "X", true), leaf("y")])] }, { set: (_st, groups: Group[]) => ({ groups }) });
    const groups = defineEach(state, st => st.groups, g => g.id);
    let done!: ReturnType<typeof defineInitial>;
    return {
      view: html(jsx("div", {
        children: groups.map(g => {
          const items = g.each(x => x.items, i => i.id);
          done = defineInitial(items, i => Boolean(i.done)) as never;
          return jsx("ul", {
            children: items.map(i => jsx("li", {
              children: [
                jsx("input", { type: "checkbox", checked: done }),
                jsx("em", { present: i.bind.done, children: "済" }),
              ],
            })),
          });
        }),
      })),
      connect: ({ use }) => {
        const live = use(actions);
        control.set = list => live.set(list);
        control.init = use(done as never);
      },
    };
  };
  const m = track(mount(S, host()));
  const boxes = () => [...m.element.querySelectorAll("input")].map(i => (i as HTMLInputElement).checked);
  const marks = () => [...m.element.querySelectorAll("li")].map(li => li.querySelector("em")?.textContent ?? "");
  assert.deepEqual(boxes(), [true, false]);
  assert.deepEqual(marks(), ["済", ""]);
  assert.equal(control.init!.get(["a", "x"]), true);
  assert.equal(control.init!.get(["a", "q"]), undefined);
  control.set([group("a", [leaf("x"), leaf("y", "Y", true), leaf("z", "Z", true)])]);
  // 初期値は置いたときに 1 回だけ(x と y は触らない)。present は追従する
  assert.deepEqual(boxes(), [true, false, true]);
  assert.deepEqual(marks(), ["", "済", "済"]);
});

test("外側の行の中の present の中にある内側の一覧は、開いたときに描かれ、閉じると消える", () => {
  const control = { set(_g: Group[]) {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: [{ ...group("a", [leaf("x")]), open: false }] as Group[] }, { set: (_st, groups: Group[]) => ({ groups }) });
    const groups = defineEach(state, st => st.groups, g => g.id);
    return {
      view: html(jsx("div", {
        children: groups.map(g => jsx("section", {
          children: [
            jsx("h2", { children: g.bind.title }),
            jsx("ul", { present: g.bind.open, children: g.each(x => x.items, i => i.id).map(i => jsx("li", { children: i.bind.label })) }),
          ],
        })),
      })),
      connect: ({ use }) => { const live = use(actions); control.set = list => live.set(list); },
    };
  };
  const m = track(mount(S, host()));
  assert.equal(m.element.querySelectorAll("li").length, 0);
  control.set([{ ...group("a", [leaf("x"), leaf("y")]), open: true }]);
  assert.deepEqual([...m.element.querySelectorAll("li")].map(l => l.textContent), ["X", "Y"]);
  control.set([{ ...group("a", [leaf("y")]), open: true }]);
  assert.deepEqual([...m.element.querySelectorAll("li")].map(l => l.textContent), ["Y"]);
  control.set([{ ...group("a", [leaf("y")]), open: false }]);
  assert.equal(m.element.querySelectorAll("li").length, 0);
});

test("外側の行の中で内側のキーが重複すると、onError に知らされる。外した外側の行の記録は残らない", async () => {
  const errors = collectErrors();
  const { Sections, control } = sections([group("a", [leaf("x")]), group("b", [leaf("y")])]);
  const m = track(mount(Sections, host()));
  control.set([group("a", [leaf("x"), leaf("x")])]);
  await flush();
  assert.match(String(errors[0]!.error), /一覧のキー x が重複しています/);
  control.set([group("a", [leaf("x", "X2")])]);
  assert.deepEqual(labels(m.element), [["A", "X2"]]);
  control.select("x");
  assert.equal(m.element.querySelector("li")!.getAttribute("data-active"), "true");
});

test("内側の行の項目で開く present の中にある、さらに内側の一覧は、開いたその描き直しで描かれる", () => {
  interface L { id: string; name: string }
  interface M { id: string; open: boolean; leaves: L[] }
  interface T { id: string; mids: M[] }
  const control = { set(_t: T[]) {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ tops: [{ id: "t", mids: [{ id: "m", open: false, leaves: [{ id: "a", name: "A" }] }] }] as T[] }, { set: (_s, tops: T[]) => ({ tops }) });
    const tops = defineEach(state, s => s.tops, t => t.id);
    return {
      view: html(jsx("div", { children: tops.map(t => jsx("section", {
        children: jsx("div", { children: t.each(x => x.mids, m => m.id).map(mid => jsx("article", {
          children: jsx("ol", { present: mid.bind.open, children: mid.each(x => x.leaves, l => l.id).map(l => jsx("li", { children: l.bind.name })) }),
        })) }),
      })) })),
      connect: ({ use }) => { const live = use(actions); control.set = v => live.set(v); },
    };
  };
  const m = track(mount(S, host()));
  assert.equal(m.element.querySelectorAll("li").length, 0);
  control.set([{ id: "t", mids: [{ id: "m", open: true, leaves: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }] }]);
  assert.deepEqual([...m.element.querySelectorAll("li")].map(l => l.textContent), ["A", "B"]);
});

test("内側のキーの重複は、直すまで描き直しのたびに知らされる", async () => {
  const errors = collectErrors();
  const { Sections, control } = sections([group("a", [leaf("x")])]);
  track(mount(Sections, host()));
  control.set([group("a", [leaf("x"), leaf("x")])]);
  await flush();
  control.select("x");
  await flush();
  assert.equal(errors.filter(e => /一覧のキー x が重複しています/.test(String(e.error))).length, 2);
});

test("行ごとの初期値の get は、一覧が present で外れていても項目から計算する(外側も内側も)", () => {
  const control = { toggle() {}, outer: undefined as any, inner: undefined as any };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ show: true, groups: [group("a", [leaf("x", "X")])] }, { toggle: s => ({ ...s, show: !s.show }) });
    const groups = defineEach(state, s => s.groups, g => g.id);
    const title = defineInitial(groups, g => g.title);
    let label: any;
    return {
      view: html(jsx("div", { children: jsx("ul", { present: state.bind.show, children: groups.map(g => {
        const items = g.each(x => x.items, i => i.id);
        label = defineInitial(items, i => i.label);
        return jsx("li", { children: [jsx("input", { value: title }), jsx("ol", { children: items.map(() => jsx("li", { children: jsx("input", { value: label }) })) })] });
      }) }) })),
      connect: ({ use }) => { const a = use(actions); control.toggle = () => a.toggle(); control.outer = use(title); control.inner = use(label); },
    };
  };
  track(mount(S, host()));
  assert.equal(control.outer.get("a"), "A");
  assert.equal(control.inner.get(["a", "x"]), "X");
  control.toggle();
  assert.equal(control.outer.get("a"), "A");
  assert.equal(control.inner.get(["a", "x"]), "X");
  assert.equal(control.inner.get(["a", "q"]), undefined);
});

test("内側の行をスタンザにすると、外側の行と内側の行の値を props で受け、追従する", () => {
  const Row = (props: Props<{ title: string; label: string }>): StanzaDefinition => ({
    view: html(jsx("li", { children: [jsx("b", { children: props.bind.title }), jsx("i", { children: props.bind.label })] })),
  });
  const control = { set(_g: Group[]) {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: [group("g", [leaf("1", "one"), leaf("2", "two")], "T")] }, { set: (_s, groups: Group[]) => ({ groups }) });
    const groups = defineEach(state, s => s.groups, g => g.id);
    return {
      view: html(jsx("div", { children: groups.map(g => jsx("ul", { children: g.each(x => x.items, i => i.id).map(i => jsx(Row, { title: g.bind.title, label: i.bind.label })) })) })),
      connect: ({ use }) => { const live = use(actions); control.set = v => live.set(v); },
    };
  };
  const m = track(mount(S, host()));
  const text = () => [...m.element.querySelectorAll("li")].map(l => l.textContent);
  assert.deepEqual(text(), ["Tone", "Ttwo"]);
  const two = m.element.querySelectorAll("li")[1];
  control.set([group("g", [leaf("2", "two"), leaf("1", "uno"), leaf("3", "tres")], "U")]);
  assert.deepEqual(text(), ["Utwo", "Uuno", "Utres"]);
  assert.equal(m.element.querySelectorAll("li")[0], two);
});

test("外側の一覧から、内側の行の中の ref は引けない(例外で内側の一覧から引くよう知らせる)", () => {
  const control = { outer: undefined as any, inner: undefined as any };
  const S = (): StanzaDefinition => {
    const [state] = defineState({ groups: [group("a", [leaf("x"), leaf("y")])] }, {});
    const groups = defineEach(state, s => s.groups, g => g.id);
    const head = defineRef("h2");
    const pick = defineRef("button");
    let items: any;
    return {
      view: html(jsx("div", { children: groups.map(g => {
        items = g.each(x => x.items, i => i.id);
        return jsx("section", { children: [jsx("h2", { ref: head, children: g.bind.title }), jsx("ul", { children: items.map((i: any) => jsx("li", { children: jsx("button", { ref: pick, children: i.bind.label }) })) })] });
      }) })),
      connect: ({ use }) => { control.outer = { rows: use(groups), head, pick }; control.inner = use(items); },
    };
  };
  const m = track(mount(S, host()));
  const { rows, head, pick } = control.outer;
  assert.ok(rows.ref("a", head).contains(m.element.querySelector("h2")));
  assert.throws(() => rows.ref("a", pick), /行の中の一覧の行にあります/);
  assert.ok(control.inner.ref(["a", "y"], pick).contains(m.element.querySelectorAll("button")[1]));
});

test("段取りで置く行:初期値・present・状態との比較が混ざっても、2 行目以降も 1 行目と同じに描かれる", () => {
  const control = { set(_g: Group[]) {}, select(_id: string) {} };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ groups: [] as Group[], current: "" }, { set: (s, groups: Group[]) => ({ ...s, groups }), select: (s, current: string) => ({ ...s, current }) });
    const groups = defineEach(state, s => s.groups, g => g.id);
    return {
      view: html(jsx("div", { children: groups.map(g => {
        const items = g.each(x => x.items, i => i.id);
        const done = defineInitial(items, i => Boolean(i.done));
        return jsx("ul", { children: items.map(i => jsx("li", { "data-active": i.bind.id.is(state.bind.current), children: [
          jsx("input", { type: "checkbox", checked: done }),
          jsx("span", { children: i.bind.label }),
          jsx("em", { present: i.bind.done, children: g.bind.title }),
        ] })) });
      }) })),
      connect: ({ use }) => { const live = use(actions); control.set = v => live.set(v); control.select = id => live.select(id); },
    };
  };
  const m = track(mount(S, host()));
  control.set([group("a", [leaf("x", "X", true), leaf("y", "Y"), leaf("z", "Z", true)]), group("b", [leaf("w", "W", true)])]);
  control.select("z");
  const rows = [...m.element.querySelectorAll("li")].map(li => [
    (li.querySelector("input") as HTMLInputElement).checked, li.querySelector("span")!.textContent, li.querySelector("em")?.textContent ?? "", li.getAttribute("data-active"),
  ]);
  assert.deepEqual(rows, [[true, "X", "A", "false"], [false, "Y", "", "false"], [true, "Z", "A", "true"], [true, "W", "B", "false"]]);
});
