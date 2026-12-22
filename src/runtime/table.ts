// バインディングテーブルとインデックス(W34)。
// バインディング(data-bind)、条件(present)、バインディングを受け取る子を「レコード(Rec)」にして、インスタンスごとに持つ。
// レコードは、パス(ソースとフィールド)から引けるインデックスに載る。状態が変わったら、変わったフィールドのレコードだけを更新する。
// レコードは、構造が変わるとき(行のクローン・削除、条件による挿入・削除)だけ足し引きする。DOM を探し直すのは、そのときの部分木だけ。

import { type Def, type ParsedPath, parsePath } from "../define.ts";
import type { Instance } from "./context.ts";
import { needsOf } from "./deps.ts";
import { islandInside, ownedStanzas, ownerElement, placementOwner } from "./ownership.ts";
import { rawValueAt } from "./values.ts";
import { applyInitials } from "./initial.ts";
import { type RowAt, findRow, rowsOf } from "./each.ts";

type RecKind = "bind" | "when" | "stanza-when" | "child";
const NONE = Symbol("none");

export interface UnitNode {
  /** 行・条件で配置した要素・子のスタンザのルート要素。インスタンスのルート要素のユニットは root がルート要素 */
  root: Element;
  recs: Set<Rec>;
  kids: Set<UnitNode>;
  parent: UnitNode | undefined;
  /** このユニットの中にある、inst が配置した子のインスタンスのルート要素(止めるときに引く) */
  childEls: Set<Element>;
}

interface EqGroup {
  /** 相手の側の、前に見た値 */
  last: unknown;
  /** こちら側の値 → その値のレコード(相手が変わったら、前と後の値のレコードだけ更新する) */
  byValue: Map<unknown, Set<Rec>>;
}

interface Watch {
  /** フィールド(最初の段)→ そのフィールドを読むレコード */
  fields: Map<string, Set<Rec>>;
  /** フィールドごとの、前に見た値 */
  last: Map<string, unknown>;
  /** ソースそのものを読むレコード */
  whole: Set<Rec>;
  lastWhole: unknown;
  /** パス(key)→ 「行の値と比べる」バインディング */
  eq: Map<string, EqGroup>;
}

export interface Rec {
  kind: RecKind;
  el: Element;
  /** bind の属性名 */
  name: string;
  /** bind / when / stanza-when のパス(Binding.path)。child は "" */
  path: string;
  parsed: ParsedPath | undefined;
  unit: UnitNode | undefined;
  dead: boolean;
  unlinks: (() => void)[];
  /** 行の項目だけを読むレコードの、読むフィールド(最初の段)と前の値。変わっていない行のレコードは更新しない */
  row: { top: string | undefined; last: unknown } | undefined;
  /** 「行の値と比べる」バインディングの、こちら側の値と、載せたグループ */
  eq: { group: EqGroup; value: unknown } | undefined;
  /** 行の項目を読むレコードの、その行(行はレコードより長く生きるので、引くたびに DOM をたどらない) */
  at: RowAt | undefined;
  /**
   * 行グループ:その行の項目だけを読むバインディングを、行ごとに 1 つのレコードにまとめたもの(el は行のルート要素)。
   * 項目が変わったらバインディングを順に読み、前に書いた値と違うものだけを書く
   */
  group: GroupBind[] | undefined;
}

/** 行グループのバインディング 1 つ。last は前に書いた値 */
export interface GroupBind { el: Element; name: string; parsed: ParsedPath; last: unknown }

export interface Table {
  root: UnitNode;
  units: Map<Element, UnitNode>;
  pending: Record<RecKind, Set<Rec>>;
  watch: Map<string, Watch>;
  /** "一覧の行コンテナの番号:行のキー" → その行の項目を読むレコード */
  rowRecs: Map<string, Set<Rec>>;
  /** <select value={...}> のバインディングレコード(option の追加・更新後に value を同期し直す) */
  selects: Set<Rec>;
  /** ユニットを足し引きした数(配置されていない一覧を、構造が変わるまで探し直さないために数える) */
  version: number;
}

export function createTable(root: Element): Table {
  const rootUnit: UnitNode = { root, recs: new Set(), kids: new Set(), parent: undefined, childEls: new Set() };
  return {
    root: rootUnit, units: new Map(),
    pending: { bind: new Set(), when: new Set(), "stanza-when": new Set(), child: new Set() },
    watch: new Map(), rowRecs: new Map(), selects: new Set(), version: 0,
  };
}

/** ユニットのルート要素になる要素か(行、条件で配置した要素、inst が配置した子のスタンザのルート要素)。所有者は呼ぶ側が確かめる。 */
function unitRootCandidate(el: Element): boolean {
  return el.hasAttribute("data-key") || el.hasAttribute("data-when-shown") || el.hasAttribute("data-stanza");
}

function unitFor(inst: Instance, el: Element | null): UnitNode {
  const { units, root } = inst.table;
  for (let e = el; e && e !== inst.root; e = e.parentElement) {
    const unit = units.get(e);
    if (unit) return unit;
  }
  return root;
}

export function ensureUnit(inst: Instance, el: Element): UnitNode {
  const { units } = inst.table;
  if (el === inst.root) return inst.table.root;
  let unit = units.get(el);
  if (unit) return unit;
  inst.table.version++;
  const parent = unitFor(inst, el.parentElement);
  unit = { root: el, recs: new Set(), kids: new Set(), parent, childEls: new Set() };
  parent.kids.add(unit);
  units.set(el, unit);
  return unit;
}

/** ユニット(とその中のユニット)のレコードを取り除く。 */
export function dropUnit(inst: Instance, el: Element) {
  const unit = inst.table.units.get(el);
  if (!unit) return;
  inst.table.version++;
  unit.parent?.kids.delete(unit);
  const drop = (u: UnitNode) => {
    for (const rec of u.recs) unlinkRec(inst, rec);
    for (const kid of u.kids) drop(kid);
    inst.table.units.delete(u.root);
    u.recs.clear();
    u.kids.clear();
  };
  drop(unit);
}

function unlinkRec(inst: Instance, rec: Rec) {
  rec.dead = true;
  for (const unlink of rec.unlinks) unlink();
  rec.unlinks.length = 0;
  inst.table.pending[rec.kind].delete(rec);
  inst.table.selects.delete(rec);
}

function watchOf(inst: Instance, source: string): Watch {
  let watch = inst.table.watch.get(source);
  if (!watch) inst.table.watch.set(source, watch = { fields: new Map(), last: new Map(), whole: new Set(), lastWhole: NONE, eq: new Map() });
  return watch;
}

/** パスの最初の段(状態 "0.doc.title" なら "doc")。 */
function topOf(key: string): string {
  const dot = key.indexOf(".");
  return dot < 0 ? key : key.slice(0, dot);
}

/** レコードが読むパスを、インデックスに載せる。at は、行の項目を読むときの行(分かっていれば) */
function linkPath(inst: Instance, rec: Rec, parsed: ParsedPath, single: boolean, known?: RowAt) {
  const { source, key } = parsed;
  if (source.startsWith("r")) {
    const index = Number(source.slice(1));
    const at = known?.site.index === index ? known : findRow(inst, rec.el, index);
    if (!at) return;
    if (single) rec.at = at;
    linkRow(inst, rec, at);
    if (single && !rec.row) rec.row = { top: key === undefined ? undefined : topOf(key), last: NONE };
    return;
  }
  const watch = watchOf(inst, source);
  if (key === undefined) {
    if (!watch.whole.size) watch.lastWhole = rawValueAt(inst, inst.root, source, undefined, "");
    watch.whole.add(rec);
    rec.unlinks.push(() => { watch.whole.delete(rec); });
    return;
  }
  const top = topOf(key);
  let set = watch.fields.get(top);
  if (!set) {
    watch.fields.set(top, set = new Set());
    watch.last.set(top, rawValueAt(inst, inst.root, source, top, ""));
  }
  set.add(rec);
  rec.unlinks.push(() => { set.delete(rec); if (!set.size) { watch.fields.delete(top); watch.last.delete(top); } });
}

/** 「行の値と比べる」バインディングの相手の側を、値で引けるグループに載せる。相手が行の項目なら、ふつうのパスとして載せる。 */
function linkEq(inst: Instance, rec: Rec, other: ParsedPath, known?: RowAt) {
  if (other.source.startsWith("r")) { linkPath(inst, rec, other, false, known); return; }
  const watch = watchOf(inst, other.source);
  const id = other.key ?? "";
  let group = watch.eq.get(id);
  if (!group) watch.eq.set(id, group = { last: rawValueAt(inst, inst.root, other.source, other.key, ""), byValue: new Map() });
  rec.eq = { group, value: NONE };
  // グループは空になっても残す(まだ更新していないレコードが、このグループに載る)
  rec.unlinks.push(() => {
    const e = rec.eq;
    if (!e) return;
    const bucket = e.group.byValue.get(e.value);
    bucket?.delete(rec);
    if (bucket && !bucket.size) e.group.byValue.delete(e.value);
  });
}

function addRec(inst: Instance, rec: Rec, pending: boolean, unit = unitFor(inst, rec.el), known?: { parsed: ParsedPath; other: ParsedPath | undefined; at: RowAt }) {
  rec.unit = unit;
  unit.recs.add(rec);
  if (known) {
    // 行のプラン(rowPlan)から:パスは解析してあり、行も分かっている
    rec.parsed = known.parsed;
    linkPath(inst, rec, known.parsed, true, known.at);
    if (known.other) { linkEq(inst, rec, known.other, known.at); rec.row = undefined; }
  } else {
    const paths = rec.kind === "child" ? childPaths(rec.el) : [rec.path];
    const single = paths.length === 1;
    for (const path of paths) {
      const parsed = parsePath(path);
      if (rec.kind !== "child") rec.parsed = parsed;
      linkPath(inst, rec, parsed, single);
      if (parsed.test?.bind !== undefined) {
        const other = parsePath(parsed.test.bind);
        if (rec.kind === "child") linkPath(inst, rec, other, false);   // 子のレコードは、相手のフィールドが変わるたびに見る
        else linkEq(inst, rec, other);
      }
    }
    if (rec.row && paths.length === 1 && parsePath(paths[0]!).test?.bind !== undefined) rec.row = undefined;   // 相手も読むレコードは、項目が変わったら必ず更新する
  }
  if (rec.kind === "bind" && rec.el.localName === "select" && rec.name === "value") inst.table.selects.add(rec);
  if (pending) inst.table.pending[rec.kind].add(rec);
}

/** 子のルート要素の data-stanza-needs にある、バインディング(props)のパス。 */
function childPaths(el: Element): string[] {
  return needsOf(el)?.paths ?? [];
}

const TABLE_SELECTOR = "[data-bind],[data-init],[data-key],[data-when-shown],[data-stanza],template[data-when],template[data-stanza-when]";

/** scope(とその中)にある、inst のバインディング・条件・ユニットを表に足す。初期化時と、行や条件で要素を配置したときに呼ぶ。 */
export function registerSubtree(inst: Instance, scope: Element) {
  const all = [...(scope.matches(TABLE_SELECTOR) ? [scope] : []), ...scope.querySelectorAll(TABLE_SELECTOR)];
  for (const el of all) {
    // 子のスタンザのルート要素は、親スタンザ(placementOwner)のユニットに数える。それ以外は、要素の所有者が inst のものだけ
    if (el.hasAttribute("data-stanza")) {
      if (placementOwner(el) === inst.root && unitRootCandidate(el)) ensureUnit(inst, el);
    }
    if (ownerElement(el) !== inst.root || islandInside(inst.root, el)) continue;
    if (el.hasAttribute("data-key") || el.hasAttribute("data-when-shown")) ensureUnit(inst, el);
    if (el.localName === "template") {
      if (el.hasAttribute("data-when")) addRec(inst, newRec("when", el, "", el.getAttribute("data-when")!), true);
      if (el.hasAttribute("data-stanza-when")) addRec(inst, newRec("stanza-when", el, "", el.getAttribute("data-stanza-when")!), true);
      continue;
    }
    applyInitials(inst, el);   // フォームの初期値は、配置したときに 1 回だけ入れる(表には載せない)
    const bind = el.getAttribute("data-bind");
    if (bind === null) continue;
    for (const entry of bind.split(" ")) {
      const separator = entry.indexOf(":");
      if (separator < 0) continue;
      addRec(inst, newRec("bind", el, decodeURIComponent(entry.slice(0, separator)), entry.slice(separator + 1)), true);
    }
  }
}

function newRec(kind: RecKind, el: Element, name: string, path: string): Rec {
  return { kind, el, name, path, parsed: undefined, unit: undefined, dead: false, unlinks: [], row: undefined, eq: undefined, at: undefined, group: undefined };
}

// ---- 行のプラン ----
// 要素の行は、どれも同じテンプレートのクローンなので、バインディングのある要素の位置(ルート要素からの子の番号)と、解析したパスは行ごとに変わらない。
// 最初の行で registerSubtree と同じように探してプランに書き留め、2 行目からは位置をたどるだけでレコードを作る
// (querySelectorAll、所有者の判定、data-bind の分解、parsePath を行ごとにしない)。

interface PlanBind { name: string; path: string; parsed: ParsedPath; other: ParsedPath | undefined }
interface PlanEntry {
  /** 行のルート要素から、子の要素の番号をたどる道 */
  steps: number[];
  init: boolean;
  binds: PlanBind[];
  when: string | undefined;
}
/** 定義 → 一覧の番号 → 行のプラン。null はプランにできない行(行の中に子のスタンザや配置した要素がある) */
const plans = new WeakMap<Def, (PlanEntry[] | null | undefined)[]>();

/**
 * 新しくクローンした要素の行の、バインディング・条件・初期値を表に足す。at はその行。最初の行でプランを作り、
 * 2 行目からはプランに従う。プランにできない行は registerSubtree に任せる。
 */
export function registerRow(inst: Instance, row: Element, at: RowAt) {
  let byIndex = plans.get(inst.def);
  if (!byIndex) plans.set(inst.def, byIndex = []);
  let plan = byIndex[at.site.index];
  if (plan === undefined) plan = byIndex[at.site.index] = planOf(inst, row);
  if (plan === null) { registerSubtree(inst, row); return; }
  const unit = ensureUnit(inst, row);
  // この行の項目だけを読むバインディングは、行グループ 1 つにまとめる。行の外の値(状態、外側の行)を読むバインディングは、それぞれレコードにする
  const own = `r${at.site.index}`;
  const group: GroupBind[] = [];
  for (const entry of plan) {
    let el = row;
    for (const step of entry.steps) el = el.children[step]!;
    if (entry.init) applyInitials(inst, el, at);
    for (const b of entry.binds) {
      if (b.parsed.source === own && b.other === undefined && !(el.localName === "select" && b.name === "value")) group.push({ el, name: b.name, parsed: b.parsed, last: NONE });
      else addRec(inst, newRec("bind", el, b.name, b.path), true, unit, { parsed: b.parsed, other: b.other, at });
    }
    if (entry.when !== undefined) addRec(inst, newRec("when", el, "", entry.when), true, unit);
  }
  if (!group.length) return;
  const rec = newRec("bind", row, "", own);
  rec.group = group;
  rec.at = at;
  rec.unit = unit;
  unit.recs.add(rec);
  linkRow(inst, rec, at);
  inst.table.pending.bind.add(rec);
}

/** 行グループを、行の項目のインデックスに載せる。 */
function linkRow(inst: Instance, rec: Rec, at: RowAt) {
  const id = `${at.site.id}:${at.key}`;
  let set = inst.table.rowRecs.get(id);
  if (!set) inst.table.rowRecs.set(id, set = new Set());
  set.add(rec);
  rec.unlinks.push(() => { set.delete(rec); if (!set.size) inst.table.rowRecs.delete(id); });
}

/** 行グループのバインディングの、まだ書いていないことを示すマーカー(last の初期値) */
export const UNWRITTEN = NONE;

// ---- 初期化のプラン ----
// スタンザのルート要素も、初期化するときはどれもテンプレートのクローンなので、自分のバインディング・条件・子のスタンザの位置はスタンザごとに変わらない。
// 最初の初期化で registerSubtree と同じように探して書き留め、2 回目からは位置をたどる。スロットの子要素(親スタンザのもの)は
// インスタンスごとに違うが、自分のものではないのでプランに入らず、自分の要素の位置も変えない。
// 念のため、たどった要素のマーカー(data-bind、data-stanza、条件のパス)が書き留めたものと違えば、探す方に戻す。

interface RootEntry {
  steps: number[];
  /** 子のスタンザのルート要素(親スタンザのユニットにする)なら、その ID */
  child: string | undefined;
  /** data-bind の文字列(たどった先が同じ要素か確かめる) */
  bindText: string | null;
  binds: PlanBind[];
  init: boolean;
  when: string | undefined;
  stanzaWhen: string | undefined;
}
const rootPlans = new WeakMap<Def, RootEntry[] | null>();

/**
 * 初期化するスタンザのルート要素の、バインディング・条件・初期値・子のユニットを表に足し、自分が配置した子のスタンザのルート要素を返す。
 * プランがあれば位置をたどり、なければ探してプランを作る。プランが合わなければ探す(registerSubtree と ownedStanzas)。
 */
export function registerRoot(inst: Instance): Element[] {
  const root = inst.root;
  let plan = rootPlans.get(inst.def);
  if (plan === undefined) rootPlans.set(inst.def, plan = rootPlanOf(inst));
  const els = plan && followPlan(root, plan);
  if (!plan || !els) {
    registerSubtree(inst, root);
    return ownedStanzas(root);
  }
  const children: Element[] = [];
  for (let i = 0; i < plan.length; i++) {
    const entry = plan[i]!, el = els[i]!;
    if (entry.child !== undefined) { ensureUnit(inst, el); children.push(el); continue; }
    if (entry.when !== undefined) addRec(inst, newRec("when", el, "", entry.when), true);
    if (entry.stanzaWhen !== undefined) addRec(inst, newRec("stanza-when", el, "", entry.stanzaWhen), true);
    if (entry.init) applyInitials(inst, el);
    for (const b of entry.binds) addRec(inst, newRec("bind", el, b.name, b.path), true);
  }
  return children;
}

/** プランの位置をたどる。マーカーが合わなければ undefined */
function followPlan(root: Element, plan: RootEntry[]): Element[] | undefined {
  const els: Element[] = [];
  for (const entry of plan) {
    let el: Element | undefined = root;
    for (const step of entry.steps) { el = el.children[step]; if (!el) return undefined; }
    if (entry.child !== undefined ? el.getAttribute("data-stanza") !== entry.child
      : el.getAttribute("data-bind") !== entry.bindText
        || (entry.when !== undefined && el.getAttribute("data-when") !== entry.when)
        || (entry.stanzaWhen !== undefined && el.getAttribute("data-stanza-when") !== entry.stanzaWhen)) return undefined;
    els.push(el);
  }
  return els;
}

/** 初期化したばかりのルート要素(テンプレートのクローン)を探して、プランを作る。行や条件で配置した要素があれば null(クローンのままではない) */
function rootPlanOf(inst: Instance): RootEntry[] | null {
  const root = inst.root;
  const entries: RootEntry[] = [];
  const all = [...(root.matches(TABLE_SELECTOR) ? [root] : []), ...root.querySelectorAll(TABLE_SELECTOR)];
  for (const el of all) {
    if (el !== root && (el.hasAttribute("data-key") || el.hasAttribute("data-when-shown"))) return null;
    const steps: number[] = [];
    for (let e = el; e !== root; e = e.parentElement!) steps.unshift(Array.prototype.indexOf.call(e.parentElement!.children, e));
    if (el !== root && el.hasAttribute("data-stanza") && placementOwner(el) === root) {
      entries.push({ steps, child: el.getAttribute("data-stanza")!, bindText: null, binds: [], init: false, when: undefined, stanzaWhen: undefined });
      continue;
    }
    if (ownerElement(el) !== root || islandInside(root, el)) continue;
    if (el.localName === "template") {
      const when = el.getAttribute("data-when") ?? undefined, stanzaWhen = el.getAttribute("data-stanza-when") ?? undefined;
      if (when !== undefined || stanzaWhen !== undefined) entries.push({ steps, child: undefined, bindText: el.getAttribute("data-bind"), binds: [], init: false, when, stanzaWhen });
      continue;
    }
    const bindText = el.getAttribute("data-bind");
    const binds: PlanBind[] = [];
    for (const entry of bindText?.split(" ") ?? []) {
      const separator = entry.indexOf(":");
      if (separator < 0) continue;
      const path = entry.slice(separator + 1);
      const parsed = parsePath(path);
      binds.push({ name: decodeURIComponent(entry.slice(0, separator)), path, parsed, other: parsed.test?.bind === undefined ? undefined : parsePath(parsed.test.bind) });
    }
    const init = el.hasAttribute("data-init");
    if (binds.length || init) entries.push({ steps, child: undefined, bindText, binds, init, when: undefined, stanzaWhen: undefined });
  }
  return entries;
}

/** 行 row(DOM に配置したもの)を探して、プランを作る。プランにできなければ null。 */
function planOf(inst: Instance, row: Element): PlanEntry[] | null {
  const entries: PlanEntry[] = [];
  const all = [...(row.matches(TABLE_SELECTOR) ? [row] : []), ...row.querySelectorAll(TABLE_SELECTOR)];
  for (const el of all) {
    if (el.hasAttribute("data-stanza") || el.hasAttribute("data-when-shown") || el.hasAttribute("data-stanza-when")) return null;
    if (el !== row && el.hasAttribute("data-key")) return null;
    if (ownerElement(el) !== inst.root || islandInside(inst.root, el)) continue;
    const steps: number[] = [];
    for (let e = el; e !== row; e = e.parentElement!) steps.unshift(Array.prototype.indexOf.call(e.parentElement!.children, e));
    if (el.localName === "template") {
      if (el.hasAttribute("data-when")) entries.push({ steps, init: false, binds: [], when: el.getAttribute("data-when")! });
      continue;
    }
    const binds: PlanBind[] = [];
    for (const entry of el.getAttribute("data-bind")?.split(" ") ?? []) {
      const separator = entry.indexOf(":");
      if (separator < 0) continue;
      const path = entry.slice(separator + 1);
      const parsed = parsePath(path);
      binds.push({ name: decodeURIComponent(entry.slice(0, separator)), path, parsed, other: parsed.test?.bind === undefined ? undefined : parsePath(parsed.test.bind) });
    }
    entries.push({ steps, init: el.hasAttribute("data-init"), binds, when: undefined });
  }
  return entries;
}

/** inst が配置した子のインスタンスを、表に足す(止めるユニットと、バインディングを受け取る子のレコード)。 */
export function trackChild(inst: Instance, el: Element) {
  const unit = unitFor(inst, el);
  unit.childEls.add(el);
  if (childPaths(el).length) addRec(inst, newRec("child", el, "", ""), false);
}

/** 変わったソースのフィールドを読むレコードを、更新する対象に積む。再描画の最初に呼ぶ。 */
export function detectChanges(inst: Instance) {
  const { pending } = inst.table;
  const mark = (recs: Iterable<Rec>) => { for (const rec of recs) pending[rec.kind].add(rec); };
  for (const [source, watch] of inst.table.watch) {
    if (watch.whole.size) {
      const now = rawValueAt(inst, inst.root, source, undefined, "");
      if (!Object.is(now, watch.lastWhole)) { watch.lastWhole = now; mark(watch.whole); }
    }
    for (const [top, recs] of watch.fields) {
      const now = rawValueAt(inst, inst.root, source, top, "");
      if (!Object.is(now, watch.last.get(top))) { watch.last.set(top, now); mark(recs); }
    }
    for (const [key, group] of watch.eq) {
      const now = rawValueAt(inst, inst.root, source, key === "" ? undefined : key, "");
      if (Object.is(now, group.last)) continue;
      const before = group.last;
      group.last = now;
      // 相手が前の値から今の値に変わった。比べる値がそのどちらかのレコードだけが、答えが変わる
      const a = group.byValue.get(before);
      const b = group.byValue.get(now);
      if (a) mark(a);
      if (b) mark(b);
    }
  }
}

/** 項目の変わった行の、項目を読むレコードを、更新する対象に積む。site は一覧の行コンテナの番号。 */
export function markRow(inst: Instance, site: number, key: string, item: object) {
  const recs = inst.table.rowRecs.get(`${site}:${key}`);
  if (!recs) return;
  for (const rec of recs) {
    if (rec.row) {
      const now = rec.row.top === undefined ? item : (item as Record<string, unknown>)[rec.row.top];
      if (Object.is(now, rec.row.last)) continue;
    }
    inst.table.pending[rec.kind].add(rec);
  }
}

/** レコードの行の項目の、いまの値(行の項目だけを読むレコードが、更新したあとに覚える)。 */
export function rememberRow(inst: Instance, rec: Rec) {
  if (!rec.row || !rec.at) return;
  const item = rowsOf(inst, rec.at.site)?.get(rec.at.key);
  rec.row.last = item === undefined ? NONE : rec.row.top === undefined ? item : (item as Record<string, unknown>)[rec.row.top];
}
