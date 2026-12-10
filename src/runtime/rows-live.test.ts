// 対象:src/runtime/rows-live.ts。use(rows).ref / element / keyOf。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { Island, html, type StanzaDefinition, type ElementHandle, type InputHandle, defineState, defineRef, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

// ---- connect の呼ばれ方 ----

// ---- 要素の取っ手 ----

// ---- ref の誤用 ----

/** 一覧:行ごとに <li><input ref=field /><button ref=del /></li>。島の行版は別に作る */
function listStanza() {
  const probe: { rows?: import("../index.ts").RowsLive; field?: import("../define.ts").RefHandle<"input">; del?: import("../define.ts").RefHandle<"button">; actions?: { set(items: { id: string; label: string }[]): void }; head?: ElementHandle } = {};
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] as { id: string; label: string }[] }, {
      set: (_st, items: { id: string; label: string }[]) => ({ items }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    const field = defineRef("input");
    const del = defineRef("button");
    const head = defineRef("h1");
    probe.field = field;
    probe.del = del;
    return {
      view: html(jsx("div", { children: [
        jsx("h1", { ref: head, children: "見出し" }),
        jsx("ul", { children: rows.map(row => jsx("li", { children: [jsx("input", { ref: field }), jsx("button", { ref: del, children: row.bind.label })] })) }),
      ] })),
      connect: ({ use }) => {
        probe.rows = use(rows);
        probe.actions = use(actions);
        probe.head = use(head);
      },
    };
  };
  return { S, probe };
}

// ---- 島 ----

// ---- 他のスタンザのハンドル ----

// ---- connect の外で use を呼ぶ ----

// ---- 開発時の見張り ----

/** 行そのものが子のスタンザ(Row)。Row の ref も 0 番で、行の根に付く。親の ref 0 は行の外の <h1> */
function rowStanzaParent() {
  const probe: { rows?: import("../index.ts").RowsLive; head?: import("../define.ts").RefHandle<"h1">; useHead?: () => ElementHandle } = {};
  const Row = (): StanzaDefinition => {
    const r = defineRef("li");
    return { view: html(jsx("li", { ref: r, children: "行" })) };
  };
  const Parent = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const each = defineEach(state, st => st.items, item => item.id);
    const h = defineRef("h1");
    probe.head = h;
    return {
      view: html(jsx("div", { children: [jsx("h1", { ref: h, children: "見出し" }), jsx("ul", { children: each.map(() => jsx(Row, {})) })] })),
      connect: ({ use }) => { probe.rows = use(each); probe.useHead = () => use(h); },
    };
  };
  return { Parent, probe };
}

// ---- 取っ手で value を書けない input(RULES.md 8 章) ----

test("一覧の行の中の ref を use(ref) で引くと、use(rows).ref を案内する例外になる", () => {
  const S = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const rows = defineEach(state, st => st.items, item => item.id);
    const field = defineRef("input");
    return {
      view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx("input", { ref: field }) })) })),
      connect: ({ use }) => { use(field); },
    };
  };
  assert.throws(() => mount(S, host()), /ref 0 は一覧の行の中にあります。use\(rows\)\.ref\(key, 0\) で引きます/);
});

test("一覧の外の ref は、一覧があっても use(ref) で引ける", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const h1 = mounted.element.querySelector("h1")!;
  assert.ok(probe.head);
  assert.equal(probe.head.contains(h1), true);
  assert.equal(probe.head.contains(mounted.element.querySelector("ul")), false);
  assert.ok(probe.rows);
});

test("use(rows).ref(key, ref) は、その行の中の要素の取っ手を返す", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const handleA = probe.rows!.ref("a", probe.field!) as InputHandle;
  const handleB = probe.rows!.ref("b", probe.field!) as InputHandle;
  assert.notEqual(handleA, handleB);
  handleA.value = "入力A";
  handleB.value = "入力B";
  const inputs = [...mounted.element.querySelectorAll("li input")] as HTMLInputElement[];
  assert.deepEqual(inputs.map(i => i.value), ["入力A", "入力B"]);
  // 取っ手の focus は、その行の要素を動かす
  handleB.focus();
  assert.equal(document.activeElement, inputs[1]);
  assert.equal((probe.rows!.ref("a", probe.del!) as ElementHandle).contains(handleA), false);
});

test("use(rows).element(key) は行の根の取っ手を返し、その中の ref の取っ手を含む", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const row = probe.rows!.element("a")!;
  const inA = probe.rows!.ref("a", probe.field!)!;
  const inB = probe.rows!.ref("b", probe.field!)!;
  assert.equal(row.contains(inA), true);
  assert.equal(row.contains(inB), false);
  assert.equal(mounted.element.querySelectorAll("li").length, 2);
});

test("存在しないキーと、空の一覧では、use(rows) は undefined を返す", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  assert.equal(probe.rows!.element("zzz"), undefined);
  assert.equal(probe.rows!.ref("zzz", probe.field!), undefined);
  probe.actions!.set([]);
  assert.equal(probe.rows!.element("a"), undefined);
  assert.equal(probe.rows!.ref("a", probe.field!), undefined);
});

test("一覧が変わると、use(rows) は新しい行と消えた行を反映する(前に取った rows を使い続けられる)", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  const rows = probe.rows!;
  const before = rows.element("a");
  assert.ok(before);
  probe.actions!.set([{ id: "b", label: "B" }, { id: "c", label: "C" }]);
  assert.equal(rows.element("a"), undefined);
  assert.ok(rows.element("c"));
  assert.ok(rows.ref("c", probe.field!));
});

test("キーが同じ行は描き直しても同じ要素で、取っ手も同じ", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  const before = probe.rows!.ref("b", probe.field!);
  probe.actions!.set([{ id: "b", label: "B 改" }, { id: "a", label: "A" }]);
  assert.equal(probe.rows!.ref("b", probe.field!), before);
});

test("use(rows).ref は、別のスタンザの ref を渡すと例外にする", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  let foreign: import("../define.ts").RefHandle<"input"> | undefined;
  const Other = (): StanzaDefinition => {
    foreign = defineRef("input");
    return { view: html(jsx("input", { ref: foreign })) };
  };
  track(mount(Other, host()));
  assert.throws(() => probe.rows!.ref("a", foreign!), /別のスタンザの ref です/);
});

test("keyOf(event) は、イベントが起きた行のキーを返し、行の外では undefined", () => {
  const log: Array<string | undefined> = [];
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const ul = mounted.element.querySelector("ul")!;
  const abort = new AbortController();
  ul.addEventListener("click", e => { log.push(probe.rows!.keyOf(e)); }, { signal: abort.signal });
  mounted.element.querySelector("h1")!.addEventListener("click", e => { log.push(probe.rows!.keyOf(e)); }, { signal: abort.signal });
  const buttons = mounted.element.querySelectorAll("li button");
  click(buttons[1]!);
  click(buttons[0]!);
  click(mounted.element.querySelector("h1")!);
  assert.deepEqual(log, ["b", "a", undefined]);
  abort.abort();
});

test("keyOf(event, ref) は、その ref の中で起きたときだけキーを返す", () => {
  const log: Array<string | undefined> = [];
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const ul = mounted.element.querySelector("ul")!;
  const abort = new AbortController();
  ul.addEventListener("click", e => { log.push(probe.rows!.keyOf(e, probe.del!)); }, { signal: abort.signal });
  const lis = mounted.element.querySelectorAll("li");
  click(lis[1]!.querySelector("button")!);      // del の中
  click(lis[1]!.querySelector("input")!);       // 同じ行の別の ref
  click(lis[0]!);                               // 行の根
  assert.deepEqual(log, ["b", undefined, undefined]);
  abort.abort();
});

test("keyOf(event, ref) は、別のスタンザの ref を渡すと例外にする", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  let foreign: unknown;
  const Grab = (): StanzaDefinition => {
    foreign = defineRef("button");
    return { view: html(jsx("button", { ref: foreign as never })) };
  };
  track(mount(Grab, host()));
  const li = mounted.element.querySelector("li")!;
  const ev = new Event("click", { bubbles: true });
  li.dispatchEvent(ev);
  assert.throws(() => probe.rows!.keyOf(ev, foreign as never), /別のスタンザの ref です/);
});

test("一覧の行の中の Island は、use(rows).ref(key, island) で生の要素として引ける", () => {
  let rows: import("../index.ts").RowsLive | undefined;
  let body: import("../index.ts").IslandRef | undefined;
  const S = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "a" }, { id: "b" }] }, {});
    const each = defineEach(state, st => st.items, item => item.id);
    body = defineRef(Island);
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { children: jsx(Island, { ref: body! }) })) })),
      connect: ({ use }) => { rows = use(each); },
    };
  };
  const mounted = track(mount(S, host()));
  const islands = mounted.element.querySelectorAll("li [data-island]");
  const a = rows!.ref("a", body!)!;
  const b = rows!.ref("b", body!)!;
  assert.equal(a as unknown, islands[0]);
  assert.equal(b as unknown, islands[1]);
  assert.equal(typeof a.setTrustedHTML, "function");
  assert.equal(rows!.ref("zzz", body!), undefined);
});

test("use(rows).ref(key, ref) は、行の根の要素そのものに付けた ref も引ける", () => {
  let rows: import("../index.ts").RowsLive | undefined;
  let rowRef: import("../define.ts").RefHandle<"li"> | undefined;
  const S = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "a" }, { id: "b" }] }, {});
    const each = defineEach(state, st => st.items, item => item.id);
    rowRef = defineRef("li");
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { ref: rowRef!, children: "行" })) })),
      connect: ({ use }) => { rows = use(each); },
    };
  };
  track(mount(S, host()));
  const a = rows!.ref("a", rowRef!)!;
  const b = rows!.ref("b", rowRef!)!;
  assert.notEqual(a, b);
  assert.equal(a, rows!.element("a"));
  assert.equal(a.contains(b), false);
  assert.equal(rows!.ref("zzz", rowRef!), undefined);
});

test("use(rows).ref(key, ref) は、行になっている子のスタンザの、同じ番号の ref を返さない", () => {
  const { Parent, probe } = rowStanzaParent();
  const mounted = track(mount(Parent, host()));
  assert.equal(mounted.element.querySelectorAll("li").length, 1);
  assert.equal(probe.rows!.ref("a", probe.head as never), undefined);
});

test("行になっている子のスタンザの ref が同じ番号でも、行の外の親の ref は use(ref) で引ける", () => {
  const { Parent, probe } = rowStanzaParent();
  const mounted = track(mount(Parent, host()));
  const head = probe.useHead!();
  assert.equal(head.contains(head), true);
  assert.equal(head.contains(mounted.element.querySelector("li")), false);
});
