// 対象:src/runtime/bind.ts / values.ts。テキスト・属性・真偽値・focus の束縛と、.is() / .not() の比べる束縛。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { type StanzaDefinition, html, defineState } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("アクションが新しい状態を返すと、テキストの束縛が同期で変わる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+" }),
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
      jsx("button", { onClick: actions.go, children: "go" }),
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
      jsx("button", { id: "a", onClick: actions.none, children: "a" }),
      jsx("button", { id: "b", onClick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onClick: actions.set, children: "c" }),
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
    return { view: html(jsx("div", { children: jsx("button", { title: state.bind.title, tabindex: state.bind.tab, onClick: actions.next, children: "x" }) })) };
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
      jsx("button", { onClick: actions.toggle, children: "t" }),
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
      jsx("button", { id: "a", onClick: actions.none, children: "a" }),
      jsx("button", { id: "b", onClick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onClick: actions.set, children: "c" }),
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
      jsx("button", { id: "go", onClick: actions.go, children: "g" }),
      jsx("button", { id: "none", onClick: actions.none, children: "n" }),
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
      jsx("button", { onClick: actions.zero, children: "z" }),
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
      jsx("button", { id: "bad", onClick: actions.bad, children: "b" }),
      jsx("button", { id: "good", onClick: actions.good, children: "g" }),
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
      jsx("button", { onClick: actions.add.with(state.bind.n), children: "add" }),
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
      jsx("button", { id: "img", onClick: actions.toImage, children: "i" }),
      jsx("button", { id: "doc", onClick: actions.toDoc, children: "d" }),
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
      jsx("button", { onClick: actions.toggle, children: "t" }),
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
      jsx("button", { id: "r", onClick: actions.rename, children: "r" }),
      jsx("button", { id: "g", onClick: actions.grow, children: "g" }),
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

test("focus の束縛が false から true になると、その要素へフォーカスが移る", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ on: false }, { on: () => ({ on: true }), off: () => ({ on: false }) });
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "f", focus: state.bind.on }),
      jsx("button", { id: "on", onClick: actions.on, children: "on" }),
      jsx("button", { id: "off", onClick: actions.off, children: "off" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("#f") as HTMLElement;
  assert.notEqual(document.activeElement, el);
  assert.equal(el.hasAttribute("focus"), false);
  click(place.querySelector("#on")!);
  assert.equal(document.activeElement, el);
  // true→true(新しい参照)では動かさない
  const onBtn = place.querySelector("#on") as HTMLElement;
  onBtn.focus();
  assert.equal(document.activeElement, onBtn);
  click(onBtn);
  assert.equal(document.activeElement, onBtn);
  // false に戻しても動かさない。再び false→true で戻る
  click(place.querySelector("#off")!);
  assert.equal(document.activeElement, onBtn);
  click(onBtn);
  assert.equal(document.activeElement, el);
});

test("focus の束縛が最初から true でも、最初の描画ではフォーカスを動かさない", () => {
  const S = (): StanzaDefinition => {
    const [state] = defineState({ on: true }, { x: st => st });
    return { view: html(jsx("div", { children: jsx("input", { id: "f", focus: state.bind.on }) })) };
  };
  const place = host();
  track(mount(S, place));
  assert.notEqual(document.activeElement, place.querySelector("#f"));
});

test("すでに中にフォーカスがあれば、focus の束縛でも動かさない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ on: false }, { on: () => ({ on: true }) });
    return { view: html(jsx("div", { id: "box", tabindex: -1, focus: state.bind.on, children: [
      jsx("input", { id: "inner" }),
      jsx("button", { onClick: actions.on, children: "on" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const inner = place.querySelector("#inner") as HTMLElement;
  inner.focus();
  assert.equal(document.activeElement, inner);
  click(place.querySelector("button")!);
  assert.equal(document.activeElement, inner);
});

test("aria-* / data-* の真偽値が、実行時に true から false に戻ると \"false\" になる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ on: true }, { off: () => ({ on: false }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "aria-expanded": state.bind.on, "data-open": state.bind.on, children: "p" }),
      jsx("button", { onClick: actions.off, children: "x" }),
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
