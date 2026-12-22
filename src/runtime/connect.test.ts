// 対象:src/runtime/connect.ts。connect の初期化の順序と、use(ハンドル)の解決(ref、Island、別スタンザのハンドルの拒否)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, click, devStats, host, live, track } from "../testing/dom.ts";
import { test } from "node:test";
import { Island, html, type Blueprint, type Props, type ElementHandle, type InputHandle, type IslandElement, defineState, defineRef, defineEach } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

// ---- connect の呼ばれ方 ----

/** 状態が 3 の <output> と、+1 ボタン。connect の呼ばれた回数と、その時点の表示を記録する */
function recording() {
  const log = { calls: 0, textAtConnect: "", signal: undefined as AbortSignal | undefined };
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onclick: actions.inc, children: "+" })] })),
      connect: ({ signal, unsafeElement, use }) => {
        log.calls++;
        log.signal = signal;
        log.textAtConnect = document.querySelector("output")?.textContent ?? "";
        void unsafeElement;
        void use;
      },
    };
  };
  return { S, log };
}

// ---- 要素ハンドルで value を書けない input(RULES.md 8 章) ----

test("connect は mount の中で 1 回呼ばれ、mount の前には呼ばれない", () => {
  const { S, log } = recording();
  const place = host();
  assert.equal(log.calls, 0);
  track(mount(S, place));
  assert.equal(log.calls, 1);
  assert.equal(log.textAtConnect, "3");
});

test("connect は最初の描画の後に呼ばれる(テンプレートに焼かれない props の値が、もうバインドされている)", () => {
  const seen: { text: string; renders: number | undefined } = { text: "", renders: undefined };
  const S = (props: Props<{ title: string }>): Blueprint => {
    return {
      view: html(jsx("h1", { children: props.bind.title })),
      connect: () => {
        const h1 = document.querySelector("h1")!;
        seen.text = h1.textContent ?? "";
        seen.renders = devStats().renders[h1.getAttribute("data-stanza")!];
      },
    };
  };
  track(mount(S, host(), { props: { title: live("X") } }));
  assertDev();
  assert.equal(seen.text, "X");
  assert.equal(seen.renders, 1);
});

test("connect は 1 回だけ呼ばれ、再描画では呼び直されない", () => {
  const { S, log } = recording();
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "5");
  assert.equal(log.calls, 1);
});

test("同じ定義を 2 か所に mount すると、インスタンスごとに connect が呼ばれる", () => {
  const { S, log } = recording();
  track(mount(S, host()));
  track(mount(S, host()));
  assert.equal(log.calls, 2);
});

test("connect に渡る signal は、stop で中断される", () => {
  const { S, log } = recording();
  const mounted = mount(S, host());
  assert.equal(log.signal!.aborted, false);
  mounted.stop();
  assert.equal(log.signal!.aborted, true);
});

test("親子では、子の connect が先に呼ばれ、親の connect が後に呼ばれる", () => {
  const order: string[] = [];
  const Child = (): Blueprint => {
    return {
      view: html(jsx("span", { children: "c" })),
      connect: () => { order.push("child"); },
    };
  };
  const Parent = (): Blueprint => {
    return {
      view: html(jsx("div", { children: jsx(Child, {}) })),
      connect: () => { order.push("parent"); },
    };
  };
  track(mount(Parent, host()));
  assert.deepEqual(order, ["child", "parent"]);
});

test("親の connect が動く時点で、子の connect はもう終わっている", () => {
  let parentSawChildConnected = false;
  let childConnected = false;
  const Child = (): Blueprint => {
    return {
      view: html(jsx("span", { children: "子" })),
      connect: () => { childConnected = true; },
    };
  };
  const Parent = (): Blueprint => {
    return {
      view: html(jsx("div", { children: jsx(Child, {}) })),
      connect: () => { parentSawChildConnected = childConnected; },
    };
  };
  track(mount(Parent, host()));
  assert.equal(parentSawChildConnected, true);
});

test("条件で配置する子は、条件が true になったときに connect され、false で signal が中断される", () => {
  const log: string[] = [];
  let childSignal: AbortSignal | undefined;
  const Child = (): Blueprint => {
    return {
      view: html(jsx("span", { children: "c" })),
      connect: ({ signal }) => { log.push("child"); childSignal = signal; },
    };
  };
  const Parent = (): Blueprint => {
    const [state, actions] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return {
      view: html(jsx("div", { children: [jsx("button", { onclick: actions.toggle }), jsx(Child, { present: state.bind.open })] })),
      connect: () => { log.push("parent"); },
    };
  };
  const place = host();
  track(mount(Parent, place));
  assert.deepEqual(log, ["parent"]);
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["parent", "child"]);
  assert.equal(childSignal!.aborted, false);
  click(place.querySelector("button")!);
  assert.equal(childSignal!.aborted, true);
  assert.equal(place.querySelector("span"), null);
});

test("connect が投げると mount が同じ例外を投げ、配置した要素は取り除かれ、signal は中断される", () => {
  let signal: AbortSignal | undefined;
  const Bad = (): Blueprint => {
    return {
      view: html(jsx("p", { children: "x" })),
      connect: ({ signal: s }) => { signal = s; throw new Error("connect の失敗"); },
    };
  };
  const place = host();
  assert.throws(() => mount(Bad, place), /connect の失敗/);
  assert.equal(place.children.length, 0);
  assert.equal(signal!.aborted, true);
});

test("use はハンドルでない値を TypeError にする", () => {
  const S = (): Blueprint => {
    return {
      view: html(jsx("p", {})),
      connect: ({ use }) => { use({} as never); },
    };
  };
  assert.throws(() => mount(S, host()), /use に渡せない値/);
});

test("ref のタグと要素が違うと、描画の時点で例外になる", () => {
  const S = (): Blueprint => {
    const b = defineRef("button");
    return { view: html(jsx("div", { children: jsx("input", { ref: b }) })) };
  };
  assert.throws(() => mount(S, host()), /ref 0 は <button> のはずですが <input> に付いています/);
});

test("ref を宣言しても、view のどの要素にも付けていなければ、use で例外になる", () => {
  const S = (): Blueprint => {
    const unused = defineRef("button");
    return {
      view: html(jsx("div", { children: "x" })),
      connect: ({ use }) => { use(unused); },
    };
  };
  const place = host();
  assert.throws(() => mount(S, place), /ref 0 の要素が見つかりません/);
  assert.equal(place.children.length, 0);
});

test("条件で外れている要素の ref を use すると、要素が見つからない例外になる", () => {
  const S = (): Blueprint => {
    const b = defineRef("button");
    const [state] = defineState({ shown: false }, {});
    return {
      view: html(jsx("div", { children: jsx("button", { ref: b, present: state.bind.shown }) })),
      connect: ({ use }) => { use(b); },
    };
  };
  assert.throws(() => mount(S, host()), /の要素が見つかりません/);
});

test("子のスタンザの中の要素は、同じ番号の ref があっても、親の ref として引けない", () => {
  // 子の ref も 0 番なので、子の span にも data-ref="0" が付く。親の ref 0 はどこにも付いていない
  const Child = (): Blueprint => {
    const s = defineRef("span");
    return { view: html(jsx("span", { ref: s, children: "c" })) };
  };
  const Parent = (): Blueprint => {
    const s = defineRef("span");
    return {
      view: html(jsx("div", { children: jsx(Child, {}) })),
      connect: ({ use }) => { use(s); },
    };
  };
  assert.throws(() => mount(Parent, host()), /ref 0 の要素が見つかりません/);
});

test("親が同じ番号の ref を自分の要素に付けていれば、子の要素ではなく親の要素ハンドルが返る", () => {
  let childHandle: ElementHandle | undefined;
  let parentHandle: InputHandle | undefined;
  const Child = (): Blueprint => {
    const s = defineRef("span");
    return {
      view: html(jsx("span", { ref: s, children: "c" })),
      connect: ({ use }) => { childHandle = use(s); },
    };
  };
  const Parent = (): Blueprint => {
    const f = defineRef("input");
    return {
      // 子を先に配置する: 絞り込みがないと、子の span が先に当たる
      view: html(jsx("div", { children: [jsx(Child, {}), jsx("input", { ref: f })] })),
      connect: ({ use }) => { parentHandle = use(f) as InputHandle; },
    };
  };
  const mounted = track(mount(Parent, host()));
  parentHandle!.value = "親";
  assert.equal((mounted.element.querySelector("input") as HTMLInputElement).value, "親");
  assert.equal(parentHandle!.contains(childHandle!), false);
})

test("Island の ref は、要素ハンドルではなく DOM 要素を返し、中は何を書いてもよい", () => {
  let el: IslandElement | undefined;
  const S = (): Blueprint => {
    const body = defineRef(Island);
    return {
      view: html(jsx("div", { children: jsx(Island, { ref: body, class: "body" }) })),
      connect: ({ use }) => { el = use(body); },
    };
  };
  const mounted = track(mount(S, host()));
  const island = mounted.element.querySelector("[data-island]")!;
  assert.equal(el as unknown, island);
  assert.equal(island.children.length, 0);
  // DOM 要素なので、要素ハンドルにない操作ができる
  el!.appendChild(document.createElement("em"));
  assert.equal(island.querySelector("em") !== null, true);
  assert.equal(typeof el!.setTrustedHTML, "function");
  el!.setTrustedHTML("<b>太字</b>" as never);
  assert.equal(island.innerHTML, "<b>太字</b>");
});

test("unsafeElement(Island) は Island の DOM 要素を HTMLElement として返す(外のライブラリの parent に渡す)。型の守りはそこで終わる", () => {
  let raw: HTMLElement | undefined;
  let typed: IslandElement | undefined;
  const S = (): Blueprint => {
    const body = defineRef(Island);
    return {
      view: html(jsx("div", { children: jsx(Island, { ref: body }) })),
      connect: ({ use, unsafeElement }) => {
        typed = use(body);
        // @ts-expect-error IslandElement はそのままでは Element を受け取る API に渡せない(innerHTML などを型から外してある)
        const direct: Element = typed;
        void direct;
        raw = unsafeElement(typed);
      },
    };
  };
  const mounted = track(mount(S, host()));
  const island = mounted.element.querySelector("[data-island]")!;
  assert.equal(raw, island);
  assert.equal(raw as unknown, typed);
  // 外のライブラリが中を書いても、DOM 変更検査は Island の中を数えない(watch.test.ts)。ここでは DOM 要素として書けることだけ見る
  raw!.innerHTML = "<p>ライブラリが作った中身</p>";
  assert.equal(island.querySelector("p")!.textContent, "ライブラリが作った中身");
});

test("Island を一覧の行の中に配置して use(island) すると、use(rows).ref を案内する例外になる", () => {
  const S = (): Blueprint => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const rows = defineEach(state, st => st.items, item => item.id);
    const body = defineRef(Island);
    return {
      view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx(Island, { ref: body }) })) })),
      connect: ({ use }) => { use(body); },
    };
  };
  assert.throws(() => mount(S, host()), /Island 0 は一覧の行の中にあります。use\(rows\)\.ref\(key, 0\) で引きます/);
});

test("Island の要素が view にないと、use で例外になる", () => {
  const S = (): Blueprint => {
    const body = defineRef(Island);
    return {
      view: html(jsx("div", {})),
      connect: ({ use }) => { use(body); },
    };
  };
  assert.throws(() => mount(S, host()), /Island 0 の要素が見つかりません/);
});

test("別のスタンザのハンドル(ref、状態、アクション)を use すると例外になる", () => {
  const foreign: { ref?: import("../define.ts").RefHandle<"p">; state?: unknown; actions?: unknown } = {};
  const Owner = (): Blueprint => {
    foreign.ref = defineRef("p");
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    foreign.state = state;
    foreign.actions = actions;
    return { view: html(jsx("p", { ref: foreign.ref, children: state.bind.n })) };
  };
  track(mount(Owner, host()));
  for (const kind of ["ref", "state", "actions"] as const) {
    const Intruder = (): Blueprint => {
      return {
        view: html(jsx("p", {})),
        connect: ({ use }) => { use(foreign[kind] as never); },
      };
    };
    assert.throws(() => mount(Intruder, host()), /別のスタンザ\(.*\)のハンドルを use しています/, kind);
  }
});

test("connect を抜けた後(イベントのリスナーの中)でも use でき、そのときの最新の状態が読める", () => {
  const seen: number[] = [];
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b, onclick: actions.inc, children: state.bind.n })),
      connect: ({ use, signal }) => {
        use(b).addEventListener("click", () => { seen.push(use(state).get().n); }, { signal });
      },
    };
  };
  const mounted = track(mount(S, host()));
  click(mounted.element);
  click(mounted.element);
  // 要素ハンドルのリスナー(button)は、委譲のハンドラ(マウント先)より先に動く。1 回目は 0、2 回目は前のクリックの結果 1
  assert.deepEqual(seen, [0, 1]);
  assert.equal(mounted.element.textContent, "2");
});

test("connect を抜けた後の use(ref) は、connect の中と同じ要素ハンドルを返す", () => {
  let inside: unknown;
  let later: (() => unknown) | undefined;
  const S = (): Blueprint => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { inside = use(b); later = () => use(b); },
    };
  };
  track(mount(S, host()));
  assert.equal(later!(), inside);
});
