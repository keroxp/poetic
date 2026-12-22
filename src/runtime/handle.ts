/// <reference path="../trusted-types.d.ts" />
// Island の DOM 要素と、要素ハンドル(見た目を作らない操作だけを持つ)。

import { FIXED_VALUE_TYPES } from "../dom-names.ts";
import type { ElementHandle } from "../define.ts";
import { nativeSetHTML, setSanitizedHTML } from "./island-html.ts";

// ---- Island ----

/** Island の DOM 要素に setHTML と setTrustedHTML を足して返す。型(IslandElement)は innerHTML などの書き込みを禁じ、書き込みをここに集める。 */
export function islandOf(el: Element): Element {
  if (!Object.hasOwn(el, "setTrustedHTML")) {
    const native = nativeSetHTML(el);
    Object.defineProperties(el, {
      // 文字列を受ける口。常に Sanitizer 既定の消し方を通る
      setHTML: { value(html: string) { setSanitizedHTML(this as Element, String(html), native); } },
      // TrustedHTML を受ける口。既定は setHTML と同じ消し方。{ sanitize: false } のときだけそのまま入れる
      setTrustedHTML: {
        value(html: TrustedHTML, options?: { sanitize?: boolean }) {
          if (options?.sanitize === false) (this as { innerHTML: string | TrustedHTML }).innerHTML = html;
          else setSanitizedHTML(this as Element, String(html), native);
        },
      },
    });
  }
  return el;
}

// ---- 要素ハンドル ----

const RAW = Symbol("poetic.stanza.raw");
const handles = new WeakMap<Element, ElementHandle>();

export function rawOf(value: unknown): Node | null {
  if (value instanceof Node) return value;
  const raw = (value as { [RAW]?: Element } | null)?.[RAW];
  if (!raw) throw new TypeError("要素ハンドルではありません");
  return raw;
}

/** 見た目を作らない操作だけを持つ要素ハンドル。属性・テキスト・構造・スタイルには触れない。 */
export function handleOf(el: Element): ElementHandle {
  const cached = handles.get(el);
  if (cached) return cached;
  const html = el as HTMLElement;
  const handle: Record<string | symbol, unknown> = {
    [RAW]: el,
    addEventListener(type: string, listener: (event: Event) => void, options: { signal?: AbortSignal }) {
      if (!options?.signal) throw new Error("addEventListener には connect の signal を渡します");
      el.addEventListener(type, listener, options);
    },
    focus: (options?: FocusOptions) => html.focus(options),
    blur: () => html.blur(),
    scrollIntoView: (options?: boolean | ScrollIntoViewOptions) => el.scrollIntoView(options),
    getBoundingClientRect: () => el.getBoundingClientRect(),
    setPointerCapture: (id: number) => el.setPointerCapture(id),
    releasePointerCapture: (id: number) => el.releasePointerCapture(id),
    hasPointerCapture: (id: number) => el.hasPointerCapture(id),
    contains: (other: unknown) => other !== null && el.contains(rawOf(other)),
  };
  const property = (name: string, writable: boolean, check?: (value: unknown) => void) => Object.defineProperty(handle, name, {
    enumerable: true,
    get: () => (el as unknown as Record<string, unknown>)[name],
    set: writable ? (value: unknown) => { check?.(value); (el as unknown as Record<string, unknown>)[name] = value; } : undefined,
  });
  // バインディングで type が変わることがあるので、書くたびに調べる。
  const editable = (value: unknown) => {
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (!FIXED_VALUE_TYPES.has(type)) return;
    if (type === "file") {
      if (value === "") return;
      throw new Error(`<input type="file"> の value は、要素ハンドルでは書けません。選択を外すときだけ value = "" を使えます`);
    }
    const hint = type === "checkbox" || type === "radio" ? "チェックの状態は要素ハンドルの checked で動かします"
      : "";
    throw new Error(`<input type="${type}"> の value は、要素ハンドルでは書けません(ユーザーが編集する値ではありません)。value は JSX の属性に書き、変わる値は状態からバインドします(value={state.bind.x})${hint && `。${hint}`}`);
  };
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    property("value", true, el instanceof HTMLInputElement ? editable : undefined);
    property("selectionStart", false);
    property("selectionEnd", false);
    handle.select = () => el.select();
    handle.setSelectionRange = (start: number | null, end: number | null, direction?: "forward" | "backward" | "none") => el.setSelectionRange(start, end, direction);
  }
  if (el instanceof HTMLInputElement) {
    property("checked", true);
    property("files", false);
  }
  if (el instanceof HTMLSelectElement) property("value", true);
  if (el instanceof HTMLDialogElement) {
    handle.showModal = () => el.showModal();
    handle.close = (returnValue?: string) => el.close(returnValue);
    property("open", false);
  }
  Object.freeze(handle);
  handles.set(el, handle as unknown as ElementHandle);
  return handle as unknown as ElementHandle;
}
