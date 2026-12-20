// 対象:src/runtime/bind.ts / values.ts。テキスト・属性・真偽値の束縛と、.is() / .not() の比べる束縛。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type StanzaDefinition, type Props, css, html, defineName, defineState, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("アクションが新しい状態を返すと、テキストの束縛が同期で変わる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onclick: actions.inc, children: "+" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "0");
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "1");
});

test("文字列・数値・真偽値の束縛が、テキストに文字列として出る", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ s: "a", n: 0, b: false }, { go: () => ({ s: "文字", n: 42, b: true }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: state.bind.s }),
      jsx("b", { children: state.bind.n }),
      jsx("u", { children: state.bind.b }),
      jsx("button", { onclick: actions.go, children: "go" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.deepEqual([text(place, "i"), text(place, "b"), text(place, "u")], ["a", "0", "false"]);
  click(place.querySelector("button")!);
  assert.deepEqual([text(place, "i"), text(place, "b"), text(place, "u")], ["文字", "42", "true"]);
});

test("null / undefined をテキストに束縛すると空になる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ v: "x" as string | null | undefined }, {
      none: () => ({ v: null }), undef: () => ({ v: undefined }), set: () => ({ v: "y" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.v }),
      jsx("button", { id: "a", onclick: actions.none, children: "a" }),
      jsx("button", { id: "b", onclick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onclick: actions.set, children: "c" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "x");
  click(place.querySelector("#a")!);
  assert.equal(text(place, "output"), "");
  click(place.querySelector("#c")!);
  assert.equal(text(place, "output"), "y");
  click(place.querySelector("#b")!);
  assert.equal(text(place, "output"), "");
});

test("属性の束縛:値が変わると属性が書き換わる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ title: "one", tab: 1 }, { next: () => ({ title: "two", tab: 2 }) });
    return { view: html(jsx("div", { children: jsx("button", { title: state.bind.title, tabindex: state.bind.tab, onclick: actions.next, children: "x" }) })) };
  };
  const place = host();
  track(mount(S, place));
  const button = place.querySelector("button")!;
  assert.equal(button.getAttribute("title"), "one");
  assert.equal(button.getAttribute("tabindex"), "1");
  click(button);
  assert.equal(button.getAttribute("title"), "two");
  assert.equal(button.getAttribute("tabindex"), "2");
});

test("真偽値属性:true で空の属性が付き、false で外れる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ off: false }, { toggle: st => ({ off: !st.off }) });
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "i", disabled: state.bind.off }),
      jsx("button", { onclick: actions.toggle, children: "t" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("#i")!;
  assert.equal(el.hasAttribute("disabled"), false);
  click(place.querySelector("button")!);
  assert.equal(el.getAttribute("disabled"), "");
  click(place.querySelector("button")!);
  assert.equal(el.hasAttribute("disabled"), false);
});

test("null / undefined を属性に束縛すると、属性が外れる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ v: "a" as string | null | undefined }, {
      none: () => ({ v: null }), undef: () => ({ v: undefined }), set: () => ({ v: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("p", { title: state.bind.v, children: "p" }),
      jsx("button", { id: "a", onclick: actions.none, children: "a" }),
      jsx("button", { id: "b", onclick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onclick: actions.set, children: "c" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("title"), "a");
  click(place.querySelector("#a")!);
  assert.equal(p.hasAttribute("title"), false);
  click(place.querySelector("#c")!);
  assert.equal(p.getAttribute("title"), "b");
  click(place.querySelector("#b")!);
  assert.equal(p.hasAttribute("title"), false);
});

test("aria-* と data-* は真偽値を \"true\" / \"false\" の文字列にし、null で外れる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ on: false as boolean | null }, { go: () => ({ on: true }), none: () => ({ on: null }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "aria-pressed": state.bind.on, "data-active": state.bind.on, children: "p" }),
      jsx("button", { id: "go", onclick: actions.go, children: "g" }),
      jsx("button", { id: "none", onclick: actions.none, children: "n" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("aria-pressed"), "false");
  assert.equal(p.getAttribute("data-active"), "false");
  click(place.querySelector("#go")!);
  assert.equal(p.getAttribute("aria-pressed"), "true");
  assert.equal(p.getAttribute("data-active"), "true");
  click(place.querySelector("#none")!);
  assert.equal(p.hasAttribute("aria-pressed"), false);
  assert.equal(p.hasAttribute("data-active"), false);
});

test("数値の 0 は属性に \"0\" と出る(偽値として外れない)", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 5 }, { zero: () => ({ n: 0 }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "data-n": state.bind.n, children: "p" }),
      jsx("button", { onclick: actions.zero, children: "z" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("p")!.getAttribute("data-n"), "0");
});

test("href の束縛は、許可されない URL だと属性が外れる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ url: "/ok" }, { bad: () => ({ url: "javascript:alert(1)" }), good: () => ({ url: "https://example.com/" }) });
    return { view: html(jsx("div", { children: [
      jsx("a", { href: state.bind.url, children: "a" }),
      jsx("button", { id: "bad", onclick: actions.bad, children: "b" }),
      jsx("button", { id: "good", onclick: actions.good, children: "g" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const a = place.querySelector("a")!;
  assert.equal(a.getAttribute("href"), "/ok");
  click(place.querySelector("#bad")!);
  assert.equal(a.hasAttribute("href"), false);
  click(place.querySelector("#good")!);
  assert.equal(a.getAttribute("href"), "https://example.com/");
});

test("引数つきのアクションは .with(束縛) で値を渡せる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1, total: 0 }, { add: (st, by: number) => ({ ...st, total: st.total + by }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.total }),
      jsx("button", { onclick: actions.add.with(state.bind.n), children: "add" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
});

test(".is(値) の束縛は、一致で true になり、真偽値属性とテキストに使える", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ kind: "doc" as "doc" | "image" }, { toImage: () => ({ kind: "image" as const }), toDoc: () => ({ kind: "doc" as const }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { id: "isdoc", hidden: state.bind.kind.is("image"), "data-doc": state.bind.kind.is("doc"), children: "p" }),
      jsx("button", { id: "img", onclick: actions.toImage, children: "i" }),
      jsx("button", { id: "doc", onclick: actions.toDoc, children: "d" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("#isdoc")!;
  assert.equal(p.hasAttribute("hidden"), false);
  assert.equal(p.getAttribute("data-doc"), "true");
  click(place.querySelector("#img")!);
  assert.equal(p.hasAttribute("hidden"), true);
  assert.equal(p.getAttribute("data-doc"), "false");
  click(place.querySelector("#doc")!);
  assert.equal(p.hasAttribute("hidden"), false);
});

test(".not() の束縛は真偽を反転し、.not().not() は元に戻る", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { id: "closed", hidden: state.bind.open.not(), children: "p" }),
      jsx("p", { id: "again", hidden: state.bind.open.not().not(), children: "q" }),
      jsx("button", { onclick: actions.toggle, children: "t" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(place.querySelector("#closed")!.hasAttribute("hidden"), true);
  assert.equal(place.querySelector("#again")!.hasAttribute("hidden"), false);
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("#closed")!.hasAttribute("hidden"), false);
  assert.equal(place.querySelector("#again")!.hasAttribute("hidden"), true);
});

test(".is() の比べた束縛に .is() を重ねると例外になる", () => {
  const Bad = (): StanzaDefinition => {
    const [state] = defineState({ kind: "a" }, { x: st => st });
    return { view: html(jsx("div", { hidden: (state.bind.kind.is("a") as never as { is(v: boolean): never }).is(true), children: "x" })) };
  };
  assert.throws(() => mount(Bad, host()), /is\(…\) は束縛そのものに付けます/);
});

test("入れ子のキー:state.bind.a.bind.b で入れ子の値に束縛できる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ doc: { title: "t0", meta: { pages: 1 } } }, {
      rename: st => ({ doc: { ...st.doc, title: "t1" } }),
      grow: st => ({ doc: { ...st.doc, meta: { pages: st.doc.meta.pages + 1 } } }),
    });
    return { view: html(jsx("div", { children: [
      jsx("h1", { children: state.bind.doc.bind.title }),
      jsx("output", { children: state.bind.doc.bind.meta.bind.pages }),
      jsx("button", { id: "r", onclick: actions.rename, children: "r" }),
      jsx("button", { id: "g", onclick: actions.grow, children: "g" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "h1"), "t0");
  assert.equal(text(place, "output"), "1");
  click(place.querySelector("#r")!);
  click(place.querySelector("#g")!);
  assert.equal(text(place, "h1"), "t1");
  assert.equal(text(place, "output"), "2");
});

test("状態にないキーの束縛は、定義のときに例外になる", () => {
  const Bad = (): StanzaDefinition => {
    const [state] = defineState({ n: 0 }, { x: st => st });
    return { view: html(jsx("div", { children: (state.bind as never as Record<string, never>).nope })) };
  };
  assert.throws(() => mount(Bad, host()), /状態にキー nope はありません/);
});

test("カスタム要素の focus 属性を束縛してもフォーカスは移動しない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ value: "off" }, { activate: () => ({ value: "on" }) });
    return { view: html(jsx("div", { children: [
      jsx("x-field", { tabindex: 0, focus: state.bind.value }),
      jsx("button", { onclick: actions.activate, children: "on" }),
    ] })) };
  };
  const { element } = track(mount(S, host()));
  const field = element.querySelector("x-field")!;
  assert.equal(field.getAttribute("focus"), "off");
  click(element.querySelector("button")!);
  assert.equal(field.getAttribute("focus"), "on");
  assert.notEqual(document.activeElement, field);
});

test("aria-* / data-* の真偽値が、実行時に true から false に戻ると \"false\" になる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ on: true }, { off: () => ({ on: false }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "aria-expanded": state.bind.on, "data-open": state.bind.on, children: "p" }),
      jsx("button", { onclick: actions.off, children: "x" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("aria-expanded"), "true");
  click(place.querySelector("button")!);
  assert.equal(p.getAttribute("aria-expanded"), "false");
  assert.equal(p.getAttribute("data-open"), "false");
});

test("入れ子の束縛が null / undefined になると属性を外し、0 と空文字は残す", () => {
  const S = (): StanzaDefinition => {
    type Doc = { min?: number; title: string | null };
    const [state, actions] = defineState({ doc: null as Doc | null }, {
      toggle: s => ({ doc: s.doc ? { title: null } : { min: 0, title: "" } }),
    });
    return { view: html(jsx("div", { children: [
      jsx("input", { min: state.bind.doc.bind.min, title: state.bind.doc.bind.title }),
      jsx("button", { onclick: actions.toggle }),
    ] })) };
  };
  const { element } = track(mount(S, host()));
  const input = element.querySelector("input")!;
  const attrs = () => [input.getAttribute("min"), input.getAttribute("title")];
  assert.deepEqual(attrs(), [null, null]);
  click(element.querySelector("button")!);
  assert.deepEqual(attrs(), ["0", ""]);
  click(element.querySelector("button")!);
  assert.deepEqual(attrs(), [null, null]);
});

test("フォーム要素の差分プロパティ同期:input value / checked は現在値と違うときだけ代入する", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState(
      { text: "abc" as string | null | undefined, on: false, n: 10 },
      {
        same: st => ({ ...st }),
        change: () => ({ text: "xyz", on: true, n: 25 }),
        clear: () => ({ text: null, on: false, n: 0 }),
      },
    );
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "t", type: "text", value: state.bind.text }),
      jsx("input", { id: "c", type: "checkbox", checked: state.bind.on }),
      jsx("input", { id: "r", type: "range", value: state.bind.n }),
      jsx("button", { id: "same", onclick: actions.same, children: "same" }),
      jsx("button", { id: "change", onclick: actions.change, children: "change" }),
      jsx("button", { id: "clear", onclick: actions.clear, children: "clear" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const inputEl = place.querySelector("#t") as HTMLInputElement;
  const checkEl = place.querySelector("#c") as HTMLInputElement;
  const rangeEl = place.querySelector("#r") as HTMLInputElement;
  assert.equal(inputEl.value, "abc");
  assert.equal(checkEl.checked, false);
  assert.equal(rangeEl.value, "10");

  // セッター呼び出し回数を観測し、同じ値なら再代入しないことを確かめる
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
  const checkProto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!;
  let valueWrites = 0;
  let checkedWrites = 0;
  Object.defineProperty(inputEl, "value", {
    configurable: true,
    get: () => proto.get!.call(inputEl),
    set: v => { valueWrites++; proto.set!.call(inputEl, v); },
  });
  Object.defineProperty(checkEl, "checked", {
    configurable: true,
    get: () => checkProto.get!.call(checkEl),
    set: v => { checkedWrites++; checkProto.set!.call(checkEl, v); },
  });

  click(place.querySelector("#same")!);
  assert.equal(valueWrites, 0);
  assert.equal(checkedWrites, 0);
  click(place.querySelector("#change")!);
  assert.equal(inputEl.value, "xyz");
  assert.equal(checkEl.checked, true);
  assert.equal(rangeEl.value, "25");
  assert.equal(valueWrites, 1);
  assert.equal(checkedWrites, 1);
  click(place.querySelector("#clear")!);
  assert.equal(inputEl.value, "");
  assert.equal(checkEl.checked, false);
  assert.equal(rangeEl.value, "0");
});

test("checkbox の value は固定属性として同期し、file の value は空文字だけ許す", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ id: "a", file: "" }, {
      next: st => ({ ...st, id: "b" }),
      clear: st => ({ ...st, file: "" }),
      badFile: st => ({ ...st, file: "secret.txt" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "cb", type: "checkbox", value: state.bind.id }),
      jsx("input", { id: "f", type: "file", value: state.bind.file }),
      jsx("button", { id: "next", onclick: actions.next }),
      jsx("button", { id: "bad", onclick: actions.badFile }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const cb = place.querySelector("#cb") as HTMLInputElement;
  assert.equal(cb.getAttribute("value"), "a");
  click(place.querySelector("#next")!);
  assert.equal(cb.getAttribute("value"), "b");

  const BadFile = (): StanzaDefinition => {
    const [state] = defineState({ file: "nope.txt" }, {});
    return { view: html(jsx("input", { type: "file", value: state.bind.file })) };
  };
  assert.throws(() => mount(BadFile, host()), /<input type="file"> の value には空文字/);
});

test("select の value と textarea の中身 / value は差分プロパティ同期で、option 動的追加にも追従する", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState(
      {
        selected: "a",
        options: [{ id: "a", label: "A" }],
        body: "本文1",
      },
      {
        addAndPick: st => ({
          ...st,
          options: [...st.options, { id: "b", label: "B" }],
          selected: "b",
        }),
        pickLater: st => ({ ...st, selected: "c" }),
        arriveLater: st => ({ ...st, options: [...st.options, { id: "c", label: "C" }] }),
        editBody: st => ({ ...st, body: "本文2" }),
      },
    );
    const options = defineEach(state, st => st.options, o => o.id);
    return { view: html(jsx("div", { children: [
      jsx("select", { value: state.bind.selected, children: options.map(o => jsx("option", { value: o.bind.id, children: o.bind.label })) }),
      jsx("textarea", { id: "ta1", children: state.bind.body }),
      jsx("textarea", { id: "ta2", value: state.bind.body }),
      jsx("button", { id: "ab", onclick: actions.addAndPick }),
      jsx("button", { id: "pl", onclick: actions.pickLater }),
      jsx("button", { id: "al", onclick: actions.arriveLater }),
      jsx("button", { id: "eb", onclick: actions.editBody }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const select = place.querySelector("select") as HTMLSelectElement;
  const ta1 = place.querySelector("#ta1") as HTMLTextAreaElement;
  const ta2 = place.querySelector("#ta2") as HTMLTextAreaElement;
  assert.equal(select.value, "a");
  assert.equal(select.hasAttribute("value"), false);
  assert.equal(ta1.value, "本文1");
  assert.equal(ta2.value, "本文1");

  click(place.querySelector("#ab")!);
  assert.equal(select.value, "b");
  click(place.querySelector("#pl")!);
  assert.equal(select.value, "");
  click(place.querySelector("#al")!);
  assert.equal(select.value, "c");
  click(place.querySelector("#eb")!);
  assert.equal(ta1.value, "本文2");
  assert.equal(ta2.value, "本文2");

  assert.throws(() => mount((): StanzaDefinition => ({ view: html(jsx("select", { value: "a" })) }), host()), /select.*value には束縛/);
  assert.throws(() => mount((): StanzaDefinition => {
    const [state] = defineState({ body: "x" }, {});
    return { view: html(jsx("textarea", { value: state.bind.body, children: "x" })) };
  }, host()), /value 束縛と子要素は同時に書けません/);
});

test("Binding.map / when は属性・テキスト・present・子 props・行の束縛で使える", () => {
  let childRenders = 0;
  const Badge = (props: Props<{ on: boolean }>): StanzaDefinition => {
    return {
      view: html(jsx("span", { class: "badge", "data-enabled": props.bind.on.when("true"), children: props.bind.on.when("ON", "OFF") })),
      connect: () => { childRenders++; },
    };
  };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState(
      {
        count: 0,
        active: false,
        cursor: "r1",
        rows: [
          { id: "r1", done: false },
          { id: "r2", done: true },
        ],
      },
      {
        bump: st => ({ ...st, count: st.count + 1 }),
        toggle: st => ({ ...st, active: !st.active }),
        pick2: st => ({ ...st, cursor: "r2" }),
      },
    );
    const rows = defineEach(state, st => st.rows, r => r.id);
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.count.map(n => `${n}件`) }),
      jsx("p", {
        id: "flag",
        "data-active": state.bind.active.when(""),
        "aria-invalid": state.bind.active.when("true"),
        "aria-label": state.bind.active.when("隠す", "表示"),
        present: state.bind.count.map(n => n > 0).not().not(),
      }),
      jsx(Badge, { on: state.bind.count.map(n => n > 0) }),
      jsx("ul", { children: rows.map(row => jsx("li", {
        "data-selected": row.bind.id.is(state.bind.cursor).when(""),
        "data-done": row.bind.done.when(""),
      })) }),
      jsx("button", { id: "bump", onclick: actions.bump }),
      jsx("button", { id: "toggle", onclick: actions.toggle }),
      jsx("button", { id: "pick2", onclick: actions.pick2 }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "0件");
  assert.equal(place.querySelector("#flag"), null);
  assert.equal(place.querySelector(".badge")?.hasAttribute("data-enabled"), false);
  assert.equal(text(place, ".badge"), "OFF");
  const lis = place.querySelectorAll("li");
  assert.equal(lis[0]!.getAttribute("data-selected"), "");
  assert.equal(lis[1]!.hasAttribute("data-selected"), false);
  assert.equal(lis[0]!.hasAttribute("data-done"), false);
  assert.equal(lis[1]!.getAttribute("data-done"), "");

  click(place.querySelector("#bump")!);
  assert.equal(text(place, "output"), "1件");
  const flag = place.querySelector("#flag")!;
  assert.equal(flag.hasAttribute("data-active"), false);
  assert.equal(flag.hasAttribute("aria-invalid"), false);
  assert.equal(flag.getAttribute("aria-label"), "表示");
  assert.equal(place.querySelector(".badge")?.getAttribute("data-enabled"), "true");
  assert.equal(text(place, ".badge"), "ON");
  assert.equal(childRenders, 1);

  click(place.querySelector("#toggle")!);
  assert.equal(flag.getAttribute("data-active"), "");
  assert.equal(flag.getAttribute("aria-invalid"), "true");
  assert.equal(flag.getAttribute("aria-label"), "隠す");

  click(place.querySelector("#pick2")!);
  assert.equal(lis[0]!.hasAttribute("data-selected"), false);
  assert.equal(lis[1]!.getAttribute("data-selected"), "");
});

test("defineEach 行内の select value は row.each の動的 option 追加にも追従する", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState(
      {
        groups: [
          { id: "g1", picked: "b", options: [{ id: "a", label: "A" }] },
        ],
      },
      {
        arrive: st => ({
          groups: st.groups.map(g => ({ ...g, options: [...g.options, { id: "b", label: "B" }] })),
        }),
      },
    );
    const groups = defineEach(state, st => st.groups, g => g.id);
    return { view: html(jsx("div", { children: [
      jsx("div", { class: "groups", children: groups.map(group => jsx("label", { children: [
        jsx("select", {
          value: group.bind.picked,
          children: group.each(g => g.options, o => o.id).map(o => jsx("option", { value: o.bind.id, children: o.bind.label })),
        }),
      ] })) }),
      jsx("button", { id: "arrive", onclick: actions.arrive }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const select = place.querySelector("select") as HTMLSelectElement;
  assert.equal(select.value, "");
  click(place.querySelector("#arrive")!);
  assert.equal(select.value, "b");
});

test("select 配下で present により option が後から追加されても value が再同期される", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ v: "b", hasB: false }, { showB: st => ({ ...st, hasB: true }) });
    return { view: html(jsx("div", { children: [
      jsx("select", { value: state.bind.v, children: [
        jsx("option", { value: "a", children: "A" }),
        jsx("option", { present: state.bind.hasB, value: "b", children: "B" }),
      ] }),
      jsx("button", { onclick: actions.showB }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const select = place.querySelector("select") as HTMLSelectElement;
  assert.equal(select.value, "");
  click(place.querySelector("button")!);
  assert.equal(select.value, "b");
});

test("select / textarea に value={undefined} を渡しても無害に無視される", () => {
  const S = (): StanzaDefinition => ({
    view: html(jsx("div", { children: [
      jsx("select", { value: undefined, children: jsx("option", { value: "a", children: "A" }) }),
      jsx("textarea", { value: undefined }),
    ] })),
  });
  const place = host();
  assert.doesNotThrow(() => track(mount(S, place)));
});

test("Binding.map / when は ActionRef.with と style カスタムプロパティにも使える", () => {
  const log: number[] = [];
  const S = (): StanzaDefinition => {
    const x = defineName("x");
    const [state, actions] = defineState({ n: 2, on: false }, {
      record: (st, value: number) => { log.push(value); return { ...st, on: !st.on }; },
    });
    return {
      view: html(jsx("div", { children: [
        jsx("span", { style: { [`--${x}`]: state.bind.on.when(1, 0) } }),
        jsx("button", { onclick: actions.record.with(state.bind.n.map(n => n * 10)), children: "go" }),
      ] })),
      style: css`@property --${x} { syntax: "<number>"; inherits: false; initial-value: 0; }`,
    };
  };
  const place = host();
  track(mount(S, place));
  const span = place.querySelector("span") as HTMLElement;
  const prop = span.style[0]!;
  assert.equal(span.style.getPropertyValue(prop), "0");
  click(place.querySelector("button")!);
  assert.deepEqual(log, [20]);
  assert.equal(span.style.getPropertyValue(prop), "1");
});
