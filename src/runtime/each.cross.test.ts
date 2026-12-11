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

test("並べ替え:moveBefore が行の中の選択範囲を崩しても、動かす前の選択に戻す", () => {
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
  // Chromium の moveBefore は、動かした行の中にあった選択を親の要素の位置に寄せる。それを真似る
  proto.moveBefore = function (this: Element, node: Node, child: Node | null) {
    this.insertBefore(node, child);
    document.getSelection()!.collapse(this, 0);
  };
  try {
    const { place, set } = editableRows();
    const text = place.querySelectorAll("li")[1]!.querySelector("p")!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 1, text, 1);
    set(["b", "a"]);
    assert.equal(place.querySelector("li p")!.firstChild, text, "動かした行が先頭にない");
    const selection = document.getSelection()!;
    assert.equal(selection.anchorNode, text);
    assert.equal(selection.anchorOffset, 1);
  } finally {
    delete proto.moveBefore;
  }
});

test("並べ替え:moveBefore のない環境(insertBefore)でも、行の中にあったフォーカスを戻す", () => {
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
