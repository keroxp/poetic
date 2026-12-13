// 一覧:キーから項目への表、行の索引、行の複製・並べ替え・取り外し。

import type { EachSite, Instance } from "./context.ts";
import { stanzaTemplate } from "./install.ts";
import { startChild } from "./start.ts";
import { owned, ownerElement } from "./ownership.ts";
import { type UnitNode, dropUnit, ensureUnit, markRow, registerSubtree, trackChild } from "./table.ts";
import { sourceAt } from "./values.ts";
import { runWhens } from "./when.ts";

// ---- 一覧 ----

/**
 * 一覧ごとに、キーから項目への表を作る。行の中の条件(present)と束縛がこの表を引くので、描き直しの最初に作る。
 * 出どころが前と同じ(状態とストア)なら項目も同じなので、一覧ごと飛ばす。項目が前と違う行は、その行の記録を当て直す対象に積む。
 */
export function collectRows(inst: Instance) {
  inst.def.eaches.forEach((each, index) => {
    const source = sourceAt(inst, each.state);
    const prev = inst.eachState[index];
    if (prev && each.state !== "needs" && Object.is(prev.source, source)) return;
    const items = each.items(source);
    if (prev && Object.is(prev.items, items)) { prev.source = source; return; }
    const rows = new Map<string, object>();
    for (const item of items) {
      const key = each.key(item);
      if (rows.has(key)) throw new Error(`${inst.def.id}: 一覧のキー ${key} が重複しています`);
      rows.set(key, item);
    }
    const before = inst.rows[index];
    inst.rows[index] = rows;
    // 並びと数が前と同じなら、キーの配列は前のものを使い回す(reconcile が、同じ配列なら飛ばす)
    const keys = [...rows.keys()];
    const same = prev !== undefined && prev.keys.length === keys.length && prev.keys.every((k, i) => k === keys[i]);
    inst.eachState[index] = { source, items, keys: same ? prev.keys : keys };
    for (const [key, item] of rows) if (!before || before.get(key) !== item) markRow(inst, index, key, item);
  });
}

/** 一覧の索引を返す。テンプレートが外れていたら引き直し、行の表は 1 度だけ子を走査して作る。置かれていなければ undefined。 */
export function eachSite(inst: Instance, index: number): EachSite | undefined {
  let site = inst.eachSites[index];
  if (site && inst.root.contains(site.template)) return site;
  if (inst.eachAbsent[index] === inst.table.version) return undefined;
  const template = owned(inst.root, `template[data-each="${index}"]`)[0] as HTMLTemplateElement | undefined;
  if (!template) { inst.eachSites[index] = undefined; inst.eachAbsent[index] = inst.table.version; return undefined; }
  const container = template.parentElement!;
  const byKey = new Map<string, Element>();
  const unstarted: Element[] = [];
  for (const el of container.children) {
    const key = el.getAttribute("data-key");
    if (key === null) continue;
    byKey.set(key, el);
    if (el.hasAttribute("data-stanza")) unstarted.push(el);
  }
  site = { template, container, byKey, applied: undefined, unstarted };
  inst.eachSites[index] = site;
  return site;
}

/** 行ごとの、ref 名 → 要素の索引(最初に引いたときに作る。要素が外れていたら作り直す)。 */
const rowRefs = new WeakMap<Element, Map<string, Element | undefined>>();

export function rowRef(inst: Instance, row: Element, name: string): Element | undefined {
  let refs = rowRefs.get(row);
  if (!refs) rowRefs.set(row, refs = new Map());
  const cached = refs.get(name);
  if (cached && row.contains(cached)) return cached;
  // 行の中に後から置かれた要素(行の中の present)があるので、見つからなかったときも毎回探し直す
  const el = [row, ...row.querySelectorAll(`[data-ref="${name}"]`)]
    .find(e => e.getAttribute("data-ref") === name && ownerElement(e) === inst.root);
  if (el) refs.set(name, el); else refs.delete(name);
  return el;
}

/**
 * 一覧を項目に合わせる。キーが同じ行は同じ要素を使い回し(フォーカスや入力中の値が残る)、
 * 新しいキーだけ <template data-each> を複製し、なくなったキーの行は外す。並びは moveBefore で直す。
 * キーの並びが前に合わせたときと同じなら、何もしない。
 * なくなった行を先に外してから並べ、相対順が変わらない行は動かさない(W44)。並べ替えでは、前の並びのうち
 * 新しい並びでも順の変わらない最長の行(最長増加部分列)を動かさず、それ以外だけを動かす。フォーカスか選択を
 * 持つ行があれば、その行を必ず含む列を選び、周りの行を動かす(動かすとフォーカスや選択が崩れうるため。W45)。
 */
export function reconcile(inst: Instance) {
  inst.def.eaches.forEach((_, index) => {
    const site = eachSite(inst, index);
    // 一覧が present の付いた要素の中にあって、いまは置かれていない
    if (!site) return;
    const state = inst.eachState[index]!;
    const { template, container, byKey: existing } = site;
    if (site.applied !== state.keys) {
      const rows = inst.rows[index]!;
      // 行がスタンザなら、そのスタンザのテンプレート(<body> の最後)を複製する
      const rowStanza = template.getAttribute("data-row-stanza");
      const source = rowStanza === null ? template : stanzaTemplate(rowStanza);
      const needs = template.getAttribute("data-stanza-needs");
      // なくなったキーの行を先に外す。残る行が、外す行を基準に動かないように
      for (const [key, el] of existing) {
        if (rows.has(key)) continue;
        stopInside(inst, el);
        dropUnit(inst, el);
        el.remove();
        existing.delete(key);
      }
      const keys = state.keys;
      const stable = stableRows(template, container, existing, keys);
      const created: Element[] = [];
      let cursor: Element = template;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i]!;
        let el = existing.get(key);
        if (!el) {
          el = (source.content.firstElementChild!.cloneNode(true)) as Element;
          el.setAttribute("data-key", key);
          if (needs !== null) el.setAttribute("data-stanza-needs", needs);
          container.insertBefore(el, cursor.nextSibling);
          existing.set(key, el);
          created.push(el);
          registerSubtree(inst, el);   // 新しい行の束縛と条件(行がスタンザなら、その条件は行のスタンザが見る)
          ensureUnit(inst, el);
        } else if (!stable.has(i) && cursor.nextElementSibling !== el) {
          // 動かさない行との間に残っている行は、どれも後で自分の位置へ動く
          moveRow(container, el, cursor.nextSibling);
        }
        cursor = el;
      }
      site.unstarted.push(...created.filter(el => el.hasAttribute("data-stanza")));
      if (created.length) runWhens(inst);   // 新しい行の中の条件
      site.applied = state.keys;   // 例外で止まったら、次の描き直しでやり直す(作った行は表に載っている)
    }
    // 行がスタンザなら、キーごとにインスタンスを作る(作ったあとは、束縛が変わったときに記録が描き直す)。起動できた行だけ待ちから外す
    while (site.unstarted.length) {
      if (inst.signal.aborted) return;   // 行の connect が単位を止めた
      const el = site.unstarted[0]!;
      if (el.isConnected && !inst.attached.has(el)) {
        const started = startChild(inst, el);
        if (started) {
          inst.attached.set(el, started);
          trackChild(inst, el);
        }
      }
      site.unstarted.shift();
    }
  });
}

/**
 * 動かさない行を、新しい並び keys の添字で返す。テンプレートより後ろにある既存の行の、いまの DOM の順を
 * 新しい並びに当てはめ、その最長増加部分列を選ぶ。フォーカスか選択を持つ行があれば、その行を含む列にする。
 */
function stableRows(template: Element, container: Element, existing: Map<string, Element>, keys: readonly string[]): Set<number> {
  const stable = new Set<number>();
  if (existing.size === 0) return stable;
  // 既存の行の、いまの位置(テンプレートより前や、外にある行は位置なし。必ず動かす)
  const position = new Map<Element, number>();
  let at = 0;
  for (let node = template.nextElementSibling; node; node = node.nextElementSibling) position.set(node, at++);
  const order = keys.map(key => {
    const el = existing.get(key);
    return el ? position.get(el) ?? -1 : -1;
  });
  // よくある場合:既存の行の順がそのまま。どれも動かさない
  let last = -1, sorted = true;
  for (const p of order) { if (p < 0) continue; if (p < last) { sorted = false; break; } last = p; }
  if (sorted) { order.forEach((p, i) => { if (p >= 0) stable.add(i); }); return stable; }
  const pin = pinnedRow(container, position);
  const pinAt = pin === undefined ? -1 : order.indexOf(pin);
  if (pinAt < 0) { increasing(order, 0, order.length, -1, Infinity, stable); return stable; }
  increasing(order, 0, pinAt, -1, pin!, stable);
  stable.add(pinAt);
  increasing(order, pinAt + 1, order.length, pin!, Infinity, stable);
  return stable;
}

/** フォーカス(なければ選択)を中に持つ行の、いまの位置。フォーカスを優先する。 */
function pinnedRow(container: Element, position: Map<Element, number>): number | undefined {
  const rowOf = (node: Node | null | undefined) => {
    while (node && node.parentNode !== container) node = node.parentNode;
    return node ? position.get(node as Element) : undefined;
  };
  const doc = container.ownerDocument;
  const active = doc.activeElement;
  if (active && active !== doc.body) {
    const row = rowOf(active);
    if (row !== undefined) return row;
  }
  const selection = doc.getSelection();
  return selection && selection.rangeCount > 0 ? rowOf(selection.anchorNode) ?? rowOf(selection.focusNode) : undefined;
}

/**
 * values[from..to) のうち、値が (low, high) にあるものの最長増加部分列の添字を out に足す(負の値は飛ばす)。
 * 長さ n に対して O(n log n)。
 */
function increasing(values: readonly number[], from: number, to: number, low: number, high: number, out: Set<number>) {
  const tails: number[] = [];   // 長さ k+1 の列の末尾のうち、値が最小のものの添字
  const prev = new Map<number, number>();
  for (let i = from; i < to; i++) {
    const v = values[i]!;
    if (v < 0 || v <= low || v >= high) continue;
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (values[tails[mid]!]! < v) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev.set(i, tails[lo - 1]!);
    tails[lo] = i;
  }
  for (let i = tails.at(-1); i !== undefined; i = prev.get(i)) out.add(i);
}

/** el(とその中)にある、inst が置いたインスタンスを止めて忘れる。 */
export function stopInside(inst: Instance, el: Element) {
  const unit = inst.table.units.get(el);
  const stop = (u: UnitNode) => {
    for (const childEl of u.childEls) {
      inst.attached.get(childEl)?.stop();
      inst.attached.delete(childEl);
      inst.children.get(childEl)?.stop();
      inst.children.delete(childEl);
    }
    u.childEls.clear();
    for (const kid of u.kids) stop(kid);
  };
  if (unit) stop(unit);
}

/**
 * 行を動かす。moveBefore は要素の状態(フォーカスなど)を保ったまま動かす。ない環境では insertBefore で、フォーカスが外れる。
 * どちらでも、行の中にあった文書の選択範囲(キャレット)は崩れる(Chromium の moveBefore は親の要素の位置に寄せる)。
 * 行の中の contenteditable や外のライブラリ(CodeMirror)は自分の選択を持つので、崩れた DOM の選択を次の入力で読み、
 * キャレットが飛ぶ。そこで動かす前の選択とフォーカスを控え、DOM は書かずに戻す。ただし戻すことでフォーカスを
 * 奪わない(W45)。
 * - フォーカス:行の中にあって外れたら戻す。動かす間に別の要素がフォーカスを受けていたら、そのままにする。
 * - 編集領域(contenteditable)の中の選択:フォーカスが同じ編集領域にあれば(編集中)すぐ戻す。外にあれば、戻すと
 *   ブラウザがその編集領域へフォーカスを移すので、すぐには戻さず、次にその編集領域がフォーカスを受けたときに戻す。
 * - 編集できない文字の選択:選択の上にフォーカスを受けられる要素があり、それがフォーカスを持っていなければ戻さない
 *   (戻すとその要素へフォーカスが移りうる)。それ以外は戻す。
 */
function moveRow(container: Element, el: Element, before: Node | null) {
  const doc = container.ownerDocument;
  const selection = doc.getSelection();
  const range = selection && selection.rangeCount > 0 && selection.anchorNode && selection.focusNode
    && el.contains(selection.anchorNode) && el.contains(selection.focusNode)
    ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] as const
    : null;
  const active = doc.activeElement;
  const focused = active instanceof HTMLElement && active !== doc.body && el.contains(active) ? active : null;
  const move = (container as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
  if (move) move.call(container, el, before);
  else container.insertBefore(el, before);
  if (focused && focused.isConnected && (doc.activeElement === null || doc.activeElement === doc.body)) focused.focus({ preventScroll: true });
  if (!range || !selection || sameSelection(selection, range)) return;
  const now = doc.activeElement;
  const host = editingHost(range[0], el);
  if (host) {
    // 編集中(フォーカスが編集領域そのものの編集できる部分にある)ならすぐ戻す。編集領域の中でも、編集できない部品(ウィジェットの input)や、
    // その中の入れ子の編集領域にフォーカスがあれば、戻すとフォーカスが外側の編集領域へ移るので、外にある場合と同じく後で戻す
    if (now && host.contains(now) && editingHost(now, host) === host) restoreSelection(selection, range);
    else restoreOnFocus(host, selection, range);
    return;
  }
  const target = focusableAbove(range[0], el);
  if (target && !(now && target.contains(now))) return;
  restoreSelection(selection, range);
}

type SelectionPoints = readonly [Node, number, Node, number];

function sameSelection(selection: Selection, range: SelectionPoints) {
  return selection.anchorNode === range[0] && selection.anchorOffset === range[1] && selection.focusNode === range[2] && selection.focusOffset === range[3];
}

function restoreSelection(selection: Selection, range: SelectionPoints) {
  try { selection.setBaseAndExtent(...range); } catch { /* 選択の場所が動かした後に無効になった */ }
}

/** node(文字なら親の要素)から途切れずに編集できる祖先のうち、いちばん外側のもの(row の中に限る。row 自身を含む)。node が編集できなければ null。 */
function editingHost(node: Node, row: Element): HTMLElement | null {
  let host: HTMLElement | null = null;
  for (let e = node instanceof Element ? node : node.parentElement; e && row.contains(e); e = e.parentElement) {
    if (!(e instanceof HTMLElement && e.isContentEditable)) break;   // 編集できない要素で途切れたら、その外の編集領域には属さない
    host = e;
  }
  return host;
}

const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe, [tabindex]";

/** node の上にある、フォーカスを受けられる要素(行 row の中に限る)。なければ null。 */
function focusableAbove(node: Node, row: Element): Element | null {
  const found = (node instanceof Element ? node : node.parentElement)?.closest(FOCUSABLE) ?? null;
  return found && row.contains(found) ? found : null;
}

/** 編集領域ごとの、次のフォーカスで戻す選択。新しく控えたら前のものは取り消す。 */
const pendingSelections = new WeakMap<Element, () => void>();

/**
 * host の編集できる部分が次にフォーカスを受けたとき、一度だけ range の選択に戻す。ただし、その間に選択が host の中の別の位置に
 * 置かれた(クリックや、持ち主のライブラリが置いた)か、host の中の DOM が変わった(フォーカスのない間の編集)なら、
 * 古い位置は当てにならないので戻さない。
 */
function restoreOnFocus(host: HTMLElement, selection: Selection, range: SelectionPoints) {
  pendingSelections.get(host)?.();
  const displaced = [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] as const;
  const abort = new AbortController();
  const observer = new MutationObserver(() => cancel());
  const cancel = () => {
    abort.abort();
    observer.disconnect();
    if (pendingSelections.get(host) === cancel) pendingSelections.delete(host);
  };
  pendingSelections.set(host, cancel);
  observer.observe(host, { childList: true, characterData: true, subtree: true });
  host.addEventListener("focusin", event => {
    // 編集領域の中の、編集できない部品(contenteditable=false のウィジェットの input など)や、その中の入れ子の編集領域が受けた
    // フォーカスでは戻さない。
    // 戻すとそのフォーカスを編集領域へ奪う。登録は残し、編集できる部分が受けたときに戻す
    if (!(event.target instanceof Node && editingHost(event.target, host) === host)) return;
    if (observer.takeRecords().length > 0) { cancel(); return; }
    cancel();
    const moved = selection.anchorNode !== null && host.contains(selection.anchorNode)
      && !(displaced[0] === selection.anchorNode && displaced[1] === selection.anchorOffset && displaced[2] === selection.focusNode && displaced[3] === selection.focusOffset);
    if (moved) return;
    if (!host.contains(range[0]) || !host.contains(range[2])) return;
    restoreSelection(selection, range);
  }, { capture: true, signal: abort.signal });
}
