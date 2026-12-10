// 開発時の見張り。
// DOM を書いてよいのはランタイムの描き直しだけ。それ以外の変化(connect の中で属性やテキストを書くなど)を見つけて知らせ、
// スタンザごとに数える(window.__stanza.violations)。本番の束には入らない。

import { DEV } from "../env.ts";
import { channelAttrs } from "./channel-write.ts";
import { app, docRoot } from "./context.ts";
import { ownerElement, placedByRoot } from "./ownership.ts";

let watching = false;

export function ensureWatch() {
  if (watching || !DEV) return;
  watching = true;
  watch(app.signal);
}

let observer: MutationObserver | null = null;
/** ランタイムが書いている最中の深さ。0 のときの変化は、ランタイム以外のもの */
let depth = 0;
const violations: Record<string, number> = {};
/** スタンザごとの描き直しの回数(開発時だけ) */
export const renders: Record<string, number> = {};

export function watch(signal: AbortSignal) {
  observer = new MutationObserver(report);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  (globalThis as { __stanza?: unknown }).__stanza = { violations, renders };
  signal.addEventListener("abort", () => { observer?.disconnect(); observer = null; }, { once: true });
}

/** ランタイムが DOM を書く区間。前にたまった変化はランタイム以外のものとして知らせ、区間の中の変化は捨てる。 */
export function runtimeWrite<T>(fn: () => T): T {
  if (!observer) return fn();
  if (depth++ === 0) report(observer.takeRecords());
  try { return fn(); }
  finally { if (--depth === 0) observer?.takeRecords(); }
}

/** 書き手のコード(connect、subscribe)を呼ぶ区間。描き直しの中から呼んでも、ここでの変化は見張る。 */
export function userCode<T>(fn: () => T): T {
  if (!observer || depth === 0) return fn();
  observer.takeRecords();   // ここまではランタイムの変化
  const saved = depth;
  depth = 0;
  try { return fn(); }
  finally { if (observer) report(observer.takeRecords()); depth = saved; }
}

function report(records: MutationRecord[]) {
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (!target || target.closest("head")) continue;   // 開発サーバーが足すスタイルなど
    // 島の中はランタイムの外(外のライブラリや contenteditable が書く)。島の中に mount したスタンザの中は見る
    const island = target.closest("[data-island]");
    const inner = target.closest("[data-stanza]");
    if (island && !(inner && inner !== island && island.contains(inner))) continue;
    // <dialog> と <details> の open は、ブラウザ(showModal や利用者の操作)が書く
    if (record.type === "attributes" && record.attributeName === "open" && (target.localName === "dialog" || target.localName === "details")) continue;
    if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeName === "VITE-ERROR-OVERLAY")) continue;
    // スタンザの外(静的な HTML と、そこを書く既存のコード)は見ない。ルートの根(<html> / <body>)の中で
    // ルートが持つのは根の直下に置いたものだけで、静的な部分は見ない。<html> の属性はチャネルが書く
    if (record.type === "attributes" && target === document.documentElement && target !== docRoot.element) {
      if (docRoot.element && channelAttrs.has(record.attributeName!)) report1(docRoot.element.getAttribute("data-stanza")!, record, target);
      continue;
    }
    // 持ち主のスタンザに数える(差し込み口の中身は、置いた側のもの)
    const host = ownerElement(target);
    if (!host || (host === docRoot.element && !placedByRoot(target))) continue;
    report1(host.getAttribute("data-stanza")!, record, target);
  }
}

function report1(id: string, record: MutationRecord, target: Element) {
  violations[id] = (violations[id] ?? 0) + 1;
  const what = record.type === "attributes" ? `属性 ${record.attributeName}` : record.type === "characterData" ? "テキスト" : "子要素";
  console.error(`[stanza] ${id}: 描き直し以外で DOM が変わりました(${what})`, target);
}
