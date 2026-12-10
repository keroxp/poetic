// 対象:src/runtime/watch.ts。開発時の見張り(違反の数え上げ、島・dialog・head・根の外の除外)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, input, track } from "../testing/dom.ts";
import { test } from "node:test";
import { Island, createChannel, type FolioDefinition, html, oneOf, type StanzaDefinition, defineState, defineRef, defineEach } from "../index.ts";
import { createRoot, mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const totalViolations = (): number => Object.values(devStats().violations).reduce((a, b) => a + b, 0);
const idOf = (m: { element: Element }): string => m.element.getAttribute("data-stanza")!;

// ---- connect の呼ばれ方 ----

// ---- 要素の取っ手 ----

// ---- ref の誤用 ----

// ---- 島 ----

// ---- 他のスタンザのハンドル ----

// ---- connect の外で use を呼ぶ ----

// ---- 開発時の見張り ----

/** connect の中で p を書く(書き方を渡す) */
function rogue(write: (el: HTMLElement) => void) {
  return (): StanzaDefinition => {
    const p = defineRef("p");
    return {
      view: html(jsx("p", { ref: p, children: "x" })),
      connect: ({ use, unsafeElement }) => { write(unsafeElement(use(p))); },
    };
  };
}

const watchChannel = createChannel("cwatch", { mode: oneOf(["a", "b"], { default: "a" }) });

// ---- 取っ手で value を書けない input(RULES.md 8 章) ----

test("見張り:connect が属性を書くと、スタンザの ID つきで console.error に出て、数えられる", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(el => el.setAttribute("data-rogue", "1")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), new RegExp(`\\[stanza\\] ${idOf(mounted)}: 描き直し以外で DOM が変わりました\\(属性 data-rogue\\)`));
  assert.equal(errors.calls[0]![1], mounted.element);
});

test("見張り:connect がテキストを書くと「テキスト」、子要素を足すと「子要素」として知らせる", async () => {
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

test("見張り:書いた回数だけ数える。スタンザごとに別々に数える", async () => {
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

test("見張り:イベントのリスナーなど、connect を抜けた後の書き込みも知らせる", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:書き込みの直後にランタイムが描き直しても、その書き込みは数えられる(取りこぼさず、二重にも数えない)", async () => {
  captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:ランタイム自身の描き直し(束縛、属性、行の追加と削除)は数えない", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0, items: [{ id: "a" }] as { id: string }[], on: false }, {
      inc: st => ({ ...st, n: st.n + 1, on: !st.on }),
      more: st => ({ ...st, items: [...st.items, { id: String(st.items.length) + "x" }] }),
      less: st => ({ ...st, items: st.items.slice(1) }),
    });
    const rows = defineEach(state, st => st.items, item => item.id);
    return {
      view: html(jsx("div", { "data-active": state.bind.on, children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { id: "inc", onClick: actions.inc }),
        jsx("button", { id: "more", onClick: actions.more }),
        jsx("button", { id: "less", onClick: actions.less }),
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

test("見張り:島の中の書き込みと島自身の属性は数えない。島の外の書き込みは数える", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:一覧の行の中の島の書き込みも数えない", async () => {
  captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:<dialog> と <details> の open は数えないが、ほかの属性は数える", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:open 属性でも、<dialog> と <details> 以外の要素は数える", async () => {
  captureErrors();
  track(mount(rogue(el => el.setAttribute("open", "")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
});

test("見張り:子のスタンザの書き込みは、親ではなく子の ID で数える", async () => {
  captureErrors();
  let childId = "";
  const Child = rogue(el => { childId = el.closest("[data-stanza]")!.getAttribute("data-stanza")!; el.setAttribute("data-child", "1"); });
  const Parent = (): StanzaDefinition => {
    return { view: html(jsx("div", { children: jsx(Child, {}) })) };
  };
  const mounted = track(mount(Parent, host()));
  await flush();
  assertDev();
  assert.notEqual(childId, idOf(mounted));
  assert.deepEqual(devStats().violations, { [childId]: 1 });
});

test("見張り:スタンザの外(置き場所の要素)への書き込みは数えない", async () => {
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

test("見張り:head への書き込み(開発サーバーが足すスタイルなど)は数えない", async () => {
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

test("見張り:vite-error-overlay を足すだけの変化は数えない", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  mounted.element.append(document.createElement("vite-error-overlay"));
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:何も書かない connect は、数も console.error も出さない", async () => {
  const errors = captureErrors();
  track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:入力欄の value を取っ手で書くのは(属性ではなくプロパティなので)数えない", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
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

test("見張り:input イベントで入力しても(ブラウザが値を持つ)数えない", async () => {
  captureErrors();
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return { view: html(jsx("input", { ref: f })) };
  };
  const mounted = track(mount(S, host()));
  input(mounted.element as HTMLInputElement, "abc");
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
});

test("見張り:描き直しの中で動く子の connect の書き込みは数え、直前のランタイムの書き込みは数えない", async () => {
  const errors = captureErrors();
  const Child = rogue(el => el.setAttribute("data-child", "1"));
  const Parent = (): StanzaDefinition => {
    const [state, actions] = defineState({ open: false, n: 0 }, { go: st => ({ open: true, n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { onClick: actions.go, children: state.bind.n }),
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

test("見張り:subscribe のリスナーの中の書き込みも数える", async () => {
  const errors = captureErrors();
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const p = defineRef("p");
    return {
      view: html(jsx("div", { children: [jsx("button", { onClick: actions.inc }), jsx("p", { ref: p, children: state.bind.n })] })),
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

test("見張り:島の中に mount したスタンザの中は、島の中でも数える", async () => {
  const errors = captureErrors();
  const Inner = rogue(el => el.setAttribute("data-inner", "1"));
  let innerId = "";
  const S = (): StanzaDefinition => {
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

test("見張り(createRoot):根の直下に置いたスタンザの書き込みは数え、根が置いていない静的な部分への書き込みは数えない", async () => {
  captureErrors();
  const untouched = host("main");   // index.html に手で書かれた、ルートが置いたのではない要素
  untouched.textContent = "静的";
  const Rogue = rogue(el => el.setAttribute("data-rogue", "1"));
  const App = (): FolioDefinition => {
    return { kind: "folio", view: html(jsx("body", { children: [jsx("div", { id: "slot", children: jsx(Rogue, {}) })] })) };
  };
  track(createRoot(App, document.body));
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

test("見張り(createRoot):<html> の属性への書き込みは、チャネルの属性だけを根の ID で数える", async () => {
  captureErrors();
  const App = (): FolioDefinition => {
    const [state] = defineState({ mode: "a" as "a" | "b" }, {});
    return {
      kind: "folio",
      view: html(jsx("body", { children: jsx("p", { children: "x" }) })),
      channels: [watchChannel.from(state, st => ({ mode: st.mode }))],
    };
  };
  track(createRoot(App, document.body));
  assertDev();
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-unrelated", "1");
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-cwatch-mode", "b");
  await flush();
  const rootId = document.body.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [rootId]: 1 });
});
