// 束縛の表と索引(W34)。
// 束縛(data-bind)、条件(present / &&)、束縛を受け取る子を「記録(Rec)」にして、インスタンスごとに持つ。
// 記録は、場所(出どころと欄)から引ける索引に載る。状態が変わったら、変わった欄の記録だけを当て直す。
// 記録は、構造が変わるとき(行の複製・取り外し、条件で置く・外す)だけ足し引きする。DOM を探し直すのは、そのときの部分木だけ。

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
  /** 行・条件で置いた要素・子のスタンザの根。インスタンスの根の単位は root が根の要素 */
  root: Element;
  recs: Set<Rec>;
  kids: Set<UnitNode>;
  parent: UnitNode | undefined;
  /** この単位の中にある、inst が置いた子のインスタンスの根(止めるときに引く) */
  childEls: Set<Element>;
}

interface EqGroup {
  /** 相手の側の、前に見た値 */
  last: unknown;
  /** こちら側の値 → その値の記録(相手が変わったら、前と後の値の記録だけ当て直す) */
  byValue: Map<unknown, Set<Rec>>;
}

interface Watch {
  /** 欄(最初の段)→ その欄を読む記録 */
  fields: Map<string, Set<Rec>>;
  /** 欄ごとの、前に見た値 */
  last: Map<string, unknown>;
  /** 出どころそのものを読む記録 */
  whole: Set<Rec>;
  lastWhole: unknown;
  /** 場所(key)→ 「行の値と比べる」束縛 */
  eq: Map<string, EqGroup>;
}

export interface Rec {
  kind: RecKind;
  el: Element;
  /** bind の属性名 */
  name: string;
  /** bind / when / stanza-when の場所(Binding.path)。child は "" */
  path: string;
  parsed: ParsedPath | undefined;
  unit: UnitNode | undefined;
  dead: boolean;
  unlinks: (() => void)[];
  /** 行の項目だけを読む記録の、読む欄(最初の段)と前の値。変わっていない行の記録は当て直さない */
  row: { top: string | undefined; last: unknown } | undefined;
  /** 「行の値と比べる」束縛の、こちら側の値と、載せた群 */
  eq: { group: EqGroup; value: unknown } | undefined;
  /** 行の項目を読む記録の、その行(行は記録より長く生きるので、引くたびに DOM をたどらない) */
  at: RowAt | undefined;
  /**
   * 行の記録:その行の項目だけを読む束縛を、行ごとに 1 つの記録にまとめたもの(el は行の根)。
   * 項目が変わったら束縛を順に読み、前に書いた値と違うものだけを書く
   */
  group: GroupBind[] | undefined;
}

/** 行の記録の束縛 1 つ。last は前に書いた値 */
export interface GroupBind { el: Element; name: string; parsed: ParsedPath; last: unknown }

export interface Table {
  root: UnitNode;
  units: Map<Element, UnitNode>;
  pending: Record<RecKind, Set<Rec>>;
  watch: Map<string, Watch>;
  /** "一覧の置き場所の番号:行のキー" → その行の項目を読む記録 */
  rowRecs: Map<string, Set<Rec>>;
  /** <select value={...}> の束縛記録(option の追加・更新後に value を同期し直す) */
  selects: Set<Rec>;
  /** 単位を足し引きした数(置かれていない一覧を、構造が変わるまで探し直さないために数える) */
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

/** 単位の根になる要素か(行、条件で置いた要素、inst が置いた子のスタンザの根)。持ち主は呼ぶ側が確かめる。 */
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

/** 単位(とその中の単位)の記録を外す。 */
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

/** 場所の最初の段(状態 "0.doc.title" なら "doc")。 */
function topOf(key: string): string {
  const dot = key.indexOf(".");
  return dot < 0 ? key : key.slice(0, dot);
}

/** 記録が読む場所を、索引に載せる。at は、行の項目を読むときの行(分かっていれば) */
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

/** 「行の値と比べる」束縛の相手の側を、値で引ける群に載せる。相手が行の項目なら、ふつうの場所として載せる。 */
function linkEq(inst: Instance, rec: Rec, other: ParsedPath, known?: RowAt) {
  if (other.source.startsWith("r")) { linkPath(inst, rec, other, false, known); return; }
  const watch = watchOf(inst, other.source);
  const id = other.key ?? "";
  let group = watch.eq.get(id);
  if (!group) watch.eq.set(id, group = { last: rawValueAt(inst, inst.root, other.source, other.key, ""), byValue: new Map() });
  rec.eq = { group, value: NONE };
  // 群は空になっても残す(まだ当て直していない記録が、この群に載る)
  rec.unlinks.push(() => {
    const e = rec.eq;
    if (!e) return;
    const bucket = e.group.byValue.get(e.value);
    bucket?.delete(rec);
    if (bucket && !bucket.size) e.group.byValue.delete(e.value);
  });
}

function addRec(inst: Instance, rec: Rec, pending: boolean, unit = unitFor(inst, rec.el), known?: { parsed: ParsedPath; other: ParsedPath | undefined; at: RowAt }) {
  if (known) {
    // 行の段取り(rowPlan)から:場所は解いてあり、行も分かっている
    rec.unit = unit;
    unit.recs.add(rec);
    rec.parsed = known.parsed;
    linkPath(inst, rec, known.parsed, true, known.at);
    if (known.other) { linkEq(inst, rec, known.other, known.at); rec.row = undefined; }
    if (pending) inst.table.pending[rec.kind].add(rec);
    return;
  }
  rec.unit = unit;
  unit.recs.add(rec);
  const paths = rec.kind === "child" ? childPaths(rec.el) : [rec.path];
  const single = paths.length === 1;
  for (const path of paths) {
    const parsed = parsePath(path);
    if (rec.kind !== "child") rec.parsed = parsed;
    linkPath(inst, rec, parsed, single);
    if (parsed.test?.bind !== undefined) {
      const other = parsePath(parsed.test.bind);
      if (rec.kind === "child") linkPath(inst, rec, other, false);   // 子の記録は、相手の欄が変わるたびに見る
      else linkEq(inst, rec, other);
    }
  }
  if (rec.row && paths.length === 1 && parsePath(paths[0]!).test?.bind !== undefined) rec.row = undefined;   // 相手も読む記録は、項目が変わったら必ず当て直す
  if (rec.kind === "bind" && rec.el.localName === "select" && rec.name === "value") inst.table.selects.add(rec);
  if (pending) inst.table.pending[rec.kind].add(rec);
}

/** 子の根の data-stanza-needs にある、束縛(props)の場所。 */
function childPaths(el: Element): string[] {
  return needsOf(el)?.paths ?? [];
}

const TABLE_SELECTOR = "[data-bind],[data-init],[data-key],[data-when-shown],[data-stanza],template[data-when],template[data-stanza-when]";

/** scope(とその中)にある、inst の束縛・条件・単位を表に足す。起動時と、行や条件で要素を置いたときに呼ぶ。 */
export function registerSubtree(inst: Instance, scope: Element) {
  const all = [...(scope.matches(TABLE_SELECTOR) ? [scope] : []), ...scope.querySelectorAll(TABLE_SELECTOR)];
  for (const el of all) {
    // 子のスタンザの根は、置いた側(placementOwner)の単位に数える。それ以外は、要素の持ち主が inst のものだけ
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
    applyInitials(inst, el);   // フォームの初期値は、置いたときに 1 回だけ入れる(表には載せない)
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

// ---- 行の段取り ----
// 要素の行は、どれも同じテンプレートの複製なので、束縛のある要素の位置(根からの子の番号)と、解いた場所は行ごとに変わらない。
// 最初の行で registerSubtree と同じように探して段取りに書き留め、2 行目からは位置をたどるだけで記録を作る
// (querySelectorAll、持ち主の判定、data-bind の分解、parsePath を行ごとにしない)。

interface PlanBind { name: string; path: string; parsed: ParsedPath; other: ParsedPath | undefined }
interface PlanEntry {
  /** 行の根から、子の要素の番号をたどる道 */
  steps: number[];
  init: boolean;
  binds: PlanBind[];
  when: string | undefined;
}
/** 定義 → 一覧の番号 → 行の段取り。null は段取りにできない行(行の中に子のスタンザや置いた要素がある) */
const plans = new WeakMap<Def, (PlanEntry[] | null | undefined)[]>();

/**
 * 新しく複製した要素の行の、束縛・条件・初期値を表に足す。at はその行。最初の行で段取りを作り、
 * 2 行目からは段取りに従う。段取りにできない行は registerSubtree に任せる。
 */
export function registerRow(inst: Instance, row: Element, at: RowAt) {
  let byIndex = plans.get(inst.def);
  if (!byIndex) plans.set(inst.def, byIndex = []);
  let plan = byIndex[at.site.index];
  if (plan === undefined) plan = byIndex[at.site.index] = planOf(inst, row);
  if (plan === null) { registerSubtree(inst, row); return; }
  const unit = ensureUnit(inst, row);
  // この行の項目だけを読む束縛は、行の記録 1 つにまとめる。外の値(状態、外側の行)を読む束縛は、それぞれ記録にする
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

/** 行の記録を、行の項目の索引に載せる。 */
function linkRow(inst: Instance, rec: Rec, at: RowAt) {
  const id = `${at.site.id}:${at.key}`;
  let set = inst.table.rowRecs.get(id);
  if (!set) inst.table.rowRecs.set(id, set = new Set());
  set.add(rec);
  rec.unlinks.push(() => { set.delete(rec); if (!set.size) inst.table.rowRecs.delete(id); });
}

/** 行の記録の束縛の、まだ書いていない印(last の初期値) */
export const UNWRITTEN = NONE;

// ---- 起動の段取り ----
// スタンザの根も、起動するときはどれもテンプレートの複製なので、自分の束縛・条件・子のスタンザの位置は定義ごとに変わらない。
// 最初の起動で registerSubtree と同じように探して書き留め、2 回目からは位置をたどる。差し込み口の中身(置いた側のもの)は
// 置き場所ごとに違うが、自分のものではないので段取りに入らず、自分の要素の位置も変えない。
// 念のため、たどった要素の印(data-bind、data-stanza、条件の場所)が書き留めたものと違えば、探す方に戻す。

interface RootEntry {
  steps: number[];
  /** 子のスタンザの根(置いた側の単位にする)なら、その ID */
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
 * 起動するスタンザの根の、束縛・条件・初期値・子の単位を表に足し、自分が置いた子のスタンザの根を返す。
 * 段取りがあれば位置をたどり、なければ探して段取りを作る。段取りが合わなければ探す(registerSubtree と ownedStanzas)。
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

/** 段取りの位置をたどる。印が合わなければ undefined */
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

/** 起動したばかりの根(テンプレートの複製)を探して、段取りを作る。行や条件で置いた要素があれば null(複製のままではない) */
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

/** 行 row(DOM に置いたもの)を探して、段取りを作る。段取りにできなければ null。 */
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

/** inst が置いた子のインスタンスを、表に足す(止める単位と、束縛を受け取る子の記録)。 */
export function trackChild(inst: Instance, el: Element) {
  const unit = unitFor(inst, el);
  unit.childEls.add(el);
  if (childPaths(el).length) addRec(inst, newRec("child", el, "", ""), false);
}

/** 変わった出どころの欄を読む記録を、当て直す対象に積む。描き直しの最初に呼ぶ。 */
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
      // 相手が前の値から今の値に変わった。比べる値がそのどちらかの記録だけが、答えが変わる
      const a = group.byValue.get(before);
      const b = group.byValue.get(now);
      if (a) mark(a);
      if (b) mark(b);
    }
  }
}

/** 項目の変わった行の、項目を読む記録を、当て直す対象に積む。site は一覧の置き場所の番号。 */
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

/** 記録の行の項目の、いまの値(行の項目だけを読む記録が、当て直したあとに覚える)。 */
export function rememberRow(inst: Instance, rec: Rec) {
  if (!rec.row || !rec.at) return;
  const item = rowsOf(inst, rec.at.site)?.get(rec.at.key);
  rec.row.last = item === undefined ? NONE : rec.row.top === undefined ? item : (item as Record<string, unknown>)[rec.row.top];
}
