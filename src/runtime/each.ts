// 一覧:キーから項目への表、行のインデックス、行のクローン・並べ替え・削除。

import type { EachSite, Instance } from "./context.ts";
import { namespaceInside } from "../render.ts";
import { stanzaContent } from "./install.ts";
import { startChild } from "./start.ts";
import { islandInside, owned, ownerElement } from "./ownership.ts";
import { type UnitNode, dropUnit, ensureUnit, markRow, registerRow, trackChild } from "./table.ts";
import { sourceAt } from "./values.ts";
import { runWhens } from "./when.ts";

// ---- 一覧 ----

/**
 * 外側の一覧ごとに、キーから項目への表を作る。行の中の条件(present)とバインディングがこの表を引くので、再描画の最初に作る。
 * ソースが前と同じ(状態とストア)なら項目も同じなので、一覧ごと飛ばす。項目が前と違う行は、その行のレコードを更新する対象に積む。
 * 行の中の一覧(row.each)の表は、外側の行を合わせたあとに reconcile が作る。
 */
export function collectRows(inst: Instance) {
  inst.def.eaches.forEach((each, index) => {
    if (each.parent !== undefined) return;
    const source = sourceAt(inst, each.state);
    const prev = inst.eachState[index];
    if (prev && each.state !== "needs" && Object.is(prev.source, source)) return;
    const items = each.items(source);
    if (prev && Object.is(prev.items, items)) { prev.source = source; return; }
    const rows = rowTable(inst, items, each.key);
    const before = inst.rows[index];
    inst.rows[index] = rows;
    inst.eachState[index] = { source, items, keys: sameKeys(prev?.keys, rows) };
    const site = eachSite(inst, index);
    if (site) markChanged(inst, site, before, rows);
  });
}

function rowTable(inst: Instance, items: readonly object[], key: (item: object) => string): Map<string, object> {
  const rows = new Map<string, object>();
  for (const item of items) {
    const k = key(item);
    if (rows.has(k)) throw new Error(`${inst.def.id}: 一覧のキー ${k} が重複しています`);
    rows.set(k, item);
  }
  return rows;
}

/** 並びと数が前と同じなら、キーの配列は前のものを再利用する(reconcile が、同じ配列なら飛ばす) */
function sameKeys(prev: string[] | undefined, rows: Map<string, object>): string[] {
  const keys = [...rows.keys()];
  return prev !== undefined && prev.length === keys.length && prev.every((k, i) => k === keys[i]) ? prev : keys;
}

function markChanged(inst: Instance, site: EachSite, before: Map<string, object> | undefined, rows: Map<string, object>) {
  for (const [key, item] of rows) if (!before || before.get(key) !== item) markRow(inst, site.id, key, item);
}

/** 一覧の行の項目の表。外側の一覧はインスタンスに、行の中の一覧は行コンテナごとに持つ。 */
export function rowsOf(inst: Instance, site: EachSite): Map<string, object> | undefined {
  return inst.def.eaches[site.index]!.parent === undefined ? inst.rows[site.index] : site.rows;
}

/** テンプレートの行コンテナを作るか、前に作ったものを返す。行の表は 1 度だけ子を走査して作る。 */
function siteFor(inst: Instance, template: HTMLTemplateElement): EachSite {
  const container = template.parentElement!;
  let site = inst.sites.get(container);
  if (site && site.template === template) return site;
  const index = Number(template.getAttribute("data-each"));
  const byKey = new Map<string, Element>();
  const unstarted: Element[] = [];
  for (const el of container.children) {
    const key = el.getAttribute("data-key");
    if (key === null) continue;
    byKey.set(key, el);
    if (el.hasAttribute("data-stanza")) unstarted.push(el);
  }
  site = { id: ++inst.siteSerial, index, template, container, byKey, applied: undefined, unstarted, rows: undefined, from: undefined, items: undefined, keys: undefined };
  inst.sites.set(container, site);
  if (inst.def.eaches[index]!.parent === undefined) inst.eachSites[index] = site;
  return site;
}

/** 外側の一覧の行コンテナを返す。テンプレートが外れていたら引き直す。配置されていなければ undefined。 */
export function eachSite(inst: Instance, index: number): EachSite | undefined {
  const site = inst.eachSites[index];
  if (site && inst.root.contains(site.template)) return site;
  if (inst.eachAbsent[index] === inst.table.version) return undefined;
  const template = owned(inst.root, `template[data-each="${index}"]`)[0] as HTMLTemplateElement | undefined;
  if (!template) { inst.eachSites[index] = undefined; inst.eachAbsent[index] = inst.table.version; return undefined; }
  return siteFor(inst, template);
}

/** 外側の行 row の中にある、行の中の一覧 index の行コンテナ。配置されていなければ undefined。 */
const innerSites = new WeakMap<Element, Map<number, { site: EachSite | undefined; version: number }>>();
function innerSite(inst: Instance, row: Element, index: number): EachSite | undefined {
  let byIndex = innerSites.get(row);
  if (!byIndex) innerSites.set(row, byIndex = new Map());
  const hit = byIndex.get(index);
  if (hit?.site && row.contains(hit.site.template)) return hit.site;
  if (hit && !hit.site && hit.version === inst.table.version) return undefined;
  const template = [...row.querySelectorAll(`template[data-each="${index}"]`)]
    .find(t => ownerElement(t) === inst.root && !islandInside(inst.root, t)) as HTMLTemplateElement | undefined;
  const site = template && siteFor(inst, template);
  byIndex.set(index, { site, version: inst.table.version });
  return site;
}

/** 一覧 index の行コンテナを、外側から順にすべて回る。 */
function forEachSite(inst: Instance, index: number, fn: (site: EachSite) => void) {
  const parent = inst.def.eaches[index]!.parent;
  if (parent === undefined) { const site = eachSite(inst, index); if (site) fn(site); return; }
  forEachSite(inst, parent, outer => {
    for (const row of outer.byKey.values()) {
      const site = innerSite(inst, row, index);
      if (site) fn(site);
    }
  });
}

/** 行の要素から、その行の行コンテナ。行の要素でなければ undefined。 */
export function siteOfRow(inst: Instance, row: Element): EachSite | undefined {
  const container = row.parentElement;
  if (!container) return undefined;
  const site = inst.sites.get(container);
  if (site && site.template.parentElement === container) return site;
  for (const child of container.children) {
    if (child.localName !== "template" || !child.hasAttribute("data-each")) continue;
    return ownerElement(child) === inst.root ? siteFor(inst, child as HTMLTemplateElement) : undefined;
  }
  return undefined;
}

/** 行を探した結果:行コンテナと、キーと、行の要素。 */
export interface RowAt { site: EachSite; key: string; row: Element }

/**
 * el を含む、一覧 index の行。内側の行から外へたどるので、行の中の一覧の行からも外側の行が引ける。
 * インスタンスのルート要素の外へは出ない。
 */
const foundRows = new WeakMap<Element, (RowAt | undefined)[]>();
export function findRow(inst: Instance, el: Element, index: number): RowAt | undefined {
  // 行は要素より長く生きる(要素が行を移ることはない)ので、覚えておく。行が外されていたら探し直す
  let cache = foundRows.get(el);
  const hit = cache?.[index];
  // 同じ要素を別のインスタンスが引くこともある(行のスタンザのルート要素)。番号はインスタンスごとなので、行コンテナの所有者も確かめる
  if (hit && inst.sites.get(hit.site.container) === hit.site && hit.site.byKey.get(hit.key) === hit.row) return hit;
  const at = searchRow(inst, el, index);
  if (at) { if (!cache) foundRows.set(el, cache = []); cache[index] = at; }
  return at;
}
function searchRow(inst: Instance, el: Element, index: number): RowAt | undefined {
  for (let row = el.closest("[data-key]"); row && !row.contains(inst.root); row = row.parentElement?.closest("[data-key]") ?? null) {
    const site = siteOfRow(inst, row);
    if (site?.index === index) return { site, key: row.getAttribute("data-key")!, row };
  }
  return undefined;
}

/** el を含む、一覧 index の行の項目。行がないか、項目がなくなっていれば undefined。 */
export function rowItem(inst: Instance, el: Element, index: number): object | undefined {
  const at = findRow(inst, el, index);
  return at && rowsOf(inst, at.site)?.get(at.key);
}

/** キー(行の中の一覧は外側からのキーの列)から、行の要素。 */
export function rowByKey(inst: Instance, index: number, key: string | readonly string[]): Element | undefined {
  const keys = typeof key === "string" ? [key] : key;
  const chain: number[] = [];
  for (let i: number | undefined = index; i !== undefined; i = inst.def.eaches[i]!.parent) chain.unshift(i);
  if (keys.length !== chain.length) throw new Error(`${inst.def.id}: 一覧 ${index} の行は、${chain.length} 個のキーで引きます(外側の行から順に)`);
  let row: Element | undefined;
  for (let depth = 0; depth < chain.length; depth++) {
    const site = depth === 0 ? eachSite(inst, chain[0]!) : innerSite(inst, row!, chain[depth]!);
    row = site?.byKey.get(keys[depth]!);
    if (!row) return undefined;
  }
  return row;
}

/**
 * キー(行の中の一覧は外側からのキーの列)の行の、いまの項目。DOM ではなく項目からたどる
 * (一覧が present で外れていても引ける)。なければ undefined。
 */
export function itemByKey(inst: Instance, index: number, key: string | readonly string[]): object | undefined {
  const keys = typeof key === "string" ? [key] : key;
  const chain: number[] = [];
  for (let i: number | undefined = index; i !== undefined; i = inst.def.eaches[i]!.parent) chain.unshift(i);
  if (keys.length !== chain.length) throw new Error(`${inst.def.id}: 一覧 ${index} の行は、${chain.length} 個のキーで引きます(外側の行から順に)`);
  let item = inst.rows[chain[0]!]?.get(keys[0]!);
  for (let depth = 1; depth < chain.length && item; depth++) {
    const each = inst.def.eaches[chain[depth]!]!;
    item = each.items(item).find(it => each.key(it) === keys[depth]);
  }
  return item;
}

/** 行の要素から、外側からのキーの列(外側の一覧なら文字列)。 */
export function keyPath(inst: Instance, index: number, row: Element): string | string[] {
  const keys = [row.getAttribute("data-key")!];
  for (let i = inst.def.eaches[index]!.parent; i !== undefined; i = inst.def.eaches[i]!.parent) {
    const at = findRow(inst, row.parentElement!, i);
    if (!at) break;
    keys.unshift(at.key);
    row = at.row;
  }
  return keys.length === 1 ? keys[0]! : keys;
}

/** 一覧 index のどれかの行コンテナの、行の要素の親か(keyOf がイベントの起きた行を探すときに使う)。 */
export function siteOfContainer(inst: Instance, container: Element, index: number): EachSite | undefined {
  const site = inst.sites.get(container);
  return site && site.index === index && site.template.parentElement === container ? site : undefined;
}

/** 行ごとの、ref 名 → 要素のインデックス(最初に引いたときに作る。要素が外れていたら作り直す)。 */
const rowRefs = new WeakMap<Element, Map<string, Element | undefined>>();

export function rowRef(inst: Instance, row: Element, name: string): Element | undefined {
  let refs = rowRefs.get(row);
  if (!refs) rowRefs.set(row, refs = new Map());
  const cached = refs.get(name);
  if (cached && row.contains(cached)) return cached;
  // 行の中に後から配置された要素(行の中の present)があるので、見つからなかったときも毎回探し直す
  const all = [row, ...row.querySelectorAll(`[data-ref="${name}"]`)]
    .filter(e => e.getAttribute("data-ref") === name && ownerElement(e) === inst.root);
  // 行の中の一覧の行にある ref は、この行のものではない(どの内側の行か決まらない)
  const el = all.find(e => e.closest("[data-key]") === row);
  if (!el && all.length) throw new Error(`${inst.def.id}: ref ${name} は行の中の一覧の行にあります。その一覧(row.each の戻り値)から、キーの列で引きます`);
  if (el) refs.set(name, el); else refs.delete(name);
  return el;
}

/**
 * 一覧を項目に合わせて差分適用する。キーが同じ行は同じ要素を再利用(フォーカスや入力中の値が残る)、
 * 新しいキーだけ <template data-each> をクローンし、なくなったキーの行は削除する。並びは moveBefore で直す。
 * キーの並びが前に合わせたときと同じなら、何もしない。
 * なくなった行を先に外してから並べ、相対順が変わらない行は動かさない(W44)。並べ替えでは、前の並びのうち
 * 新しい並びでも順の変わらない最長の行(最長増加部分列)を動かさず、それ以外だけを動かす。フォーカスか選択を
 * 持つ行があれば、その行を必ず含む列を選び、周りの行を動かす(動かすとフォーカスや選択が崩れうるため。W45)。
 * 行の中の一覧は、外側の一覧を合わせたあとに、外側の行ごとに項目を作って合わせる(一覧の番号は外側が先)。
 */
export function reconcile(inst: Instance) {
  const eaches = inst.def.eaches;
  for (let index = 0; index < eaches.length; index++) {
    if (inst.signal.aborted) return;
    const each = eaches[index]!;
    if (each.parent === undefined) {
      // 一覧が present の付いた要素の中にあって、いまは配置されていない
      const site = eachSite(inst, index);
      if (site) reconcileSite(inst, site, inst.rows[index]!, inst.eachState[index]!.keys);
      continue;
    }
    forEachSite(inst, each.parent, outer => {
      const outerRows = rowsOf(inst, outer);
      for (const [key, row] of outer.byKey) {
        const site = innerSite(inst, row, index);
        const item = outerRows?.get(key);
        if (!site || !item) continue;
        collectInner(inst, site, item);
        reconcileSite(inst, site, site.rows!, site.keys!);
      }
    });
    // 内側の項目が変わった行の条件は、ここで初めて積まれる。さらに内側の一覧が、その条件で配置する要素の中にあるかもしれないので、先に当てる
    runWhens(inst);
  }
}

/** 行の中の一覧の項目を、外側の行の項目から作る。外側の項目が前と同じなら飛ばす。 */
function collectInner(inst: Instance, site: EachSite, from: object) {
  if (site.from === from) return;
  const each = inst.def.eaches[site.index]!;
  const items = each.items(from);
  if (site.items === items) { site.from = from; return; }
  // キーが重複していたら、ここで投げる(ソースを覚えないので、次の再描画でも通知する)
  const rows = rowTable(inst, items, each.key);
  const before = site.rows;
  site.from = from;
  site.rows = rows;
  site.items = items;
  site.keys = sameKeys(site.keys, rows);
  markChanged(inst, site, before, rows);
}

function reconcileSite(inst: Instance, site: EachSite, rows: Map<string, object>, keys: string[]) {
  const { template, container, byKey: existing } = site;
  if (site.applied !== keys) {
    // 行がスタンザなら、そのスタンザのテンプレート(<head> の中)をクローンする。<svg> や <math> の中なら、その名前空間で作ったもの
    const rowStanza = template.getAttribute("data-row-stanza");
    const source = rowStanza === null ? template.content : stanzaContent(rowStanza, namespaceInside(container));
    const needs = template.getAttribute("data-stanza-needs");
    // なくなったキーの行を先に外す。残る行が、外す行を基準に動かないように
    for (const [key, el] of existing) {
      if (rows.has(key)) continue;
      stopInside(inst, el);
      dropUnit(inst, el);
      el.remove();
      existing.delete(key);
    }
    const stable = stableRows(template, container, existing, keys);
    const created: Element[] = [];
    let cursor: Element = template;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      let el = existing.get(key);
      if (!el) {
        el = (source.firstElementChild!.cloneNode(true)) as Element;
        el.setAttribute("data-key", key);
        if (needs !== null) el.setAttribute("data-stanza-needs", needs);
        container.insertBefore(el, cursor.nextSibling);
        existing.set(key, el);
        created.push(el);
        // 新しい行のバインディングと条件。要素の行はプランで足す(行がスタンザなら、その条件は行のスタンザが見る)
        // 行のスタンザの中は子のもの(子要素は渡せないので、親スタンザのバインディングはない)。ユニットだけ作る
        if (rowStanza === null) registerRow(inst, el, { site, key, row: el });
        else ensureUnit(inst, el);
      } else if (stable !== "all" && !stable.has(i) && cursor.nextElementSibling !== el) {
        // 動かさない行との間に残っている行は、どれも後で自分の位置へ動く
        moveRow(container, el, cursor.nextSibling);
      }
      cursor = el;
    }
    site.unstarted.push(...created.filter(el => el.hasAttribute("data-stanza")));
    if (created.length) {
      runWhens(inst);   // 新しい行の中の条件
      if (inst.table.selects.size) {
        for (const sel of inst.table.selects) if (!sel.dead && sel.el.contains(container)) inst.table.pending.bind.add(sel);
      }
    }
    site.applied = keys;   // 例外で止まったら、次の再描画でやり直す(作った行は表に載っている)
  }
  // 行がスタンザなら、キーごとにインスタンスを作る(作ったあとは、バインディングが変わったときにレコードが再描画する)。初期化できた行だけ待ちから外す
  while (site.unstarted.length) {
    if (inst.signal.aborted) return;   // 行の connect がインスタンスを止めた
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
}

/**
 * 動かさない行を、新しい並び keys の添字で返す(どれも動かさないなら "all")。テンプレートより後ろにある既存の行の、いまの DOM の順を
 * 新しい並びに当てはめ、その最長増加部分列を選ぶ。フォーカスか選択を持つ行があれば、その行を含む列にする。
 */
function stableRows(template: Element, container: Element, existing: Map<string, Element>, keys: readonly string[]): Set<number> | "all" {
  const stable = new Set<number>();
  if (existing.size === 0) return stable;
  // よくある場合:既存の行が、新しい並びと同じ順で、テンプレートのすぐ後ろから続いている(足す、外す、項目だけ変わる)。どれも動かさない
  let node = template.nextElementSibling;
  let inPlace = true;
  for (const key of keys) {
    const el = existing.get(key);
    if (!el) continue;
    if (el !== node) { inPlace = false; break; }
    node = node.nextElementSibling;
  }
  if (inPlace) return "all";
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

/** el(とその中)にある、inst が配置したインスタンスを止めて忘れる。 */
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
 * 配置された(クリックや、所有者のライブラリが置いた)か、host の中の DOM が変わった(フォーカスのない間の編集)なら、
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
