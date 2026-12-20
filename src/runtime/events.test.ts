// 対象:src/runtime/events.ts
// イベントの委譲と操作(onclick などの宣言したイベントが、どの操作にどんな引数で届くか)

import { click, fire, host, input, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { Island, Slot, createStore, html, type StanzaDefinition, defineRef, type Props, defineState, defineDerived, defineEach, defineStore } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

/** 押された回数を数えるボタン */
const Count = () => (): StanzaDefinition => {
  const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onclick: actions.hit })] })) };
};
const out = (root: ParentNode) => root.querySelector("output")!.textContent;

/** run の間に委譲のリスナーで起きた例外(投げ直し、window の error、console.error)を、メッセージの文字列で集める */
function errorsWhile(run: () => void): string[] {
  const errors: unknown[] = [];
  const onError = (event: Event) => { errors.push((event as ErrorEvent).error ?? event); event.preventDefault(); };
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(args[0]); };
  window.addEventListener("error", onError);
  try { run(); } catch (error) { errors.push(error); }
  finally { window.removeEventListener("error", onError); console.error = original; }
  return errors.map(e => e instanceof Error ? e.message : String(e));
}

test("onclick:クリックでアクションが呼ばれ、押した回数だけ状態が進む", () => {
  const place = host();
  track(mount(Count(), place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(out(place), "2");
});

test("操作の付いていない要素のクリックでは、何も呼ばれない", () => {
  const place = host();
  track(mount(Count(), place));
  click(place.querySelector("output")!);
  click(place.querySelector("div")!);
  assert.equal(out(place), "0");
});

test("子孫の要素で起きたイベントは、祖先の onclick に届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("section", { onclick: actions.hit, children: [
      jsx("output", { children: state.bind.n }),
      jsx("p", { children: jsx("span", { children: jsx("b", { children: "深い" }) }) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("b")!);
  assert.equal(out(place), "1");
  click(place.querySelector("span")!);
  assert.equal(out(place), "2");
});

test("同じ種類のイベントが入れ子にあるときは、内側だけが呼ばれ、外側は呼ばれない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ outer: 0, inner: 0 }, {
      hitOuter: st => ({ ...st, outer: st.outer + 1 }),
      hitInner: st => ({ ...st, inner: st.inner + 1 }),
    });
    return { view: html(jsx("div", { onclick: actions.hitOuter, children: [
      jsx("output", { "data-k": "outer", children: state.bind.outer }),
      jsx("output", { "data-k": "inner", children: state.bind.inner }),
      jsx("button", { onclick: actions.hitInner, children: jsx("i", { children: "x" }) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("i")!);
  assert.deepEqual([read("outer"), read("inner")], ["0", "1"]);
  // 内側の外(外側の div の上)なら外側が呼ばれる
  click(place.querySelector("output")!);
  assert.deepEqual([read("outer"), read("inner")], ["1", "1"]);
});

test(".with(束縛):引数はイベントの時点の値で渡る(描いたときの値ではない)", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ id: "a", seen: "" }, {
      pick: (st, id: string) => ({ ...st, seen: id }),
      rename: st => ({ ...st, id: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.seen }),
      jsx("button", { "data-k": "pick", onclick: actions.pick.with(state.bind.id) }),
      jsx("button", { "data-k": "rename", onclick: actions.rename }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const press = (k: string) => click(place.querySelector(`button[data-k=${k}]`)!);
  press("pick");
  assert.equal(out(place), "a");
  press("rename");
  press("pick");
  assert.equal(out(place), "b");
});

test(".with({ 名前付き }):束縛と定数が混ざった引数が、イベントの時点の値で 1 つの値として渡る", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ id: "a", log: "" }, {
      open: (st, arg: { id: string; mode: string; count: number }) => ({ ...st, log: `${arg.id}/${arg.mode}/${arg.count}` }),
      rename: st => ({ ...st, id: "z" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { "data-k": "open", onclick: actions.open.with({ id: state.bind.id, mode: "pin", count: 2 }) }),
      jsx("button", { "data-k": "rename", onclick: actions.rename }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=open]")!);
  assert.equal(out(place), "a/pin/2");
  click(place.querySelector("button[data-k=rename]")!);
  click(place.querySelector("button[data-k=open]")!);
  assert.equal(out(place), "z/pin/2");
});

test(".with に派生の値(defineDerived)を渡すと、イベントの時点の派生の値が届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 1, got: 0 }, {
      take: (st, v: number) => ({ ...st, got: v }),
      bump: st => ({ ...st, n: st.n + 1 }),
    });
    const view = defineDerived(state, st => ({ double: st.n * 2 }));
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.got }),
      jsx("button", { "data-k": "take", onclick: actions.take.with(view.bind.double) }),
      jsx("button", { "data-k": "bump", onclick: actions.bump }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "6");
});

test("泡立たないイベント(focus、blur)も、要素そのものと、その要素にだけ付けた操作で受けられる", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      on: st => ({ log: st.log + "f" }),
      off: st => ({ log: st.log + "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("input", { onfocus: actions.on, onblur: actions.off }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  fire(el, "focus", { bubbles: false });
  fire(el, "blur", { bubbles: false });
  fire(el, "focus", { bubbles: false });
  assert.equal(out(place), "fbf");
});

test("操作のない要素の focus では何も呼ばれず、操作の付いた要素の focus だけが呼ばれる", () => {
  // 子孫の focus が祖先の onfocus に届くかは仕様にない(実装は届く)ので、ここでは固定しない
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("input", { "data-k": "a", onfocus: actions.hit }),
      jsx("input", { "data-k": "b" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  fire(place.querySelector("input[data-k=b]")!, "focus", { bubbles: false });
  assert.equal(out(place), "0");
  fire(place.querySelector("input[data-k=a]")!, "focus", { bubbles: false });
  assert.equal(out(place), "1");
});

test("click 以外の種類(input、change、keydown、submit、dblclick)も、それぞれの操作に届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      i: st => ({ log: st.log + "i" }),
      c: st => ({ log: st.log + "c" }),
      k: st => ({ log: st.log + "k" }),
      s: st => ({ log: st.log + "s" }),
      d: st => ({ log: st.log + "d" }),
    });
    // form を根にしない(happy-dom の form は Proxy で、根の要素の同一性が合わず操作が届かない。実ブラウザの問題ではない)
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("form", { onsubmit: actions.s, children: [
        jsx("input", { oninput: actions.i, onchange: actions.c, onkeydown: actions.k }),
        jsx("button", { ondblclick: actions.d }),
      ] }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  input(el, "x");
  fire(el, "change");
  fire(el, "keydown", { key: "Enter" });
  fire(place.querySelector("button")!, "dblclick");
  fire(place.querySelector("form")!, "submit");
  assert.equal(out(place), "ickds");
});

test("イベントの種類ごとに別の操作:keydown は click の操作を呼ばず、click は keydown の操作を呼ばない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ c: 0, k: 0 }, {
      c: st => ({ ...st, c: st.c + 1 }),
      k: st => ({ ...st, k: st.k + 1 }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "c", children: state.bind.c }),
      jsx("output", { "data-k": "k", children: state.bind.k }),
      jsx("button", { onclick: actions.c, onkeydown: actions.k }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  fire(place.querySelector("button")!, "keydown", { key: "a" });
  assert.deepEqual([read("c"), read("k")], ["0", "1"]);
  click(place.querySelector("button")!);
  assert.deepEqual([read("c"), read("k")], ["1", "1"]);
});

test("props で受け取った関数をイベントに書ける。mount の props の関数がそのまま呼ばれる", () => {
  const S = (props: Props<{ select: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onclick: props.select })) };
  };
  const place = host();
  let called = 0;
  track(mount(S, place, { props: { select: () => { called++; } } }));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(called, 2);
});

test("props の関数に .with(props.bind.x) を書くと、イベントの時点の props の値が渡る", () => {
  const S = (props: Props<{ path: string; select: (path: string) => void }>): StanzaDefinition => {
    return {
      view: html(jsx("button", { onclick: props.select.with(props.bind.path) })),
    };
  };
  const place = host();
  const path = live("a/b");
  const seen: string[] = [];
  track(mount(S, place, { props: { path, select: (p: string) => { seen.push(p); } } }));
  click(place.querySelector("button")!);
  path.set("c");
  click(place.querySelector("button")!);
  assert.deepEqual(seen, ["a/b", "c"]);
});

test("ストアのアクション(defineStore の actions)をイベントに書け、.with の引数も渡る", () => {
  const store = createStore({ initial: { n: 0 }, actions: { bump: st => ({ n: st.n + 1 }), set: (_, n: number) => ({ n }) } });
  const S = (): StanzaDefinition => {
    const s = defineStore(store);
    // .with に渡す束縛を作るためだけの局所の状態(アクションは持たない)
    const [local] = defineState({ v: 7 }, {});
    return { view: html(jsx("div", { children: [
      jsx("output", { children: s.bind.n }),
      jsx("button", { "data-k": "bump", onclick: s.actions.bump }),
      jsx("button", { "data-k": "set", onclick: s.actions.set.with(local.bind.v) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=bump]")!);
  assert.equal(out(place), "2");
  click(place.querySelector("button[data-k=set]")!);
  assert.equal(out(place), "7");
});

test("入れ子のスタンザ:内側の要素のイベントは内側のインスタンスの操作に届き、外側の状態は変わらない", () => {
  const Inner = Count();
  const Outer = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { "data-k": "outer", onclick: actions.hit, children: [
      jsx("output", { "data-k": "outer", children: state.bind.n }),
      jsx(Inner, {}),
    ] })) };
  };
  const place = host();
  track(mount(Outer, place));
  const outer = place.querySelector("output[data-k=outer]")!;
  const inner = place.querySelector("div[data-k=outer] output:not([data-k])")!;
  click(place.querySelector("button")!);
  assert.equal(inner.textContent, "1");
  // 内側のボタンで探索が止まるので外側は呼ばれない。持ち主を誤ると外側の同名の hit が呼ばれて 1 になる
  assert.equal(outer.textContent, "0");
});

test("入れ子のスタンザ:内側の操作のない要素から泡立った外側の onclick は、外側のインスタンスで解決される", () => {
  const Inner = Count();
  const Outer = (): StanzaDefinition => {
    // 内側と同じ名前 hit を持つが、外側のインスタンスの状態を変える
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { onclick: actions.hit, children: [
      jsx("output", { "data-k": "outer", children: state.bind.n }),
      jsx(Inner, {}),
    ] })) };
  };
  const place = host();
  track(mount(Outer, place));
  const outer = place.querySelector("output[data-k=outer]")!;
  const inner = place.querySelector("output:not([data-k])")!;
  click(inner);   // 内側の output は操作がない。祖先の外側の div に届く
  assert.deepEqual([outer.textContent, inner.textContent], ["1", "0"]);
});

test(".with に is(…) / not() の束縛を渡すと、イベントの時点の比較の結果(真偽値)が届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ mode: "a", is: "", no: "" }, {
      take: (st, arg: { is: boolean; no: boolean }) => ({ ...st, is: String(arg.is), no: String(arg.no) }),
      flip: st => ({ ...st, mode: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "is", children: state.bind.is }),
      jsx("output", { "data-k": "no", children: state.bind.no }),
      jsx("button", { "data-k": "take", onclick: actions.take.with({ is: state.bind.mode.is("a"), no: state.bind.mode.not() }) }),
      jsx("button", { "data-k": "flip", onclick: actions.flip }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=take]")!);
  assert.deepEqual([read("is"), read("no")], ["true", "false"]);
  click(place.querySelector("button[data-k=flip]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.deepEqual([read("is"), read("no")], ["false", "false"]);
});

test(".with に actions.x.with(state.bind.mode.is(\"a\")) の単独の is(…) を渡すと、真偽値が届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ mode: "a", seen: "" }, {
      take: (st, v: boolean) => ({ ...st, seen: String(v) }),
      flip: st => ({ ...st, mode: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.seen }),
      jsx("button", { "data-k": "take", onclick: actions.take.with(state.bind.mode.is("a")) }),
      jsx("button", { "data-k": "flip", onclick: actions.flip }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "true");
  click(place.querySelector("button[data-k=flip]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "false");
});

test("同じスタンザを何か所に置いても、押したインスタンスだけが変わる", () => {
  const S = Count();
  const a = host();
  const b = host();
  track(mount(S, a));
  track(mount(S, b));
  click(b.querySelector("button")!);
  click(b.querySelector("button")!);
  click(a.querySelector("button")!);
  assert.deepEqual([out(a), out(b)], ["1", "2"]);
});

test("親が子に渡した操作(props の関数)は、子の要素のイベントで親のアクションが呼ばれる", () => {
  const Child = (props: Props<{ go: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onclick: props.go })) };
  };
  const Parent = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx(Child, { go: actions.hit })] })) };
  };
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector("button")!);
  assert.equal(out(place), "1");
});

test("Slot の中身の要素のイベントは、置いた側のアクションに届く。枠自身の要素は枠のアクションに届く", () => {
  const Frame = (): StanzaDefinition => {
    const [state, actions] = defineState({ toggles: 0 }, { toggle: st => ({ toggles: st.toggles + 1 }) });
    return { view: html(jsx("section", { children: [
      jsx("output", { "data-k": "frame", children: state.bind.toggles }),
      jsx("button", { "data-k": "frame", onclick: actions.toggle }),
      jsx(Slot, { class: "body" }),
    ] })) };
  };
  const Page = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: jsx(Frame, { children: [
      jsx("output", { "data-k": "page", children: state.bind.n }),
      jsx("button", { "data-k": "page", onclick: actions.hit }),
    ] }) })) };
  };
  const place = host();
  track(mount(Page, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=page]")!);
  click(place.querySelector("button[data-k=page]")!);
  assert.deepEqual([read("page"), read("frame")], ["2", "0"]);
  click(place.querySelector("button[data-k=frame]")!);
  assert.deepEqual([read("page"), read("frame")], ["2", "1"]);
});

test("stop したスタンザの要素では、もう操作は呼ばれない(外した要素を文書に戻しても同じ)", () => {
  let hits = 0;
  const S = (props: Props<{ go: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onclick: props.go })) };
  };
  const place = host();
  const m = mount(S, place, { props: { go: () => { hits++; } } });
  const button = m.element;   // 根の要素がボタン
  click(button);
  assert.equal(hits, 1);
  m.stop();
  click(button);
  place.append(button);
  click(button);
  assert.equal(hits, 1);
});

test("stop しても、同じ定義を置いた別のインスタンスのイベントは動き続ける", () => {
  const S = Count();
  const a = host();
  const b = host();
  const ma = mount(S, a);
  track(mount(S, b));
  ma.stop();
  click(b.querySelector("button")!);
  assert.equal(out(b), "1");
});

test("同じ種類のリスナーは、何度 mount しても 1 回だけ働く(1 回のクリックで 1 回だけ呼ばれる)", () => {
  const S = Count();
  const places = [host(), host(), host()];
  for (const p of places) track(mount(S, p));
  // 別の定義を置いても、同じ click の委譲は増えない
  const Other = Count();
  const extra = host();
  track(mount(Other, extra));
  click(places[1]!.querySelector("button")!);
  click(extra.querySelector("button")!);
  assert.deepEqual([...places, extra].map(out), ["0", "1", "0", "1"]);
});

test("stop の後に同じ定義を置き直しても、新しいインスタンスで操作が 1 回だけ呼ばれる", () => {
  const S = Count();
  const first = mount(S, host());
  first.stop();
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(out(place), "1");
});

test("1 つの要素に複数の種類を付けても、1 つのイベントが呼ぶのは、その種類の操作だけ", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      a: st => ({ log: st.log + "a" }),
      b: st => ({ log: st.log + "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { onclick: actions.a, onfocus: actions.b }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("button")!;
  fire(el, "focus", { bubbles: false });
  click(el);
  fire(el, "focus", { bubbles: false });
  assert.equal(out(place), "bab");
});

test("ストアのアクションはイベントから戻る前に DOM に反映される", () => {
  const store = createStore({ initial: { n: 0 }, actions: { twice: st => ({ n: st.n + 2 }) } });
  const S = (): StanzaDefinition => {
    const s = defineStore(store);
    return { view: html(jsx("div", { children: [
      jsx("output", { children: s.bind.n }),
      jsx("button", { onclick: s.actions.twice }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  place.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  assert.equal(out(place), "2");
});

test("present の分岐の中にしか無い種類のイベントにも、委譲が付く(表示してから contextmenu すると届く)", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ open: false, n: 0 }, {
      show: st => ({ ...st, open: true }),
      dbl: st => ({ ...st, n: st.n + 1 }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { "data-k": "show", onclick: actions.show }),
      jsx("p", { present: state.bind.open, children: jsx("button", { "data-k": "ctx", oncontextmenu: actions.dbl }) }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=show]")!);
  fire(place.querySelector("button[data-k=ctx]")!, "contextmenu");
  assert.equal(out(place), "1");
});

test("同じスタンザに defineState が 2 つあり同じ名前のアクションを持っても、イベントはそれぞれの状態のアクションに届く", () => {
  const S = (): StanzaDefinition => {
    const [a, actA] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    const [b, actB] = defineState({ n: 100 }, { hit: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "a", children: a.bind.n }),
      jsx("output", { "data-k": "b", children: b.bind.n }),
      jsx("button", { "data-k": "a", onclick: actA.hit }),
      jsx("button", { "data-k": "b", onclick: actB.hit }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=a]")!);
  assert.deepEqual([read("a"), read("b")], ["1", "100"]);
  click(place.querySelector("button[data-k=b]")!);
  assert.deepEqual([read("a"), read("b")], ["1", "110"]);
});

test("onscroll を使っても、ページ本体のスクロール(target が document / window)で例外にならず、操作も呼ばれない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("div", { "data-k": "pane", onscroll: actions.hit }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  assert.deepEqual(errorsWhile(() => fire(document, "scroll", { bubbles: false })), []);
  assert.deepEqual(errorsWhile(() => fire(window, "scroll", { bubbles: false })), []);
  assert.equal(out(place), "0");
  fire(place.querySelector("[data-k=pane]")!, "scroll", { bubbles: false });
  assert.equal(out(place), "1");
});

test("target が Text ノードの click は親の要素の操作を呼び、document の click は例外にならない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onclick: actions.hit, children: "押す" }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const text = place.querySelector("button")!.firstChild!;
  assert.equal(text.nodeType, Node.TEXT_NODE);
  assert.deepEqual(errorsWhile(() => click(text)), []);
  assert.equal(out(place), "1");
  assert.deepEqual(errorsWhile(() => fire(document, "click")), []);
  assert.equal(out(place), "1");
});

test("一覧の行のスタンザにしか無い種類のイベントにも、委譲が付く(行のスタンザの auxclick が届く)", () => {
  const Row = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("li", { onauxclick: actions.hit, children: state.bind.n })) };
  };
  const List = (): StanzaDefinition => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const rows = defineEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(() => jsx(Row, {})) })) };
  };
  const place = host();
  track(mount(List, place));
  const li = place.querySelector("li")!;
  fire(li, "auxclick");
  assert.equal(li.textContent, "1");
});

test("名前が前方で重なる種類(focus と focusin)は取り違えない。focus は onfocus だけを、focusin は onfocusin だけを呼ぶ", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      inn: st => ({ log: st.log + "i" }),
      foc: st => ({ log: st.log + "f" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("input", { onfocusin: actions.inn, onfocus: actions.foc }),
    ] })) };
  };
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  fire(el, "focus", { bubbles: false });
  fire(el, "focusin");
  assert.equal(out(place), "fi");
});

// ---- 委譲の根(W3)、イベントの扱い .on(W4)、島の中で処理済みのイベント(W35) ----

test("委譲は置き場所に付ける:置き場所の祖先が stopPropagation しても、宣言したイベントは動く", () => {
  const outer = host();
  outer.addEventListener("click", e => e.stopPropagation());
  const place = document.createElement("div");
  outer.append(place);
  const m = track(mount(Count(), place));
  click(m.element.querySelector("button")!);
  assert.equal(out(m.element), "1");
});

test("入れ子の置き場所(静的な要素の中の置き場所)でも、操作は 1 回だけ動く", () => {
  const outer = host();
  const inner = document.createElement("section");
  outer.append(inner);
  track(mount(Count(), outer));
  const m = track(mount(Count(), inner));
  click(m.element.querySelector("button")!);
  assert.equal(out(m.element), "1");
});

test("Shadow DOM の中に置いたスタンザでも、宣言したイベントが動く", () => {
  const shadowHost = host();
  const shadow = shadowHost.attachShadow({ mode: "open" });
  const place = document.createElement("div");
  shadow.append(place);
  const m = track(mount(Count(), place));
  click(m.element.querySelector("button")!);
  assert.equal(out(m.element), "1");
});

test("止めた置き場所からは委譲のリスナーが外れる(同じ置き場所に置き直すと、また動く)", () => {
  const place = host();
  const first = mount(Count(), place);
  const button = first.element.querySelector("button")!;
  first.stop();
  place.append(first.element);   // 外れた要素を戻しても、持ち主がいないので何も起きない
  assert.doesNotThrow(() => click(button));
  first.element.remove();
  const again = track(mount(Count(), place));
  click(again.element.querySelector("button")!);
  assert.equal(out(again.element), "1");
});

test(".on({ prevent: true }) は操作の前に preventDefault する。付けなければ止めない", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    const submit = actions.hit.on({ prevent: true });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("form", { onsubmit: submit }), jsx("a", { href: "#x", onclick: actions.hit })] })) };
  };
  const m = track(mount(S, host()));
  assert.equal(fire(m.element.querySelector("form")!, "submit"), false);   // 止めた
  assert.equal(click(m.element.querySelector("a")!), true);                 // 止めない
  assert.equal(out(m.element), "2");
  assert.match(m.element.querySelector("form")!.getAttribute("data-on")!, /^submit!prevent:\S*hit$/);
});

test("同じ種類の入れ子は、既定ではいちばん内側だけが動く。.on({ bubble: true }) なら外側にも配る", () => {
  const T = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, { add: (st, s: string) => ({ log: st.log + s + " " }) });
    const [items] = defineState({ rows: [{ id: "row", btn: "btn", list: "list" }] }, {});
    const rows = defineEach(items, s => s.rows, r => r.id);
    return {
      view: html(jsx("div", {
        children: [
          jsx("output", { children: state.bind.log }),
          jsx("ul", {
            children: rows.map(row => jsx("li", {
              onclick: actions.add.on({ bubble: true }).with(row.bind.id),
              children: [
                jsx("button", { class: "quiet", onclick: actions.add.with(row.bind.btn) }),
                jsx("button", { class: "loud", onclick: actions.add.with(row.bind.btn).on({ bubble: true }) }),
              ],
            })),
          }),
        ],
      })),
    };
  };
  const m = track(mount(T, host()));
  click(m.element.querySelector(".quiet")!);
  assert.equal(out(m.element), "btn ");
  click(m.element.querySelector(".loud")!);
  assert.equal(out(m.element), "btn btn row ");
});

test(".on の誤用:2 回付ける、知らない欄、真偽値でない値、.on を付けた操作を子の props に渡す", () => {
  const Child = (props: Props<{ go: () => void }>): StanzaDefinition => {
    return { view: html(jsx("button", { onclick: props.go })) };
  };
  assert.throws(() => mount((): StanzaDefinition => {
    const [, a] = defineState({}, { go: st => st });
    return { view: html(jsx("form", { onsubmit: a.go.on({ prevent: true }).on({ bubble: true }) })) };
  }, host()), /もう \.on/);
  assert.throws(() => mount((): StanzaDefinition => {
    const [, a] = defineState({}, { go: st => st });
    return { view: html(jsx("form", { onsubmit: a.go.on({ stop: true } as never) })) };
  }, host()), /prevent と bubble です/);
  assert.throws(() => mount((): StanzaDefinition => {
    const [, a] = defineState({}, { go: st => st });
    return { view: html(jsx("form", { onsubmit: a.go.on({ prevent: 1 } as never) })) };
  }, host()), /真偽値/);
  assert.throws(() => mount((): StanzaDefinition => {
    const [, a] = defineState({}, { go: st => st });
    return { view: html(jsx("div", { children: jsx(Child, { go: a.go.on({ prevent: true }) }) })) };
  }, host()), /子の側で \.on/);
});

test("島の中で処理済み(defaultPrevented)のイベントは、島の外の宣言に配らない。処理済みでなければ配る(W35)", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ keys: 0, focus: 0 }, { key: st => ({ ...st, keys: st.keys + 1 }), focus: st => ({ ...st, focus: st.focus + 1 }) });
    const body = defineRef(Island);
    return {
      view: html(jsx("section", {
        onkeydown: actions.key, onfocusin: actions.focus,
        children: [jsx("output", { children: state.bind.keys }), jsx("span", { class: "f", children: state.bind.focus }), jsx(Island, { ref: body })],
      })),
      connect: ({ use, unsafeElement, signal }) => {
        const editor = document.createElement("div");
        editor.className = "editor";
        editor.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") e.preventDefault(); }, { signal });
        unsafeElement(use(body)).append(editor);
      },
    };
  };
  const m = track(mount(S, host()));
  const editor = m.element.querySelector(".editor")!;
  fire(editor, "keydown", { key: "Enter" });   // ライブラリが処理した
  assert.equal(out(m.element), "0");
  fire(editor, "keydown", { key: "a" });       // 処理していない
  assert.equal(out(m.element), "1");
  fire(editor, "focusin");
  assert.equal(m.element.querySelector(".f")!.textContent, "1");
});

test("島の外では、connect が preventDefault したイベントにも宣言したイベントが動く(submit を止めてから onsubmit)", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    const form = defineRef("form");
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("form", { ref: form, onsubmit: actions.hit })] })),
      connect: ({ use, signal }) => { use(form).addEventListener("submit", e => e.preventDefault(), { signal }); },
    };
  };
  const m = track(mount(S, host()));
  fire(m.element.querySelector("form")!, "submit");
  assert.equal(out(m.element), "1");
});

test("島の中に mount したスタンザから来たイベントも、島のライブラリが処理した後に、島の外の宣言へ配る(処理済みなら配らない)", () => {
  const Inner = (): StanzaDefinition => {
    return { view: html(jsx("input", {})) };
  };
  let input: Element | undefined;
  const log: string[] = [];
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { key: st => ({ n: st.n + 1 }) });
    const body = defineRef(Island);
    const section = defineRef("section");
    return {
      view: html(jsx("section", { ref: section, onkeydown: actions.key, children: [jsx("output", { children: state.bind.n }), jsx(Island, { ref: body })] })),
      connect: ({ use, unsafeElement, signal }) => {
        const editor = unsafeElement(use(body));
        const widget = document.createElement("div");
        editor.append(widget);
        // ライブラリ役:置き場所より上(島の要素)で Enter を処理する
        editor.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") e.preventDefault(); }, { signal });
        use(section).addEventListener("keydown", () => log.push("connect"), { signal });
        input = mount(Inner, widget).element;
      },
    };
  };
  const m = track(mount(S, host()));
  fire(input!, "keydown", { key: "Enter" });
  assert.equal(out(m.element), "0");
  fire(input!, "keydown", { key: "a" });
  assert.equal(out(m.element), "1");
  assert.deepEqual(log, ["connect", "connect"]);   // connect のリスナーは、外側の宣言より先に動いている
});

test("入れ子の根:内側の宣言が配り終えたら外側の根は配らない。泡立たない種類も、いちばん内側の宣言だけ", () => {
  const Inner = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onclick: actions.hit, onfocus: actions.hit })] })) };
  };
  let inner: Element | undefined;
  const Outer = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    const body = defineRef(Island);
    return {
      view: html(jsx("div", { onclick: actions.hit, onfocus: actions.hit, children: [jsx("output", { children: state.bind.n }), jsx(Island, { ref: body })] })),
      connect: ({ use, unsafeElement }) => { inner = mount(Inner, unsafeElement(use(body))).element; },
    };
  };
  const o = track(mount(Outer, host()));
  const button = inner!.querySelector("button")!;
  click(button);
  fire(button, "focus", { bubbles: false });
  assert.equal(out(inner!), "2");
  assert.equal(o.element.querySelector(":scope > output")!.textContent, "0");
});

test("同じ Event を dispatch し直すと、もう一度配る", () => {
  const m = track(mount(Count(), host()));
  const event = new MouseEvent("click", { bubbles: true });
  const button = m.element.querySelector("button")!;
  button.dispatchEvent(event);
  button.dispatchEvent(event);
  assert.equal(out(m.element), "2");
  // 別の置き場所の標的に送り直しても配る
  const other = track(mount(Count(), host()));
  other.element.querySelector("button")!.dispatchEvent(event);
  assert.equal(out(other.element), "1");
});

test("同じ置き場所に 2 つ置いて 1 つ止めても、残った方の宣言は動く", () => {
  const place = host();
  const a = mount(Count(), place);
  const b = track(mount(Count(), place));
  a.stop();
  click(b.element.querySelector("button")!);
  assert.equal(out(b.element), "1");
});

test("泡立たないイベント(dialog・popover・command・scrollend・メディア・track・canvas)が捕獲で届く", () => {
  const media = [
    ["onabort", "abort"], ["oncanplay", "canplay"], ["oncanplaythrough", "canplaythrough"],
    ["ondurationchange", "durationchange"], ["onemptied", "emptied"], ["onended", "ended"],
    ["onloadeddata", "loadeddata"], ["onloadedmetadata", "loadedmetadata"], ["onloadstart", "loadstart"],
    ["onpause", "pause"], ["onplay", "play"], ["onplaying", "playing"],
    ["onprogress", "progress"], ["onratechange", "ratechange"], ["onresize", "resize"],
    ["onseeked", "seeked"], ["onseeking", "seeking"], ["onstalled", "stalled"],
    ["onsuspend", "suspend"], ["ontimeupdate", "timeupdate"], ["onvolumechange", "volumechange"],
    ["onwaiting", "waiting"],
  ] as const;
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ log: "" }, {
      seen: (st, name: { v: string }) => ({ log: st.log ? `${st.log},${name.v}` : name.v }),
    });
    const mediaProps: Record<string, unknown> = { class: "media" };
    for (const [prop, type] of media) mediaProps[prop] = actions.seen.with({ v: type });
    return {
      view: html(jsx("div", {
        children: [
          jsx("output", { children: state.bind.log }),
          jsx("dialog", {
            oncancel: actions.seen.with({ v: "cancel" }).on({ prevent: true }),
            onclose: actions.seen.with({ v: "close" }),
          }),
          jsx("div", {
            class: "pop",
            onbeforetoggle: actions.seen.with({ v: "beforetoggle" }),
            oncommand: actions.seen.with({ v: "command" }),
            onscrollend: actions.seen.with({ v: "scrollend" }),
          }),
          jsx("video", { ...mediaProps, children: jsx("track", { oncuechange: actions.seen.with({ v: "cuechange" }) }) }),
          jsx("canvas", {
            oncontextlost: actions.seen.with({ v: "contextlost" }),
            oncontextrestored: actions.seen.with({ v: "contextrestored" }),
          }),
        ],
      })),
    };
  };
  const place = host();
  track(mount(S, place));
  const dialog = place.querySelector("dialog")!;
  const pop = place.querySelector(".pop")!;
  const video = place.querySelector("video")!;
  const trackEl = place.querySelector("track")!;
  const canvas = place.querySelector("canvas")!;

  // <dialog> の cancel は bubbles: false で、prevent: true により既定動作を止められる
  assert.equal(fire(dialog, "cancel", { bubbles: false, cancelable: true }), false);
  fire(dialog, "close", { bubbles: false });
  fire(pop, "beforetoggle", { bubbles: false });
  fire(pop, "command", { bubbles: false });
  fire(pop, "scrollend", { bubbles: false });
  for (const [, type] of media) fire(video, type, { bubbles: false });
  fire(trackEl, "cuechange", { bubbles: false });
  fire(canvas, "contextlost", { bubbles: false });
  fire(canvas, "contextrestored", { bubbles: false });

  const expected = ["cancel", "close", "beforetoggle", "command", "scrollend", ...media.map(([, type]) => type), "cuechange", "contextlost", "contextrestored"];
  assert.equal(out(place), expected.join(","));
});

test("cancel は泡立つ要素(<input>)でも捕獲の委譲で届く", () => {
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("input", { type: "file", oncancel: actions.hit })] })) };
  };
  const place = host();
  track(mount(S, place));
  fire(place.querySelector("input")!, "cancel", { bubbles: true });
  assert.equal(out(place), "1");
});
