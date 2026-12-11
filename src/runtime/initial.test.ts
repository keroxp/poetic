// 対象:src/runtime/initial.ts。defineInitial:フォームの欄の初期値を、置いたときに 1 回だけ入れる(W18)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, click, devStats, flush, host, input, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { createStore, defineEach, defineInitial, defineState, defineStore, html, type Props, type StanzaDefinition } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

test("props から計算した初期値を input の value と checked に入れ、props が変わっても書き直さない", async () => {
  const title = live("はじめ");
  const done = live(true);
  const Form = (props: Props<{ title: string; done: boolean }>): StanzaDefinition => {
    const t = defineInitial(props, p => p.title);
    const d = defineInitial(props, p => p.done);
    return { view: html(jsx("form", { children: [jsx("input", { class: "t", value: t }), jsx("input", { class: "d", type: "checkbox", checked: d })] })) };
  };
  const place = host();
  track(mount(Form, place, { props: { title, done } }));
  const t = place.querySelector<HTMLInputElement>("input.t")!;
  const d = place.querySelector<HTMLInputElement>("input.d")!;
  assert.equal(t.value, "はじめ");
  assert.equal(t.getAttribute("value"), "はじめ");   // フォームの reset で戻る値
  assert.equal(d.checked, true);
  assert.equal(d.hasAttribute("checked"), true);
  input(t, "利用者が書いた");
  title.set("後から");
  done.set(false);
  assert.equal(t.value, "利用者が書いた");
  assert.equal(d.checked, true);
  assert.equal(t.getAttribute("value"), "はじめ");
  await flush();
  assertDev();
  assert.deepEqual(devStats().violations, {});   // 初期値の書き込みはランタイムのもの(見張りに数えない)
});

test("状態から計算した初期値を textarea の中身に入れ、状態が変わっても書き直さない", () => {
  let api!: { set(text: string): void };
  const Note = (): StanzaDefinition => {
    const [state, actions] = defineState({ body: "本文" }, { set: (_st, body: string) => ({ body }) });
    const body = defineInitial(state, st => st.body);
    return { view: html(jsx("textarea", { children: body })), connect: ({ use }) => { api = use(actions); } };
  };
  const place = host();
  track(mount(Note, place));
  const area = place.querySelector("textarea")!;
  assert.equal(area.value, "本文");
  assert.equal(area.textContent, "本文");
  api.set("書き換え");
  assert.equal(area.value, "本文");
});

test("ストアから計算した初期値を option の selected に入れる", () => {
  const store = createStore({ initial: { pick: "b" }, actions: {} });
  const Picker = (): StanzaDefinition => {
    const s = defineStore(store);
    const a = defineInitial(s, st => st.pick === "a");
    const b = defineInitial(s, st => st.pick === "b");
    return { view: html(jsx("select", { children: [jsx("option", { value: "a", selected: a, children: "A" }), jsx("option", { value: "b", selected: b, children: "B" })] })) };
  };
  const place = host();
  track(mount(Picker, place));
  assert.equal(place.querySelector("select")!.value, "b");
});

test("行ごとの初期値は行を足したときに入れ、項目や並びが変わっても、利用者が書いた値を残す", () => {
  let api!: { add(text: string): void; rename(id: string, text: string): void; reverse(): void };
  const List = (): StanzaDefinition => {
    const [state, actions] = defineState({ items: [{ id: "1", text: "一" }] }, {
      add: (st, text: string) => ({ items: [...st.items, { id: String(st.items.length + 1), text }] }),
      rename: (st, id: string, text: string) => ({ items: st.items.map(item => (item.id === id ? { ...item, text } : item)) }),
      reverse: st => ({ items: [...st.items].reverse() }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    const text = defineInitial(rows, item => item.text);
    return {
      view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx("input", { value: text }) })) })),
      connect: ({ use }) => { api = use(actions); },
    };
  };
  const place = host();
  track(mount(List, place));
  const first = () => place.querySelector<HTMLInputElement>('[data-key="1"] input')!;
  assert.equal(first().value, "一");
  input(first(), "利用者");
  api.add("二");
  assert.equal(place.querySelector<HTMLInputElement>('[data-key="2"] input')!.value, "二");
  api.rename("1", "名前を変えた");
  api.reverse();
  assert.equal(first().value, "利用者");
  assert.equal([...place.querySelectorAll("li")].map(li => li.getAttribute("data-key")).join(), "2,1");
});

test("present で後から置いた欄には、置いたときの元の値を入れる", () => {
  let api!: { open(): void; close(): void; set(text: string): void };
  const Editor = (): StanzaDefinition => {
    const [state, actions] = defineState({ editing: false, title: "最初" }, {
      open: st => ({ ...st, editing: true }),
      close: st => ({ ...st, editing: false }),
      set: (st, title: string) => ({ ...st, title }),
    });
    const title = defineInitial(state, st => st.title);
    return {
      view: html(jsx("div", { children: jsx("input", { present: state.bind.editing, value: title }) })),
      connect: ({ use }) => { api = use(actions); },
    };
  };
  const place = host();
  track(mount(Editor, place));
  assert.equal(place.querySelector("input"), null);
  api.set("開く前に変えた");
  api.open();
  assert.equal(place.querySelector("input")!.value, "開く前に変えた");
  api.close();
  api.set("もう一度");
  api.open();
  assert.equal(place.querySelector("input")!.value, "もう一度");
});

test("use(init).get() は、いまの元から初期値を計算し直した値。行ごとならキーで引く", () => {
  let got!: { one(): unknown; row(key: string): unknown };
  let api!: { set(text: string): void };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ title: "a", items: [{ id: "x", text: "行" }] }, { set: (st, title: string) => ({ ...st, title }) });
    const title = defineInitial(state, st => st.title);
    const rows = defineEach(state, st => st.items, item => item.id);
    const text = defineInitial(rows, item => item.text);
    return {
      view: html(jsx("div", { children: [jsx("input", { value: title }), jsx("ul", { children: rows.map(() => jsx("li", { children: jsx("input", { value: text }) })) })] })),
      connect: ({ use }) => {
        api = use(actions);
        got = { one: () => use(title).get(), row: key => use(text).get(key) };
      },
    };
  };
  track(mount(S, host()));
  assert.equal(got.one(), "a");
  api.set("b");
  assert.equal(got.one(), "b");   // 入れ直すときに使う値
  assert.equal(got.row("x"), "行");
  assert.equal(got.row("ない"), undefined);
});

test("フォームの値への束縛と、置けない場所の初期値は、置くときに例外になる", () => {
  const cases: [string, () => StanzaDefinition, RegExp][] = [
    ["checked の束縛", () => {
      const [state] = defineState({ on: true }, {});
      return { view: html(jsx("input", { type: "checkbox", checked: state.bind.on })) };
    }, /<input> の checked は束縛できません/],
    ["selected の束縛", () => {
      const [state] = defineState({ on: true }, {});
      return { view: html(jsx("select", { children: jsx("option", { selected: state.bind.on, children: "a" }) })) };
    }, /<option> の selected は束縛できません/],
    ["textarea の中身の束縛", () => {
      const [state] = defineState({ text: "a" }, {});
      return { view: html(jsx("textarea", { children: state.bind.text })) };
    }, /<textarea> の中身は束縛できません/],
    ["ほかの属性の初期値", () => {
      const [state] = defineState({ text: "a" }, {});
      const init = defineInitial(state, st => st.text);
      return { view: html(jsx("div", { title: init })) };
    }, /<div> の title には書けません/],
    ["テキストの子の初期値", () => {
      const [state] = defineState({ text: "a" }, {});
      const init = defineInitial(state, st => st.text);
      return { view: html(jsx("p", { children: init })) };
    }, /<p> の子には書けません/],
    ["行ごとの初期値を rows.map の外に書く", () => {
      const [state] = defineState({ items: [{ id: "a", text: "x" }] }, {});
      const rows = defineEach(state, st => st.items, item => item.id);
      const text = defineInitial(rows, item => item.text);
      return { view: html(jsx("div", { children: [jsx("input", { value: text }), jsx("ul", { children: rows.map(() => jsx("li", {})) })] })) };
    }, /rows\.map\(…\) の中でだけ書けます/],
  ];
  for (const [name, def, message] of cases) {
    assert.throws(() => mount(def, host()), message, name);
  }
});

test("button の文字や meter の値は初期値ではないので、今までどおり束縛できる", () => {
  let api!: { inc(): void };
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("meter", { value: state.bind.n, max: 10 }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use }) => { api = use(actions); },
    };
  };
  const place = host();
  track(mount(S, place));
  api.inc();
  assert.equal(place.querySelector("meter")!.getAttribute("value"), "2");
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("meter")!.getAttribute("value"), "3");
});

test("一覧の行の中の textarea の中身にも、行ごとの初期値を入れられる", () => {
  const List = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "1", text: "一" }, { id: "2", text: "二" }] }, {});
    const rows = defineEach(state, st => st.items, item => item.id);
    const text = defineInitial(rows, item => item.text);
    return { view: html(jsx("div", { children: rows.map(() => jsx("section", { children: jsx("textarea", { children: text }) })) })) };
  };
  const place = host();
  track(mount(List, place));
  assert.deepEqual([...place.querySelectorAll("textarea")].map(t => t.value), ["一", "二"]);
});
