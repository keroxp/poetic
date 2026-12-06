import assert from "node:assert/strict";
import { test } from "node:test";
import { collectDefs, css, defOf, html, page, stanza, type PropsHandle, type StanzaComponent } from "./define.ts";
import { oneOf, Channel } from "./channel.ts";
import { jsx } from "./jsx-runtime.ts";
import { renderPage } from "./render.ts";

const doc = (...children: unknown[]) => jsx("html", { lang: "ja", children: jsx("body", { children }) });

test("定義関数は { view, style, connect } を返す。ほかの欄や view の欠けはエラーにする", () => {
  const ok = stanza(() => ({ view: html(jsx("p", {})), style: css`p { margin: 0; }`, connect: () => {} }));
  assert.equal(defOf(ok).css.length, 1);
  assert.equal(defOf(ok).connects.length, 1);

  assert.throws(() => defOf(stanza(() => ({}) as never)), /view にはマークアップを渡します/);
  assert.throws(() => defOf(stanza(() => ({ view: () => jsx("p", {}) }) as never)), /view にはマークアップを渡します/);
  assert.throws(() => defOf(stanza(() => ({ html: html(jsx("p", {})) }) as never)), /定義に html は書けません/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), channels: [] }) as never)), /定義に channels は書けません/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), css: css`p {}` }) as never)), /定義に css は書けません.*view、style、connect/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), style: 1 }) as never)), /style には css`…`/);
});

test("ページの view は <html>、スタンザの view は <html> を根にできない", () => {
  assert.throws(() => defOf(page(() => ({ view: html(jsx("div", {})) }))), /<html> 要素 1 つ/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("html", {})) }))), /<html> を根にできるのはページだけ/);
});

test("ID はページから辿った順に振る。同じスタンザは何度置いても 1 つ", () => {
  const Leaf = stanza(() => ({ view: html(jsx("i", {})) }));
  const Mid = stanza(() => ({ view: html(jsx("div", { children: [jsx(Leaf, {}), jsx(Leaf, {})] })) }));
  const Side = stanza(() => ({ view: html(jsx("aside", { children: jsx(Leaf, {}) })) }));
  const root = page(() => ({ view: html(doc(jsx(Mid, {}), jsx(Side, {}))) }));
  const ids = collectDefs(defOf(root));
  assert.deepEqual([...ids.keys()], ["0", "1", "2", "3"]);
  assert.equal(ids.get("1"), defOf(Mid));
  assert.equal(ids.get("2"), defOf(Leaf));
  assert.equal(ids.get("3"), defOf(Side));
  assert.match(renderPage(root).html, /<html lang="ja" data-stanza="0">/);
});

test("view は定義の時点で確定する。自分自身や後ろで定義したスタンザも置ける", () => {
  const Tree: StanzaComponent<any> = stanza(() => ({ view: html(jsx("li", { children: jsx("ul", { children: [jsx(Tree, {}), jsx(Later, {})] }) })) }));
  const Later = stanza(() => ({ view: html(jsx("b", {})) }));
  const ids = collectDefs(defOf(page(() => ({ view: html(doc(jsx(Tree, {}))) }))));
  assert.deepEqual([...ids.values()].map(d => d.kind), ["page", "stanza", "stanza"]);
  assert.equal(ids.get("1"), defOf(Tree));
  assert.equal(ids.get("2"), defOf(Later));
});

test("ref の名前は宣言の順に振る", () => {
  const Two = stanza(({ useRef }) => {
    const a = useRef("input");
    const b = useRef("button");
    return { view: html(jsx("div", { children: [jsx("input", { ref: a }), jsx("button", { ref: b })] })) };
  });
  assert.deepEqual(Object.keys(defOf(Two).refs), ["0", "1"]);
});

test("present:束縛なら出し入れするテンプレートを書き、真偽値ならその場で決める", () => {
  const Card = stanza(() => ({ view: html(jsx("aside", {})) }));
  const root = page(({ useState }) => {
    const [state] = useState({ open: false, tips: true }, {});
    return {
      view: html(doc(
        jsx("ul", { present: state.bind.open, class: "kids" }),
        jsx(Card, { present: state.bind.tips }),
        jsx("p", { present: false, class: "never" }),
        jsx("p", { present: true, class: "always" }),
      )),
    };
  });
  const out = renderPage(root).html;
  // 閉じている要素はテンプレートだけ、開いているスタンザはテンプレートと初期の DOM
  assert.match(out, /<template data-when="0\.open"><ul class="kids" data-when-shown><\/ul><\/template>(?!<ul)/);
  assert.match(out, /<template data-stanza-when="0\.tips"><aside data-stanza="1"><\/aside><\/template><aside data-stanza="1">/);
  assert.doesNotMatch(out, /never/);
  assert.match(out, /<p class="always">/);

  assert.throws(() => jsx("p", { present: "yes" }), /present には真偽値の束縛/);
});

test("props を受け取るスタンザは、置き場所で受け取った値を描く", () => {
  const Title = stanza((_, props: PropsHandle<{ text: string }>) => ({ view: html(jsx("h1", { children: props.bind.text })) }));
  assert.equal(defOf(Title).needs, true);
  const root = page(() => ({ view: html(doc(jsx(Title, { text: "やあ" }))) }));
  assert.match(renderPage(root).html, /<h1[^>]*>やあ<\/h1>/);
});

test("channels に channel.from(state, …) を並べ、<html> に初期値を書き出す", () => {
  const ch = Channel("t", { mode: oneOf(["a", "b"], { default: "a" }) });
  const root = page(({ useState }) => {
    const [state] = useState({ mode: "b" as "a" | "b" }, {});
    return { view: html(doc()), channels: [ch.from(state, st => ({ mode: st.mode }))] };
  });
  assert.match(renderPage(root).html, /<html lang="ja" data-stanza="0" data-t-mode="b">/);

  const twice = page(({ useState }) => {
    const [state] = useState({ mode: "a" as const }, {});
    return { view: html(doc()), channels: [ch.from(state, st => st), ch.from(state, st => st)] };
  });
  assert.throws(() => defOf(twice), /2 回書いています/);
});

test("renderPage はページだけを受け取る(スタンザは型エラー)", () => {
  const S = stanza(() => ({ view: html(jsx("p", {})) }));
  // @ts-expect-error スタンザは Root ではない
  assert.throws(() => renderPage(S), /page\(…\) で作ったページではありません/);
});

test("view は html(…) で包む(包み忘れは型エラー)", () => {
  // @ts-expect-error JSX をそのまま view に渡せない
  const Bare = stanza(() => ({ view: jsx("p", {}) }));
  assert.equal(defOf(Bare).kind, "stanza");
});
