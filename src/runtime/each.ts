// 一覧:キーから項目への表、行の索引、行の複製・並べ替え・取り外し。

import type { EachSite, Instance } from "./context.ts";
import { resolveDeps } from "./deps.ts";
import { stanzaTemplate } from "./install.ts";
import { owned, ownerElement } from "./ownership.ts";
import { defById, start } from "./start.ts";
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
      const kept = new Set<string>();
      const created: Element[] = [];
      let cursor: Element = template;
      for (const key of rows.keys()) {
        let el = existing.get(key);
        kept.add(key);
        if (!el) {
          el = (source.content.firstElementChild!.cloneNode(true)) as Element;
          el.setAttribute("data-key", key);
          if (needs !== null) el.setAttribute("data-stanza-needs", needs);
          container.insertBefore(el, cursor.nextSibling);
          existing.set(key, el);
          created.push(el);
          registerSubtree(inst, el);   // 新しい行の束縛と条件(行がスタンザなら、その条件は行のスタンザが見る)
          ensureUnit(inst, el);
        } else if (cursor.nextElementSibling !== el) {
          // moveBefore は要素の状態(フォーカスなど)を保ったまま動かす。ない環境では insertBefore
          const move = (container as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
          if (move) move.call(container, el, cursor.nextSibling);
          else container.insertBefore(el, cursor.nextSibling);
        }
        cursor = el;
      }
      if (existing.size !== kept.size) {
        for (const [key, el] of existing) {
          if (kept.has(key)) continue;
          stopInside(inst, el);
          dropUnit(inst, el);
          el.remove();
          existing.delete(key);
        }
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
        const id = el.getAttribute("data-stanza")!;
        const started = start(defById(id), el, inst.signal, resolveDeps(inst, el));
        inst.attached.set(el, started);
        trackChild(inst, el);
      }
      site.unstarted.shift();
    }
  });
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
