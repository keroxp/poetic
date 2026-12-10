// 対象:src/runtime/root.ts。createRoot:根の引き継ぎ、stop、静的な HTML を触らないこと。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { createChannel, type FolioDefinition, html, oneOf, px, type StanzaDefinition, bool, type Props as PropsHandle, defineState, defineEach } from "../index.ts";
import { createRoot } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const label = (text: string) => (): StanzaDefinition => ({ view: html(jsx("p", { class: "label", children: text })) });
const withDiv = (id: string) => {
  const el = document.createElement("div");
  el.id = id;
  document.body.append(el);
  return el;
};
const body = (...children: unknown[]) => jsx("body", { children });
const folioOf = (...children: unknown[]) => (): FolioDefinition => ({ kind: "folio", view: html(body(...children)) });

// ---- チャネル ----

const layout = createChannel("lay", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
  dense: bool({ default: false }),
});
const layoutApp = () => (): FolioDefinition => {
  const [state, actions] = defineState({ mode: "list" as "list" | "grid", gap: 8, dense: false }, {
    grid: st => ({ ...st, mode: "grid" as const }),
    gap: st => ({ ...st, gap: 100 }),
    dense: st => ({ ...st, dense: true }),
  });
  return {
    kind: "folio",
    view: html(body(jsx("button", { id: "grid", onClick: actions.grid }), jsx("button", { id: "dense", onClick: actions.dense }),
      jsx("button", { id: "gap", onClick: actions.gap }))),
    channels: [layout.from(state, st => ({ mode: st.mode, gap: st.gap, dense: st.dense }))],
  };
};

// ---- CSS ----

// ---- 定義域の外 ----
// 起動時の値は renderFolio で整形されて例外になり、rootElement は設定されない。次の createRoot は通る

// ---- 配置の境界と開発時の見張り ----

test("根の直下の子は、<body> の末尾に足される", () => {
  const first = document.createElement("header");
  document.body.append(first);
  track(createRoot(folioOf(jsx(label("A"), {}), jsx("section", { id: "s" })), document.body));
  const kids = [...document.body.children];
  assert.equal(kids[0], first);
  assert.deepEqual(kids.slice(1).map(k => k.localName), ["p", "section"]);
  assert.equal(document.body.querySelector("p")?.textContent, "A");
});

test("createRoot は根の要素を新しく作らず、渡した <body> のまま引き継ぐ", () => {
  const root = track(createRoot(folioOf(), document.body));
  assert.equal(root.element, document.body);
  assert.equal(document.querySelectorAll("body").length, 1);
});

test("<html> を根にするフォリオは document.documentElement で起動でき、mount で <body> の中に置ける", () => {
  const a = withDiv("a");
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("html", {})) };
  };
  const root = track(createRoot(App, document.documentElement));
  assert.equal(root.element, document.documentElement);
  root.mount(label("H"), a);
  assert.equal(a.textContent, "H");
});

test("根のタグが合わないと例外になり、根は使われない", () => {
  assert.throws(() => createRoot(folioOf(), document.documentElement), /根は <body> なので.*document\.body.*渡されたのは <html>/);
  assert.throws(() => createRoot(folioOf(), host("main")), /渡されたのは <main>/);
  const Html = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("html", {})) };
  };
  assert.throws(() => createRoot(Html, document.body), /根は <html> なので.*document\.documentElement.*渡されたのは <body>/);
  track(createRoot(folioOf(), document.body));
});

test("createRoot にスタンザを渡すと例外になる", () => {
  assert.throws(() => createRoot(label("x") as never, document.body), /kind: "folio" を返すフォリオ/);
});

test("createRoot を 2 回呼ぶと、2 回目は例外になり、1 つ目は動き続ける", () => {
  const Counter = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc })] })) };
  };
  const a = withDiv("a");
  track(createRoot(folioOf(), document.body)).mount(Counter, a);
  assert.throws(() => createRoot(folioOf(), document.body), /ルートは文書に 1 つです/);
  assert.equal(document.body.hasAttribute("data-stanza"), true);
  click(a.querySelector("button")!);
  assert.equal(a.querySelector("output")?.textContent, "1");
});

test("stop すると、置いたものが外れ、静的な要素は残り、再度 createRoot できる", () => {
  const a = withDiv("a");
  const fixed = document.createElement("header");
  fixed.textContent = "静的";
  document.body.prepend(fixed);
  const App = () => folioOf(jsx(label("A"), {}), jsx(label("tail"), {}));
  const root = track(createRoot(App(), document.body));
  assert.equal(document.querySelectorAll("p.label").length, 2);
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
  assert.equal(a.childNodes.length, 0);
  assert.equal(a.parentElement, document.body);
  assert.equal(fixed.textContent, "静的");
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  track(createRoot(App(), document.body));
  assert.equal(document.querySelectorAll("p.label").length, 2);
});

test("stop を 2 回呼んでも壊れない", () => {
  const root = track(createRoot(folioOf(jsx(label("x"), {})), document.body));
  root.stop();
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
  track(createRoot(folioOf(), document.body));
});

test("stop した後は、外れた要素を文書に戻しても、置いたスタンザの操作が効かない(abort される)", () => {
  const Counter = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc })] })) };
  };
  const root = track(createRoot(folioOf(jsx(Counter, {})), document.body));
  const button = document.querySelector("button")!;
  const output = document.querySelector("output")!;
  click(button);
  assert.equal(output.textContent, "1");
  root.stop();
  const stanzaRoot = button.parentElement!;
  assert.equal(stanzaRoot.isConnected, false);
  assert.equal(stanzaRoot.hasAttribute("data-stanza"), true);
  document.body.append(stanzaRoot);
  assert.equal(button.isConnected, true);
  click(button);
  assert.equal(output.textContent, "1");
});

test("フォリオが管理しない静的な HTML は、起動しても操作しても変わらない", async () => {
  document.body.innerHTML = `<header id="h" class="x">見出し</header><main><div id="a"></div></main><footer>脚注</footer>`;
  const before = document.body.innerHTML;
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { kind: "folio", view: html(body(jsx("button", { onClick: actions.inc, children: state.bind.n }))) };
  };
  const errors = captureErrors();
  const root = track(createRoot(App, document.body));
  const staticParts = () => ["header", "footer"].map(t => document.querySelector(t)!.outerHTML);
  assert.deepEqual(staticParts(), ['<header id="h" class="x">見出し</header>', "<footer>脚注</footer>"]);
  click(document.querySelector("button")!);
  await flush();
  assert.deepEqual(staticParts(), ['<header id="h" class="x">見出し</header>', "<footer>脚注</footer>"]);
  assert.equal(document.querySelector("main")?.children.length, 1);
  assert.equal(errors.calls.length, 0);
  root.stop();
  assert.equal(document.body.innerHTML, before);
});

test("静的な要素を手で書き換えても、開発時の見張りは何も言わない", async () => {
  document.body.innerHTML = `<header id="h">見出し</header><div id="a"></div>`;
  const errors = captureErrors();
  track(createRoot(folioOf(jsx(label("x"), {})), document.body));
  assertDev();
  document.querySelector("#h")!.setAttribute("data-hand", "1");
  document.querySelector("#h")!.textContent = "手書き";
  document.body.append(document.createElement("aside"));
  await flush();
  assert.equal(errors.calls.length, 0);
});

test("フォリオの props を持たない状態と操作は、根の直下のスタンザに props で渡せる", () => {
  const Item = (props: PropsHandle<{ n: number; inc: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onClick: props.inc, children: props.bind.n })) };
  };
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    return { kind: "folio", view: html(body(jsx(Item, { n: state.bind.n, inc: actions.inc }))) };
  };
  track(createRoot(App, document.body));
  const button = document.querySelector("button")!;
  assert.equal(button.textContent, "3");
  click(button);
  assert.equal(button.textContent, "4");
});

test("mount の置き先に元から子があっても残り、置いたものは末尾に足され、フォリオの stop で外れるのは置いたものだけ", () => {
  const a = withDiv("a");
  a.innerHTML = "<i>前</i>";
  const root = track(createRoot(folioOf(), document.body));
  root.mount(label("new"), a);
  assert.deepEqual([...a.children].map(c => c.localName), ["i", "p"]);
  root.stop();
  assert.deepEqual([...a.children].map(c => c.localName), ["i"]);
});

test("<html> 根のフォリオで、根の直下に書いた子は <html> の末尾に足される", () => {
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("html", { children: jsx(label("H"), {}) })) };
  };
  const root = track(createRoot(App, document.documentElement));
  assert.equal(document.documentElement.lastElementChild?.localName, "p");
  assert.equal(document.documentElement.lastElementChild?.textContent, "H");
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
});

test("根の直下に置いた素の要素を手で書き換えると、開発時の見張りが報告する", async () => {
  const errors = captureErrors();
  track(createRoot(folioOf(jsx("section", { id: "plain" })), document.body));
  assertDev();
  document.querySelector("#plain")!.setAttribute("data-hand", "1");
  await flush();
  assert.ok(errors.calls.length >= 1);
});

test("stop した後は、外れた要素を文書に戻して書き換えても、開発時の見張りは黙る", async () => {
  const errors = captureErrors();
  const root = track(createRoot(folioOf(jsx("section", { id: "plain" })), document.body));
  assertDev();
  const section = document.querySelector("#plain")!;
  root.stop();
  document.body.append(section);
  section.setAttribute("data-hand", "1");
  await flush();
  assert.equal(errors.calls.length, 0);
});

test("チャネルが書く <html> の属性を手で書き換えると報告され、チャネル以外の <html> の属性では黙る", async () => {
  const errors = captureErrors();
  track(createRoot(layoutApp(), document.body));
  assertDev();
  document.documentElement.setAttribute("lang", "ja");
  await flush();
  assert.equal(errors.calls.length, 0);
  document.documentElement.setAttribute("data-lay-mode", "grid");
  await flush();
  assert.ok(errors.calls.length >= 1);
});

// ---- 根の直下に、後から置かれる要素(present) ----

/** 根の直下に、present で出し入れする要素・スタンザと、それを開閉するボタンを書いたフォリオ */
const lateApp = (wrap: (...children: unknown[]) => unknown) => {
  const Child = (): StanzaDefinition => {
    const [state, actions] = defineState({ c: 0 }, { inc: st => ({ c: st.c + 1 }) });
    return { view: html(jsx("button", { class: "child", onClick: actions.inc, children: state.bind.c })) };
  };
  return (): FolioDefinition => {
    const [state, actions] = defineState({ open: false, n: 0, items: [{ id: "a" }] }, {
      toggle: st => ({ ...st, open: !st.open }),
      inc: st => ({ ...st, n: st.n + 1 }),
      add: st => ({ ...st, items: [...st.items, { id: "b" }] }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    return {
      kind: "folio",
      view: html(body(wrap(
        jsx("button", { class: "toggle", onClick: actions.toggle, children: "開閉" }),
        jsx("button", { class: "add", onClick: actions.add, children: "足す" }),
        jsx("section", { present: state.bind.open, class: "late", children: [
          jsx("output", { children: state.bind.n }),
          jsx("button", { class: "inc", onClick: actions.inc, children: "+" }),
          jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.id })) }),
          jsx(Child, {}),
        ] }),
        jsx(Child, { present: state.bind.open }),
      ))),
    };
  };
};

for (const [where, wrap, setup] of [
  ["根の直下", (...children: unknown[]) => children, () => {}],
] as const) {
  test(`${where}に present で後から置いた要素は、フォリオのものとして束縛・操作・一覧・子のスタンザが動く`, () => {
    setup();
    track(createRoot(lateApp(wrap), document.body));
    const q = (selector: string) => document.querySelector(selector);
    assert.equal(q(".late"), null);
    click(q(".toggle")!);
    assert.equal(q(".late output")!.textContent, "0");
    click(q(".late .inc")!);
    assert.equal(q(".late output")!.textContent, "1");
    click(q(".add")!);
    assert.deepEqual([...document.querySelectorAll(".late li")].map(li => li.textContent), ["a", "b"]);
    // 置いた要素の中に固定で書いた子と、present で置いた子のスタンザ(それぞれ自分の状態)
    const children = [...document.querySelectorAll(".child")];
    assert.equal(children.length, 2);
    click(children[0]!);
    assert.deepEqual(children.map(el => el.textContent), ["1", "0"]);
    click(children[1]!);
    assert.deepEqual(children.map(el => el.textContent), ["1", "1"]);
    // 閉じると外れ、もう一度開くと初期値から
    click(q(".toggle")!);
    assert.equal(q(".late"), null);
    assert.equal(document.querySelectorAll(".child").length, 0);
    click(q(".toggle")!);
    assert.deepEqual([...document.querySelectorAll(".child")].map(el => el.textContent), ["0", "0"]);
    assert.equal(q(".late output")!.textContent, "1");   // フォリオの状態は残る
  });

  test(`${where}に present で後から置いた要素とスタンザは、stop で外れる`, () => {
    setup();
    const root = createRoot(lateApp(wrap), document.body);
    click(document.querySelector(".toggle")!);
    assert.equal(document.querySelectorAll(".late, .child").length, 3);
    root.stop();
    assert.equal(document.querySelectorAll(".late, .child, .toggle, template").length, 0);
  });

  test(`${where}に present で後から置いた要素への、描き直し以外の書き込みを見張りが数える`, async () => {
    setup();
    track(createRoot(lateApp(wrap), document.body));
    assertDev();
    click(document.querySelector(".toggle")!);
    await flush();
    const errors = captureErrors();
    document.querySelector(".late")!.setAttribute("title", "手書き");
    await flush();
    assert.equal(errors.calls.length, 1);
    assert.match(String(errors.calls[0]![0]), /描き直し以外で DOM が変わりました/);
  });
}
