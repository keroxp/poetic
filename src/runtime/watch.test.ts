// 対象:src/runtime/watch.ts。開発時の DOM 変更検査(違反の数え上げ、Island・dialog・head・ルート要素の外の除外)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, input, track } from "../testing/dom.ts";
import { test } from "node:test";
import { Island, createChannel, html, oneOf, type Blueprint, defineState, defineRef, defineEach } from "../index.ts";
import { createRoot, mountApp, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const totalViolations = (): number => Object.values(devStats().violations).reduce((a, b) => a + b, 0);
const idOf = (m: { element: Element }): string => m.element.getAttribute("data-stanza")!;

// ---- 開発時の DOM 変更検査 ----

/** connect の中で p を書く(書き方を渡す) */
function rogue(write: (el: HTMLElement) => void) {
  return (): Blueprint => {
    const p = defineRef("p");
    return {
      view: html(jsx("p", { ref: p, children: "x" })),
      connect: ({ use, unsafeElement }) => { write(unsafeElement(use(p))); },
    };
  };
}

const watchChannel = createChannel("cwatch", { mode: oneOf(["a", "b"], { default: "a" }) });

// ---- 要素ハンドルで value を書けない input(RULES.md 8 章) ----

test("DOM 変更検査:connect が属性を書くと、スタンザの ID つきで console.error に出て、数えられる", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(el => el.setAttribute("data-rogue", "1")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), new RegExp(`\\[stanza\\] ${idOf(mounted)}: 再描画以外で DOM が変わりました\\(属性 data-rogue\\)`));
  assert.equal(errors.calls[0]![1], mounted.element);
});

test("DOM 変更検査:connect がテキストを書くと「テキスト」、子要素を足すと「子要素」として通知する", async () => {
  const errors = captureErrors();
  track(mount(rogue(el => { (el.firstChild as Text).data = "y"; }), host()));
  track(mount(rogue(el => { el.append(document.createElement("i")); }), host()));
  await flush();
  assertDev();
  assert.equal(errors.calls.length, 2);
  assert.match(String(errors.calls[0]![0]), /\(テキスト\)/);
  assert.match(String(errors.calls[1]![0]), /\(子要素\)/);
  assert.equal(totalViolations(), 2);
});

test("DOM 変更検査:書いた回数だけ数える。スタンザごとに別々に数える", async () => {
  captureErrors();
  const A = track(mount(rogue(el => { el.setAttribute("data-a", "1"); el.setAttribute("data-a", "2"); el.setAttribute("data-b", "1"); }), host()));
  const B = track(mount(rogue(el => el.setAttribute("data-c", "1")), host()));
  await flush();
  assertDev();
  const stats = devStats().violations;
  assert.notEqual(idOf(A), idOf(B));
  assert.equal(stats[idOf(A)], 3);
  assert.equal(stats[idOf(B)], 1);
});

test("DOM 変更検査:イベントのリスナーなど、connect を抜けた後の書き込みも通知する", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use, unsafeElement, signal }) => {
        use(b).addEventListener("click", () => { unsafeElement(use(b)).setAttribute("data-clicked", "1"); }, { signal });
      },
    };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  click(mounted.element);
  await flush();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-clicked/);
});

test("DOM 変更検査:書き込みの直後にランタイムが再描画しても、その書き込みは数えられる(取りこぼさず、二重にも数えない)", async () => {
  captureErrors();
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b, children: state.bind.n })),
      connect: ({ use, unsafeElement, signal }) => {
        use(b).addEventListener("click", () => {
          unsafeElement(use(b)).setAttribute("data-w", "1");
          use(actions).inc();
        }, { signal });
      },
    };
  };
  const mounted = track(mount(S, host()));
  assertDev();
  click(mounted.element);
  await flush();
  assert.equal(mounted.element.textContent, "1");
  assert.equal(devStats().violations[idOf(mounted)], 1);
});

test("DOM 変更検査:ランタイム自身の再描画(バインディング、属性、行の追加と削除)は数えない", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0, items: [{ id: "a" }] as { id: string }[], on: false }, {
      inc: st => ({ ...st, n: st.n + 1, on: !st.on }),
      more: st => ({ ...st, items: [...st.items, { id: String(st.items.length) + "x" }] }),
      less: st => ({ ...st, items: st.items.slice(1) }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    return {
      view: html(jsx("div", { "data-active": state.bind.on, children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { id: "inc", onclick: actions.inc }),
        jsx("button", { id: "more", onclick: actions.more }),
        jsx("button", { id: "less", onclick: actions.less }),
        jsx("ul", { children: rows.map(() => jsx("li", { children: "行" })) }),
      ] })),
    };
  };
  const place = host();
  const mounted = track(mount(S, place));
  assertDev();
  click(place.querySelector("#inc")!);
  click(place.querySelector("#more")!);
  click(place.querySelector("#more")!);
  click(place.querySelector("#less")!);
  await flush();
  assert.equal(place.querySelectorAll("li").length, 2);
  assert.equal(place.querySelector("output")?.textContent, "1");
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
  assert.equal(devStats().violations[idOf(mounted)], undefined);
});

test("DOM 変更検査:Island の中の書き込みと Island 自身の属性は数えない。Island の外の書き込みは数える", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const body = defineRef(Island);
    const p = defineRef("p");
    return {
      view: html(jsx("div", { children: [jsx(Island, { ref: body }), jsx("p", { ref: p, children: "x" })] })),
      connect: ({ use, unsafeElement }) => {
        const island = use(body);
        island.append(document.createElement("section"));
        island.querySelector("section")!.setAttribute("data-lib", "1");
        island.setAttribute("contenteditable", "true");
        island.setTrustedHTML("<b>x</b>" as never);
        (island.firstChild as HTMLElement).append("text");
        unsafeElement(use(p)).setAttribute("data-outside", "1");
      },
    };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-outside/);
});

test("DOM 変更検査:一覧の行の中の Island の書き込みも数えない", async () => {
  captureErrors();
  const S = (): Blueprint => {
    const [state] = defineState({ items: [{ id: "a" }] }, {});
    const each = defineEach(state, st => st.items, item => item.id);
    const body = defineRef(Island);
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { children: jsx(Island, { ref: body }) })) })),
      connect: ({ use }) => { use(each).ref("a", body)!.append(document.createElement("i")); },
    };
  };
  track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
});

test("DOM 変更検査:<dialog> と <details> の open は数えないが、ほかの属性は数える", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const d = defineRef("dialog");
    const t = defineRef("details");
    return {
      view: html(jsx("div", { children: [jsx("dialog", { ref: d, children: "d" }), jsx("details", { ref: t, children: jsx("summary", { children: "s" }) })] })),
      connect: ({ use, unsafeElement }) => {
        use(d).showModal();
        use(d).close();
        use(d).showModal();
        unsafeElement(use(t)).setAttribute("open", "");
        unsafeElement(use(t)).removeAttribute("open");
        unsafeElement(use(d)).setAttribute("data-x", "1");
      },
    };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-x/);
});

test("DOM 変更検査:open 属性でも、<dialog> と <details> 以外の要素は数える", async () => {
  captureErrors();
  track(mount(rogue(el => el.setAttribute("open", "")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
});

test("DOM 変更検査:子のスタンザの書き込みは、親ではなく子の ID で数える", async () => {
  captureErrors();
  let childId = "";
  const Child = rogue(el => { childId = el.closest("[data-stanza]")!.getAttribute("data-stanza")!; el.setAttribute("data-child", "1"); });
  const Parent = (): Blueprint => {
    return { view: html(jsx("div", { children: jsx(Child, {}) })) };
  };
  const mounted = track(mount(Parent, host()));
  await flush();
  assertDev();
  assert.notEqual(childId, idOf(mounted));
  assert.deepEqual(devStats().violations, { [childId]: 1 });
});

test("DOM 変更検査:スタンザの外(マウント先の要素)への書き込みは数えない", async () => {
  const errors = captureErrors();
  const place = host();
  track(mount(rogue(() => {}), place));
  await flush();
  assertDev();
  place.setAttribute("data-outside", "1");
  place.append(document.createElement("em"));
  document.body.setAttribute("data-body", "1");
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("DOM 変更検査:head への書き込み(開発サーバーが足すスタイルなど)は数えない", async () => {
  const errors = captureErrors();
  track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  const style = document.createElement("style");
  document.head.append(style);
  style.remove();
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("DOM 変更検査:vite-error-overlay を足すだけの変化は数えない", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  mounted.element.append(document.createElement("vite-error-overlay"));
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("DOM 変更検査:何も書かない connect は、数も console.error も出さない", async () => {
  const errors = captureErrors();
  track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("DOM 変更検査:入力欄の value を要素ハンドルで書くのは(属性ではなくプロパティなので)数えない", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const f = defineRef("input");
    return {
      view: html(jsx("input", { ref: f })),
      connect: ({ use }) => { use(f).value = "v"; use(f).focus(); },
    };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal((mounted.element as HTMLInputElement).value, "v");
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("DOM 変更検査:input イベントで入力しても(ブラウザが値を持つ)数えない", async () => {
  captureErrors();
  const S = (): Blueprint => {
    const f = defineRef("input");
    return { view: html(jsx("input", { ref: f })) };
  };
  const mounted = track(mount(S, host()));
  input(mounted.element as HTMLInputElement, "abc");
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
});

test("DOM 変更検査:再描画の中で動く子の connect の書き込みは数え、直前のランタイムの書き込みは数えない", async () => {
  const errors = captureErrors();
  const Child = rogue(el => el.setAttribute("data-child", "1"));
  const Parent = (): Blueprint => {
    const [state, actions] = defineState({ open: false, n: 0 }, { go: st => ({ open: true, n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { onclick: actions.go, children: state.bind.n }),
        jsx(Child, { present: state.bind.open }),
      ] })),
    };
  };
  const place = host();
  const mounted = track(mount(Parent, place));
  assertDev();
  click(place.querySelector("button")!);
  await flush();
  const childId = place.querySelector("p")!.closest("[data-stanza]")!.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [childId]: 1 });
  assert.equal(devStats().violations[idOf(mounted)], undefined);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-child/);
});

test("DOM 変更検査:subscribe のリスナーの中の書き込みも数える", async () => {
  const errors = captureErrors();
  const S = (): Blueprint => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const p = defineRef("p");
    return {
      view: html(jsx("div", { children: [jsx("button", { onclick: actions.inc }), jsx("p", { ref: p, children: state.bind.n })] })),
      connect: ({ use, unsafeElement, signal }) => {
        use(state).subscribe(() => { unsafeElement(use(p)).setAttribute("data-sub", "1"); }, { signal });
      },
    };
  };
  const place = host();
  const mounted = track(mount(S, place));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  click(place.querySelector("button")!);
  await flush();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-sub/);
});

test("DOM 変更検査:Island の中に mount したスタンザの中は、Island の中でも数える", async () => {
  const errors = captureErrors();
  const Inner = rogue(el => el.setAttribute("data-inner", "1"));
  let innerId = "";
  const S = (): Blueprint => {
    const body = defineRef(Island);
    return {
      view: html(jsx("div", { children: jsx(Island, { ref: body }) })),
      connect: ({ use }) => {
        const m = track(mount(Inner, use(body) as unknown as Element));
        innerId = idOf(m);
      },
    };
  };
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.notEqual(innerId, "");
  assert.deepEqual(devStats().violations, { [innerId]: 1 });
  assert.equal(devStats().violations[idOf(mounted)], undefined);
  assert.match(String(errors.calls[0]![0]), /属性 data-inner/);
});

test("DOM 変更検査(mountApp):ルート要素の直下に配置したスタンザの書き込みは数え、ルートがマウントしていない静的な部分への書き込みは数えない", async () => {
  captureErrors();
  const untouched = host("main");   // index.html に手で書かれた、ルートがマウントしたのではない要素
  untouched.textContent = "静的";
  const Rogue = rogue(el => el.setAttribute("data-rogue", "1"));
  const App = (): Blueprint => {
    return { view: html(jsx("div", { children: [jsx("div", { id: "slot", children: jsx(Rogue, {}) })] })) };
  };
  track(mountApp(App, document.body));
  assertDev();
  await flush();
  const rogueId = document.querySelector("#slot [data-stanza]")!.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [rogueId]: 1 });
  // 静的な部分に外から書いても数えない
  untouched.setAttribute("data-x", "1");
  untouched.textContent = "書き換え";
  await flush();
  assert.deepEqual(devStats().violations, { [rogueId]: 1 });
});

test("DOM 変更検査: <html> に対するチャネルの属性への書き込みだけを数える", async () => {
  captureErrors();
  const source = { get: () => ({ mode: "a" as const }), subscribe() {} };
  track(createRoot({ channels: [watchChannel.from(source, st => ({ mode: st.mode }))] }));
  assertDev();
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-unrelated", "1");
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-cwatch-mode", "b");
  await flush();
  assert.deepEqual(devStats().violations, { root: 1 });
});
