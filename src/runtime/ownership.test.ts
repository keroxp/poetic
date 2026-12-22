// 対象:src/runtime/ownership.ts。所有者の判定:スロットの子要素の所有者と、手書きの静的な HTML を、ルートにマウントしたスタンザが自分のものにしないこと。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, Slot, type Blueprint, defineState, defineRef } from "../index.ts";
import { mountApp, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

// ---- スロットの子要素の所有者 ----

/** ラッパー:自分の ref(frame)を持ち、スロットに class=body を付ける */
function slotPair() {
  const seen: { parent?: Element; frame?: Element; parentBody?: Element } = {};
  const Frame = (): Blueprint => {
    const root = defineRef("section");
    return {
      view: html(jsx("section", { ref: root, class: "frame", children: [jsx("h2", { children: "ラッパー" }), jsx(Slot, { class: "body" })] })),
      connect: ({ use, unsafeElement }) => { seen.frame = unsafeElement(use(root)); },
    };
  };
  const Parent = (): Blueprint => {
    // ラッパーの defineRef と同じ番号になる(どちらも 1 つ目)
    const inner = defineRef("p");
    return {
      view: html(jsx("div", { class: "parent", children: jsx(Frame, { children: jsx("p", { ref: inner, class: "inner", children: "中身" }) }) })),
      connect: ({ use, unsafeElement }) => { seen.parent = unsafeElement(use(inner)); },
    };
  };
  return { Frame, Parent, seen };
}

// ---- ルートにマウントしたスタンザと静的な DOM ----

const Clicker = () => (): Blueprint => {
  const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("p", { children: [jsx("button", { class: "clicker", onclick: actions.inc, children: "+" }), jsx("output", { class: "clicks", children: state.bind.n })] })) };
};

// ---- ルートにマウントしたスタンザが、静的な DOM を自分のものとして扱わない ----

/** <body> に、手書きの静的な要素(data-bind / data-on を持つ)を置く */
function staticBody() {
  document.body.replaceChildren();
  const span = Object.assign(document.createElement("span"), { textContent: "static", id: "title" });
  span.setAttribute("data-bind", "title:0.n");
  const button = Object.assign(document.createElement("button"), { textContent: "手書き", id: "legacy" });
  button.setAttribute("data-on", "click:0.inc");
  document.body.append(span, button);
  return { span, button };
}

const statefulApp = (Child?: ReturnType<typeof Clicker>) => (): Blueprint => {
  const [state, actions] = defineState({ n: 42 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("div", { children: [jsx("output", { class: "n", title: state.bind.n, children: state.bind.n }), jsx("button", { class: "own", onclick: actions.inc, children: "+" }), ...(Child ? [jsx(Child, {})] : [])] })) };
};

/** 手書きの静的な要素に書いた書式が、スタンザ自身の要素の書式と同じであること(書式が変わったらここで落ちて分かる) */
const sameFormat = (own: Element | null, attr: string, written: string) =>
  assert.ok(own?.getAttribute(attr)?.split(" ").includes(written), `内部の書式が変わった: ${attr}=${own?.getAttribute(attr)} に ${written} が無い`);

// ---- インスタンスが初期化や再描画の途中で止まる場合(レビューの指摘) ----

test("Slot:親スタンザはスロットの中の ref を use(ref) で引け、ラッパーは自分の ref を引く(同じ番号でも取り違えない)", () => {
  const { Parent, seen } = slotPair();
  const place = host();
  track(mount(Parent, place));
  assert.equal(seen.parent, place.querySelector(".body .inner"));
  assert.equal(seen.frame, place.querySelector(".frame"));
  assert.notEqual(seen.parent, seen.frame);
});

test("Slot:ラッパーは、スロットの中の ref を use(ref) で引けない(子要素は親スタンザのもの)", () => {
  const Frame = (): Blueprint => {
    const mine = defineRef("p");   // ラッパーの view には p が無い
    return {
      view: html(jsx("section", { children: jsx(Slot, {}) })),
      connect: ({ use }) => { use(mine); },
    };
  };
  const Parent = (): Blueprint => {
    const inner = defineRef("p");
    return { view: html(jsx("div", { children: jsx(Frame, { children: jsx("p", { ref: inner }) }) })) };
  };
  assert.throws(() => mount(Parent, host()), /ref .* の要素が見つかりません/);
});

test("Slot:親スタンザの connect がスロットの子要素を書くと、DOM 変更検査はその違反を親スタンザに数える", async () => {
  const Frame = (): Blueprint => {
    return { view: html(jsx("section", { class: "frame", children: jsx(Slot, {}) })) };
  };
  const Parent = (): Blueprint => {
    const inner = defineRef("p");
    return {
      view: html(jsx("div", { class: "parent", children: jsx(Frame, { children: jsx("p", { ref: inner, children: "中身" }) }) })),
      connect: ({ use, unsafeElement }) => { unsafeElement(use(inner)).setAttribute("data-rogue", "1"); },
    };
  };
  const errors = captureErrors();
  const m = track(mount(Parent, host()));
  await flush();
  assertDev();
  const parentId = m.element.getAttribute("data-stanza")!;
  const frameId = m.element.querySelector(".frame")!.getAttribute("data-stanza")!;
  assert.notEqual(parentId, frameId);
  assert.equal(errors.calls.length, 1);
  assert.equal(devStats().violations[parentId], 1);
  assert.equal(devStats().violations[frameId], undefined);
});

test("<body> にマウントしたスタンザは、自分が描いた <body> 直下の要素のバインディングは書く(静的な要素と区別する前提の確認)", async () => {
  staticBody();
  track(mountApp(statefulApp(), document.body));
  assert.equal(text(document.body, "output.n"), "42");
  assert.equal(document.querySelector("output.n")!.getAttribute("title"), "42");
});

test("<body> にマウントしたスタンザは、手書きの静的な要素の data-bind を自分のものとして書かない", async () => {
  const { span } = staticBody();
  track(mountApp(statefulApp(), document.body));
  sameFormat(document.querySelector("output.n"), "data-bind", span.getAttribute("data-bind")!);
  assert.equal(document.querySelector("output.n")!.getAttribute("title"), "42");
  assert.equal(span.hasAttribute("title"), false);
  assert.equal(span.textContent, "static");
});

test("<body> にマウントしたスタンザは、手書きの静的な要素の data-on を自分のアクションとして動かさない", async () => {
  const { button } = staticBody();
  // click の委譲のリスナーが付くよう、click を持つスタンザを配置する
  track(mountApp(statefulApp(Clicker()), document.body));
  sameFormat(document.querySelector("button.own"), "data-on", button.getAttribute("data-on")!);
  click(document.querySelector("button.own")!);   // 委譲のリスナーが生きていて、書式が通ることの確認
  assert.equal(text(document.body, "output.n"), "43");
  click(button);
  assert.equal(text(document.body, "output.n"), "43");
});

test("手書きの静的な要素に Knockout 風の data-bind=\"text:name\" があっても、mountApp は落ちず、その要素を書き換えない", async () => {
  document.body.replaceChildren();
  const legacy = Object.assign(document.createElement("div"), { textContent: "knockout" });
  legacy.setAttribute("data-bind", "text:name");
  document.body.append(legacy);
  track(mountApp(statefulApp(), document.body));
  assert.equal(legacy.textContent, "knockout");
  assert.deepEqual(legacy.getAttributeNames(), ["data-bind"]);
});

test("<body> にマウントしたスタンザの use(ref) は、手書きの静的な要素の data-ref を拾わない", async () => {
  document.body.replaceChildren();
  let get!: () => Element;
  const App = (): Blueprint => {
    const badge = defineRef("span");
    return {
      view: html(jsx("div", { children: jsx("span", { ref: badge, class: "own-badge", children: "own" }) })),
      connect: ({ use, unsafeElement }) => { get = () => unsafeElement(use(badge)); },
    };
  };
  track(mountApp(App, document.body));
  const own = document.querySelector(".own-badge")!;
  assert.equal(get(), own);
  const stat = Object.assign(document.createElement("span"), { textContent: "static" });
  stat.setAttribute("data-ref", own.getAttribute("data-ref")!);
  document.body.prepend(stat);
  assert.equal(get(), own);
});
