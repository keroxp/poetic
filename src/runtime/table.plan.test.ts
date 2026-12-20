// 対象:src/runtime/table.ts
// 起動の段取り(registerRoot)と行の段取り(registerRow)。定義ごとに 1 回だけ探して書き留め、2 回目からは位置をたどる。
// 2 回目以降の起動・行が、探して作ったときと同じに描かれ、同じに動くかを確かめる。
// testing/dom.ts を最初に import する

import { click, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, Slot, type Props, defineState, defineEach, defineInitial } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

test("差し込み口の中身が置き場所ごとに違っても、同じスタンザの 2 つ目からの起動は自分の束縛と子を正しく引く", () => {
  const started: string[] = [];
  const Badge = (props: Props<{ label: string }>): StanzaDefinition => ({
    view: html(jsx("b", { children: props.bind.label })),
    connect: ({ use }) => { started.push(use(props).label); },
  });
  const control = { setPanel: [] as ((title: string) => void)[], setOuter: (_n: number) => {} };
  const Panel = (props: Props<{ name: string }>): StanzaDefinition => {
    const [state, actions] = defineState({ title: "", open: false }, { set: (s, title: string) => ({ ...s, title, open: true }) });
    return {
      view: html(jsx("section", { children: [
        jsx("h2", { children: state.bind.title }),
        jsx("div", { class: "body", children: jsx(Slot, {}) }),
        jsx(Badge, { label: props.bind.name }),
        jsx("p", { present: state.bind.open, children: state.bind.title }),
      ] })),
      connect: ({ use }) => { const a = use(actions); control.setPanel.push(title => a.set(title)); },
    };
  };
  const Page = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1 }, { set: (_s, n: number) => ({ n }) });
    return {
      view: html(jsx("div", { children: [
        jsx(Panel, { name: "一", children: jsx("span", { class: "a", children: state.bind.n }) }),
        // 2 つ目は中身の要素の数も入れ子も違う(子のスタンザも置く)
        jsx(Panel, { name: "二", children: [jsx("i", { children: "前" }), jsx("ul", { children: jsx("li", { children: jsx("em", { class: "b", children: state.bind.n }) }) }), jsx(Badge, { label: "中" })] }),
        jsx(Panel, { name: "三" }),
      ] })),
      connect: ({ use }) => { const a = use(actions); control.setOuter = n => a.set(n); },
    };
  };
  const m = track(mount(Page, host()));
  assert.deepEqual(started.sort(), ["一", "三", "中", "二"]);
  const panels = [...m.element.querySelectorAll("section")];
  assert.deepEqual(panels.map(p => p.querySelector(":scope > b")!.textContent), ["一", "二", "三"]);
  control.setPanel.forEach((set, i) => set(`題${i}`));
  assert.deepEqual(panels.map(p => p.querySelector("h2")!.textContent), ["題0", "題1", "題2"]);
  assert.deepEqual(panels.map(p => p.querySelector(":scope > p")?.textContent), ["題0", "題1", "題2"]);
  control.setOuter(5);
  assert.equal(m.element.querySelector(".a")!.textContent, "5");
  assert.equal(m.element.querySelector(".b")!.textContent, "5");
});

test("行のスタンザの起動は 2 行目からも、初期値・present・is・操作が 1 行目と同じに動く", () => {
  const picked: string[] = [];
  const Row = (props: Props<{ id: string; label: string; done: boolean; current: string; pick: (id: string) => void }>): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: s => ({ n: s.n + 1 }) });
    const done = defineInitial(props, p => p.done);
    return {
      view: html(jsx("li", { "data-active": props.bind.id.is(props.bind.current), children: [
        jsx("input", { type: "checkbox", checked: done }),
        jsx("span", { children: props.bind.label }),
        jsx("output", { children: state.bind.n }),
        jsx("button", { class: "inc", onclick: actions.inc, children: "+" }),
        jsx("button", { class: "pick", onclick: props.pick.with(props.bind.id), children: "選ぶ" }),
        jsx("em", { present: props.bind.done, children: "済" }),
      ] })),
    };
  };
  const control = { set: (_i: { id: string; label: string; done: boolean }[]) => {}, select: (_id: string) => {} };
  const List = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [] as { id: string; label: string; done: boolean }[], current: "" }, {
      set: (s, items: { id: string; label: string; done: boolean }[]) => ({ ...s, items }),
      select: (s, current: string) => ({ ...s, current }),
      pick: (s, id: string) => { picked.push(id); return s; },
    });
    const rows = defineEach(state, s => s.items, i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx(Row, { id: row.bind.id, label: row.bind.label, done: row.bind.done, current: state.bind.current, pick: actions.pick })) })),
      connect: ({ use }) => { const a = use(actions); control.set = items => a.set(items); control.select = id => a.select(id); },
    };
  };
  const m = track(mount(List, host()));
  control.set([{ id: "a", label: "A", done: true }, { id: "b", label: "B", done: false }, { id: "c", label: "C", done: true }]);
  const lis = () => [...m.element.querySelectorAll("li")];
  assert.deepEqual(lis().map(li => [(li.querySelector("input") as HTMLInputElement).checked, li.querySelector("span")!.textContent, li.querySelector("em")?.textContent ?? ""]),
    [[true, "A", "済"], [false, "B", ""], [true, "C", "済"]]);
  click(lis()[2]!.querySelector(".inc")!);
  click(lis()[2]!.querySelector(".inc")!);
  click(lis()[1]!.querySelector(".pick")!);
  assert.deepEqual(lis().map(li => li.querySelector("output")!.textContent), ["0", "0", "2"]);
  assert.deepEqual(picked, ["b"]);
  control.select("c");
  assert.deepEqual(lis().map(li => li.getAttribute("data-active")), ["false", "false", "true"]);
  control.set([{ id: "a", label: "A", done: false }, { id: "b", label: "B2", done: true }, { id: "c", label: "C", done: true }]);
  assert.deepEqual(lis().map(li => [li.querySelector("span")!.textContent, li.querySelector("em")?.textContent ?? ""]), [["A", ""], ["B2", "済"], ["C", "済"]]);
});
