import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionRef, Binding, collectDefs, css, defOf, html, type FolioDefinition, type StanzaDefinition, createStore, type PropsHandle, defineState, defineRef, defineDerived, defineEach, defineName, defineTask, defineStore } from "./define.ts";
import { oneOf, createChannel } from "./channel.ts";
import { jsx, type JSX } from "./jsx-runtime.ts";
import { renderFolio, renderStanza, toHTML, type Rendered } from "./render.ts";

/** フォリオの根:既存の <body> を引き継ぎ、#app にまとめて置く */
const doc = (...children: unknown[]) => jsx("body", { children });
/** 置き場所に描いたマークアップ */
const markup = (rendered: Rendered) => rendered.mounts.map(m => toHTML(m.nodes)).join("");
/** スタンザを 1 つ置いたページを描く */
const place = (S: unknown) => markup(renderFolio((): FolioDefinition => ({ kind: "folio", view: html(doc(jsx(S, {}))) })));

test("定義関数は { view, style, connect } を返す。ほかの欄や view の欠けはエラーにする", () => {
  const ok = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`p { margin: 0; }`, connect: () => {} };
  };
  assert.equal(defOf(ok).css.length, 1);
  assert.equal(defOf(ok).connects.length, 1);

  assert.throws(() => defOf((): StanzaDefinition => ({}) as never), /view にはマークアップを渡します/);
  assert.throws(() => defOf((): StanzaDefinition => ({ view: () => jsx("p", {}) }) as never), /view にはマークアップを渡します/);
  assert.throws(() => defOf((): StanzaDefinition => ({ html: html(jsx("p", {})) }) as never), /定義に html は書けません/);
  assert.throws(() => defOf((): StanzaDefinition => ({ view: html(jsx("p", {})), css: css`p {}` }) as never), /定義に css は書けません.*view、style、connect\)/);
  assert.throws(() => defOf((): StanzaDefinition => ({ view: html(jsx("p", {})), style: 1 }) as never), /style には css`…`/);
});

test("フォリオの根は <html> / <body> で、属性は書けない。スタンザの根にはできない", () => {
  const Folio = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("html", {})) };
  };
  assert.equal(defOf(Folio).kind, "folio");
  assert.equal(defOf((): FolioDefinition => ({ kind: "folio", view: html(jsx("body", {})) })).kind, "folio");
  assert.equal(renderFolio((): FolioDefinition => ({ kind: "folio", view: html(jsx("body", {})) })).mounts.length, 0);
  assert.throws(() => defOf((): FolioDefinition => ({ kind: "folio", view: html(jsx("body", { class: "x" })) })), /属性を書けません/);
  assert.throws(() => defOf((): FolioDefinition => ({ kind: "folio", view: html(jsx("main", {})) })), /根を <html> か <body> 1 つにします/);
  assert.throws(() => defOf((): StanzaDefinition => ({ view: html(jsx("body", {})) })), /kind: "folio" を返すフォリオ/);
  // <html> / <body> は根の位置だけ。フォリオは置けず、mount もできない
  assert.throws(() => place((): StanzaDefinition => ({ view: html(jsx("div", { children: jsx("body", {}) })) })), /<body> はフォリオの根にだけ/);
  // フォリオは JSX に置くと型エラーになり、実行時も定義を辿ると例外になる
  // @ts-expect-error FolioComponent は JSX の要素型ではない
  const asTag: JSX.ElementType = Folio;
  void asTag;
  assert.throws(() => place(Folio), /フォリオは JSX に置けません/);
  assert.throws(() => renderStanza(defOf(Folio)), /フォリオは mount できません/);
  // @ts-expect-error スタンザは FolioComponent ではない
  assert.throws(() => renderFolio((): StanzaDefinition => ({ view: html(jsx("p", {})) })), /フォリオではありません/);
});

test("根の直下の子は、書いた順に根の末尾に足す。ルートが持つ要素も置ける", () => {
  const A = (): StanzaDefinition => {
    return { view: html(jsx("aside", {})) };
  };
  const B = (): StanzaDefinition => {
    return { view: html(jsx("nav", {})) };
  };
  const r = renderFolio((): FolioDefinition => ({ kind: "folio", view: html(jsx("body", { children: [
    jsx("header", { children: "見出し" }),
    jsx(A, {}),
    jsx(B, {}),
    jsx("p", { children: "本文" }),
  ] })) }));
  assert.deepEqual(r.mounts.map(m => toHTML(m.nodes)), [
    '<header>見出し</header><aside data-stanza="1"></aside><nav data-stanza="2"></nav><p>本文</p>',
  ]);
});

test("mount のテンプレート:置き場所の値なしで 1 回だけ描き、ID は既にあるものに続ける", () => {
  const Title = (props: PropsHandle<{ text: string }>): StanzaDefinition => {
    const [state] = defineState({ n: 3 }, {});
    return { view: html(jsx("h1", { children: [jsx("b", { children: props.bind.text }), jsx("i", { children: state.bind.n })] })), style: css`b { color: red; }` };
  };
  const ids = collectDefs(defOf((): FolioDefinition => ({ kind: "folio", view: html(doc()) })));
  collectDefs(defOf(Title), ids);
  assert.equal(defOf(Title).id, "1");
  const r = renderStanza(defOf(Title));
  assert.equal(toHTML(r.mounts[0]!.nodes), '<h1 data-stanza="1"><b data-bind="#text:n.text"></b><i data-bind="#text:0.n">3</i></h1>');
  assert.match(r.css, /@scope \(\[data-stanza="1"\]\)/);
});

test("ID はルートから辿った順に振る。同じスタンザは何度置いても 1 つ", () => {
  const Leaf = (): StanzaDefinition => {
    return { view: html(jsx("i", {})) };
  };
  const Mid = (): StanzaDefinition => {
    return { view: html(jsx("div", { children: [jsx(Leaf, {}), jsx(Leaf, {})] })) };
  };
  const Side = (): StanzaDefinition => {
    return { view: html(jsx("aside", { children: jsx(Leaf, {}) })) };
  };
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(doc(jsx(Mid, {}), jsx(Side, {}))) };
  };
  const ids = collectDefs(defOf(App));
  assert.deepEqual([...ids.keys()], ["0", "1", "2", "3"]);
  assert.equal(ids.get("1"), defOf(Mid));
  assert.equal(ids.get("2"), defOf(Leaf));
  assert.equal(ids.get("3"), defOf(Side));
  assert.match(markup(renderFolio(App)), /^<div data-stanza="1">/);
});

test("view は定義の時点で確定する。自分自身や後ろで定義したスタンザも置ける", () => {
  const Tree = (): StanzaDefinition => {
    return { view: html(jsx("li", { children: jsx("ul", { children: [jsx(Tree, {}), jsx(Later, {})] }) })) };
  };
  const Later = (): StanzaDefinition => {
    return { view: html(jsx("b", {})) };
  };
  const ids = collectDefs(defOf((): FolioDefinition => ({ kind: "folio", view: html(doc(jsx(Tree, {}))) })));
  assert.deepEqual([...ids.values()].map(d => d.kind), ["folio", "stanza", "stanza"]);
  assert.equal(ids.get("1"), defOf(Tree));
  assert.equal(ids.get("2"), defOf(Later));
});

test("ref の名前は宣言の順に振る", () => {
  const Two = (): StanzaDefinition => {
    const a = defineRef("input");
    const b = defineRef("button");
    return { view: html(jsx("div", { children: [jsx("input", { ref: a }), jsx("button", { ref: b })] })) };
  };
  assert.deepEqual(Object.keys(defOf(Two).refs), ["0", "1"]);
});

test("present:束縛なら出し入れするテンプレートを書き、真偽値ならその場で決める", () => {
  const Card = (): StanzaDefinition => {
    return { view: html(jsx("aside", {})) };
  };
  const App = (): FolioDefinition => {
    const [state] = defineState({ open: false, tips: true }, {});
    return {
      kind: "folio",
      view: html(doc(
        jsx("ul", { present: state.bind.open, class: "kids" }),
        jsx(Card, { present: state.bind.tips }),
        jsx("p", { present: false, class: "never" }),
        jsx("p", { present: true, class: "always" }),
      )),
    };
  };
  const out = markup(renderFolio(App));
  // 閉じている要素はテンプレートだけ、開いているスタンザはテンプレートと初期の DOM
  assert.match(out, /<template data-when="0\.open"><ul class="kids" data-when-shown><\/ul><\/template>(?!<ul)/);
  assert.match(out, /<template data-stanza-when="0\.tips"><aside data-stanza="1"><\/aside><\/template><aside data-stanza="1">/);
  assert.doesNotMatch(out, /never/);
  assert.match(out, /<p class="always">/);

  assert.throws(() => jsx("p", { present: "yes" }), /present には真偽値の束縛/);
});

test("props を受け取るスタンザは、置き場所で受け取った値を描く", () => {
  const Title = (props: PropsHandle<{ text: string }>): StanzaDefinition => {
    return { view: html(jsx("h1", { children: props.bind.text })) };
  };
  assert.equal(defOf(Title).needs, true);
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(doc(jsx(Title, { text: "やあ" }))) };
  };
  assert.match(markup(renderFolio(App)), /<h1[^>]*>やあ<\/h1>/);
});

test("フォリオは channels に channel.from(state, …) を並べ、<html> に初期値を書き出す。ほかのスタンザは書けない", () => {
  const ch = createChannel("t", { mode: oneOf(["a", "b"], { default: "a" }) });
  const App = (): FolioDefinition => {
    const [state] = defineState({ mode: "b" as "a" | "b" }, {});
    return { kind: "folio", view: html(doc()), channels: [ch.from(state, st => ({ mode: st.mode }))] };
  };
  assert.equal(renderFolio(App).rootAttrs.get("data-t-mode"), "b");

  const twice = (): FolioDefinition => {
    const [state] = defineState({ mode: "a" as const }, {});
    return { kind: "folio", view: html(doc()), channels: [ch.from(state, st => st), ch.from(state, st => st)] };
  };
  assert.throws(() => defOf(twice), /2 回書いています/);

  const leaf = (): StanzaDefinition => {
    const [state] = defineState({ mode: "a" as const }, {});
    // @ts-expect-error channels はフォリオだけの欄
    return { view: html(jsx("p", {})), channels: [ch.from(state, st => st)] };
  };
  assert.throws(() => defOf(leaf), /channels はフォリオだけが書けます/);
});

test("根が <body> のフォリオでは body を :scope で指す。<html> が根なら body を指せる", () => {
  const onBody = (): FolioDefinition => {
    return { kind: "folio", view: html(doc()), style: css`body { margin: 0; }` };
  };
  assert.throws(() => renderFolio(onBody), /フォリオの根の要素は :scope で指します/);
  assert.match(renderFolio((): FolioDefinition => ({ kind: "folio", view: html(doc()), style: css`:scope { margin: 0; }` })).css, /:scope \{ margin: 0; \}/);
  const onHtml = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("html", {})), style: css`body { margin: 0; }` };
  };
  assert.match(renderFolio(onHtml).css, /body \{ margin: 0; \}/);
});

test("view は html(…) で包む(包み忘れは型エラー)", () => {
  const Bare = (): StanzaDefinition => {
    // @ts-expect-error JSX をそのまま view に渡せない
    return { view: jsx("p", {}) };
  };
  assert.equal(defOf(Bare).kind, "stanza");
});

test("defineName は衝突しない名前を返し、スタンザの大域の at-rule は defineName の名前に限る", () => {
  const A = (): StanzaDefinition => {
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
  const B = (): StanzaDefinition => {
    return { view: html(jsx("p", {})), style: css`@keyframes ${defineName("spin")} { to { rotate: 1turn } }` };
  };
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(doc(jsx(A, {}), jsx(B, {}))) };
  };
  const out = renderFolio(App).css;
  const names = [...out.matchAll(/@keyframes (spin-\d+)/g)].map(m => m[1]);
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
  assert.match(out, /@property --angle-\d+/);

  const literal = (style: string) => (): FolioDefinition => ({ kind: "folio", view: html(doc(jsx((): StanzaDefinition => ({ view: html(jsx("p", {})), style: style as never }), {}))) });
  assert.throws(() => renderFolio(literal("@keyframes spin { to { rotate: 1turn } }")), /@keyframes の名前「spin」は大域です.*defineName/);
  assert.throws(() => renderFolio(literal("@-webkit-keyframes spin { to { rotate: 1turn } }")), /@keyframes/);
  assert.throws(() => renderFolio(literal("@property --x { syntax: '<length>'; inherits: false; initial-value: 0px; }")), /@property の名前「x」/);
  assert.throws(() => renderFolio(literal('@font-face { font-family: "Brand"; src: local(Arial); }')), /@font-face の名前「Brand」/);
  // コメントの中は見ない
  assert.doesNotThrow(() => renderFolio(literal("/* @keyframes spin */ :scope { margin: 0; }")));
  // フォリオは直書きしてよい
  const pageLevel = (): FolioDefinition => {
    return { kind: "folio", view: html(doc()), style: css`@keyframes fade { to { opacity: 0 } }` };
  };
  assert.match(renderFolio(pageLevel).css, /@keyframes fade/);
  // defineName の引数と、定義関数のあとの呼び出し
  assert.throws(() => defOf((): StanzaDefinition => { defineName("1x"); return { view: html(jsx("p", {})) }; }), /defineName には英数字/);
  let late!: (label: string) => string;
  defOf((): StanzaDefinition => { late = defineName; return { view: html(jsx("p", {})) }; });
  assert.throws(() => late("x"), /defineName は定義関数の中で/);
});

test("<style> と <script> の中身は書けない(style 属性と同じ安全策)。中身のない <script src> は書ける", () => {
  const inside = (child: unknown) => (): StanzaDefinition => {
    const [state] = defineState({ css: ".a > b { color: red }" }, {});
    return { view: html(jsx("div", { children: typeof child === "function" ? child(state) : child })) };
  };
  assert.throws(() => place(inside((st: { bind: { css: unknown } }) => jsx("style", { children: st.bind.css }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("style", { children: ".a { color: red }" }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("script", { children: "alert(1)" }))), /<script> の中身は書けません.*connect/);
  assert.match(place(inside(jsx("script", { type: "module", src: "/x.js" }))), /<script type="module" src="\/x.js"><\/script>/);
});

test("名前付きの引数:.with({ … }) は束縛と定数を混ぜて data-on に書き出す", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ id: "a", mode: "pin" as "pin" | "preview" }, {
      open: (st, arg: { id: string; mode: "pin" | "preview"; count?: number }) => ({ ...st, id: arg.id, mode: arg.mode }),
    });
    return { view: html(jsx("button", { onClick: actions.open.with({ id: state.bind.id, mode: "preview", count: 2 }) })) };
  };
  const out = place(S);
  const encoded = /data-on="click:0\.open=([^"]+)"/.exec(out)![1]!;
  assert.deepEqual(JSON.parse(decodeURIComponent(encoded)), { id: { b: "0.id" }, mode: { v: "preview" }, count: { v: 2 } });
  assert.ok(!/\s/.test(encoded));

  assert.throws(() => defOf((): StanzaDefinition => {
    const [, actions] = defineState({}, { go: (st, _: { x: object }) => st });
    return { view: html(jsx("button", { onClick: actions.go.with({ x: {} as never }) })) };
  }), /書けるのは、束縛か、文字列・数値・真偽値・null/);

  const CheckActionFields = (): StanzaDefinition => {
    const [, actions] = defineState({ n: 1 }, { go: (st, _: { id: string }) => st });
    // @ts-expect-error 欄の型が違う
    void actions.go.with({ id: 1 });
    // @ts-expect-error ない欄
    void actions.go.with({ id: "a", extra: 1 });
    return { view: html(jsx("p", {})) };
  };
  void CheckActionFields;
});

test("defineState を複数書いて同じ名前のアクションがあっても、data-on は自分の状態の番号で書き分ける", () => {
  const S = (): StanzaDefinition => {
    const [, a] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    const [, b] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [jsx("button", { onClick: a.toggle }), jsx("button", { onClick: b.toggle })] })) };
  };
  const out = place(S);
  assert.match(out, /data-on="click:0\.toggle"/);
  assert.match(out, /data-on="click:1\.toggle"/);
});

test("defineTask は操作と状態(pending、error)を宣言し、マークアップに書ける", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ body: "", id: "a" }, { loaded: (st, body: string) => ({ ...st, body }) });
    const load = defineTask(async (id: string) => `body of ${id}`, { mode: "replace", done: actions.loaded });
    const send = defineTask(async () => 1, { mode: "drop" });
    return { view: html(jsx("div", { children: [
      jsx("button", { onClick: load.run.with(state.bind.id), disabled: load.bind.pending }),
      jsx("button", { onClick: send.run }),
      jsx("p", { children: load.bind.error }),
    ] })) };
  };
  const out = place(S);
  assert.match(out, /data-on="click:\$task1"/);
  assert.match(out, /data-bind="disabled:1\.pending"/);
  assert.equal(defOf(S).tasks.length, 2);
  assert.equal(defOf(S).tasks[0]!.done, "0.loaded");

  assert.throws(() => defOf((): StanzaDefinition => { defineTask(async () => 1, { mode: "later" as never }); return { view: html(jsx("p", {})) }; }), /mode は replace、queue、drop/);
  assert.throws(() => defOf((): StanzaDefinition => {
    const [state, actions] = defineState({ id: "a" }, { loaded: (st, _: string) => st });
    defineTask(async () => "x", { done: actions.loaded.with(state.bind.id) as never });
    return { view: html(jsx("p", {})) };
  }), /自分のアクションか、受け取った関数/);

  const CheckTaskActions = (): StanzaDefinition => {
    const [, actions] = defineState({ n: 0 }, { set: (st, n: number) => ({ n }) });
    // @ts-expect-error done の引数の型が結果と違う
    defineTask(async () => "x", { done: actions.set });
    const t = defineTask(async (id: string) => id);
    // @ts-expect-error 引数の要る操作は、そのままでは引数なしの操作にならない(.with が要る)
    const bare: ActionRef<[]> = t.run;
    void bare;
    return { view: html(jsx("p", {})) };
  };
  void CheckTaskActions;
});

test("ストア:フォリオが stores で提供し、どの深さのスタンザも defineStore で束縛と操作を書く", () => {
  const editor = createStore<{ title: string; dirty: boolean; items: { id: string; text: string }[] }, { save(): void; open(id: string): void }>("editor");
  const Status = (): StanzaDefinition => {
    const ed = defineStore(editor);
    const rows = defineEach(ed, st => st.items, item => item.id);
    const view = defineDerived(ed, st => ({ count: st.items.length }));
    return { view: html(jsx("footer", { children: [
      jsx("span", { children: ed.bind.title }),
      jsx("b", { present: ed.bind.dirty, children: "未保存" }),
      jsx("i", { children: view.bind.count }),
      jsx("button", { onClick: ed.actions.save }),
      jsx("ul", { children: rows.map(row => jsx("li", { onClick: ed.actions.open.with(row.bind.id), children: row.bind.text })) }),
    ] })) };
  };
  const Button = (props: PropsHandle<{ go: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onClick: props.go })) };
  };
  const Middle = (): StanzaDefinition => {
    const ed = defineStore(editor);
    return { view: html(jsx("div", { children: [jsx(Status, {}), jsx(Button, { go: ed.actions.save })] })) };
  };
  const App = (): FolioDefinition => {
    const [state, actions] = defineState({ title: "a", dirty: false, items: [] as { id: string; text: string }[] }, {
      save: st => ({ ...st, dirty: false }),
      open: (st, id: string) => ({ ...st, title: id }),
    });
    return { kind: "folio", view: html(doc(jsx(Middle, {}))), stores: [editor.from(state, actions)] };
  };
  const out = markup(renderFolio(App));
  // 値は実行時に決まるので、テンプレートには場所だけを書く
  assert.match(out, /<span data-bind="#text:s0\.title"><\/span>/);
  assert.match(out, /<template data-when="s0\.dirty"><b data-when-shown>未保存<\/b><\/template>/);
  assert.match(out, /data-on="click:\^0\.save"/);
  assert.match(out, /<template data-each="0"><li data-on="click:\^0\.open=r0\.id" data-bind="#text:r0\.text"><\/li><\/template><\/ul>/);
  assert.match(out, /data-stanza-needs="\{&quot;go&quot;:\{&quot;store&quot;:&quot;0\.save&quot;\}\}"/);
  assert.equal(defOf(App).provides.length, 1);
  assert.equal(defOf(Status).stores[0], editor);

  // 型:契約と合わない状態・アクション、ない欄、引数の型の違い
  const CheckStoreProvide = (): FolioDefinition => {
    const [state, actions] = defineState({ title: 1 }, { save: st => st });
    // @ts-expect-error 状態の型が契約と違う(title が数値、ほかの欄がない)
    void editor.from(state, actions);
    return { kind: "folio", view: html(jsx("body", {})) };
  };
  const CheckStoreRead = (): StanzaDefinition => {
    const ed = defineStore(editor);
    // @ts-expect-error ない欄
    void ed.bind.nope;
    // @ts-expect-error 引数の型が違う
    void ed.actions.open.with({ id: 1 } as never as Binding<number>);
    return { view: html(jsx("p", {})) };
  };
  void CheckStoreProvide;
  void CheckStoreRead;
  // stores はフォリオだけ。スタンザに書くと型エラー(実行時も例外)
  // @ts-expect-error stores はフォリオだけの欄
  assert.throws(() => defOf((): StanzaDefinition => ({ view: html(jsx("p", {})), stores: [] })), /stores はフォリオ/);
  assert.throws(() => defOf((): FolioDefinition => {
    const [state, actions] = defineState({ title: "", dirty: false, items: [] }, { save: st => st, open: (st, _: string) => st });
    return { kind: "folio", view: html(jsx("body", {})), stores: [editor.from(state, actions), editor.from(state, actions)] };
  }), /2 回書いています/);
  assert.throws(() => defOf((): StanzaDefinition => { defineStore(editor); defineStore(editor); return { view: html(jsx("p", {})) }; }), /2 回 defineStore/);
  assert.throws(() => createStore("1x"), /英数字とハイフン/);
});
