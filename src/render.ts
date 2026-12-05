// ビルド時(Node)に Page を静的な HTML と CSS にする。

import { ActionRef, applyTest, Binding, DEF, defOf, dig, HANDLE, RefMarker, type Def, type HandleInfo, type PageValue, type Source } from "./define.ts";
import type { Child, EachNode, ElementNode, PlaceNode, SlotNode, WhenNode } from "./jsx-runtime.ts";
import { attrText } from "./attr.ts";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

const escapeText = (text: string) => text.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const escapeAttr = (text: string) => text.replace(/[&"<>]/g, c => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);

/** 一覧の行を描いているときの、行の項目。item が null なら行のテンプレート(値は書かない)。 */
interface Row {
  index: number;
  item: Record<string, unknown> | null;
  /** 一覧の行に置かれたスタンザを描いているとき(item.bind.x で項目を読む) */
  host?: boolean;
}

interface Context {
  css: Def[];
  rootAttrs: Map<string, string>;
  rootVars: Map<string, string>;
  writers: Map<string, Def>;
  /** 一覧の行に置くスタンザのテンプレート(ID → マークアップ)。<body> の最後に 1 回ずつ書く */
  templates: Map<string, string>;
  /** テンプレートを描いている深さ。0 より大きい間は、一覧の初期の行を書かない(複製したときに描く) */
  templating: number;
  /** children を渡したスタンザ(差し込み口の中身の持ち主)。CSS を差し込み口の中にもスコープする */
  slotOwners: Set<Def>;
}

export function renderPage(page: PageValue): { html: string; css: string } {
  const def = defOf(page);
  if (def.kind !== "page") throw new Error(`${def.id} は Page ではありません`);
  const tree = def.tree;
  if (!tree || typeof tree !== "object" || Array.isArray(tree) || (tree as ElementNode).kind !== "element" || (tree as ElementNode).tag !== "html") {
    throw new Error(`${def.id}: Page の html は <html> 要素 1 つにします`);
  }
  const ctx: Context = { css: [], rootAttrs: new Map(), rootVars: new Map(), writers: new Map(), templates: new Map(), templating: 0, slotOwners: new Set() };
  visitDef(def, ctx);
  let body = renderElement(tree as ElementNode, def, ctx, { stanza: def.id, isRoot: true });
  if (ctx.templates.size) {
    const templates = [...ctx.templates].map(([id, html]) => `<template data-stanza-template="${escapeAttr(id)}">${html}</template>`).join("");
    if (!body.includes("</body>")) throw new Error(`${def.id}: <body> がありません`);
    body = body.replace(/<\/body>(?![\s\S]*<\/body>)/, templates + "</body>");
  }
  const css = ctx.css.map(def => scopedCss(def, ctx.slotOwners.has(def))).filter(Boolean).join("\n");
  return { html: "<!doctype html>\n" + body, css };
}

function visitDef(def: Def, ctx: Context) {
  if (ctx.css.includes(def)) return;   // 一覧の行に置いたスタンザは何度も描くが、CSS とチャネルは 1 回
  ctx.css.push(def);
  // チャネルの初期値を <html> に書く(ちらつかないように)
  for (const write of def.writes) {
    const name = write.channel.name;
    const other = ctx.writers.get(name);
    if (other) throw new Error(`チャネル ${name} に 2 つのスタンザが write しています: ${other.id}, ${def.id}`);
    ctx.writers.set(name, def);
    const values = write.map(def.states[write.state]!.initial);
    for (const [key, domain] of Object.entries(write.channel.shape)) {
      const slot = write.channel.slot(key);
      const text = domain.format(values[key]);
      if (slot.target === "attr") ctx.rootAttrs.set(slot.name, text);
      else ctx.rootVars.set(slot.name, text);
    }
  }
}

function renderChildren(children: readonly Child[], owner: Def, ctx: Context, placed: Set<Def>, row: Row | undefined): string {
  return children.map(child => renderChild(child, owner, ctx, placed, row)).join("");
}

function renderChild(child: Child, owner: Def, ctx: Context, placed: Set<Def>, row: Row | undefined): string {
  if (child === null || child === undefined || typeof child === "boolean") return "";
  if (typeof child === "string" || typeof child === "number") return escapeText(String(child));
  if (Array.isArray(child)) return renderChildren(child, owner, ctx, placed, row);
  if (child instanceof Binding) throw new Error(`${owner.id}: テキストの束縛は、要素のただ 1 つの子にします(<span>{state.bind.x}</span>)`);
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return renderSlot(node, owner, ctx);
  if (node.kind === "place") {
    if (row && !row.host) throw new Error(`${owner.id}: 一覧の行の中にはスタンザを置けません。行そのものをスタンザにします(rows.map(() => <X />))`);
    return renderPlace(node, owner, ctx, placed, row);
  }
  if (node.kind === "when") return renderWhen(node, owner, ctx, placed, row);
  if (node.kind === "each") throw new Error(`${owner.id}: rows.map(…) は、要素のただ 1 つの子にします(<ul>{rows.map(…)}</ul>)`);
  return renderElement(node, owner, ctx, { placed, row });
}

/**
 * 置き場所で受け取った値(deps.bind.x)の、ビルド時の値。描いているスタンザごとに積む(再帰で同じスタンザを描いても、いちばん上が今のもの)。
 * values が null なら、テンプレートを描いているとき。
 */
const needStack: { def: Def; values: Record<string, { value: unknown } | null> | null }[] = [];

function withNeeds<T>(def: Def, values: Record<string, { value: unknown } | null> | null, fn: () => T): T {
  needStack.push({ def, values });
  try { return fn(); } finally { needStack.pop(); }
}

/** 一覧と派生の値の出どころの、ビルド時の値。null はテンプレートを描いているとき。 */
function sourceValue(owner: Def, source: Source, row: Row | undefined): object | null {
  if (typeof source === "number") return owner.states[source]!.initial as object;
  if (source === "item") {
    if (!row?.host) throw new Error(`${owner.id}: 項目は、一覧の行に置かれたときだけ使えます`);
    return row.item;
  }
  if (source === "needs") {
    const entry = needStack.findLast(e => e.def === owner);
    if (!entry?.values) return null;
    const values: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(entry.values)) { if (!v) return null; values[k] = v.value; }
    return values;
  }
  throw new Error(`${owner.id}: 値の出どころ ${String(source)} がわかりません`);
}

/** 束縛の、ビルド時の値。null はテンプレートを描いているとき(値を書かない)。is(…) / not() の比較も当てる。 */
function valueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  const raw = rawValueOf(binding, owner, row);
  return raw && { value: applyTest(binding, raw.value) };
}

function rawValueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  if (binding.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの状態です`);
  const { source, key } = binding;
  if (source === "n") {
    const [head, ...rest] = key.split(".");
    const entry = needStack.findLast(e => e.def === owner);
    const value = entry?.values?.[head!];
    return value ? { value: rest.length ? dig(value.value, rest.join(".")) : value.value } : null;
  }
  if (source === "i") {
    if (!row?.host) throw new Error(`${owner.id}: item.bind.${key} は、一覧の行に置かれたときだけ使えます`);
    return row.item ? { value: dig(row.item, key) } : null;
  }
  if (source.startsWith("r")) {
    if (!row || row.host || row.index !== Number(source.slice(1))) throw new Error(`${owner.id}: 行の束縛(row.bind.${key})は、その rows.map(…) の中でだけ使えます`);
    return row.item ? { value: dig(row.item, key) } : null;
  }
  if (source.startsWith("d")) {
    const derive = owner.derives[Number(source.slice(1))]!;
    const input = sourceValue(owner, derive.state, row);
    return input ? { value: dig(derive.fn(input), key) } : null;
  }
  if (source.startsWith("c")) {
    const state = sourceValue(owner, source as Source, row);
    return state ? { value: dig(state, key) } : null;
  }
  return { value: dig(owner.states[Number(source)]!.initial, key) };
}

/** 配置したスタンザの根の要素(ただ 1 つ)。 */
function stanzaRoot(def: Def): ElementNode {
  const tree = def.tree;
  const root = Array.isArray(tree) ? tree.filter(c => !(typeof c === "string" && c.trim() === "")) : [tree];
  if (root.length !== 1 || typeof root[0] !== "object" || root[0] === null || (root[0] as ElementNode).kind !== "element") {
    throw new Error(`${def.id}: スタンザの html は根の要素を 1 つにします`);
  }
  return root[0] as ElementNode;
}

/**
 * 一覧:<template data-each> に行のマークアップを 1 つ、続けて初期の項目の行を書く。
 * ブラウザでは、キー(data-key)で行を使い回し、新しい項目だけテンプレートを複製する。
 */
function renderEach(node: EachNode, owner: Def, ctx: Context, row: Row | undefined): string {
  if (row && !row.host) throw new Error(`${owner.id}: 同じスタンザの中で一覧を入れ子にはできません。行をスタンザにして、その中で一覧を作ります`);
  if (node.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの一覧です`);
  if (containsSlot(node.row)) throw new Error(`${owner.id}: 一覧の行の中に Slot は置けません`);
  const each = owner.eaches[node.index]!;
  const roots = (Array.isArray(node.row) ? node.row : [node.row]).filter(c => !(typeof c === "string" && c.trim() === ""));
  const root = roots[0] as ElementNode | PlaceNode | undefined;
  if (roots.length !== 1 || typeof root !== "object" || root === null || (root.kind !== "element" && root.kind !== "place")) {
    throw new Error(`${owner.id}: 一覧の行は根の要素(またはスタンザ)を 1 つにします`);
  }
  // 行がスタンザなら(attach)、行ごとにそのスタンザのインスタンスができる。スタンザは item.bind.x で項目を読む
  const def = root.kind === "place" ? defOf(root.stanza) : undefined;
  if (root.kind === "place") {
    if (root.props.active || root.props.present) throw new Error(`${owner.id}: 一覧の行のスタンザに active / present は付けられません`);
    if (root.children.some(c => !(typeof c === "string" && c.trim() === ""))) throw new Error(`${owner.id}: 一覧の行のスタンザに子要素は渡せません`);
    if (!def!.item) throw new Error(`${def!.id}: 一覧の行に置くスタンザは useItem() で項目を受け取ります`);
    visitDef(def!, ctx);
    stanzaTemplate(def!, ctx);
  }
  const rowRef = root.kind === "place" ? stanzaRefName(root, owner, def!) : undefined;
  const renderRow = (item: Record<string, unknown>, key: string) => {
    if (root.kind === "element") return renderElement(root, owner, ctx, { row: { index: node.index, item }, key });
    const needs = needsAttr(root, owner, def!, { index: node.index, item });
    const extra = needs?.attrs ?? new Map<string, string>();
    if (rowRef) extra.set("data-stanza-ref", rowRef);
    return withNeeds(def!, needs?.values ?? null, () =>
      renderElement(stanzaRoot(def!), def!, ctx, { stanza: def!.id, row: { index: node.index, item, host: true }, key, extra }));
  };
  // 行のテンプレート。スタンザの行は、そのスタンザのテンプレート(<body> の最後)を ID で指す(自分自身を置いても有限になる)
  let template: string;
  if (root.kind === "element") {
    ctx.templating++;
    template = `<template data-each="${node.index}">${renderElement(root, owner, ctx, { row: { index: node.index, item: null } })}</template>`;
    ctx.templating--;
  } else {
    const needs = needsAttr(root, owner, def!, { index: node.index, item: null })?.attrs.get("data-stanza-needs");
    template = `<template data-each="${node.index}" data-row-stanza="${escapeAttr(def!.id)}"${needs ? ` data-stanza-needs="${escapeAttr(needs)}"` : ""}${rowRef ? ` data-row-ref="${escapeAttr(rowRef)}"` : ""}></template>`;
  }
  if (ctx.templating) return template;
  const source = sourceValue(owner, each.state, row);
  if (!source) return template;   // 項目のない行のテンプレート
  const items = each.items(source);
  const keys = new Set<string>();
  const rows = items.map(item => {
    const key = each.key(item);
    if (keys.has(key)) throw new Error(`${owner.id}: 一覧のキー ${key} が重複しています`);
    keys.add(key);
    return renderRow(item as Record<string, unknown>, key);
  });
  return template + rows.join("");
}

/** 一覧の行に置くスタンザのテンプレートを、1 回だけ作る(項目のない行として描く)。 */
function stanzaTemplate(def: Def, ctx: Context) {
  if (ctx.templates.has(def.id)) return;
  ctx.templates.set(def.id, "");   // 自分自身を置いていても、ここで止まる
  ctx.templating++;
  ctx.templates.set(def.id, withNeeds(def, null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id, row: { index: -1, item: null, host: true } })));
  ctx.templating--;
}

/**
 * `条件 && <X />`:<template data-when> に要素を 1 つ書き、条件が true なら続けて描いた要素を置く。
 * ブラウザでは、条件が変わるたびに複製して置く・外す。置いた要素には data-when-shown が付く。
 */
function renderWhen(node: WhenNode, owner: Def, ctx: Context, placed: Set<Def>, row: Row | undefined): string {
  if (containsSlot(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Slot は置けません。中身の出し入れは、置いた側が条件で書きます`);
  // 条件で置き直した島は、connect が動き直さないので中身が空のままになる。島を持つスタンザを条件で置く
  if (containsIsland(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Island は置けません。Island を持つスタンザを条件で置きます({open && <Editor />})`);
  const current = valueOf(node.condition, owner, row);
  const extra = new Map([["data-when-shown", ""]]);
  ctx.templating++;
  const template = renderElement(node.child, owner, ctx, { placed: new Set(placed), row, extra });
  ctx.templating--;
  const open = `<template data-when="${node.condition.path}">${template}</template>`;
  if (ctx.templating || !current || !current.value) return open;
  return open + renderElement(node.child, owner, ctx, { placed, row, extra });
}

/** 差し込み口の中身(置いた側の children)。描いているスタンザごとに積む */
const slotStack: { host: Def; owner: Def; children: readonly Child[]; placed: Set<Def>; row: Row | undefined }[] = [];

function containsSlot(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsSlot);
  if (!child || typeof child !== "object" || child instanceof Binding) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return true;
  if (node.kind === "element") return node.children.some(containsSlot);
  if (node.kind === "when") return containsSlot(node.child);
  if (node.kind === "each") return containsSlot(node.row);
  return node.children.some(containsSlot);   // 置いたスタンザの children の中(差し込み口を先へ渡す)
}

function countSlots(child: Child | undefined): number {
  if (Array.isArray(child)) return child.reduce((n: number, c: Child) => n + countSlots(c), 0);
  if (!child || typeof child !== "object" || child instanceof Binding) return 0;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return 1;
  if (node.kind === "element") return countSlots(node.children);
  if (node.kind === "when") return countSlots(node.child);
  if (node.kind === "each") return countSlots(node.row);
  return countSlots(node.children);
}

/**
 * 差し込み口:<div data-slot data-slot-owner="置いた側の ID">。中身は置いた側のものとして描く
 * (束縛は置いた側の値、置いたスタンザは置いた側の子)。
 */
function renderSlot(node: SlotNode, host: Def, ctx: Context): string {
  const attrs = new Map<string, string>([["data-slot", ""]]);
  for (const [name, value] of Object.entries(node.props)) {
    if (name !== "class" || typeof value !== "string") throw new Error(`${host.id}: Slot に書けるのは class(文字列)だけです(${name})`);
    attrs.set("class", value);
  }
  const entry = slotStack.findLast(e => e.host === host);
  let inner = "";
  if (entry) {
    attrs.set("data-slot-owner", entry.owner.id);
    // 中身の中の差し込み口は、さらに外の置き場所のもの。いまの置き場所を外してから描く
    const at = slotStack.lastIndexOf(entry);
    const [taken] = slotStack.splice(at, 1);
    try { inner = renderChildren(entry.children, entry.owner, ctx, entry.placed, entry.row); }
    finally { slotStack.splice(at, 0, taken!); }
  }
  return `<div${[...attrs].map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("")}>${inner}</div>`;
}

function containsIsland(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsIsland);
  if (!child || typeof child !== "object" || child instanceof Binding) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return false;
  if (node.kind === "element") return Boolean(node.island) || node.children.some(containsIsland);
  if (node.kind === "when") return containsIsland(node.child);
  if (node.kind === "each") return containsIsland(node.row);
  return false;   // 置いたスタンザの中は、そのスタンザの connect が受け持つ
}

/**
 * 島:<div data-island data-ref="名前">。中身は書かない(connect で外のライブラリが作る)。
 * 島そのものの属性も、外のライブラリが書きうるので、束縛とイベントは書けない。
 */
function renderIsland(node: ElementNode, owner: Def, options: { stanza?: string; key?: string; extra?: Map<string, string> }): string {
  if (options.stanza || options.key !== undefined) throw new Error(`${owner.id}: Island はスタンザや一覧の行の根にはできません。要素で包みます`);
  const attrs = new Map<string, string>([["data-island", ""]]);
  let ref: RefMarker | undefined;
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "ref") {
      if (!(value instanceof RefMarker) || value.tag !== "island") throw new Error(`${owner.id}: Island の ref には useRef(Island) を渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      ref = value;
      continue;
    }
    if (name === "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で書きます`);
    if (value instanceof Binding || value instanceof ActionRef || name === "focus" || /^on[A-Z]/.test(name)) {
      throw new Error(`${owner.id}: Island には束縛もイベントも書けません(${name})。中はランタイムの外なので、connect で受け持ちます`);
    }
    if ((typeof value === "object" && value !== null) || typeof value === "function") throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    const text = attrText(name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (!ref) throw new Error(`${owner.id}: Island には ref を付けます(const body = useRef(Island)、<Island ref={body} />)`);
  attrs.set("data-ref", ref.name);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  return `<div${[...attrs].map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("")}></div>`;
}

function renderPlace(node: PlaceNode, owner: Def, ctx: Context, placed: Set<Def>, row: Row | undefined): string {
  const def = defOf(node.stanza);
  if (def.kind !== "stanza") throw new Error(`${owner.id}: Page は配置できません`);
  placed.add(def);
  if (def.item) throw new Error(`${def.id} は Item() で項目を受け取るので、一覧の行(rows.map(row => <X />))に置きます`);
  const children = node.children.filter(c => !(typeof c === "string" && c.trim() === ""));
  if (children.length) {
    const slots = countSlots(def.tree);
    if (slots === 0) throw new Error(`${owner.id}: ${def.id} は <Slot /> を持たないので、子要素は渡せません`);
    if (slots > 1) throw new Error(`${def.id}: <Slot /> は 1 つだけ書けます`);
    if (node.props.active) throw new Error(`${owner.id}: 子要素を渡したスタンザ(${def.id})に active は付けられません(中身の持ち主は置いた側なので、止まる範囲が決まっていません)`);
    if (containsSlot(children)) throw new Error(`${owner.id}: 置いたスタンザの子要素の中に Slot は書けません(差し込み口を先へ渡すことはできません)`);
    ctx.slotOwners.add(owner);
    slotStack.push({ host: def, owner, children, placed, row });
    try { return renderPlaceInner(node, def, owner, ctx, placed, row); } finally { slotStack.pop(); }
  }
  return renderPlaceInner(node, def, owner, ctx, placed, row);
}

function renderPlaceInner(node: PlaceNode, def: Def, owner: Def, ctx: Context, placed: Set<Def>, row: Row | undefined): string {
  const { active, present } = node.props;
  // present は DOM があるか、active は振る舞いが動くか。両方付ければ「あるときだけ、さらに条件つきで動く」
  for (const condition of [active, present]) {
    if (condition !== undefined && !(condition instanceof Binding)) throw new Error(`${owner.id}: active / present には束縛を渡します`);
  }
  const initial = present ? Boolean(valueOf(present, owner, row)?.value) : true;
  visitDef(def, ctx);
  const needs = needsAttr(node, owner, def, row);
  const extra = needs?.attrs ?? new Map<string, string>();
  if (active) extra.set("data-stanza-active", active.path);
  const ref = stanzaRefName(node, owner, def);
  if (ref) {
    // 同じ ref を 2 か所に付けると、どちらを指すか決まらない(条件の両側に付けるのは、片方しかないのでよい)
    const names = usedRefs.get(placed) ?? new Set<string>();
    if (names.has(ref)) throw new Error(`${owner.id}: ref ${ref} を 2 か所に付けています。置き場所ごとに別の useRef を使います`);
    names.add(ref);
    usedRefs.set(placed, names);
    extra.set("data-stanza-ref", ref);
  }
  const html = withNeeds(def, ctx.templating ? null : needs?.values ?? null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id, extra }));
  // active:DOM はいつもある。親が描画のたびに条件を見て、子の振る舞い(connect)を動かしたり止めたりする
  // present:DOM ごと条件つき。テンプレートとして書き出し、true の間だけ複製して置く
  if (present) return `<template data-stanza-present="${present.path}">${html}</template>${initial && !ctx.templating ? html : ""}`;
  return html;
}

/** 描いているスタンザごとの、使った ref の名前(placed の集合を鍵にする)。 */
const usedRefs = new WeakMap<Set<Def>, Set<string>>();

/** 置き場所の ref={x}(スタンザへの参照)を確かめて、名前を返す。 */
function stanzaRefName(node: PlaceNode, owner: Def, def: Def): string | undefined {
  const ref = (node.props as Record<string, unknown>).ref;
  if (ref === undefined) return undefined;
  if (!(ref instanceof RefMarker)) throw new Error(`${owner.id}: ${def.id} の ref には useRef(${def.id.split("#")[1]}) を渡します`);
  if (ref.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
  if (ref.tag !== `stanza:${def.id}`) throw new Error(`${owner.id}: ref ${ref.name} は ${ref.tag.replace(/^stanza:/, "")} を指すはずですが ${def.id} に付いています`);
  return ref.name;
}

/**
 * 置き場所の属性で渡した依存(子の useNeeds)を、data-stanza-needs に JSON で書き出す。
 * 渡せるのは名前で指せる値だけ:親のアクション、親の状態(読むだけ)、同じ親に置いたスタンザ、文字列・数値・真偽値。
 */
function needsAttr(node: PlaceNode, owner: Def, def: Def, row: Row | undefined): { attrs: Map<string, string>; values: Record<string, { value: unknown } | null> } | undefined {
  const { active: _active, present: _present, ref: _ref, ...needs } = node.props as Record<string, unknown>;
  const entries = Object.entries(needs);
  if (!def.needs) {
    if (entries.length) throw new Error(`${owner.id}: ${def.id} は useNeeds を宣言していないので、属性(${entries.map(([k]) => k).join("、")})は渡せません`);
    return undefined;
  }
  if (!entries.length) throw new Error(`${owner.id}: ${def.id} は useNeeds で依存を受け取ります。<X name={…} /> のように属性で渡します`);
  const spec: Record<string, unknown> = {};
  const values: Record<string, { value: unknown } | null> = {};
  for (const [name, value] of entries) {
    const info = (value as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (value instanceof ActionRef) {
      if (value.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザのアクションを渡しています`);
      if (value.arg) valueOf(value.arg, owner, row);   // 束縛を使える場所かを確かめる
      // 自分のアクションか、自分が受け取った依存の関数(そのまま子に渡す)
      spec[name] = { [value.via]: value.name, ...(value.arg ? { arg: value.arg.path } : {}) };
    } else if (value instanceof RefMarker && value.tag.startsWith("stanza:")) {
      // 同じ親に置いた、ref の付いたインスタンス
      if (value.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザの ref を渡しています`);
      spec[name] = { ref: value.name };
    } else if (info?.kind === "state") {
      if (info.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザの状態を渡しています`);
      spec[name] = { state: info.index };
    } else if (typeof value === "function" && DEF in value) {
      const dep = defOf(value);
      if (dep === def) throw new Error(`${owner.id}: ${def.id} の ${name} に自分自身を渡しています`);
      spec[name] = { stanza: dep.id };
    } else if (value instanceof Binding) {
      // 親の束縛(props):子は deps.bind.x で読む。親が描き直すと、子も描き直す
      values[name] = valueOf(value, owner, row);
      spec[name] = { bind: value.path };
    } else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      values[name] = { value };
      spec[name] = { value };
    } else {
      throw new Error(`${owner.id}: ${def.id} の ${name} に渡せない値です。渡せるのは、アクション、状態、置いたスタンザ、束縛、文字列・数値・真偽値です`);
    }
  }
  return { attrs: new Map([["data-stanza-needs", JSON.stringify(spec)]]), values };
}

function renderElement(node: ElementNode, owner: Def, ctx: Context, options: { stanza?: string; isRoot?: boolean; placed?: Set<Def>; row?: Row; key?: string; extra?: Map<string, string> }): string {
  if (node.island) return renderIsland(node, owner, options);
  // 子を先に書き出す(<html> の属性に、子のチャネルの初期値を集めるため)
  const placed = options.stanza ? new Set<Def>() : options.placed ?? new Set<Def>();
  const row = options.row;
  const binds: string[] = [];
  const only = node.children.length === 1 ? node.children[0] : undefined;
  let inner: string;
  if (only instanceof Binding) {
    // テキストの束縛:要素のただ 1 つの子のときだけ。中身を値で置き換える
    const current = valueOf(only, owner, row);
    inner = current && current.value !== undefined && current.value !== null ? escapeText(String(current.value)) : "";
    binds.push(`#text:${only.path}`);
  } else if (typeof only === "object" && only !== null && !Array.isArray(only) && (only as EachNode).kind === "each") {
    inner = renderEach(only as EachNode, owner, ctx, row);
  } else {
    inner = renderChildren(node.children, owner, ctx, placed, row);
  }

  const attrs = new Map<string, string>();
  const events: string[] = [];
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で、値はチャネルで渡します`);
    if (name === "ref") {
      if (!(value instanceof RefMarker)) throw new Error(`${owner.id}: ref には Refs のハンドルを渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      if (value.tag !== node.tag) throw new Error(`${owner.id}: ref ${value.name} は <${value.tag}> のはずですが <${node.tag}> に付いています`);
      attrs.set("data-ref", value.name);
      continue;
    }
    if (/^on[A-Z]/.test(name)) {
      if (!(value instanceof ActionRef)) throw new Error(`${owner.id}: ${name} には Actions のハンドルを渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの操作です`);
      if (value.arg) valueOf(value.arg, owner, row);   // 束縛を使える場所かを確かめる
      events.push(`${name.slice(2).toLowerCase()}:${value.target}${value.arg ? `=${value.arg.path}` : ""}`);
      continue;
    }
    if (name === "focus") {
      if (!(value instanceof Binding)) throw new Error(`${owner.id}: focus には真偽値の束縛を渡します(focus={row.bind.active})`);
      valueOf(value, owner, row);   // 束縛を使える場所かを確かめる
      binds.push(`focus:${value.path}`);
      continue;
    }
    if (value instanceof Binding) {
      const current = valueOf(value, owner, row);
      const text = current ? attrText(name, current.value) : null;
      if (text !== null) attrs.set(name, text);
      binds.push(`${name}:${value.path}`);
      continue;
    }
    if (value instanceof ActionRef || value instanceof RefMarker || (typeof value === "object" && value !== null) || typeof value === "function") {
      throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    }
    const text = attrText(name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (events.length) attrs.set("data-on", events.join(" "));
  if (binds.length) attrs.set("data-bind", binds.join(" "));
  if (options.key !== undefined) attrs.set("data-key", options.key);   // 行の根の要素だけ
  if (options.stanza) attrs.set("data-stanza", options.stanza);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  if (options.isRoot) {
    for (const [name, value] of ctx.rootAttrs) attrs.set(name, value);
    if (ctx.rootVars.size) attrs.set("style", [...ctx.rootVars].map(([k, v]) => `${k}: ${v}`).join("; "));
  }

  const open = `<${node.tag}${[...attrs].map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("")}>`;
  if (VOID.has(node.tag)) {
    if (node.children.length) throw new Error(`${owner.id}: <${node.tag}> は子を持てません`);
    return open;
  }
  return `${open}${inner}</${node.tag}>`;
}

/**
 * スタンザ(とページ)の CSS を @scope で包む。
 * 下限を「子のスタンザの根の子」にするので、親は子の根の要素を配置できるが、子の中身には届かない。
 * 親と子が子の根の要素に同じ詳細度で指定したら、スコープが近い子が勝つ。
 */
function scopedCss(def: Def, slotOwner: boolean): string {
  const body = def.css.join("\n").trim();
  if (!body) return "";
  checkSubjects(def, body);
  const id = def.id.replace(/["\\]/g, c => "\\" + c);
  // 下限:子のスタンザの根の子と、差し込み口の子。親は子の根と差し込み口の要素までは届くが、その中身には届かない
  const limit = `(:scope [data-stanza] > *, :scope [data-slot] > *)`;
  if (!slotOwner) return `@scope ([data-stanza="${id}"]) to ${limit} {\n${body}\n}`;
  // children を渡したスタンザは、子の中にある自分の差し込み口の中にもスコープする。
  // 差し込み口の要素は置かれた側のものなので、根を主語にした規則(:scope { … })は当てない
  return `@scope ([data-stanza="${id}"], [data-slot-owner="${id}"]) to ${limit} {\n${guardRootSubjects(body)}\n}`;
}

/**
 * 主語が :scope か & のセレクタに :not([data-slot]) を付ける(差し込み口の要素に当てない)。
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
 * スコープの外や、スコープの根を主語にしたセレクタは、黙って効かない。ビルドエラーにする(入れ子の CSS は見ない、簡易な検査)。
 * - スタンザで html / body / :root:スコープの外。文書全体の見た目はページが持つ
 * - 根の要素のクラス(:scope も & もないとき):スコープの中のセレクタは根の子孫にしか一致しない
 */
function checkSubjects(def: Def, css: string) {
  const root = rootElement(def);
  const rootClasses = String(root?.props.class ?? "").split(/\s+/).filter(Boolean);
  const outside = def.kind === "stanza" ? /^(html|body|:root)(?![\w-])/ : /^(html|:root)(?![\w-])/;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of text.matchAll(/(^|[{};])\s*([^{};@][^{};]*)\{/g)) {
    for (const selector of splitTop(match[2]!, c => c === ",")) {
      const subject = splitTop(selector, c => /[\s>+~]/.test(c)).filter(Boolean).at(-1) ?? "";
      if (outside.test(subject)) {
        throw new Error(def.kind === "stanza"
          ? `${def.id}: CSS のセレクタ「${selector}」は ${subject} を指しています。スタンザの CSS は自分の領域にしか効かないので、文書全体の見た目はページの css に書きます`
          : `${def.id}: CSS のセレクタ「${selector}」は ${subject} を指しています。ページの根の要素は :scope で指します`);
      }
      const usesScope = /:scope|&/.test(selector);
      const hit = rootClasses.find(c => new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`).test(subject));
      if (hit && !usesScope) {
        throw new Error(`${def.id}: CSS のセレクタ「${selector}」は根の要素のクラス .${hit} を指しています。スコープの中では根の要素は :scope で指します`);
      }
    }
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
