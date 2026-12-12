// 対象:src/runtime/handle.ts。要素の取っ手(focus、value、checked、dialog、addEventListener の signal)。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)。

import { assertDev, captureErrors, click, devStats, flush, host, track } from "../testing/dom.ts";
import { test } from "node:test";
import { html, type StanzaDefinition, type ElementHandle, type InputHandle, type SelectHandle, type DialogHandle, type TextFieldHandle, defineState, defineRef } from "../index.ts";
import { mount } from "../testing/mount.ts";
import { jsx } from "../jsx-runtime.ts";
import assert from "node:assert/strict";

const totalViolations = (): number => Object.values(devStats().violations).reduce((a, b) => a + b, 0);

// ---- 取っ手で value を書けない input(RULES.md 8 章) ----

/** <input type=…> を 1 つ持ち、connect で取っ手を取り出すスタンザ。value 属性は attrs で渡す */
function field(type: string | undefined, attrs: Record<string, unknown> = {}) {
  const probe: { handle?: InputHandle } = {};
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return {
      view: html(jsx("div", { children: jsx("input", { ref: f, ...(type === undefined ? {} : { type }), ...attrs }) })),
      connect: ({ use }) => { probe.handle = use(f); },
    };
  };
  return { S, probe };
}

test("取っ手の addEventListener はリスナーを付け、signal を中断すると外れる", () => {
  const abort = new AbortController();
  let count = 0;
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b, children: "b" })),
      connect: ({ use }) => { use(b).addEventListener("click", () => { count++; }, { signal: abort.signal }); },
    };
  };
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(count, 1);
  abort.abort();
  click(place.querySelector("button")!);
  assert.equal(count, 1);
});

test("connect の signal で付けたリスナーは、stop の後は動かない", () => {
  let count = 0;
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use, signal }) => { use(b).addEventListener("click", () => { count++; }, { signal }); },
    };
  };
  const mounted = mount(S, host());
  const button = mounted.element as HTMLElement;
  click(button);
  assert.equal(count, 1);
  mounted.stop();
  click(button);
  assert.equal(count, 1);
});

test("取っ手の addEventListener は、signal がないと例外にする(options 自体がない場合も)", () => {
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { (use(b) as unknown as { addEventListener(t: string, l: () => void, o?: unknown): void }).addEventListener("click", () => {}, {}); },
    };
  };
  assert.throws(() => mount(S, host()), /addEventListener には connect の signal を渡します/);
  const T = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { (use(b) as unknown as { addEventListener(t: string, l: () => void): void }).addEventListener("click", () => {}); },
    };
  };
  assert.throws(() => mount(T, host()), /addEventListener には connect の signal を渡します/);
});

test("取っ手は見た目を書く口(textContent、setAttribute、classList、querySelector、parentElement)を持たない", () => {
  let handle: Record<string, unknown> | undefined;
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { handle = use(b) as unknown as Record<string, unknown>; },
    };
  };
  track(mount(S, host()));
  for (const name of ["textContent", "innerHTML", "setAttribute", "classList", "querySelector", "parentElement", "style", "remove", "append"]) {
    assert.equal(name in handle!, false, name);
  }
  for (const name of ["addEventListener", "focus", "blur", "scrollIntoView", "getBoundingClientRect", "setPointerCapture", "releasePointerCapture", "hasPointerCapture", "contains"]) {
    assert.equal(typeof handle![name], "function", name);
  }
});

test("同じ ref を何度 use しても、同じ取っ手が返る", () => {
  const seen: unknown[] = [];
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { seen.push(use(b), use(b)); },
    };
  };
  track(mount(S, host()));
  assert.equal(seen[0], seen[1]);
});

test("取っ手の focus と blur は、要素のフォーカスを動かす", () => {
  let handle: ElementHandle | undefined;
  const S = (): StanzaDefinition => {
    const b = defineRef("button");
    return {
      view: html(jsx("button", { ref: b, children: "b" })),
      connect: ({ use }) => { handle = use(b); },
    };
  };
  const mounted = track(mount(S, host()));
  handle!.focus();
  assert.equal(document.activeElement, mounted.element);
  handle!.blur();
  assert.notEqual(document.activeElement, mounted.element);
});

test("取っ手の contains は、要素・取っ手・イベントの target の包含を判定し、null は false", () => {
  let outer: ElementHandle | undefined;
  let inner: ElementHandle | undefined;
  let rawInner: HTMLElement | undefined;
  let nullResult = true;
  const S = (): StanzaDefinition => {
    const a = defineRef("div");
    const b = defineRef("span");
    return {
      view: html(jsx("div", { ref: a, children: [jsx("span", { ref: b, children: "x" }), jsx("p", { children: "y" })] })),
      connect: ({ use, unsafeElement }) => {
        outer = use(a);
        inner = use(b);
        rawInner = unsafeElement(inner);
        nullResult = outer.contains(null);
      },
    };
  };
  const mounted = track(mount(S, host()));
  assert.equal(outer!.contains(inner!), true);
  assert.equal(inner!.contains(outer!), false);
  assert.equal(outer!.contains(rawInner!), true);
  assert.equal(outer!.contains(mounted.element.querySelector("p")), true);
  assert.equal(inner!.contains(mounted.element.querySelector("p")), false);
  assert.equal(outer!.contains(outer!), true, "自分自身を含む");
  assert.equal(nullResult, false);
  assert.throws(() => outer!.contains({} as never), /要素の取っ手ではありません/);
});

test("input の取っ手は value を読み書きでき、書いた値は要素に出る", () => {
  let handle: InputHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "text" })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLInputElement;
  handle!.value = "abc";
  assert.equal(el.value, "abc");
  el.value = "xyz";
  assert.equal(handle!.value, "xyz");
});

test("input の取っ手は checked を読み書きできる", () => {
  let handle: InputHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "checkbox" })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLInputElement;
  assert.equal(handle!.checked, false);
  handle!.checked = true;
  assert.equal(el.checked, true);
  el.checked = false;
  assert.equal(handle!.checked, false);
});

test("input の取っ手は select() と setSelectionRange() を持ち、selectionStart / End は読むだけ", () => {
  let handle: InputHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "text" })),
      connect: ({ use }) => { handle = use(f); handle.value = "hello"; },
    };
  };
  track(mount(S, host()));
  handle!.setSelectionRange(1, 3);
  assert.equal(handle!.selectionStart, 1);
  assert.equal(handle!.selectionEnd, 3);
  handle!.select();
  assert.equal(handle!.selectionStart, 0);
  assert.equal(handle!.selectionEnd, 5);
  assert.throws(() => { (handle as unknown as { selectionStart: number }).selectionStart = 2; }, TypeError);
  assert.throws(() => { (handle as unknown as { selectionEnd: number }).selectionEnd = 2; }, TypeError);
});

test("textarea の取っ手は value を読み書きでき、checked は持たない", () => {
  let handle: TextFieldHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("textarea");
    return {
      view: html(jsx("textarea", { ref: f, children: "はじめ" })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLTextAreaElement;
  assert.equal(handle!.value, "はじめ");
  handle!.value = "あと";
  assert.equal(el.value, "あと");
  assert.equal("checked" in handle!, false);
  assert.equal(typeof handle!.select, "function");
});

test("div の取っ手は value を持たない", () => {
  let handle: Record<string, unknown> | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use }) => { handle = use(f) as unknown as Record<string, unknown>; },
    };
  };
  track(mount(S, host()));
  for (const name of ["value", "checked", "select", "setSelectionRange", "showModal", "open"]) assert.equal(name in handle!, false, name);
});

test("select の取っ手は value を読み書きできる", () => {
  let handle: SelectHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("select");
    return {
      view: html(jsx("div", { children: jsx("select", { ref: f, children: [jsx("option", { value: "a", children: "A" }), jsx("option", { value: "b", children: "B" })] }) })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  const el = mounted.element.querySelector("select")!;
  assert.equal(handle!.value, "a");
  handle!.value = "b";
  assert.equal(el.value, "b");
  assert.equal("selectionStart" in handle!, false);
});

test("dialog の取っ手は showModal / close ができ、open は読むだけ", () => {
  let handle: DialogHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("dialog");
    return {
      view: html(jsx("dialog", { ref: f, children: "d" })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLDialogElement;
  assert.equal(handle!.open, false);
  handle!.showModal();
  assert.equal(handle!.open, true);
  assert.equal(el.hasAttribute("open"), true);
  handle!.close();
  assert.equal(handle!.open, false);
  assert.throws(() => { (handle as unknown as { open: boolean }).open = true; }, TypeError);
});

test("dialog の close(returnValue) は returnValue を要素に残す", () => {
  let handle: DialogHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("dialog");
    return {
      view: html(jsx("dialog", { ref: f })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  const mounted = track(mount(S, host()));
  handle!.showModal();
  handle!.close("done");
  assert.equal((mounted.element as HTMLDialogElement).returnValue, "done");
});

test("取っ手の getBoundingClientRect は、要素の矩形を返す(レイアウトがないので値は検証しない)", () => {
  let handle: ElementHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use }) => { handle = use(f); },
    };
  };
  track(mount(S, host()));
  const rect = handle!.getBoundingClientRect();
  assert.equal(typeof rect.width, "number");
  assert.equal(typeof rect.height, "number");
});

test("取っ手の scrollIntoView と pointer capture 系は、要素の同じ名前の操作に引数と戻り値をそのまま渡す", () => {
  const calls: Array<[string, unknown[]]> = [];
  let handle: ElementHandle | undefined;
  const S = (): StanzaDefinition => {
    const f = defineRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use, unsafeElement }) => {
        handle = use(f);
        const el = unsafeElement(handle) as unknown as Record<string, unknown>;
        el.scrollIntoView = (...args: unknown[]) => { calls.push(["scrollIntoView", args]); };
        el.setPointerCapture = (...args: unknown[]) => { calls.push(["setPointerCapture", args]); };
        el.releasePointerCapture = (...args: unknown[]) => { calls.push(["releasePointerCapture", args]); };
        el.hasPointerCapture = (...args: unknown[]) => { calls.push(["hasPointerCapture", args]); return true; };
      },
    };
  };
  track(mount(S, host()));
  handle!.scrollIntoView({ block: "center" });
  handle!.setPointerCapture(7);
  handle!.releasePointerCapture(8);
  assert.equal(handle!.hasPointerCapture(9), true);
  assert.deepEqual(calls, [
    ["scrollIntoView", [{ block: "center" }]],
    ["setPointerCapture", [7]],
    ["releasePointerCapture", [8]],
    ["hasPointerCapture", [9]],
  ]);
});

test("見張り:checkbox の value を connect で取っ手に書くと例外になり、見張りは鳴らない", async () => {
  captureErrors();
  // 見張りを先に動かしておく(下の mount は例外で終わる)
  track(mount(field("text").S, host()));
  assertDev();
  const S = (): StanzaDefinition => {
    const f = defineRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "checkbox" })),
      connect: ({ use }) => { use(f).value = "abc"; },
    };
  };
  const place = host();
  assert.throws(() => mount(S, place), /<input type="checkbox"> の value は、取っ手では書けません.*JSX の属性.*checked/);
  assert.equal(place.children.length, 0);
  await flush();
  assert.equal(totalViolations(), 0);
});

for (const type of ["checkbox", "radio", "hidden", "button", "submit", "reset", "image", "file"]) {
  test(`input type=${type} の value は、取っ手で空でない文字列を書くと例外になり、値も属性も変わらない(読むことはできる)`, async () => {
    captureErrors();
    const { S, probe } = field(type, type === "file" ? {} : { value: "first" });
    const mounted = track(mount(S, host()));
    assertDev();
    const el = mounted.element.querySelector("input")!;
    const before = el.getAttribute("value");
    assert.throws(() => { probe.handle!.value = "abc"; }, new RegExp(`<input type="${type}"> の value は、取っ手では書けません`));
    assert.equal(el.getAttribute("value"), before);
    if (type !== "file") assert.equal(probe.handle!.value, "first");
    await flush();
    assert.equal(totalViolations(), 0);
  });
}

test("type を大文字で書いた checkbox でも、value は取っ手で書けず、値も属性も変わらない(見張りは鳴らない)", async () => {
  captureErrors();
  const { S, probe } = field("CHECKBOX", { value: "first" });
  const mounted = track(mount(S, host()));
  assertDev();
  const el = mounted.element.querySelector("input")!;
  assert.throws(() => { probe.handle!.value = "abc"; }, /<input type="checkbox"> の value は、取っ手では書けません/);
  assert.equal(el.getAttribute("value"), "first");
  assert.equal(probe.handle!.value, "first");
  await flush();
  assert.equal(totalViolations(), 0);
});

test("type を状態から束縛した欄は、書くたびにいまの type で判定する(text のときは書け、checkbox に変わった後は例外になる)", async () => {
  captureErrors();
  const probe: { handle?: InputHandle; toggle?: () => void } = {};
  const S = (): StanzaDefinition => {
    const [state, actions] = defineState({ t: "text" }, { toggle: st => ({ t: st.t === "text" ? "checkbox" : "text" }) });
    const f = defineRef("input");
    return {
      view: html(jsx("div", { children: jsx("input", { ref: f, type: state.bind.t }) })),
      connect: ({ use }) => { probe.handle = use(f); probe.toggle = use(actions).toggle; },
    };
  };
  const mounted = track(mount(S, host()));
  assertDev();
  const el = mounted.element.querySelector("input")!;
  probe.handle!.value = "abc";
  assert.equal(el.value, "abc");
  probe.toggle!();
  assert.equal(el.getAttribute("type"), "checkbox");
  assert.throws(() => { probe.handle!.value = "xyz"; }, /<input type="checkbox"> の value は、取っ手では書けません/);
  assert.equal(el.hasAttribute("value"), false);
  probe.toggle!();
  probe.handle!.value = "again";
  assert.equal(el.value, "again");
  await flush();
  assert.equal(totalViolations(), 0);
});

test("checkbox の checked は、取っ手で書ける(見張りは鳴らない)", async () => {
  captureErrors();
  const { S, probe } = field("checkbox", { value: "on" });
  const mounted = track(mount(S, host()));
  assertDev();
  probe.handle!.checked = true;
  assert.equal(mounted.element.querySelector("input")!.checked, true);
  await flush();
  assert.equal(totalViolations(), 0);
});

for (const type of [undefined, "text", "search", "email", "number", "password"]) {
  test(`input${type ? ` type=${type}` : "(type なし)"} の value は、従来どおり取っ手で書ける(見張りは鳴らない)`, async () => {
    captureErrors();
    const { S, probe } = field(type);
    const mounted = track(mount(S, host()));
    assertDev();
    const text = type === "number" ? "42" : "abc";
    probe.handle!.value = text;
    assert.equal(mounted.element.querySelector("input")!.value, text);
    assert.equal(probe.handle!.value, text);
    await flush();
    assert.equal(totalViolations(), 0);
  });
}

test("textarea と select の value は、従来どおり取っ手で書ける(見張りは鳴らない)", async () => {
  captureErrors();
  const probe: { area?: TextFieldHandle; choice?: SelectHandle } = {};
  const S = (): StanzaDefinition => {
    const area = defineRef("textarea");
    const choice = defineRef("select");
    return {
      view: html(jsx("div", { children: [
        jsx("textarea", { ref: area }),
        jsx("select", { ref: choice, children: [jsx("option", { value: "a", children: "A" }), jsx("option", { value: "b", children: "B" })] }),
      ] })),
      connect: ({ use }) => { probe.area = use(area); probe.choice = use(choice); },
    };
  };
  const mounted = track(mount(S, host()));
  assertDev();
  probe.area!.value = "本文";
  probe.choice!.value = "b";
  assert.equal(mounted.element.querySelector("textarea")!.value, "本文");
  assert.equal(mounted.element.querySelector("select")!.value, "b");
  await flush();
  assert.equal(totalViolations(), 0);
});

test("file の取っ手で選択を読み、空文字でリセットできる", async () => {
  captureErrors();
  const { S, probe } = field("file");
  const mounted = track(mount(S, host()));
  const el = mounted.element.querySelector("input")!;
  // happy-dom の FileList に利用者の選択を入れる
  const file = new File(["abc"], "a.txt");
  Array.prototype.push.call(el.files, file);
  const handle = probe.handle!;
  assert.equal(handle.files?.[0], file);
  assert.equal(Reflect.set(handle, "files", null), false);
  assert.throws(() => { handle.value = "a.txt"; }, /file/);
  assert.equal(handle.files?.length, 1);
  handle.value = "";
  assert.equal(handle.files?.length, 0);
  assert.equal(handle.value, "");
  await flush();
  assert.equal(totalViolations(), 0);
});
