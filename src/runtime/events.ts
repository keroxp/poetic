// data-on の操作を、置いた根に付けたリスナーで配る(イベントの委譲)。

import { app, instances } from "./context.ts";
import { operation } from "./operation.ts";
import { ownerElement } from "./ownership.ts";
import { argValue } from "./values.ts";
import { guard } from "./error.ts";

/**
 * 委譲するイベントの種類。テンプレートや置く中身の data-on から集め、どの根にも同じ種類を付ける
 * (一覧の行のテンプレートは文書に 1 つで、どの根の中にも置かれうる)
 */
const types = new Set<string>();

/** 委譲の根(フォリオの根、mount した置き場所)。同じ要素に何度置いてもリスナーは 1 組 */
const roots = new Map<Element, { count: number; attached: Set<string>; controller: AbortController }>();

/** 入れ子の根(フォリオの根の中に mount した置き場所)の、どちらか先に受けた方だけが配る */
const dispatched = new WeakSet<Event>();

/** source(とその中のテンプレート)にある data-on のイベントの種類を覚え、今ある根に委譲のリスナーを付ける */
export function listenFor(source: Document | DocumentFragment | Element) {
  const scan = (from: Document | DocumentFragment | Element) => {
    const all = from instanceof Element && from.hasAttribute("data-on") ? [from, ...from.querySelectorAll("[data-on]")] : [...from.querySelectorAll("[data-on]")];
    for (const el of all) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entryType(entry));
    }
    for (const template of from.querySelectorAll("template")) scan((template as HTMLTemplateElement).content);
  };
  scan(source);
  for (const [root, state] of roots) for (const type of types) attach(root, state, type);
}

/**
 * 要素を委譲の根にする。置いた先の祖先が stopPropagation しても、根より内側で受けるので効く。
 * Shadow DOM の中の根でも、イベントは根に届く。signal が中断したら外す
 */
export function listenAt(root: Element, signal: AbortSignal) {
  if (signal.aborted) return;
  let state = roots.get(root);
  if (!state) {
    state = { count: 0, attached: new Set(), controller: new AbortController() };
    roots.set(root, state);
  }
  state.count++;
  for (const type of types) attach(root, state, type);
  const current = state;
  signal.addEventListener("abort", () => {
    if (--current.count > 0) return;
    current.controller.abort();
    if (roots.get(root) === current) roots.delete(root);
  }, { once: true });
}

function attach(root: Element, state: { attached: Set<string>; controller: AbortController }, type: string) {
  if (state.attached.has(type)) return;
  state.attached.add(type);
  // 泡立たないイベント(focus、blur、mouseenter など)は、根まで上がってこないので捕獲で受ける
  const capture = NON_BUBBLING.has(type);
  root.addEventListener(type, event => deliver(type, event), { signal: AbortSignal.any([app.signal, state.controller.signal]), capture });
}

/** 種類と扱い(click!prevent!bubble:save=… の click と prevent・bubble) */
function entryType(entry: string): string {
  return entry.slice(0, entry.indexOf(":")).split("!")[0]!;
}

function deliver(type: string, event: Event) {
  if (dispatched.has(event)) return;
  dispatched.add(event);
  // Text ノードは親の要素から辿る。document や window(ページ本体の scroll など)は照合しない
  const target = event.target;
  const start = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!start) return;
  // 島の中のライブラリが処理済みにした(defaultPrevented)イベントは、島の外の宣言に配らない(W35)。
  // 宣言の .on({ prevent }) が後で止めた分と混ざらないよう、配り始める前に見る
  const island = event.defaultPrevented ? start.closest("[data-island]") : null;
  for (let el: Element | null = start; el; el = el.parentElement) {
    const entry = el.getAttribute("data-on")?.split(" ").find(e => entryType(e) === type);
    if (!entry) continue;
    if (island && !island.contains(el)) return;
    const owner = ownerElement(el);
    const inst = owner && instances.get(owner);
    if (!inst) return;
    const colon = entry.indexOf(":");
    const flags = entry.slice(0, colon).split("!").slice(1);
    const spec = entry.slice(colon + 1);
    const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
    const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
    if (flags.includes("prevent")) event.preventDefault();
    // 操作(アクションの関数、依存の関数、ストアのアクション)が投げても、ブラウザのイベントの配送には返さない
    const element = el;
    guard(inst.def.id, "event", () => {
      const action = operation(inst, name);
      if (arg) action(argValue(inst, element, arg));
      else action();
    });
    // 既定では、いちばん内側の宣言だけが動く。.on({ bubble: true }) なら外側の宣言にも配る
    if (!flags.includes("bubble")) return;
  }
}

const NON_BUBBLING = new Set(["focus", "blur", "mouseenter", "mouseleave", "pointerenter", "pointerleave", "load", "error", "scroll", "toggle", "invalid"]);
