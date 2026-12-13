// 対象:src/runtime/each.ts。一覧の並べ替えが moveBefore を使う経路(領域をまたぐ抜けの補い)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, defineState, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

test("一覧の並べ替えは、moveBefore がある環境ではそれで動かし、並びは同じになる", () => {
  const moves: string[] = [];
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
  proto.moveBefore = function (this: Element, node: Node, child: Node | null) {
    moves.push(node.textContent ?? "");
    this.insertBefore(node, child);
  };
  try {
    let set!: (ids: string[]) => void;
    const S = (): StanzaDefinition => {
      const [state, actions] = defineState({ ids: ["a", "b", "c"] }, { set: (_st, ids: string[]) => ({ ids }) });
      const rows = defineEach(state, st => st.ids.map(id => ({ id })), i => i.id);
      return {
        view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.id })) })),
        connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
      };
    };
    const place = host();
    track(mount(S, place));
    const [a, , c] = [...place.querySelectorAll("li")];
    set(["c", "b", "a"]);
    assert.deepEqual([...place.querySelectorAll("li")].map(li => li.textContent), ["c", "b", "a"]);
    assert.equal(place.querySelectorAll("li")[0], c);
    assert.equal(place.querySelectorAll("li")[2], a);
    assert.ok(moves.length > 0, "moveBefore が使われていない");
    assert.ok(moves.every(m => ["a", "b", "c"].includes(m)), `動かした行が行ではない: ${JSON.stringify(moves)}`);
  } finally {
    delete proto.moveBefore;
  }
});

// ---- 並べ替えても、行の中の選択範囲とフォーカスを保つ(CodeMirror を島に置いた行。log.md「CodeMirror を島に置いた」) ----

/** 行に contenteditable の段落と入力欄を持つ一覧。set で並びを変える */
const editableRows = () => {
  let set!: (ids: string[]) => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ ids: ["a", "b"] }, { set: (_st, ids: string[]) => ({ ids }) });
    const rows = defineEach(state, st => st.ids.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: [jsx("p", { contenteditable: "true", children: row.bind.id }), jsx("input", {})] })) })),
      connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
    };
  };
  const place = host();
  track(mount(S, place));
  return { place, set: (ids: string[]) => set(ids) };
};

test("並べ替え:選択を持つ行は動かさず周りを動かすので、moveBefore が選択を崩さない", () => {
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
  const moved: Node[] = [];
  // Chromium の moveBefore は、動かした行の中にあった選択を親の要素の位置に寄せる。それを真似る
  proto.moveBefore = function (this: Element, node: Node, child: Node | null) {
    moved.push(node);
    this.insertBefore(node, child);
    if (node.contains(document.getSelection()!.anchorNode)) document.getSelection()!.collapse(this, 0);
  };
  try {
    const { place, set } = editableRows();
    const [a, b] = [...place.querySelectorAll("li")];
    const text = b!.querySelector("p")!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 1, text, 1);
    set(["b", "a"]);
    assert.equal(place.querySelector("li p")!.firstChild, text, "選択のある行が先頭にない");
    assert.deepEqual(moved, [a], "選択のある行ではなく、もう一方の行を動かす");
    const selection = document.getSelection()!;
    assert.equal(selection.anchorNode, text);
    assert.equal(selection.anchorOffset, 1);
  } finally {
    delete proto.moveBefore;
  }
});

test("並べ替え:moveBefore のない環境(insertBefore)でも、フォーカスを持つ行は動かさないので、フォーカスが残る", () => {
  const { place, set } = editableRows();
  const input = place.querySelectorAll("li")[1]!.querySelector("input")!;
  input.focus();
  assert.equal(document.activeElement, input);
  // insertBefore で外すとフォーカスが外れる環境を真似る
  const insertBefore = Element.prototype.insertBefore;
  Element.prototype.insertBefore = function <T extends Node>(this: Element, node: T, child: Node | null): T {
    if (node instanceof Element && node.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    return insertBefore.call(this, node, child) as T;
  };
  try {
    set(["b", "a"]);
  } finally {
    Element.prototype.insertBefore = insertBefore;
  }
  assert.equal(place.querySelector("li input"), input, "動かした行が先頭にない");
  assert.equal(document.activeElement, input);
});

test("並べ替え:選択とフォーカスが行の外にあれば、触らない", () => {
  const { place, set } = editableRows();
  const outside = host();
  const field = document.createElement("input");
  outside.append(field);
  field.focus();
  set(["b", "a"]);
  assert.deepEqual([...place.querySelectorAll("li p")].map(p => p.textContent), ["b", "a"]);
  assert.equal(document.activeElement, field);
});

// ---- 相対順が変わらない行は動かさない(W44) ----

/** キーの一覧。moves に、moveBefore と insertBefore で動かした既存の行のキーを記録する */
const keyedRows = (initial: string[]) => {
  let set!: (ids: string[]) => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ ids: initial }, { set: (_st, ids: string[]) => ({ ids }) });
    const rows = defineEach(state, st => st.ids.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: [jsx("span", { children: row.bind.id }), jsx("input", {})] })) })),
      connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
    };
  };
  const place = host();
  track(mount(S, place));
  const observer = new MutationObserver(() => {});
  const list = place.querySelector("ul")!;
  const elements = new Map([...list.querySelectorAll("li")].map(li => [li.textContent!, li]));
  return {
    place,
    elements,
    /** 並びを変え、動いた既存の行(新しく作った行は除く)のキーを返す */
    set(ids: string[]) {
      const moves: string[] = [];
      observer.observe(list, { childList: true });
      set(ids);
      for (const r of observer.takeRecords()) for (const n of r.addedNodes) if (n instanceof Element && elements.has(n.getAttribute("data-key")!)) moves.push(n.getAttribute("data-key")!);
      observer.disconnect();
      return moves;
    },
    texts: () => [...place.querySelectorAll("li")].map(li => li.textContent),
  };
};

for (const [name, after] of [["先頭", ["b", "c", "d"]], ["途中", ["a", "c", "d"]], ["末尾", ["a", "b", "c"]], ["先頭と末尾", ["b", "c"]]] as const) {
  test(`削除(${name}):残る行は同じ要素のまま、1 つも動かない`, () => {
    const list = keyedRows(["a", "b", "c", "d"]);
    const moved = list.set([...after]);
    assert.deepEqual(list.texts(), after);
    assert.deepEqual(moved, []);
    for (const key of after) assert.equal(list.place.querySelector(`li[data-key="${key}"]`), list.elements.get(key));
  });
}

test("並べ替えでは、順の変わらない最長の行を残し、それ以外だけ動かす", () => {
  const list = keyedRows(["a", "b", "c", "d"]);
  assert.deepEqual(list.set(["b", "c", "d", "a"]), ["a"]);
  assert.deepEqual(list.texts(), ["b", "c", "d", "a"]);
  assert.deepEqual(list.set(["d", "b", "c", "a"]), ["d"]);
  assert.deepEqual(list.texts(), ["d", "b", "c", "a"]);
  list.set(["a", "b", "c", "d"]);
  assert.deepEqual(list.texts(), ["a", "b", "c", "d"]);
  for (const key of ["a", "b", "c", "d"]) assert.equal(list.place.querySelector(`li[data-key="${key}"]`), list.elements.get(key));
});

test("追加・削除・並べ替えが同時に起きても、指定どおりに並び、残る行は同じ要素", () => {
  const list = keyedRows(["a", "b", "c", "d", "e"]);
  list.set(["e", "x", "c", "a", "y"]);
  assert.deepEqual(list.texts(), ["e", "x", "c", "a", "y"]);
  for (const key of ["e", "c", "a"]) assert.equal(list.place.querySelector(`li[data-key="${key}"]`), list.elements.get(key));
});

test("フォーカスを持つ行は、動かす数が増えても動かさず、周りの行を動かす", () => {
  const list = keyedRows(["a", "b", "c", "d"]);
  const input = list.elements.get("a")!.querySelector("input")!;
  input.focus();
  // a を末尾へ。a を動かせば 1 回だが、a を残して b・c・d を前へ動かす
  const moved = list.set(["b", "c", "d", "a"]);
  assert.deepEqual(list.texts(), ["b", "c", "d", "a"]);
  assert.ok(!moved.includes("a"), `フォーカスのある行が動いた: ${JSON.stringify(moved)}`);
  assert.equal(document.activeElement, input);
});

test("フォーカスを持つ行が動かない列のときは、その中で最長の列を残す", () => {
  const list = keyedRows(["a", "b", "c", "d"]);
  list.elements.get("c")!.querySelector("input")!.focus();
  assert.deepEqual(list.set(["b", "c", "d", "a"]), ["a"]);
  assert.deepEqual(list.texts(), ["b", "c", "d", "a"]);
});

test("フォーカスを持つ行を前へ出す並べ替えでも、その行ではなく前にあった行を動かす", () => {
  const list = keyedRows(["a", "b", "c"]);
  const input = list.elements.get("b")!.querySelector("input")!;
  input.focus();
  assert.deepEqual(list.set(["b", "a", "c"]), ["a"]);
  assert.deepEqual(list.texts(), ["b", "a", "c"]);
  assert.equal(document.activeElement, input);
});

// ---- 動かした行の選択を戻しても、フォーカスを奪わない(W45) ----

/**
 * 行に編集領域(段落と、contenteditable=false の部品の入力欄を持つ)、編集できない文字、入力欄、リンクを持つ一覧。
 * a の入力欄にフォーカスし、b の選択を残して [b, a] に並べ替える(フォーカスのある a が固定され、b が動く)
 */
const splitRows = (via: "moveBefore" | "insertBefore", select: (b: Element) => [Node, number]) => {
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
  let set!: (ids: string[]) => void;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ ids: ["a", "b"] }, { set: (_st, ids: string[]) => ({ ids }) });
    const rows = defineEach(state, st => st.ids.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: [
        jsx("div", { class: "editor", contenteditable: "true", children: [
          jsx("p", { children: row.bind.id }),
          jsx("span", { contenteditable: "false", children: [jsx("input", { class: "widget" }), jsx("div", { class: "nested", contenteditable: "true" })] }),
        ] }),
        jsx("span", { class: "plain", children: "plain" }),
        jsx("input", { class: "field" }),
        jsx("a", { href: "#", children: "link" }),
      ] })) })),
      connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
    };
  };
  const place = host();
  track(mount(S, place));
  const [a, b] = [...place.querySelectorAll("li")];
  const field = a!.querySelector("input.field") as HTMLInputElement;
  field.focus();
  const [node, offset] = select(b!);
  document.getSelection()!.setBaseAndExtent(node, offset, node, offset);
  // Chromium の moveBefore と同じく、動かした行の中にあった選択を親の位置に寄せる。insertBefore でも同じように崩れる場合を真似る
  const original = Element.prototype.insertBefore;
  const displace = (parent: Element, node: Node) => { if (node.contains(document.getSelection()!.anchorNode)) document.getSelection()!.collapse(parent, 0); };
  const moveTo = (ids: string[]) => {
    if (via === "moveBefore") {
      proto.moveBefore = function (this: Element, node: Node, child: Node | null) { original.call(this, node, child); displace(this, node); };
    } else {
      Element.prototype.insertBefore = function <T extends Node>(this: Element, node: T, child: Node | null): T {
        const r = original.call(this, node, child) as T; displace(this, node); return r;
      };
    }
    try {
      set(ids);
    } finally {
      delete proto.moveBefore;
      Element.prototype.insertBefore = original;
    }
  };
  moveTo(["b", "a"]);
  assert.equal(place.querySelector("li"), b, "選択のある行が動いていない");
  return { a: a!, b: b!, field, node, offset, moveTo, editor: b!.querySelector(".editor") as HTMLElement, widget: b!.querySelector("input.widget") as HTMLInputElement, nested: b!.querySelector(".nested") as HTMLElement };
};

const paragraphText = (b: Element): [Node, number] => [b.querySelector("p")!.firstChild!, 1];

for (const via of ["moveBefore", "insertBefore"] as const) {
  test(`${via}:編集領域の選択は、フォーカスが別の行にあればすぐには戻さず、フォーカスを奪わない`, () => {
    const { field, node } = splitRows(via, paragraphText);
    assert.equal(document.activeElement, field);
    assert.notEqual(document.getSelection()!.anchorNode, node);
  });

  test(`${via}:その編集領域に後でフォーカスが戻ると、動かす前の選択に一度だけ戻す`, () => {
    const { editor, node, offset, field } = splitRows(via, paragraphText);
    editor.focus();
    assert.equal(document.getSelection()!.anchorNode, node);
    assert.equal(document.getSelection()!.anchorOffset, offset);
    // 一度戻したら終わり。もう一度出入りしても、そのときの選択を上書きしない
    field.focus();
    document.getSelection()!.setBaseAndExtent(node, 0, node, 0);
    editor.focus();
    assert.equal(document.getSelection()!.anchorOffset, 0);
  });

  test(`${via}:フォーカスが戻る前に編集領域の中の別の位置が選ばれていたら(クリック)、それを残す`, () => {
    const { editor, node } = splitRows(via, paragraphText);
    document.getSelection()!.setBaseAndExtent(node, 0, node, 0);
    editor.focus();
    assert.equal(document.getSelection()!.anchorOffset, 0);
  });

  test(`${via}:フォーカスが戻る前に編集領域の中身が変わっていたら、古い選択に戻さない`, () => {
    const { editor, node } = splitRows(via, paragraphText);
    (node as Text).appendData("!");
    editor.focus();
    assert.notEqual(document.getSelection()!.anchorNode, node);
  });

  test(`${via}:編集領域の中の編集できない部品(ウィジェットの input)がフォーカスを受けても戻さず、編集できる部分が受けたときに戻す`, () => {
    const { editor, widget, node, offset } = splitRows(via, paragraphText);
    widget.focus();
    assert.equal(document.activeElement, widget);
    assert.notEqual(document.getSelection()!.anchorNode, node, "部品のフォーカスで選択を戻した(戻すとフォーカスが編集領域へ移る)");
    editor.focus();
    assert.equal(document.getSelection()!.anchorNode, node);
    assert.equal(document.getSelection()!.anchorOffset, offset);
  });

  test(`${via}:編集領域の中の、編集できない部品の中にある入れ子の編集領域がフォーカスを受けても、外側の選択には戻さない`, () => {
    const { editor, nested, node, offset } = splitRows(via, paragraphText);
    nested.focus();
    assert.equal(document.activeElement, nested);
    assert.notEqual(document.getSelection()!.anchorNode, node, "入れ子の編集領域のフォーカスで外側の選択を戻した");
    editor.focus();
    assert.equal(document.getSelection()!.anchorNode, node);
    assert.equal(document.getSelection()!.anchorOffset, offset);
  });

  test(`${via}:同じ編集領域で控え直したら、前の控えは取り消し、新しい選択に一度だけ戻す`, () => {
    const { editor, node, moveTo } = splitRows(via, paragraphText);
    // 動いた後、編集領域の中の別の位置を選び直し、もう一度動かす(a のフォーカスが固定されるので b が動く)
    document.getSelection()!.setBaseAndExtent(node, 0, node, 0);
    moveTo(["a", "b"]);
    const calls: number[] = [];
    const selection = document.getSelection()!;
    const original = selection.setBaseAndExtent;
    selection.setBaseAndExtent = (...args: Parameters<Selection["setBaseAndExtent"]>) => {
      calls.push(args[1]);
      return original.apply(selection, args);
    };
    try {
      editor.focus();
    } finally {
      delete (selection as unknown as Record<string, unknown>).setBaseAndExtent;
    }
    assert.deepEqual(calls, [0]);
    assert.equal(document.getSelection()!.anchorOffset, 0);
  });

  test(`${via}:編集できない文字の選択は、フォーカスを受けられる要素の外ならすぐ戻し、フォーカスは別の行に残る`, () => {
    const { field, node, offset } = splitRows(via, b => [b.querySelector(".plain")!.firstChild!, 2]);
    assert.equal(document.activeElement, field);
    assert.equal(document.getSelection()!.anchorNode, node);
    assert.equal(document.getSelection()!.anchorOffset, offset);
  });

  test(`${via}:フォーカスを受けられる要素(リンク)の中の文字の選択は、そこにフォーカスがなければ戻さない`, () => {
    const { field, node } = splitRows(via, b => [b.querySelector("a")!.firstChild!, 2]);
    assert.equal(document.activeElement, field);
    assert.notEqual(document.getSelection()!.anchorNode, node);
  });
}
