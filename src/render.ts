// view の木を、描いた結果の木(OutNode)と CSS にする。ブラウザのランタイムが、スタンザごとに 1 回だけ呼ぶ(テストは Node から呼ぶ)。

import { eventName, isInitialAttr, REACT_NAMES } from "./dom-names.ts";
import { ActionRef, applyTest, applyTransform, argBindings, argPath, Binding, defOf, dig, HANDLE, HandlerRef, InitialMarker, JSX_LOCATION, RefMarker, type Def, type HandleInfo, type Source } from "./define.ts";
import type { Child, EachNode, ElementNode, PlaceNode, SlotNode, WhenNode } from "./jsx-runtime.ts";
import { attrText, styleVarText } from "./attr.ts";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

// ---- 描いた結果の木と、書き出し先 ----
// 描く処理は、要素とテキストだけの小さな木(OutNode)を作る。それを書き出し先で形にする:
// - toDOM:ブラウザ。createElement / setAttribute / createTextNode で組み立てる(HTML を解析しない。innerHTML も Trusted Types のポリシーも要らない)
// - toHTML:テスト(Node には DOM がない)。いずれ最初の HTML が要るときにも使える

export type OutNode =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "element"; readonly tag: string; readonly attrs: readonly (readonly [string, string])[]; readonly children: readonly OutNode[] };

const textNode = (text: string): OutNode => ({ kind: "text", text });
const elementNode = (tag: string, attrs: Iterable<readonly [string, string]>, children: readonly OutNode[] = []): OutNode => ({ kind: "element", tag, attrs: [...attrs], children });

const escapeText = (text: string) => text.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const escapeAttr = (text: string) => text.replace(/[&"<>]/g, c => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);

/** 文字列の書き出し先。値はここでエスケープする(空の値の属性は名前だけ書く) */
export function toHTML(nodes: readonly OutNode[]): string {
  return nodes.map(node => {
    if (node.kind === "text") return escapeText(node.text);
    const open = `<${node.tag}${node.attrs.map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("")}>`;
    return VOID.has(node.tag) ? open : `${open}${toHTML(node.children)}</${node.tag}>`;
  }).join("");
}

const SVG_NS = "http://www.w3.org/2000/svg";
const MATHML_NS = "http://www.w3.org/1998/Math/MathML";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/**
 * DOM の書き出し先。名前空間は親から引き継ぎ、<svg> と <math> で切り替え、<foreignObject> の中は HTML に戻す。
 * <template> は <svg> や <math> の中でも HTML の要素として作り(content を持つのは HTML の <template> だけ)、
 * 子は親の名前空間のまま content に入れる(文書の中で動かない入れ物として使う)。
 */
export function toDOM(nodes: readonly OutNode[], namespace: string | null = null): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const node of nodes) fragment.append(buildNode(node, namespace));
  return fragment;
}

function buildNode(node: OutNode, parentNamespace: string | null): Node {
  if (node.kind === "text") return document.createTextNode(node.text);
  if (node.tag === "template") {
    const template = document.createElement("template");
    for (const [name, value] of node.attrs) template.setAttribute(name, value);
    template.content.append(toDOM(node.children, parentNamespace));
    return template;
  }
  const namespace = node.tag === "svg" ? SVG_NS : node.tag === "math" ? MATHML_NS : parentNamespace;
  const el = namespace ? document.createElementNS(namespace, node.tag) : document.createElement(node.tag);
  for (const [name, value] of node.attrs) {
    if (namespace === SVG_NS && name === "xlink:href") el.setAttributeNS(XLINK_NS, name, value);
    else el.setAttribute(name, value);
  }
  const childNamespace = namespaceInside(el);
  for (const child of node.children) el.append(buildNode(child, childNamespace));
  return el;
}

/** 要素 el の子を作る名前空間(HTML なら null)。<foreignObject> の中は HTML に戻す */
export function namespaceInside(el: Element): string | null {
  const ns = el.namespaceURI;
  if (ns === SVG_NS) return el.localName === "foreignObject" ? null : ns;
  return ns === MATHML_NS ? ns : null;
}

/** 一覧の行を描いているときの、行の項目。item が null なら行のテンプレート(値は書かない)。 */
interface Row {
  index: number;
  item: object | null;
  /** 行の中の一覧なら、外側の行 */
  parent?: Row;
}

/** 行の連なりから、一覧 index の行を探す(内側の行から外側の行のバインディングも読める)。 */
function rowAt(row: Row | undefined, index: number): Row | undefined {
  for (let r = row; r; r = r.parent) if (r.index === index) return r;
  return undefined;
}

interface Context {
  css: Def[];
  /** 一覧の行に配置するスタンザのテンプレート(ID → ルート要素)。文書に 1 回ずつ入れる */
  templates: Map<string, OutNode>;
  /** テンプレートを描いている深さ。0 より大きい間は、一覧の初期の行を書かない(クローンしたときに描く) */
  templating: number;
  /** children を渡したスタンザ(スロットの子要素の所有者)。CSS をスロットの中にもスコープする */
  slotOwners: Set<Def>;
  /** style={{ "--x": … }} で書いたカスタムプロパティの名前 → 書いたスタンザ(@property の登録を検査する) */
  styleVars: Map<string, Def>;
}

/** 描いた結果。ブラウザのランタイムが、親の要素に足し、テンプレートと CSS を文書に入れる。 */
export interface Rendered {
  /** 配置するスタンザのルート要素のノード */
  mounts: { nodes: OutNode[] }[];
  /** 一覧の行に配置するスタンザのテンプレート(ID → ルート要素)。<template data-stanza-template> として文書に入れる */
  templates: Map<string, OutNode>;
  /** スタンザごとの、@scope で包んだ CSS(描いた順)。css はレイヤー poetic に入れ、island(css.island の分)はレイヤーの外に置く */
  styles: { id: string; css: string; island: string }[];
  /** styles をつないだもの(レイヤーには包まない) */
  css: string;
  /** スタンザごとの、style={{ "--x": … }} でバインドしたカスタムプロパティの名前(開発時に、ブラウザが @property を受け付けたか確かめる) */
  styleVars: { id: string; names: string[] }[];
}

function newContext(): Context {
  return { css: [], templates: new Map(), templating: 0, slotOwners: new Set(), styleVars: new Map() };
}

function finish(ctx: Context, mounts: Rendered["mounts"]): Rendered {
  checkStyleVars(ctx);
  const styles = ctx.css.map(def => ({ id: def.id, css: scopedCss(def, ctx.slotOwners.has(def)), island: islandCss(def, ctx.slotOwners.has(def)) })).filter(s => s.css || s.island);
  const byOwner = new Map<string, string[]>();
  for (const [name, owner] of ctx.styleVars) byOwner.set(owner.id, [...(byOwner.get(owner.id) ?? []), name]);
  const styleVars = [...byOwner].map(([id, names]) => ({ id, names }));
  return { mounts, templates: ctx.templates, styles, css: styles.flatMap(s => [s.css, s.island].filter(Boolean)).join("\n"), styleVars };
}

/**
 * 1 つのスタンザを、親から渡される値なしで描く(mount のテンプレート)。スタンザごとに 1 回だけ呼ばれ、
 * インスタンスはこれをクローンして、最初の描画で状態と props の値に揃える。ID は先に振っておく。
 */
export function renderStanza(def: Def, template = true): Rendered {
  const ctx = newContext();
  visitDef(def, ctx);
  if (template) ctx.templating++;
  const root = withNeeds(def, null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id }));
  return finish(ctx, [{ nodes: [root] }]);
}

function visitDef(def: Def, ctx: Context) {
  if (!ctx.css.includes(def)) ctx.css.push(def);
}

function where(def: Def, node: unknown): string {
  const location = (node as { [JSX_LOCATION]?: string } | null)?.[JSX_LOCATION];
  return `${def.id}${def.name ? " (" + def.name + ")" : ""}${location ? " " + location : ""}`;
}

function renderChildren(children: readonly Child[], owner: Def, ctx: Context, row: Row | undefined, parent: ElementNode | PlaceNode): OutNode[] {
  return children.flatMap(child => renderChild(child, owner, ctx, row, parent));
}

function renderChild(child: Child, owner: Def, ctx: Context, row: Row | undefined, parent: ElementNode | PlaceNode): OutNode[] {
  if (child === null || child === undefined || typeof child === "boolean") return [];
  if (typeof child === "string" || typeof child === "number") return [textNode(String(child))];
  if (Array.isArray(child)) return renderChildren(child, owner, ctx, row, parent);
  if (child instanceof Binding) throw new Error(`${where(owner, parent)}: テキストのバインディングは、要素のただ 1 つの子にします(<span>{state.bind.x}</span>)`);
  if (child instanceof InitialMarker) throw new Error(`${owner.id}: defineInitial の初期値は、<textarea> のただ 1 つの子か、フォームコントロールの value / checked / selected に書きます`);
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return [renderSlot(node, owner, ctx)];
  if (node.kind === "place") {
    if (row) throw new Error(`${owner.id}: 一覧の行の中にはスタンザを配置できません。行そのものをスタンザにします(rows.map(() => <X />))`);
    return renderPlace(node, owner, ctx, row);
  }
  if (node.kind === "when") return renderWhen(node, owner, ctx, row);
  if (node.kind === "each") throw new Error(`${where(owner, parent)}: rows.map(…) は、要素のただ 1 つの子にします(<ul>{rows.map(…)}</ul>)`);
  return [renderElement(node, owner, ctx, { row })];
}

/**
 * 親から受け取った props のビルド時の値。描いているスタンザごとに積む(再帰で同じスタンザを描いても、いちばん上が今のもの)。
 * values が null なら、テンプレートを描いているとき。
 */
const needStack: { def: Def; values: Record<string, { value: unknown } | null> | null }[] = [];

function withNeeds<T>(def: Def, values: Record<string, { value: unknown } | null> | null, fn: () => T): T {
  needStack.push({ def, values });
  try { return fn(); } finally { needStack.pop(); }
}

/** 一覧と派生の値のソースの、ビルド時の値。null はテンプレートを描いているとき。 */
function sourceValue(owner: Def, source: Source): object | null {
  if (typeof source === "number") return owner.states[source]!.initial;
  if (source !== "needs") return null;   // ストアの値は実行時に決まる(最初の描画で書く)
  const entry = needStack.findLast(e => e.def === owner);
  if (!entry?.values) return null;
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry.values)) { if (!v) return null; values[k] = v.value; }
  return values;
}

/** バインディングの、ビルド時の値。null はテンプレートを描いているとき(値を書かない)。is(…) / not() の比較と map(…) / when(…) の変換も当てる。 */
function valueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  const raw = rawValueOf(binding, owner, row);
  if (!raw) return null;
  let tested: unknown;
  if (!binding.test?.bind) {
    tested = applyTest(binding, raw.value);
  } else {
    const other = rawValueOf(binding.test.bind, owner, row);
    if (!other) return null;
    tested = applyTest(binding, raw.value, other.value);
  }
  return { value: applyTransform(owner, binding, tested) };
}

function rawValueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  if (binding.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの状態です`);
  const { source, key } = binding;
  if (source === "n" && key !== undefined) {
    const [head, ...rest] = key.split(".");
    const entry = needStack.findLast(e => e.def === owner);
    const value = entry?.values?.[head!];
    return value ? { value: rest.length ? dig(value.value, rest.join(".")) : value.value } : null;
  }
  if (source.startsWith("s")) return null;   // ストアの値は実行時に決まる(最初の描画で書く)
  if (source.startsWith("r")) {
    const at = rowAt(row, Number(source.slice(1)));
    if (!at) throw new Error(`${owner.id}: 行のバインディング(row.value / row.bind)は、その rows.map(…) の中でだけ使えます`);
    return at.item ? { value: dig(at.item, key) } : null;
  }
  if (source.startsWith("d")) {
    const derive = owner.derives[Number(source.slice(1))]!;
    const input = sourceValue(owner, derive.state);
    return input ? { value: dig(derive.fn(input), key) } : null;
  }
  return { value: dig(owner.states[Number(source)]!.initial, key) };
}

/** 配置したスタンザのルート要素(ただ 1 つ)。 */
function stanzaRoot(def: Def): ElementNode {
  const tree = def.tree;
  const root = Array.isArray(tree) ? tree.filter(c => !(typeof c === "string" && c.trim() === "")) : [tree];
  if (root.length !== 1 || typeof root[0] !== "object" || root[0] === null || (root[0] as ElementNode).kind !== "element") {
    throw new Error(`${where(def, tree)}: スタンザの view はルート要素を 1 つにします`);
  }
  return root[0] as ElementNode;
}

/**
 * 一覧:<template data-each> に行のマークアップを 1 つ、続けて初期の項目の行を書く。
 * ブラウザでは、キー(data-key)で行を再利用し、新しい項目だけテンプレートをクローンする。
 */
function renderEach(node: EachNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  if (node.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの一覧です`);
  if (containsSlot(node.row)) throw new Error(`${owner.id}: 一覧の行の中に Slot は配置できません`);
  const each = owner.eaches[node.index]!;
  // 行の中の一覧は、外側の行の中に描く。外の一覧(defineEach)は行の中に描けない(どの行にも同じ一覧が並び、行を引けない)
  // 行の中の一覧は、その行のすぐ中に描く(さらに内側の行の中に描くと、外側の行 1 つに同じ一覧がいくつもでき、行を引けない)
  const outer = each.parent !== undefined && row?.index === each.parent ? row : undefined;
  if (each.parent !== undefined && !outer) throw new Error(`${owner.id}: row.each(…) の一覧は、その行の中(さらに内側の一覧の行の外)に描きます`);
  if (each.parent === undefined && row) throw new Error(`${owner.id}: defineEach の一覧は、別の一覧の行の中に描けません。行の中の一覧は row.each(…) で宣言します`);
  const roots = (Array.isArray(node.row) ? node.row : [node.row]).filter(c => !(typeof c === "string" && c.trim() === ""));
  const root = roots[0] as ElementNode | PlaceNode | undefined;
  if (roots.length !== 1 || typeof root !== "object" || root === null || (root.kind !== "element" && root.kind !== "place")) {
    throw new Error(`${owner.id}: 一覧の行はルート要素(またはスタンザ)を 1 つにします`);
  }
  // 行がスタンザなら、行ごとにインスタンスができ、JSX の属性から props を受け取る
  const def = root.kind === "place" ? defOf(root.stanza) : undefined;
  if (root.kind === "place") {
    if (root.when) throw new Error(`${owner.id}: 一覧の行のスタンザに条件は付けられません(行を出し入れするのは一覧の項目です)`);
    if (root.children.some(c => !(typeof c === "string" && c.trim() === ""))) throw new Error(`${owner.id}: 一覧の行のスタンザに子要素は渡せません`);
    visitDef(def!, ctx);
    stanzaTemplate(def!, ctx);
  }
  const renderRow = (item: object, key: string) => {
    if (root.kind === "element") return renderElement(root, owner, ctx, { row: { index: node.index, item, parent: row }, key });
    const needs = needsAttr(root, owner, def!, { index: node.index, item, parent: row });
    const extra = needs?.attrs ?? new Map<string, string>();
    return withNeeds(def!, needs?.values ?? null, () =>
      renderElement(stanzaRoot(def!), def!, ctx, { stanza: def!.id, key, extra }));
  };
  // 行のテンプレート。スタンザの行は、そのスタンザのテンプレート(<body> の最後)を ID で指す(自分自身を配置しても有限になる)
  let template: OutNode;
  if (root.kind === "element") {
    ctx.templating++;
    template = elementNode("template", [["data-each", String(node.index)]], [renderElement(root, owner, ctx, { row: { index: node.index, item: null, parent: row } })]);
    ctx.templating--;
  } else {
    const needs = needsAttr(root, owner, def!, { index: node.index, item: null, parent: row })?.attrs.get("data-stanza-needs");
    template = elementNode("template", [["data-each", String(node.index)], ["data-row-stanza", def!.id], ...(needs ? [["data-stanza-needs", needs] as const] : [])]);
  }
  if (ctx.templating) return [template];
  const source = outer ? outer.item : sourceValue(owner, each.state);
  if (!source) return [template];   // 項目のない行のテンプレート
  const items = each.items(source);
  const keys = new Set<string>();
  const rows = items.map(item => {
    const key = each.key(item);
    if (keys.has(key)) throw new Error(`${owner.id}: 一覧のキー ${key} が重複しています`);
    keys.add(key);
    return renderRow(item, key);
  });
  return [template, ...rows];
}

/** 一覧の行に配置するスタンザのテンプレートを、1 回だけ作る(項目のない行として描く)。 */
function stanzaTemplate(def: Def, ctx: Context) {
  if (ctx.templates.has(def.id)) return;
  ctx.templates.set(def.id, textNode(""));   // 自分自身を配置していても、ここで止まる
  ctx.templating++;
  ctx.templates.set(def.id, withNeeds(def, null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id })));
  ctx.templating--;
}

/**
 * `<X present={バインディング}>`:<template data-when> に要素を 1 つ書き、条件が true なら続けて描いた要素を配置する。
 * ブラウザでは、条件が変わるたびにクローンして挿入・削除する。配置した要素には data-when-shown が付く。
 */
function renderWhen(node: WhenNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  if (containsSlot(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Slot は配置できません。子要素の出し入れは、親スタンザが条件で書きます`);
  // 条件で配置し直した Island は、connect が動き直さないので中身が空のままになる。Island を持つスタンザを条件で配置する
  if (containsIsland(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Island は配置できません。Island を持つスタンザを条件で配置します(<Editor present={open} />)`);
  const current = valueOf(node.condition, owner, row);
  const extra = new Map([["data-when-shown", ""]]);
  ctx.templating++;
  const template = renderElement(node.child, owner, ctx, { row, extra });
  ctx.templating--;
  const open = elementNode("template", [["data-when", node.condition.path]], [template]);
  if (ctx.templating || !current || !current.value) return [open];
  return [open, renderElement(node.child, owner, ctx, { row, extra })];
}

/** スロットの子要素(親スタンザの children)。描いているスタンザごとに積む */
const slotStack: { host: Def; owner: Def; node: PlaceNode; children: readonly Child[]; row: Row | undefined }[] = [];

function containsSlot(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsSlot);
  if (!child || typeof child !== "object" || child instanceof Binding || child instanceof InitialMarker) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return true;
  if (node.kind === "element") return node.children.some(containsSlot);
  if (node.kind === "when") return containsSlot(node.child);
  if (node.kind === "each") return containsSlot(node.row);
  return node.children.some(containsSlot);   // 配置したスタンザの children の中(スロットを先へ渡す)
}

function countSlots(child: Child | undefined): number {
  if (Array.isArray(child)) return child.reduce((n: number, c: Child) => n + countSlots(c), 0);
  if (!child || typeof child !== "object" || child instanceof Binding || child instanceof InitialMarker) return 0;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return 1;
  if (node.kind === "element") return countSlots(node.children);
  if (node.kind === "when") return countSlots(node.child);
  if (node.kind === "each") return countSlots(node.row);
  return countSlots(node.children);
}

/**
 * スロット:<div data-slot data-slot-owner="親スタンザの ID">。子要素は親スタンザのものとして描く
 * (バインディングは親スタンザの値、配置したスタンザは親スタンザの子)。
 */
function renderSlot(node: SlotNode, host: Def, ctx: Context): OutNode {
  const attrs = new Map<string, string>([["data-slot", ""]]);
  for (const [name, value] of Object.entries(node.props)) {
    if (name !== "class" || typeof value !== "string") throw new Error(`${host.id}: Slot に書けるのは class(文字列)だけです(${name})`);
    attrs.set("class", value);
  }
  const entry = slotStack.findLast(e => e.host === host);
  let inner: OutNode[] = [];
  if (entry) {
    attrs.set("data-slot-owner", entry.owner.id);
    // 子要素の中のスロットは、さらに外側の親が渡した子要素を描く。いまの分をスタックから外してから描く
    const at = slotStack.lastIndexOf(entry);
    const [taken] = slotStack.splice(at, 1);
    try { inner = renderChildren(entry.children, entry.owner, ctx, entry.row, entry.node); }
    finally { slotStack.splice(at, 0, taken!); }
  }
  return elementNode("div", attrs, inner);
}

function containsIsland(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsIsland);
  if (!child || typeof child !== "object" || child instanceof Binding || child instanceof InitialMarker) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return false;
  if (node.kind === "element") return Boolean(node.island) || node.children.some(containsIsland);
  if (node.kind === "when") return containsIsland(node.child);
  if (node.kind === "each") return containsIsland(node.row);
  return false;   // 配置したスタンザの中は、そのスタンザの connect が受け持つ
}

/**
 * Island:<div data-island data-ref="名前">。中身は書かない(connect で外のライブラリが作る)。
 * Island そのものの属性も、外のライブラリが書きうるので、バインディングとイベントは書けない。
 */
function renderIsland(node: ElementNode, owner: Def, options: { stanza?: string; key?: string; extra?: Map<string, string> }): OutNode {
  if (options.stanza || options.key !== undefined) throw new Error(`${owner.id}: Island はスタンザや一覧の行のルート要素にはできません。要素で包みます`);
  const attrs = new Map<string, string>([["data-island", ""]]);
  let ref: RefMarker | undefined;
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "ref") {
      if (!(value instanceof RefMarker) || value.tag !== "island") throw new Error(`${owner.id}: Island の ref には defineRef(Island) を渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      ref = value;
      continue;
    }
    if (name === "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で書きます`);
    if (value instanceof Binding || value instanceof ActionRef || /^on/i.test(name)) {
      throw new Error(`${owner.id}: Island にはバインディングもイベントも書けません(${name})。中はランタイムの外なので、connect で受け持ちます`);
    }
    if ((typeof value === "object" && value !== null) || typeof value === "function") throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    const text = attrText(node.tag, name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (!ref) throw new Error(`${owner.id}: Island には ref を付けます(const body = defineRef(Island)、<Island ref={body} />)`);
  attrs.set("data-ref", ref.name);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  return elementNode("div", attrs);
}

function renderPlace(node: PlaceNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  const def = defOf(node.stanza);
  const children = node.children.filter(c => !(typeof c === "string" && c.trim() === ""));
  if (children.length) {
    const slots = countSlots(def.tree);
    if (slots === 0) throw new Error(`${owner.id}: ${def.id} は <Slot /> を持たないので、子要素は渡せません`);
    if (slots > 1) throw new Error(`${def.id}: <Slot /> は 1 つだけ書けます`);
    if (containsSlot(children)) throw new Error(`${owner.id}: 配置したスタンザの子要素の中に Slot は書けません(スロットを先へ渡すことはできません)`);
    ctx.slotOwners.add(owner);
    slotStack.push({ host: def, owner, node, children, row });
    try { return renderPlaceInner(node, def, owner, ctx, row); } finally { slotStack.pop(); }
  }
  return renderPlaceInner(node, def, owner, ctx, row);
}

function renderPlaceInner(node: PlaceNode, def: Def, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  const condition = node.when;
  const initial = condition ? Boolean(valueOf(condition, owner, row)?.value) : true;
  visitDef(def, ctx);
  const needs = needsAttr(node, owner, def, row);
  const extra = needs?.attrs ?? new Map<string, string>();
  const root = withNeeds(def, ctx.templating ? null : needs?.values ?? null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id, extra }));
  // 条件:DOM ごと条件つき。テンプレートとして書き出し、true の間だけクローンして配置する
  if (condition) return [elementNode("template", [["data-stanza-when", condition.path]], [root]), ...(initial && !ctx.templating ? [root] : [])];
  return [root];
}

/** ランタイムがマーカーに使う属性の名前。開発者の属性としては書けない */
const RESERVED_ATTRS = new Set(["data-on", "data-bind", "data-init", "data-stanza", "data-stanza-needs", "data-stanza-when", "data-stanza-template", "data-key", "data-ref", "data-slot", "data-slot-owner", "data-island", "data-when", "data-when-shown", "data-each", "data-row-stanza"]);

/**
 * JSX の属性で渡した子の props を、data-stanza-needs に JSON で書き出す。
 * 渡せるのは名前で指せる値だけ:親のアクション、親の状態(読むだけ)、文字列・数値・真偽値。
 */
function needsAttr(node: PlaceNode, owner: Def, def: Def, row: Row | undefined): { attrs: Map<string, string>; values: Record<string, { value: unknown } | null> } | undefined {
  const entries = Object.entries(node.props);
  if (!def.needs) {
    if (entries.length) throw new Error(`${owner.id}: ${def.id} はスタンザの引数で props を受け取っていないので、属性(${entries.map(([k]) => k).join("、")})は渡せません`);
    return undefined;
  }
  if (!entries.length) throw new Error(`${owner.id}: ${def.id} はスタンザの引数で props を受け取ります。<X name={…} /> のように属性で渡します`);
  const spec: Record<string, unknown> = {};
  const values: Record<string, { value: unknown } | null> = {};
  for (const [name, value] of entries) {
    const info = (value as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (value instanceof ActionRef) {
      if (value.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザのアクションを渡しています`);
      // イベントの扱いは宣言した要素で効く。子に渡すと黙って落ちるので止める
      if (value.options) throw new Error(`${owner.id}: ${def.id} の ${name} に、.on でイベントの扱いを付けたアクションを渡しています。扱いは子の側で .on します`);
      if (value.arg) for (const b of argBindings(value.arg)) valueOf(b, owner, row);   // バインディングを使える場所かを確かめる
      // 自分のアクションか、自分が受け取った props の関数(そのまま子に渡す)
      spec[name] = { [value.via]: value.name, ...(value.arg ? { arg: argPath(value.arg) } : {}) };
    } else if (info?.kind === "state") {
      if (info.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザの状態を渡しています`);
      spec[name] = { state: info.index };
    } else if (value instanceof Binding) {
      // 親のバインディング(props):子は deps.bind.x で読む。親が再描画すると、子も再描画する
      values[name] = valueOf(value, owner, row);
      spec[name] = { bind: value.path };
    } else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      values[name] = { value };
      spec[name] = { value };
    } else {
      throw new Error(`${owner.id}: ${def.id} の ${name} に渡せない値です。渡せるのは、アクション、状態、バインディング、文字列・数値・真偽値です`);
    }
  }
  return { attrs: new Map([["data-stanza-needs", JSON.stringify(spec)]]), values };
}

function renderElement(node: ElementNode, owner: Def, ctx: Context, options: { stanza?: string; row?: Row; key?: string; extra?: Map<string, string> }): OutNode {
  if (node.island) return renderIsland(node, owner, options);
  if (node.tag === "html" || node.tag === "body") throw new Error(`${owner.id}: <${node.tag}> は静的な HTML に書きます。スタンザは既存の要素に mount します`);
  const row = options.row;
  const binds: string[] = [];
  const inits: string[] = [];
  checkRawText(node, owner);
  const only = node.children.length === 1 ? node.children[0] : undefined;
  let inner: OutNode[];
  if (node.tag === "textarea" && only instanceof Binding) {
    // <textarea>{binding}</textarea>:プロパティのバインディングで .value を合わせる
    valueOf(only, owner, row);
    inner = [];
    binds.push(`#value:${only.path}`);
  } else if (only instanceof InitialMarker) {
    if (node.tag !== "textarea") throw new Error(`${owner.id}: defineInitial の初期値は、<textarea> のただ 1 つの子か、フォームコントロールの value / checked / selected に書きます(<${node.tag}> の子には書けません)`);
    checkInitial(only, owner, row);
    inner = [];
    inits.push(`#value:${only.index}`);
  } else if (only instanceof Binding) {
    // テキストのバインディング:要素のただ 1 つの子のときだけ。中身を値で置き換える
    const current = valueOf(only, owner, row);
    inner = current && current.value !== undefined && current.value !== null ? [textNode(String(current.value))] : [];
    binds.push(`#text:${only.path}`);
  } else if (typeof only === "object" && only !== null && !Array.isArray(only) && (only as EachNode).kind === "each") {
    inner = renderEach(only as EachNode, owner, ctx, row);
  } else {
    inner = renderChildren(node.children, owner, ctx, row, node);
  }

  const attrs = new Map<string, string>();
  const events: string[] = [];
  for (const [name, value] of Object.entries(node.props)) {
    // 属性名は HTML では大文字小文字を区別しない
    if (name.toLowerCase() === "style") {
      if (name !== "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で、値はチャネルで渡します`);
      const text = renderStyleVars(value, owner, ctx, row, binds);
      if (text) attrs.set("style", text);
      continue;
    }
    if (!/^[^\s"'<>/=\u0000-\u001f]+$/.test(name)) throw new Error(`${owner.id}: 属性の名前 ${JSON.stringify(name)} は書けません`);
    // ランタイムがマーカーに使う属性は、手で書かせない(委譲のリスナーや再描画が、本物のマーカーとして読んでしまう)
    if (RESERVED_ATTRS.has(name.toLowerCase())) throw new Error(`${owner.id}: 属性 ${name} は Poetic が内部で使うので書けません`);
    // onclick のような React の書き方(大文字小文字の混在も含む)は書かせない。DOM の名前そのままの小文字で書く
    if (/^on/i.test(name) && name !== name.toLowerCase()) {
      const lower = (Object.hasOwn(REACT_NAMES, name) ? REACT_NAMES[name] : undefined) ?? name.toLowerCase();
      if (!eventName(lower.slice(2))) throw new Error(`${owner.id}: ${name} というイベントはありません。on の後ろは DOM のイベント名(onclick、onkeydown、ondblclick)です`);
      throw new Error(`${owner.id}: ${name} は書けません。DOM の名前のまま ${lower} と書きます`);
    }
    if (name === "ref") {
      if (!(value instanceof RefMarker)) throw new Error(`${owner.id}: ref には defineRef のハンドルを渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      if (value.tag !== node.tag) throw new Error(`${owner.id}: ref ${value.name} は <${value.tag}> のはずですが <${node.tag}> に付いています`);
      attrs.set("data-ref", value.name);
      continue;
    }
    // React の名前は、知らない属性として黙って書かれる(className → classname 属性)。型と同じく止める(onDoubleClick など on* は上で扱う)
    if (Object.hasOwn(REACT_NAMES, name)) throw new Error(`${owner.id}: ${name} は書けません。${REACT_NAMES[name]} と書きます`);
    if (name.startsWith("on")) {
      const type = eventName(name.slice(2));
      if (!type) throw new Error(`${owner.id}: ${name} というイベントはありません。on の後ろは DOM のイベント名(onclick、onkeydown、ondblclick)です`);
      // onclick="…" のような、文字列を実行するイベント属性は書かせない
      if (!(value instanceof ActionRef || value instanceof HandlerRef)) throw new Error(`${owner.id}: ${name} にはアクションか、props の関数か、defineHandler の戻り値を渡します(文字列は書けません)`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザのアクションです`);
      const arg = value instanceof ActionRef ? value.arg : undefined;
      if (arg) for (const b of argBindings(arg)) valueOf(b, owner, row);
      // 扱いは種類の後ろに ! で付ける(click!prevent!bubble:save)
      const flags = (value.options?.prevent ? "!prevent" : "") + (value.options?.bubble ? "!bubble" : "");
      events.push(`${type}${flags}:${value.target}${arg ? `=${argPath(arg)}` : ""}`);
      continue;
    }
    if (value instanceof InitialMarker) {
      if (!isInitialAttr(node.tag, name)) throw new Error(`${owner.id}: defineInitial の初期値は、<input> の value / checked、<option> の selected、<textarea> の中身にだけ書けます(<${node.tag}> の ${name} には書けません)`);
      checkInitial(value, owner, row);
      inits.push(`${name.toLowerCase()}:${value.index}`);
      continue;
    }
    if (name === "value" && (node.tag === "select" || node.tag === "textarea")) {
      if (value === undefined) continue;
      if (!(value instanceof Binding)) {
        const hint = node.tag === "select" ? "初期選択は <option selected={…}> に書きます" : "初期値は <textarea>{init}</textarea> に書きます";
        throw new Error(`${owner.id}: <${node.tag}> の value にはバインディング(state.bind.x など)を渡します。${hint}`);
      }
      if (node.tag === "textarea" && node.children.length) {
        throw new Error(`${owner.id}: <textarea> に value バインディングと子要素は同時に書けません`);
      }
      valueOf(value, owner, row);
      binds.push(`${node.tag === "textarea" ? "#value" : "value"}:${value.path}`);
      continue;
    }
    if (value instanceof Binding && isInitialAttr(node.tag, name)) {
      if (node.tag === "option") {
        throw new Error(`${owner.id}: <option> の selected はバインドできません(HTML では初期値で、ユーザーが触った後は書いても表示が変わらない)。選択状態は <select value={state.bind.x}> か defineInitial で入れます`);
      }
      const current = valueOf(value, owner, row);
      const inputType = typeof node.props.type === "string" ? node.props.type.toLowerCase() : "";
      if (current && !(name.toLowerCase() === "value" && inputType === "file")) {
        const text = attrText(node.tag, name, current.value);
        if (text !== null) attrs.set(name, text);
      }
      binds.push(`${encodeURIComponent(name)}:${value.path}`);
      continue;
    }
    if (value instanceof Binding) {
      const current = valueOf(value, owner, row);
      const text = current ? attrText(node.tag, name, current.value) : null;
      if (text !== null) attrs.set(name, text);
      binds.push(`${encodeURIComponent(name)}:${value.path}`);
      continue;
    }
    if (value instanceof ActionRef || value instanceof RefMarker || (typeof value === "object" && value !== null) || typeof value === "function") {
      throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    }
    const text = attrText(node.tag, name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (events.length) attrs.set("data-on", events.join(" "));
  if (binds.length) attrs.set("data-bind", binds.join(" "));
  if (inits.length) attrs.set("data-init", inits.join(" "));
  if (options.key !== undefined) attrs.set("data-key", options.key);   // 行のルート要素だけ
  if (options.stanza) attrs.set("data-stanza", options.stanza);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  if (VOID.has(node.tag) && node.children.length) throw new Error(`${owner.id}: <${node.tag}> は子を持てません`);
  return elementNode(node.tag, attrs, VOID.has(node.tag) ? [] : inner);
}

const STYLE_HELP = `style には要素ごとのカスタムプロパティだけを書けます(style={{ [\`--\${x}\`]: row.bind.x }}。x は defineName で得た名前で、@property で登録します)。見た目は css で、値はチャネルで渡します`;

/**
 * style={{ "--x": 値 }}:要素ごとの数値を CSS 変数で渡す。キーは -- で始まる名前だけ、値は有限の数値かそのバインディング(null と undefined は外す)。
 * バインディングは data-bind に style:名前 として記録する(ランタイムが style.setProperty で書く)。定数とバインディングの現在値は style 属性に書く。
 */
function renderStyleVars(value: unknown, owner: Def, ctx: Context, row: Row | undefined, binds: string[]): string {
  const proto = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : undefined;
  if (typeof value !== "object" || value === null || value instanceof Binding || (proto !== Object.prototype && proto !== null)) {
    throw new Error(`${owner.id}: style 属性は書けません。${STYLE_HELP}`);
  }
  const parts: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    if (!/^--[A-Za-z0-9_-]+$/.test(key)) throw new Error(`${owner.id}: style のキー ${JSON.stringify(key)} は書けません。${STYLE_HELP}`);
    if (!ctx.styleVars.has(key)) ctx.styleVars.set(key, owner);
    let current: unknown = v;
    if (v instanceof Binding) {
      current = valueOf(v, owner, row)?.value;
      binds.push(`${encodeURIComponent(`style:${key}`)}:${v.path}`);
    } else if (typeof v !== "number" && v !== null && v !== undefined) {
      throw new Error(`${owner.id}: style の ${key} に書けない値です。書けるのは有限の数値かそのバインディングです`);
    }
    let text: string | null;
    try { text = styleVarText(key, current); } catch (error) { throw new Error(`${owner.id}: ${(error as Error).message}`); }
    if (text !== null) parts.push(`${key}:${text}`);
  }
  return parts.join(";");
}

/**
 * バインドしたカスタムプロパティは、スタンザの style(css)に、inherits: false の @property で登録する(登録しないと子孫へ受け継がれ、子が多いと遅い)。
 * 描画時に見るのは、@property があることと inherits: false(大文字小文字は区別しない)だけ。css.island の中の @property は入れ子になって捨てられる。
 * ブラウザが規則を受け付けたか(syntax と initial-value が合っているか)は、値を自前で判定せず、開発時にブラウザで確かめる(runtime/install.ts)。
 */
function checkStyleVars(ctx: Context) {
  if (!ctx.styleVars.size) return;
  const declared = new Map<string, boolean>();   // 名前 → inherits: false か
  const inIsland = new Set<string>();
  const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const def of ctx.css) {
    for (const m of strip(def.css.join("\n")).matchAll(/@property\s+(--[^\s{]+)\s*\{([^}]*)\}/gi)) declared.set(m[1]!, /(?:^|[;\s])inherits\s*:\s*false\b/i.test(m[2]!));
    for (const m of strip(def.islandCss.join("\n")).matchAll(/@property\s+(--[^\s{]+)/gi)) inIsland.add(m[1]!);
  }
  for (const [name, owner] of ctx.styleVars) {
    if (declared.get(name) === true) continue;
    const problem = declared.has(name) ? "inherits: false がありません" : inIsland.has(name) ? "css.island の中の @property は登録されません(css`…` に書きます)" : "@property がありません";
    throw new Error(`${owner.id}: style の ${name} は、スタンザの style(css)で @property ${name} { syntax: "<number>"; inherits: false; initial-value: 0 } と登録します(${problem}。名前は defineName で得たものを使います)`);
  }
}

/** 初期値を書いてよい場所か:自分の defineInitial で、行ごとの初期値なら、その defineEach の rows.map(…) の中。 */
function checkInitial(marker: InitialMarker, owner: Def, row: Row | undefined) {
  if (marker.owner !== owner) throw new Error(`${owner.id}: 別のスタンザ(${marker.owner.id})の defineInitial です`);
  if (marker.row !== undefined && !rowAt(row, marker.row)) {
    throw new Error(`${owner.id}: 行ごとの defineInitial(一覧の行の項目から計算する初期値)は、その defineEach の rows.map(…) の中でだけ書けます`);
  }
}

/**
 * <style> と <script> の中身は書けない(style 属性と同じ安全策)。中身は HTML のエスケープが効かない生のテキストで、
 * 値をバインドすると、閉じタグで要素を抜けられる。見た目は style フィールドに、値はチャネルで、振る舞いは connect に書く。
 * 中身のない <script src> や <link> は書ける。
 */
function checkRawText(node: ElementNode, owner: Def) {
  if (node.tag !== "style" && node.tag !== "script") return;
  const has = node.children.flat(Infinity as 1).some(c => c !== null && c !== undefined && typeof c !== "boolean" && c !== "");
  if (!has) return;
  throw new Error(node.tag === "style"
    ? `${owner.id}: <style> の中身は書けません。見た目は style フィールド(css\`…\`)に、変わる値はチャネルで CSS 変数に渡します`
    : `${owner.id}: <script> の中身は書けません。振る舞いは connect に書きます(中身のない <script src> は書けます)`);
}

/**
 * スタンザの CSS を @scope で包む。
 * 下限を「子のスタンザのルート要素の子」にするので、親は子のルート要素を配置できるが、子の内側には届かない。
 * 親と子が子のルート要素に同じ詳細度で指定したら、スコープが近い子が勝つ。
 */
function scopedCss(def: Def, slotOwner: boolean): string {
  const body = def.css.join("\n").trim();
  if (!body) return "";
  checkSubjects(def, body);
  checkGlobalNames(def, body);
  // children を渡したスタンザは、子の中にある自分のスロットの中にもスコープする。
  // スロットの要素は受け取ったスタンザのものなので、ルート要素を主語にした規則(:scope { … })は当てない
  return `${scopePrelude(def, slotOwner)} {\n${slotOwner ? guardRootSubjects(body) : body}\n}`;
}

/** @scope の前置き。下限は子のスタンザのルート要素の子と、スロットの子。親は子のルート要素とスロットの要素までは届くが、その中身には届かない */
function scopePrelude(def: Def, slotOwner: boolean): string {
  const id = def.id.replace(/["\\]/g, c => "\\" + c);
  const limit = `(:scope [data-stanza] > *, :scope [data-slot] > *)`;
  return slotOwner ? `@scope ([data-stanza="${id}"], [data-slot-owner="${id}"]) to ${limit}` : `@scope ([data-stanza="${id}"]) to ${limit}`;
}

/**
 * css.island`…` の CSS を、同じ @scope の中で Island の要素の下に入れ子にする。レイヤーには入れない(install がレイヤーの外に置く)。
 * ライブラリが挿す CSS(レイヤーの外)と詳細度で勝負になり、[data-island] の分だけ属性 1 つ重くなる。
 * 範囲は style と同じなので、子のスタンザや、Island の中に mount したスタンザの中身には効かない。
 */
function islandCss(def: Def, slotOwner: boolean): string {
  const body = def.islandCss.join("\n").trim();
  if (!body) return "";
  const text = body.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/:scope(?![\w-])/.test(text)) throw new Error(`${def.id}: css.island の中に :scope は書けません。Island の中の要素を指し、Island の要素そのものは & で指します(css.island\`&.body .cm-cursor { … }\`)`);
  checkGlobalNames(def, body);
  return `${scopePrelude(def, slotOwner)} {\n[data-island] {\n${body}\n}\n}`;
}

/**
 * 主語が :scope か & のセレクタに :not([data-slot]) を付ける(スロットの要素に当てない)。
 * :scope が先祖の位置にあるもの(:scope .row、チャネルの is(…) の子孫の形)はそのまま。
 */
function guardRootSubjects(css: string): string {
  return css.replace(/(^|[{};])(\s*)([^{};@][^{};]*)\{/g, (_all, lead: string, space: string, prelude: string) => {
    const selectors = splitTop(prelude, c => c === ",").map(selector => {
      const trimmed = selector.trimEnd();
      const parts = splitTop(trimmed, c => /[\s>+~]/.test(c)).filter(Boolean);
      const subject = parts.at(-1) ?? "";
      if (!subject.includes(":scope") && !subject.startsWith("&")) return selector;
      const pseudo = trimmed.lastIndexOf("::");
      const at = pseudo > trimmed.length - subject.length - 1 ? pseudo : trimmed.length;
      return trimmed.slice(0, at) + ":not([data-slot])" + trimmed.slice(at) + selector.slice(trimmed.length);
    });
    return `${lead}${space}${selectors.join(",")}{`;
  });
}

/**
 * スコープの外や、スコープのルート要素を主語にしたセレクタは、黙って効かない。ビルドエラーにする(入れ子の CSS は見ない、簡易な検査)。
 * - html / body / :root はスコープの外。
 * - ルート要素のクラス(:scope も & もないとき):スコープの中のセレクタはルート要素の子孫にしか一致しない
 */
function checkSubjects(def: Def, css: string) {
  const root = rootElement(def);
  const rootClasses = String(root?.props.class ?? "").split(/\s+/).filter(Boolean);
  const outside = /^(html|body|:root)(?![\w-])/;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of text.matchAll(/(^|[{};])\s*([^{};@][^{};]*)\{/g)) {
    for (const selector of splitTop(match[2]!, c => c === ",")) {
      const subject = splitTop(selector, c => /[\s>+~]/.test(c)).filter(Boolean).at(-1) ?? "";
      if (outside.test(subject)) {
        throw new Error(`${def.id}: CSS のセレクタ「${selector}」は ${subject} を指しています。文書全体の見た目は静的な CSS に書きます`);
      }
      const usesScope = /:scope|&/.test(selector);
      const hit = rootClasses.find(c => new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`).test(subject));
      if (hit && !usesScope) {
        throw new Error(`${def.id}: CSS のセレクタ「${selector}」はルート要素のクラス .${hit} を指しています。スコープの中ではルート要素は :scope で指します`);
      }
    }
  }
}

/**
 * @keyframes、@property、@font-face は @scope の中に書いてもグローバルになる。
 * スタンザでは、名前を defineName で得たものに限る(直書きだと、同じ名前のスタンザどうしで黙って上書きし合う)。
 */
function checkGlobalNames(def: Def, css: string) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const bad = (rule: string, name: string, hint: string) => {
    if (def.names.includes(name)) return;
    throw new Error(`${def.id}: ${rule} の名前「${name}」はグローバルです。他のスタンザと衝突しないよう、defineName で得た名前を使います(${hint})。共有するものは静的な CSS に書きます`);
  };
  for (const m of text.matchAll(/@(?:-\w+-)?keyframes\s+("?)([^\s{"]+)\1/g)) bad("@keyframes", m[2]!, "const x = defineName(\"x\") と css`@keyframes ${x} { … }`");
  for (const m of text.matchAll(/@property\s+--([^\s{]+)/g)) bad("@property", m[1]!, "css`@property --${x} { … }`");
  for (const m of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family\s*:\s*(?:"([^"]*)"|'([^']*)'|([^;}]+))/.exec(m[1]!);
    const name = (family?.[1] ?? family?.[2] ?? family?.[3] ?? "").trim();
    bad("@font-face", name, "css`@font-face { font-family: ${x}; … }`");
  }
}

function rootElement(def: Def): ElementNode | undefined {
  const tree = def.tree;
  const nodes = Array.isArray(tree) ? tree : [tree];
  return nodes.find((n): n is ElementNode => typeof n === "object" && n !== null && !Array.isArray(n) && (n as ElementNode).kind === "element");
}

/** 括弧と引用符の外にある区切り文字で分ける。 */
function splitTop(text: string, isSeparator: (c: string) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0, quote = "", current = "";
  for (const c of text) {
    if (quote) { if (c === quote) quote = ""; current += c; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && isSeparator(c)) { parts.push(current); current = ""; continue; }
    current += c;
  }
  parts.push(current);
  return parts.map(p => p.trim());
}
