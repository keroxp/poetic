import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionRef, Binding, collectDefs, css, defOf, html, type Blueprint, createStore, type PropsHandle, defineState, defineRef, defineDerived, defineEach, defineName, defineTask, defineStore } from "./define.ts";
import { jsx } from "./jsx-runtime.ts";
import { renderStanza, toHTML, type Rendered } from "./render.ts";
import { renderChildren } from "./testing/render.ts";

/** テストの配置箇所になるスタンザのルート要素 */
const doc = (...children: unknown[]) => jsx("div", { children });
/** 配置箇所に描いたマークアップ */
const markup = (rendered: Rendered) => rendered.mounts.map(m => toHTML(m.nodes)).join("");
/** スタンザを 1 つ配置したページを描く */
const place = (S: unknown) => markup(renderChildren((): Blueprint => ({ view: html(doc(jsx(S, {}))) })));

test("スタンザは { view, style, connect } を返す。ほかのフィールドや view の欠けはエラーにする", () => {
  const ok = (): Blueprint => {
    return { view: html(jsx("p", {})), style: css`p { margin: 0; }`, connect: () => {} };
  };
  assert.equal(defOf(ok).css.length, 1);
  assert.equal(defOf(ok).connects.length, 1);

  assert.throws(() => defOf((): Blueprint => ({}) as never), /view にはマークアップを渡します/);
  assert.throws(() => defOf((): Blueprint => ({ view: () => jsx("p", {}) }) as never), /view にはマークアップを渡します/);
  assert.throws(() => defOf((): Blueprint => ({ html: html(jsx("p", {})) }) as never), /定義に html は書けません/);
  assert.throws(() => defOf((): Blueprint => ({ view: html(jsx("p", {})), css: css`p {}` }) as never), /定義に css は書けません.*view、style、connect\)/);
  assert.throws(() => defOf((): Blueprint => ({ view: html(jsx("p", {})), style: 1 }) as never), /style には css`…`/);
});

test("ルート要素の直下の子は、書いた順にルート要素の末尾に足す。ルートが持つ要素も配置できる", () => {
  const A = (): Blueprint => {
    return { view: html(jsx("aside", {})) };
  };
  const B = (): Blueprint => {
    return { view: html(jsx("nav", {})) };
  };
  const r = renderChildren((): Blueprint => ({ view: html(jsx("div", { children: [
    jsx("header", { children: "見出し" }),
    jsx(A, {}),
    jsx(B, {}),
    jsx("p", { children: "本文" }),
  ] })) }));
  assert.deepEqual(r.mounts.map(m => toHTML(m.nodes)), [
    '<header>見出し</header><aside data-stanza="1"></aside><nav data-stanza="2"></nav><p>本文</p>',
  ]);
});

test("mount のテンプレート:配置箇所の値なしで 1 回だけ描き、ID は既にあるものに続ける", () => {
  const Title = (props: PropsHandle<{ text: string }>): Blueprint => {
    const [state] = defineState({ n: 3 }, {});
    return { view: html(jsx("h1", { children: [jsx("b", { children: props.bind.text }), jsx("i", { children: state.bind.n })] })), style: css`b { color: red; }` };
  };
  const ids = collectDefs(defOf((): Blueprint => ({ view: html(doc()) })));
  collectDefs(defOf(Title), ids);
  assert.equal(defOf(Title).id, "1");
  const r = renderStanza(defOf(Title));
  assert.equal(toHTML(r.mounts[0]!.nodes), '<h1 data-stanza="1"><b data-bind="#text:n.text"></b><i data-bind="#text:0.n">3</i></h1>');
  assert.match(r.css, /@scope \(\[data-stanza="1"\]\)/);
});

test("ID はルートから辿った順に振る。同じスタンザは何度配置しても 1 つ", () => {
  const Leaf = (): Blueprint => {
    return { view: html(jsx("i", {})) };
  };
  const Mid = (): Blueprint => {
    return { view: html(jsx("div", { children: [jsx(Leaf, {}), jsx(Leaf, {})] })) };
  };
  const Side = (): Blueprint => {
    return { view: html(jsx("aside", { children: jsx(Leaf, {}) })) };
  };
  const App = (): Blueprint => {
    return { view: html(doc(jsx(Mid, {}), jsx(Side, {}))) };
  };
  const ids = collectDefs(defOf(App));
  assert.deepEqual([...ids.keys()], ["0", "1", "2", "3"]);
  assert.equal(ids.get("1"), defOf(Mid));
  assert.equal(ids.get("2"), defOf(Leaf));
  assert.equal(ids.get("3"), defOf(Side));
  assert.match(markup(renderChildren(App)), /^<div data-stanza="1">/);
});

test("view はスタンザの実行時に確定する。自分自身や後ろで定義したスタンザも配置できる", () => {
  const Tree = (): Blueprint => {
    return { view: html(jsx("li", { children: jsx("ul", { children: [jsx(Tree, {}), jsx(Later, {})] }) })) };
  };
  const Later = (): Blueprint => {
    return { view: html(jsx("b", {})) };
  };
  const ids = collectDefs(defOf((): Blueprint => ({ view: html(doc(jsx(Tree, {}))) })));
  assert.equal(ids.size, 3);
  assert.equal(ids.get("1"), defOf(Tree));
  assert.equal(ids.get("2"), defOf(Later));
});

test("ref の名前は宣言の順に振る", () => {
  const Two = (): Blueprint => {
    const a = defineRef("input");
    const b = defineRef("button");
    return { view: html(jsx("div", { children: [jsx("input", { ref: a }), jsx("button", { ref: b })] })) };
  };
  assert.deepEqual(Object.keys(defOf(Two).refs), ["0", "1"]);
});

test("present:バインディングなら出し入れするテンプレートを書き、真偽値ならその場で決める", () => {
  const Card = (): Blueprint => {
    return { view: html(jsx("aside", {})) };
  };
  const App = (): Blueprint => {
    const [state] = defineState({ open: false, tips: true }, {});
    return {
      view: html(doc(
        jsx("ul", { present: state.bind.open, class: "kids" }),
        jsx(Card, { present: state.bind.tips }),
        jsx("p", { present: false, class: "never" }),
        jsx("p", { present: true, class: "always" }),
      )),
    };
  };
  const out = markup(renderChildren(App));
  // 閉じている要素はテンプレートだけ、開いているスタンザはテンプレートと初期の DOM
  assert.match(out, /<template data-when="0\.open"><ul class="kids" data-when-shown><\/ul><\/template>(?!<ul)/);
  assert.match(out, /<template data-stanza-when="0\.tips"><aside data-stanza="1"><\/aside><\/template><aside data-stanza="1">/);
  assert.doesNotMatch(out, /never/);
  assert.match(out, /<p class="always">/);

  assert.throws(() => jsx("p", { present: "yes" }), /present には真偽値のバインディング/);
});

test("props を受け取るスタンザは、配置箇所で受け取った値を描く", () => {
  const Title = (props: PropsHandle<{ text: string }>): Blueprint => {
    return { view: html(jsx("h1", { children: props.bind.text })) };
  };
  assert.equal(defOf(Title).needs, true);
  const App = (): Blueprint => {
    return { view: html(doc(jsx(Title, { text: "やあ" }))) };
  };
  assert.match(markup(renderChildren(App)), /<h1[^>]*>やあ<\/h1>/);
});

test("view は html(…) で包む(包み忘れは型エラー)", () => {
  const Bare = (): Blueprint => {
    // @ts-expect-error JSX をそのまま view に渡せない
    return { view: jsx("p", {}) };
  };
  assert.ok(defOf(Bare).tree);
});

test("defineName は衝突しない名前を返し、スタンザのグローバルな at-rule は defineName の名前に限る", () => {
  const A = (): Blueprint => {
    const spin = defineName("spin");
    const prop = defineName("angle");
    const face = defineName("brand");
    return { view: html(jsx("p", {})), style: css`
      @keyframes ${spin} { to { rotate: 1turn } }
      @property --${prop} { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
      @font-face { font-family: "${face}"; src: local(Arial); }
      :scope { animation: ${spin} 1s; }
      @media (min-width: 1px) { :scope { gap: 1px; } }
    ` };
  };
  const B = (): Blueprint => {
    return { view: html(jsx("p", {})), style: css`@keyframes ${defineName("spin")} { to { rotate: 1turn } }` };
  };
  const App = (): Blueprint => {
    return { view: html(doc(jsx(A, {}), jsx(B, {}))) };
  };
  const out = renderChildren(App).css;
  const names = [...out.matchAll(/@keyframes (spin-\d+)/g)].map(m => m[1]);
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
  assert.match(out, /@property --angle-\d+/);

  const literal = (style: string) => (): Blueprint => ({ view: html(doc(jsx((): Blueprint => ({ view: html(jsx("p", {})), style: style as never }), {}))) });
  assert.throws(() => renderChildren(literal("@keyframes spin { to { rotate: 1turn } }")), /@keyframes の名前「spin」はグローバルです.*defineName/);
  assert.throws(() => renderChildren(literal("@-webkit-keyframes spin { to { rotate: 1turn } }")), /@keyframes/);
  assert.throws(() => renderChildren(literal("@property --x { syntax: '<length>'; inherits: false; initial-value: 0px; }")), /@property の名前「x」/);
  assert.throws(() => renderChildren(literal('@font-face { font-family: "Brand"; src: local(Arial); }')), /@font-face の名前「Brand」/);
  // コメントの中は見ない
  assert.doesNotThrow(() => renderChildren(literal("/* @keyframes spin */ :scope { margin: 0; }")));
  // defineName の引数と、スタンザのあとの呼び出し
  assert.throws(() => defOf((): Blueprint => { defineName("1x"); return { view: html(jsx("p", {})) }; }), /defineName には英数字/);
  let late!: (label: string) => string;
  defOf((): Blueprint => { late = defineName; return { view: html(jsx("p", {})) }; });
  assert.throws(() => late("x"), /defineName はスタンザの中で/);
});

test("<style> と <script> の中身は書けない(style 属性と同じ安全策)。中身のない <script src> は書ける", () => {
  const inside = (child: unknown) => (): Blueprint => {
    const [state] = defineState({ css: ".a > b { color: red }" }, {});
    return { view: html(jsx("div", { children: typeof child === "function" ? child(state) : child })) };
  };
  assert.throws(() => place(inside((st: { bind: { css: unknown } }) => jsx("style", { children: st.bind.css }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("style", { children: ".a { color: red }" }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("script", { children: "alert(1)" }))), /<script> の中身は書けません.*connect/);
  assert.match(place(inside(jsx("script", { type: "module", src: "/x.js" }))), /<script type="module" src="\/x.js"><\/script>/);
});

test("名前付きの引数:.with({ … }) はバインディングと定数を混ぜて data-on に書き出す", () => {
  const S = (): Blueprint => {
    const [state, actions] = defineState({ id: "a", mode: "pin" as "pin" | "preview" }, {
      open: (st, arg: { id: string; mode: "pin" | "preview"; count?: number }) => ({ ...st, id: arg.id, mode: arg.mode }),
    });
    return { view: html(jsx("button", { onclick: actions.open.with({ id: state.bind.id, mode: "preview", count: 2 }) })) };
  };
  const out = place(S);
  const encoded = /data-on="click:0\.open=([^"]+)"/.exec(out)![1]!;
  assert.deepEqual(JSON.parse(decodeURIComponent(encoded)), { id: { b: "0.id" }, mode: { v: "preview" }, count: { v: 2 } });
  assert.ok(!/\s/.test(encoded));

  assert.throws(() => defOf((): Blueprint => {
    const [, actions] = defineState({}, { go: (st, _: { x: object }) => st });
    return { view: html(jsx("button", { onclick: actions.go.with({ x: {} as never }) })) };
  }), /書けるのは、バインディングか、文字列・数値・真偽値・null/);

  const CheckActionFields = (): Blueprint => {
    const [, actions] = defineState({ n: 1 }, { go: (st, _: { id: string }) => st });
    // @ts-expect-error フィールドの型が違う
    void actions.go.with({ id: 1 });
    // @ts-expect-error ないフィールド
    void actions.go.with({ id: "a", extra: 1 });
    return { view: html(jsx("p", {})) };
  };
  void CheckActionFields;
});

test("defineState を複数書いて同じ名前のアクションがあっても、data-on は自分の状態の番号で書き分ける", () => {
  const S = (): Blueprint => {
    const [, a] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    const [, b] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [jsx("button", { onclick: a.toggle }), jsx("button", { onclick: b.toggle })] })) };
  };
  const out = place(S);
  assert.match(out, /data-on="click:0\.toggle"/);
  assert.match(out, /data-on="click:1\.toggle"/);
});

test("defineTask はアクションと状態(pending、error)を宣言し、マークアップに書ける", () => {
  const S = (): Blueprint => {
    const [state, actions] = defineState({ body: "", id: "a" }, { loaded: (st, body: string) => ({ ...st, body }) });
    const load = defineTask(async (id: string) => `body of ${id}`, { mode: "replace", done: actions.loaded });
    const send = defineTask(async () => 1, { mode: "drop" });
    return { view: html(jsx("div", { children: [
      jsx("button", { onclick: load.run.with(state.bind.id), disabled: load.bind.pending }),
      jsx("button", { onclick: send.run }),
      jsx("p", { children: load.bind.error }),
    ] })) };
  };
  const out = place(S);
  assert.match(out, /data-on="click:\$task1"/);
  assert.match(out, /data-bind="disabled:1\.pending"/);
  assert.equal(defOf(S).tasks.length, 2);
  assert.equal(defOf(S).tasks[0]!.done, "0.loaded");

  assert.throws(() => defOf((): Blueprint => { defineTask(async () => 1, { mode: "later" as never }); return { view: html(jsx("p", {})) }; }), /mode は replace、queue、drop/);
  assert.throws(() => defOf((): Blueprint => {
    const [state, actions] = defineState({ id: "a" }, { loaded: (st, _: string) => st });
    defineTask(async () => "x", { done: actions.loaded.with(state.bind.id) as never });
    return { view: html(jsx("p", {})) };
  }), /自分のアクションか、受け取った関数/);

  const CheckTaskActions = (): Blueprint => {
    const [, actions] = defineState({ n: 0 }, { set: (st, n: number) => ({ n }) });
    // @ts-expect-error done の引数の型が結果と違う
    defineTask(async () => "x", { done: actions.set });
    const t = defineTask(async (id: string) => id);
    // @ts-expect-error 引数の要るアクション参照は、そのままでは引数なしのアクション参照にならない(.with が要る)
    const bare: ActionRef<[]> = t.run;
    void bare;
    return { view: html(jsx("p", {})) };
  };
  void CheckTaskActions;
});

test("ストア:どの深さのスタンザも defineStore でバインディングとアクションを書く", () => {
  const editor = createStore({
    initial: { title: "a", dirty: false, items: [] as { id: string; text: string }[] },
    actions: {
      save: st => ({ ...st, dirty: false }),
      open: (st, id: string) => ({ ...st, title: id }),
    },
  });
  const Status = (): Blueprint => {
    const ed = defineStore(editor);
    const rows = defineEach(ed, st => st.items, item => item.id);
    const view = defineDerived(ed, st => ({ count: st.items.length }));
    return { view: html(jsx("footer", { children: [
      jsx("span", { children: ed.bind.title }),
      jsx("b", { present: ed.bind.dirty, children: "未保存" }),
      jsx("i", { children: view.bind.count }),
      jsx("button", { onclick: ed.actions.save }),
      jsx("ul", { children: rows.map(row => jsx("li", { onclick: ed.actions.open.with(row.bind.id), children: row.bind.text })) }),
    ] })) };
  };
  const Button = (props: PropsHandle<{ go: () => void }>): Blueprint => {
    return { view: html(jsx("button", { onclick: props.go })) };
  };
  const Middle = (): Blueprint => {
    const ed = defineStore(editor);
    return { view: html(jsx("div", { children: [jsx(Status, {}), jsx(Button, { go: ed.actions.save })] })) };
  };
  const App = (): Blueprint => ({ view: html(doc(jsx(Middle, {}))) });
  const out = markup(renderChildren(App));
  // 値は実行時に決まるので、テンプレートには場所だけを書く
  assert.match(out, /<span data-bind="#text:s0\.title"><\/span>/);
  assert.match(out, /<template data-when="s0\.dirty"><b data-when-shown>未保存<\/b><\/template>/);
  assert.match(out, /data-on="click:\^0\.save"/);
  assert.match(out, /<template data-each="0"><li data-on="click:\^0\.open=r0\.id" data-bind="#text:r0\.text"><\/li><\/template><\/ul>/);
  assert.match(out, /data-stanza-needs="\{&quot;go&quot;:\{&quot;store&quot;:&quot;0\.save&quot;\}\}"/);
  assert.equal(defOf(Status).stores[0], editor);

  const CheckStoreRead = (): Blueprint => {
    const ed = defineStore(editor);
    // @ts-expect-error ないフィールド
    void ed.bind.nope;
    // @ts-expect-error 引数の型が違う
    void ed.actions.open.with({ id: 1 } as never as Binding<number>);
    return { view: html(jsx("p", {})) };
  };
  void CheckStoreRead;
});
