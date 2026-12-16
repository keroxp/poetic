// data-on の操作を、置いた根に付けたリスナーで配る(イベントの委譲)。

import type { EVENTS } from "../dom-names.ts";
import { app, instances } from "./context.ts";
import { operation } from "./operation.ts";
import { ownerElement } from "./ownership.ts";
import { argValue } from "./values.ts";
import { guardEvent } from "./error.ts";
import { handlerTools } from "./connect.ts";
import { userCode } from "./watch.ts";

/**
 * 委譲するイベントの種類。テンプレートや置く中身の data-on から集め、どの根にも同じ種類を付ける
 * (一覧の行のテンプレートは文書に 1 つで、どの根の中にも置かれうる)
 */
const types = new Set<string>();

/** 委譲の根(mount の置き場所)。同じ要素に何度置いてもリスナーは 1 組 */
const roots = new Map<Element, { count: number; attached: Set<string>; controller: AbortController }>();

/**
 * イベントごとの配り具合。根は入れ子になりうる(入れ子の静的な要素や島の中の置き場所)ので、
 * 各根は自分が受け持つ宣言(いちばん近い根が自分の要素)だけを配り、残りは外側の根が受けたときに配る。
 * 外側の宣言は、間にある要素(島の中のライブラリ、connect のリスナー)が動いた後に配られる
 */
interface Delivery {
  /** 受けた根と、標的。同じ根が 2 回受けたか、標的が変わったら、同じ Event を dispatch し直したとみなして初めから配る */
  seen: Set<Element>;
  target: EventTarget | null;
  /** いちばん内側の宣言が配り終えた(bubble でない)。外側の根は配らない */
  done: boolean;
  /** 宣言の .on({ prevent }) またはハンドラが止めた */
  ours: boolean;
  /** ランタイムの外(島の中のライブラリなど)が止めた */
  others: boolean;
}
const deliveries = new WeakMap<Event, Delivery>();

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
  // 配達をバッチで包まない。操作(アクション、命令の受け手、props の関数)を 1 つ呼ぶたびに描き終えるので、
  // 受け手の中でアクションを呼んだ次の行から、DOM は最新(W38)。まとめたいときは、受け手が batch() で包む
  root.addEventListener(type, event => deliver(root, type, event, capture), { signal: AbortSignal.any([app.signal, state.controller.signal]), capture });
}

/** 種類と扱い(click!prevent!bubble:save=… の click と prevent・bubble) */
function entryType(entry: string): string {
  return entry.slice(0, entry.indexOf(":")).split("!")[0]!;
}

function deliver(root: Element, type: string, event: Event, capture: boolean) {
  // 標的から上へ。Shadow DOM を越えても辿れるよう composedPath を使う(target は影の外で付け替えられる)。
  // Text ノード、document、window(ページ本体の scroll など)は照合しない
  const composed = event.composedPath();
  let state = deliveries.get(event);
  if (!state || state.seen.has(root) || state.target !== (composed[0] ?? null)) {
    state = { seen: new Set(), target: composed[0] ?? null, done: false, ours: false, others: false };
    deliveries.set(event, state);
  }
  state.seen.add(root);
  if (state.done) return;
  if (event.defaultPrevented && !state.ours) state.others = true;
  const path = composed.filter((n): n is Element => n instanceof Element);
  if (!path.length) return;
  // 各要素を受け持つ根(いちばん近い委譲の根)
  const owners: (Element | null)[] = new Array(path.length);
  let current: Element | null = null;
  for (let i = path.length - 1; i >= 0; i--) {
    if (roots.has(path[i]!)) current = path[i]!;
    owners[i] = current;
  }
  // 捕獲で受ける種類(泡立たない)は外側の根が先に受けるので、標的にいちばん近い根がまとめて配る
  if (capture && owners[0] !== root) return;
  // 島の中のライブラリが処理済みにした(defaultPrevented)イベントは、島の外の宣言に配らない(W35)
  const islandAt = path.findIndex(el => el.hasAttribute("data-island"));
  for (let i = 0; i < path.length; i++) {
    if (!capture && owners[i] !== root) continue;
    const el = path[i]!;
    const entry = el.getAttribute("data-on")?.split(" ").find(e => entryType(e) === type);
    if (!entry) continue;
    if (state.others && islandAt >= 0 && i > islandAt) { state.done = true; return; }
    const owner = ownerElement(el);
    const inst = owner && instances.get(owner);
    if (!inst) { state.done = true; return; }
    const colon = entry.indexOf(":");
    const flags = entry.slice(0, colon).split("!").slice(1);
    const spec = entry.slice(colon + 1);
    const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
    const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
    const stopped = event.cancelBubble;
    const prevented = event.defaultPrevented;
    if (flags.includes("prevent")) event.preventDefault();
    // ハンドラも操作も、宣言したスタンザの例外として知らせる。
    guardEvent(inst.def.id, () => {
      if (name.startsWith("$handler")) {
        const handler = inst.def.handlers[Number(name.slice("$handler".length))]!;
        return userCode(() => handler(handlerTools(inst), event));
      }
      const action = operation(inst, name);
      if (arg) action(argValue(inst, el, arg));
      else action();
    });
    if (!prevented && event.defaultPrevented) state.ours = true;
    // 既定では、いちばん内側の宣言だけが動く。.on({ bubble: true }) なら外側の宣言にも配る
    if ((!stopped && event.cancelBubble) || !flags.includes("bubble")) { state.done = true; return; }
  }
}

/**
 * 泡立たないイベント。置き場所まで上がってこないため捕獲で受ける。
 * `cancel` は <input> では泡立つが <dialog> では泡立たないため捕獲に含める。
 * `resize` は <video> でも泡立たない。
 */
const NON_BUBBLING = new Set<string>([
  "abort", "beforetoggle", "blur", "cancel", "canplay", "canplaythrough", "close", "command",
  "contextlost", "contextrestored", "cuechange", "durationchange", "emptied", "ended", "error",
  "focus", "invalid", "load", "loadeddata", "loadedmetadata", "loadstart",
  "mouseenter", "mouseleave", "pause", "play", "playing", "pointerenter", "pointerleave",
  "progress", "ratechange", "resize", "scroll", "scrollend", "seeked", "seeking",
  "stalled", "suspend", "timeupdate", "toggle", "volumechange", "waiting",
] satisfies readonly (typeof EVENTS)[keyof typeof EVENTS][]);
