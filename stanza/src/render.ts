// ビルド時(Node)に Page を静的な HTML と CSS にする。

import { ActionRef, Binding, defOf, RefMarker, type Def, type PageValue } from "./define.ts";
import type { Child, ElementNode, PlaceNode } from "./jsx-runtime.ts";
import { attrText } from "./attr.ts";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

const escapeText = (text: string) => text.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const escapeAttr = (text: string) => text.replace(/[&"<>]/g, c => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);

interface Context {
  css: Def[];
  rootAttrs: Map<string, string>;
  rootVars: Map<string, string>;
  writers: Map<string, Def>;
}

export function renderPage(page: PageValue): { html: string; css: string } {
  const def = defOf(page);
  if (def.kind !== "page") throw new Error(`${def.id} は Page ではありません`);
  const tree = def.tree;
  if (!tree || typeof tree !== "object" || Array.isArray(tree) || (tree as ElementNode).kind !== "element" || (tree as ElementNode).tag !== "html") {
    throw new Error(`${def.id}: Page の html は <html> 要素 1 つにします`);
  }
  const ctx: Context = { css: [], rootAttrs: new Map(), rootVars: new Map(), writers: new Map() };
  visitDef(def, ctx);
  const body = renderElement(tree as ElementNode, def, ctx, { stanza: def.id, isRoot: true });
  const css = ctx.css.map(scopedCss).filter(Boolean).join("\n");
  return { html: "<!doctype html>\n" + body, css };
}

function visitDef(def: Def, ctx: Context) {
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

function renderChildren(children: readonly Child[], owner: Def, ctx: Context, placed: Set<Def>): string {
  return children.map(child => renderChild(child, owner, ctx, placed)).join("");
}

function renderChild(child: Child, owner: Def, ctx: Context, placed: Set<Def>): string {
  if (child === null || child === undefined || typeof child === "boolean") return "";
  if (typeof child === "string" || typeof child === "number") return escapeText(String(child));
  if (Array.isArray(child)) return renderChildren(child, owner, ctx, placed);
  if (child instanceof Binding) throw new Error(`${owner.id}: 状態をテキストとして書く束縛は、まだ扱えません(PoC 2)`);
  const node = child as ElementNode | PlaceNode;
  if (node.kind === "place") return renderPlace(node, owner, ctx, placed);
  return renderElement(node, owner, ctx, { placed });
}

function renderPlace(node: PlaceNode, owner: Def, ctx: Context, placed: Set<Def>): string {
  const def = defOf(node.stanza);
  if (def.kind !== "stanza") throw new Error(`${owner.id}: Page は配置できません`);
  if (placed.has(def)) throw new Error(`${owner.id}: ${def.id} を 2 回置いています。同じスタンザは 1 つの親に 1 回だけ置けます`);
  placed.add(def);
  if (node.props.active || node.props.present) throw new Error(`${owner.id}: active / present はまだ扱えません(PoC 2)`);
  const tree = def.tree;
  const root = Array.isArray(tree) ? tree.filter(c => !(typeof c === "string" && c.trim() === "")) : [tree];
  if (root.length !== 1 || typeof root[0] !== "object" || root[0] === null || (root[0] as ElementNode).kind !== "element") {
    throw new Error(`${def.id}: スタンザの html は根の要素を 1 つにします`);
  }
  visitDef(def, ctx);
  return renderElement(root[0] as ElementNode, def, ctx, { stanza: def.id });
}

function renderElement(node: ElementNode, owner: Def, ctx: Context, options: { stanza?: string; isRoot?: boolean; placed?: Set<Def> }): string {
  // 子を先に書き出す(<html> の属性に、子のチャネルの初期値を集めるため)
  const placed = options.stanza ? new Set<Def>() : options.placed ?? new Set<Def>();
  const inner = renderChildren(node.children, owner, ctx, placed);

  const attrs = new Map<string, string>();
  const events: string[] = [];
  const binds: string[] = [];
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
      events.push(`${name.slice(2).toLowerCase()}:${value.name}`);
      continue;
    }
    if (value instanceof Binding) {
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの状態です`);
      const text = attrText(name, (owner.states[value.state]!.initial as Record<string, unknown>)[value.key]);
      if (text !== null) attrs.set(name, text);
      binds.push(`${name}:${value.state}.${value.key}`);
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
  if (options.stanza) attrs.set("data-stanza", options.stanza);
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
function scopedCss(def: Def): string {
  const body = def.css.join("\n").trim();
  if (!body) return "";
  checkSubjects(def, body);
  const id = def.id.replace(/["\\]/g, c => "\\" + c);
  return `@scope ([data-stanza="${id}"]) to (:scope [data-stanza] > *) {\n${body}\n}`;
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
