// data-on のアクションを、マウント先に付けたリスナーでディスパッチする(イベントの委譲)。

import type { EVENTS } from "../dom-names.ts";
import { app, instances } from "./context.ts";
import { operation } from "./operation.ts";
import { ownerElement } from "./ownership.ts";
import { argValue } from "./values.ts";
import { guardEvent } from "./error.ts";
import { handlerTools } from "./connect.ts";
import { userCode } from "./watch.ts";

/**
 * 委譲するイベントの種類。テンプレートや配置する中身の data-on から集め、どのマウント先にも同じ種類を付ける
 * (一覧の行のテンプレートは文書に 1 つで、どのマウント先の中にも配置されうる)
 */
const types = new Set<string>();

/** 委譲先(マウント先)。同じ要素に何度マウントしてもリスナーは 1 組 */
const roots = new Map<Element, { count: number; attached: Set<string>; controller: AbortController }>();

/**
 * イベントごとのディスパッチの状況。マウント先は入れ子になりうる(入れ子の静的な要素や Island の中のマウント先)ので、
 * 各マウント先は自分が受け持つ宣言(いちばん近いマウント先が自分の要素)だけをディスパッチし、残りは外側のマウント先が受けたときにディスパッチする。
 * 外側の宣言は、間にある要素(Island の中のライブラリ、connect のリスナー)が動いた後にディスパッチされる
 */
interface Delivery {
  /** 受けたマウント先と、ターゲット。同じマウント先が 2 回受けたか、ターゲットが変わったら、同じ Event を dispatch し直したとみなして初めからディスパッチする */
  seen: Set<Element>;
  target: EventTarget | null;
  /** いちばん内側の宣言がディスパッチし終えた(bubble でない)。外側のマウント先はディスパッチしない */
  done: boolean;
  /** 宣言の .on({ prevent }) またはハンドラが止めた */
  ours: boolean;
  /** ランタイムの外(Island の中のライブラリなど)が止めた */
  others: boolean;
}
const deliveries = new WeakMap<Event, Delivery>();

/** source(とその中のテンプレート)にある data-on のイベントの種類を覚え、今あるマウント先に委譲のリスナーを付ける */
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
 * 要素を委譲先にする。マウント先の祖先が stopPropagation しても、マウント先より内側で受けるので効く。
 * Shadow DOM の中のマウント先でも、イベントはマウント先に届く。signal が中断したら外す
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
  // バブリングしないイベント(focus、blur、mouseenter など)は、マウント先まで上がってこないのでキャプチャで受ける
  const capture = NON_BUBBLING.has(type);
  // ディスパッチをバッチで包まない。アクション(アクション、コマンドの受け手、props の関数)を 1 つ呼ぶたびに描き終えるので、
  // 受け手の中でアクションを呼んだ次の行から、DOM は最新(W38)。まとめたいときは、受け手が batch() で包む
  root.addEventListener(type, event => deliver(root, type, event, capture), { signal: AbortSignal.any([app.signal, state.controller.signal]), capture });
}

/** 種類と扱い(click!prevent!bubble:save=… の click と prevent・bubble) */
function entryType(entry: string): string {
  return entry.slice(0, entry.indexOf(":")).split("!")[0]!;
}

function deliver(root: Element, type: string, event: Event, capture: boolean) {
  // ターゲットから上へ。Shadow DOM を越えても辿れるよう composedPath を使う(target は Shadow DOM の外で付け替えられる)。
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
  // 各要素を受け持つマウント先(いちばん近い委譲先)
  const owners: (Element | null)[] = new Array(path.length);
  let current: Element | null = null;
  for (let i = path.length - 1; i >= 0; i--) {
    if (roots.has(path[i]!)) current = path[i]!;
    owners[i] = current;
  }
  // キャプチャで受ける種類(バブリングしない)は外側のマウント先が先に受けるので、ターゲットにいちばん近いマウント先がまとめてディスパッチする
  if (capture && owners[0] !== root) return;
  // Island の中のライブラリが処理済みにした(defaultPrevented)イベントは、Island の外の宣言にディスパッチしない(W35)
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
    const at = spec.indexOf("=");   // 引数のバインディングのパスにも "=" が入りうる(is(…))ので、最初の "=" で分ける
    const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
    const stopped = event.cancelBubble;
    const prevented = event.defaultPrevented;
    if (flags.includes("prevent")) event.preventDefault();
    // ハンドラもアクションも、宣言したスタンザの例外として通知する。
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
    // 既定では、いちばん内側の宣言だけが動く。.on({ bubble: true }) なら外側の宣言にもディスパッチする
    if ((!stopped && event.cancelBubble) || !flags.includes("bubble")) { state.done = true; return; }
  }
}

/**
 * バブリングしないイベント。マウント先まで上がってこないためキャプチャで受ける。
 * `cancel` は <input> ではバブリングするが <dialog> ではバブリングしないためキャプチャに含める。
 * `resize` は <video> でもバブリングしない。
 */
const NON_BUBBLING = new Set<string>([
  "abort", "beforetoggle", "blur", "cancel", "canplay", "canplaythrough", "close", "command",
  "contextlost", "contextrestored", "cuechange", "durationchange", "emptied", "ended", "error",
  "focus", "invalid", "load", "loadeddata", "loadedmetadata", "loadstart",
  "mouseenter", "mouseleave", "pause", "play", "playing", "pointerenter", "pointerleave",
  "progress", "ratechange", "resize", "scroll", "scrollend", "seeked", "seeking",
  "stalled", "suspend", "timeupdate", "toggle", "volumechange", "waiting",
] satisfies readonly (typeof EVENTS)[number][]);
