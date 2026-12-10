/// <reference path="./trusted-types.d.ts" />
// ブラウザでの実体。静的な index.html に、スタンザを置いて動かす。
// - createRoot(App, el?):文書に 1 つのルート(シングルトン)。view があれば既存の <html> / <body> を根として引き継ぎ、根の直下にスタンザを足す
// - handle.mount(X, el, { props }):フォリオに属するスタンザを、既存の DOM の要素の中に 1 つ置く(離れた場所、後からできる要素)
// 要素は定義ごとに 1 回だけ createElement で作り(render.ts の toDOM)、インスタンスは cloneNode で複製して置く。HTML は解析しない。
// その後に書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。
// 描き直しは同期:アクションから戻った時点で DOM は新しい状態に揃っている。

import { applyTest, type ParsedPath, collectDefs, reachableDefs, defOf, dig, HANDLE, parsePath, type Def, type StanzaComponent, type Source, type ElementHandle, type HandleInfo, type RefMarker, type FolioComponent, type StoreContract, type StoreActions, type RowsLive, type StateView, type LiveValue, type WriteEntry, isLive } from "./define.ts";
import type { ChannelValue, Shape } from "./channel.ts";
import { attrText } from "./attr.ts";
import { DEV } from "./env.ts";
export type { LiveValue } from "./define.ts";
import { renderFolio, renderStanza, rootTag, toDOM, type Rendered } from "./render.ts";

interface Instance {
  def: Def;
  root: Element;
  signal: AbortSignal;
  /** 最初の描画を終えたか(focus の束縛は、最初の描画では動かさない) */
  mounted: boolean;
  states: StateCell<object>[];
  actions: Record<string, (...args: unknown[]) => void>[];
  deps: Record<string, unknown> | undefined;
  /** 固定で置いた子(条件 && で置いた子を含む)。根の要素 → インスタンス。同じスタンザを何度置いてもよい */
  children: Map<Element, Instance>;
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 一覧ごとの索引(テンプレート・コンテナ・キー → 行の要素)。querySelector で探さずに引く */
  eachSites: (EachSite | undefined)[];
  /** 置かれていなかった一覧を探した時の table.version(構造が変わるまで探し直さない) */
  eachAbsent: number[];
  /** 一覧ごとの、前に作った項目の表の元(出どころ・項目の配列・キーの並び) */
  eachState: ({ source: unknown; items: readonly object[]; keys: string[] } | undefined)[];
  /** 束縛・条件・子の記録と、出どころの欄の索引(W34) */
  table: Table;
  /** 1 回の描き直しの間だけ覚えておく派生の値(番号 → 値) */
  deriveRound: Map<number, object> | undefined;
  /** 一覧の行に置いたスタンザのインスタンス(attach)。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 描き直しの最中か。最中に状態が変わったら dirty を立て、終わってからもう一度描く */
  rendering: boolean;
  dirty: boolean;
  /** use(derive) で購読された派生の値(前の値と、知らせる先) */
  derived: { last: object | undefined; listeners: Set<(value: object) => void> }[];
  /** 親の束縛から受け取った値の前回値。変わったときだけ描き直す */
  inputs: unknown[] | undefined;
  /** useStore したストアの実体(番号は def.stores と同じ) */
  stores: StoreEntry[];
  stop(): void;
}

/** 一覧 1 つぶんの索引。テンプレートが DOM から外れたら(present で外された)作り直す。 */
interface EachSite {
  template: HTMLTemplateElement;
  container: Element;
  /** data-key → 行の要素。reconcile が行を足し引きするときに保つ */
  byKey: Map<string, Element>;
  /** 最後に行を合わせたキーの並び(いまのと同じ配列なら、並べ直しを飛ばす) */
  applied: string[] | undefined;
  /** まだインスタンスを作っていない、スタンザの行 */
  unstarted: Element[];
}

const instances = new WeakMap<Element, Instance>();

/** 提供されたストアの実体:読むだけの状態と、呼べるアクション */
interface StoreEntry {
  get(): object;
  subscribe(listener: (state: object) => void, options?: { signal?: AbortSignal }): () => void;
  actions: Readonly<Record<string, (...args: unknown[]) => void>>;
  /** 提供した側(エラーの文面に使う) */
  by: string;
}
/** 文書に提供されたストア(契約 → 実体)。ストアごとに 1 つ */
const provided = new Map<StoreContract, StoreEntry>();

function provide(store: StoreContract, entry: StoreEntry, signal: AbortSignal) {
  const current = provided.get(store);
  if (current) throw new Error(`ストア ${store.name} はもう提供されています(${current.by})。ストアは文書に 1 つです`);
  provided.set(store, entry);
  // 提供はフォリオの stop で終わる。読んでいるスタンザもフォリオに属するので、同じ stop で止まっている
  signal.addEventListener("abort", () => {
    if (provided.get(store) === entry) provided.delete(store);
  }, { once: true });
}


/** 例外が起きた場所。start は一覧の行や条件で後から置いたスタンザの起動(connect を含む) */
export type ErrorPhase = "render" | "subscribe" | "event" | "channel" | "start";
export interface ErrorInfo {
  /** 例外が起きたスタンザ(フォリオを含む)の ID */
  readonly stanza: string;
  readonly phase: ErrorPhase;
}
export interface RootOptions {
  /**
   * 知らせの中(状態やストアが変わったあとの描き直し、subscribe の関数、宣言したイベントの操作、外の値からのチャネルの書き込み、
   * 後から置いたスタンザの起動)で投げられた例外を受け取る。渡さなければ reportError(なければ console.error)に送る。
   * createRoot と mount の中で投げられた例外は、ここに来ずに呼び出し元に投げる
   */
  onError?: (error: unknown, info: ErrorInfo) => void;
}
/** createRoot で渡された onError(フォリオが止まると外す) */
let errorSink: RootOptions["onError"];

function defaultReport(error: unknown, info?: ErrorInfo) {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (report) report(error);
  else console.error(info ? `[stanza] ${info.stanza}: ${info.phase} で例外が起きました` : "[stanza] onError が例外を投げました", error);
}

/** 例外を閉じ込めて知らせる(境界)。onError が投げたら、その例外は既定の送り先へ */
function fail(stanza: string, phase: ErrorPhase, error: unknown) {
  const info: ErrorInfo = Object.freeze({ stanza, phase });
  if (!errorSink) return defaultReport(error, info);
  try { errorSink(error, info); } catch (thrown) { defaultReport(thrown); }
}

/** 書き手のコードを境界の中で呼ぶ。投げたら fail に送り、呼び出し元には戻さない */
function guard(stanza: string, phase: ErrorPhase, fn: () => void) {
  try { fn(); } catch (error) { fail(stanza, phase, error); }
}

/** 定義(ID → 定義)。boot と mount で、出会った順に ID を振る。 */
const defs = new Map<string, Def>();
/** 文書全体の後片付け(イベントの委譲、見張り) */
const app = new AbortController();
/** createRoot で引き継いだ根の要素(文書に 1 つ) */
let rootElement: Element | null = null;
/** ルートが根の直下に足したノード。ルートの根の中で、見張るのはこの中だけ */
let rootPlaced: Node[] = [];
let watching = false;

function ensureWatch() {
  if (watching || !DEV) return;
  watching = true;
  watch(app.signal);
}

/** 定義ごとの CSS(構築可能なスタイルシート)。差し込み口の持ち主になって CSS が変わったら差し替える */
const sheets = new Map<string, CSSStyleSheet>();

/**
 * スタンザの CSS を入れるカスケードレイヤー。レイヤーの外にある導入先の CSS は、詳細度に関係なくスタンザに勝つ
 * (スタンザの CSS は既定の見た目)。順序はランタイムが宣言しない。構築可能なシートは文書のシートより後ろに並ぶので、
 * 導入先が宣言したレイヤー(Tailwind v4 など)にはスタンザが勝つ。位置を決めたい導入先は、自分の宣言に poetic を書く
 * (@layer theme, base, poetic, components, utilities;)
 */
const LAYER = "poetic";

/** 描いた結果の、テンプレートと CSS を文書に入れる(定義ごとに 1 回) */
function install(rendered: Rendered) {
  for (const [id, node] of rendered.templates) {
    if (stanzaTemplates.has(id) || document.querySelector(`template[data-stanza-template="${CSS.escape(id)}"]`)) continue;
    const template = document.createElement("template");
    template.setAttribute("data-stanza-template", id);
    template.content.append(toDOM([node]));
    document.head.append(template);
    listenFor(template.content);
  }
  for (const { id, css: scoped } of rendered.styles) {
    const css = `@layer ${LAYER} {\n${scoped}\n}`;
    let sheet = sheets.get(id);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(id, sheet);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else if ((sheet as CSSStyleSheet & { source?: string }).source === css) continue;
    sheet.replaceSync(css);
    (sheet as CSSStyleSheet & { source?: string }).source = css;
  }
}

export interface RootHandle {
  /** 引き継いだ根の要素(<html> / <body>)。view のないフォリオは null */
  readonly element: Element | null;
  /**
   * スタンザを 1 つ、要素の中に置く。置いたスタンザはこのフォリオに属し、フォリオのストアとチャネルを読む。
   * 置けるのは、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素、フォリオの根)か、島(Island)の中だけ。
   * フォリオの stop で一緒に止まる
   */
  mount<N>(stanza: StanzaComponent<any, N>, element: Element, ...options: MountArgs<N>): Mounted;
  /** 止めて、置いたスタンザ(根の直下、mount)と、<html> に書いたチャネルの値を外す(根の要素と静的な DOM はそのまま) */
  stop(): void;
}

/**
 * ルート(文書に 1 つのシングルトン)を作る。
 * - view のあるフォリオ:el は既存の <html> か <body> で、App の根と同じタグにする。根の要素は作らずに引き継ぎ、
 *   view の根の直下の子を根の末尾に足す。それ以外の DOM は管理しない。
 * - view のないフォリオ(置き場所だけ):el は渡さない。戻り値の mount で、要素ごとにスタンザを置く。
 * どちらも、App のチャネルは <html> に書く。
 */
export function createRoot(App: FolioComponent, options?: RootOptions): RootHandle;
export function createRoot(App: FolioComponent, el: Element, options?: RootOptions): RootHandle;
export function createRoot(App: FolioComponent, elOrOptions?: Element | RootOptions, maybeOptions?: RootOptions): RootHandle {
  const el = typeof Element !== "undefined" && elOrOptions instanceof Element ? elOrOptions : undefined;
  const options = (el ? maybeOptions : elOrOptions as RootOptions | undefined) ?? {};
  if (options.onError !== undefined && typeof options.onError !== "function") throw new TypeError("createRoot の onError には関数を渡します");
  const def = defOf(App);
  if (def.kind !== "folio") throw new Error(`${def.id}: createRoot には folio(…) で定義したフォリオを渡します`);
  if (rootElement) throw new Error("ルートは文書に 1 つです。createRoot は 1 回だけ呼べます。ほかの場所には、戻り値の mount で置きます");
  const tag = rootTag(def);
  if (tag === undefined && el) throw new Error(`${def.id}: view のないフォリオには根を渡しません(createRoot(App))。スタンザは戻り値の mount で置きます`);
  if (tag !== undefined && el?.localName !== tag) throw new Error(`${def.id}: 根は <${tag}> なので、createRoot には document.${tag === "html" ? "documentElement" : "body"} を渡します(${el ? `渡されたのは <${el.localName}>` : "渡されていません"})`);
  // view のないフォリオの根は、文書の外の要素(インスタンスの置き場所。中身は持たない)
  const root = el ?? document.createElement("poetic-folio");
  ensureWatch();
  const rendered = renderFolio(App, defs);
  // 子孫が useStore するストアを、フォリオが提供しているか
  const offered = new Set(def.provides.map(p => p.store));
  for (const d of reachableDefs(def)) {
    for (const store of d.stores) {
      if (!offered.has(store)) throw new Error(`${d.id}: ストア ${store.name} を使っていますが、フォリオ ${def.id} が提供していません。stores に ${store.name}.from(state, actions) を書きます`);
    }
  }
  rootElement = root;
  errorSink = options.onError;
  const placed: Node[] = [];
  rootPlaced = placed;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal]);
  const remove = () => runtimeWrite(() => {
    for (const node of placed) (node as ChildNode).remove();
    root.removeAttribute("data-stanza");
    clearSlots(document.documentElement);
    rootElement = null;
    rootPlaced = [];
    errorSink = undefined;
  });
  // 起動の途中で止まることがある(子の connect が、読んでいるストアの提供を終わらせる、など)。後片付けは起動の前に付ける
  own.signal.addEventListener("abort", remove, { once: true });
  // 起動に失敗したら(子の connect が投げる、など)、置いたものを外して元に戻し、投げ直す。直してからもう一度 createRoot できる
  try {
    install(rendered);
    runtimeWrite(() => {
      for (const { nodes } of rendered.mounts) {
        const fragment = toDOM(nodes);
        listenFor(fragment);
        placed.push(...fragment.childNodes);
        root.append(fragment);
      }
      root.setAttribute("data-stanza", def.id);
    });
    start(def, root, signal, undefined);
  } catch (error) {
    own.abort();   // 置いたものを外し(remove)、起動した分のインスタンスと、提供したストアを片付ける
    throw error;
  }
  return {
    element: el ?? null,
    mount: (stanza, element, ...options) => {
      if (signal.aborted) throw new Error(`${def.id}: 止めたフォリオには mount できません。createRoot し直します`);
      return place(stanza, element, options[0] ?? {}, signal);
    },
    stop: () => own.abort(),
  };
}

/**
 * 外の subscribe を包む(source のメソッドとして呼ぶ)。戻り値が関数なら、signal の中断か、包んだ側の戻り値の呼び出しの、先に来たほうで 1 回だけ呼ぶ。
 * signal を尊重するアダプタで二重に外れても、アダプタの解除関数は 1 回しか呼ばない。戻り値は常に関数
 */
function adoptSubscribe<T>(source: LiveValue<T>) {
  return (listener: (value: T) => void, options?: { signal?: AbortSignal }): (() => void) => {
    const result = source.subscribe(listener, options);
    if (typeof result !== "function") return () => {};
    const signal = options?.signal;
    let done = false;
    const off = () => {
      if (done) return;
      done = true;
      signal?.removeEventListener("abort", off);
      result();
    };
    if (signal?.aborted) off();
    else signal?.addEventListener("abort", off, { once: true });
    return off;
  };
}
/** mount の props。関数はそのまま、値は定数か、変わる値(LiveValue) */
export type MountProps<N> = { readonly [K in keyof N]: N[K] extends (...args: any[]) => unknown ? N[K] : N[K] | LiveValue<N[K]> };
export interface MountOptions<N> {
  props?: MountProps<N>;
  /** 中断したら外す */
  signal?: AbortSignal;
}
/** mount の第 3 引数。props に必須の欄があれば、options と props を省けない */
export type MountArgs<N> = {} extends N
  ? [options?: MountOptions<N>]
  : [options: MountOptions<N> & { props: MountProps<N> }];
export interface Mounted {
  /** 置いたスタンザの根の要素 */
  readonly element: Element;
  /** 止めて、DOM から外す。useStore しているストアの提供が終わったときも、同じように止まって外れる */
  stop(): void;
}

/** 定義ごとの mount のテンプレート(1 回だけ作る) */
const mountTemplates = new Map<Def, DocumentFragment>();

/**
 * フォリオの handle.mount の中身:既存の DOM の要素の中に、スタンザを 1 つ置く。命令的なコードから少しずつ入れるための入口。
 * テンプレートは定義ごとに 1 回だけ作り、置くたびに複製する。props の変わる値(LiveValue)が変わったら描き直す。
 * フォリオが止まったら一緒に止まる
 */
function place<N>(stanza: StanzaComponent<any, N>, element: Element, options: MountOptions<N>, folio: AbortSignal): Mounted {
  const def = defOf(stanza, false);
  if (def.kind !== "stanza") throw new Error("mount できるのはスタンザです(フォリオは createRoot に渡します)");
  checkPlacement(def, element);
  ensureWatch();
  collectDefs(def, defs);
  let template = mountTemplates.get(def);
  if (!template) {
    const rendered = renderStanza(def);
    install(rendered);
    template = toDOM(rendered.mounts[0]!.nodes);
    listenFor(template);
    mountTemplates.set(def, template);
  }
  const root = (template.firstElementChild!.cloneNode(true)) as Element;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal, folio, ...(options.signal ? [options.signal] : [])]);
  const props = (options.props ?? {}) as Record<string, unknown>;
  if (!def.needs && Object.keys(props).length) throw new Error(`${def.id} は定義関数の引数で props を受け取っていないので、props は渡せません`);
  // もう中断されている signal なら、置かない(abort のリスナーは呼ばれないので、置くと残る)
  if (signal.aborted) return { element: root, stop: () => {} };
  element.append(root);

  let inst: Instance | undefined;
  let deps: Record<string, unknown> | undefined;
  if (def.needs) {
    deps = {};
    for (const [name, value] of Object.entries(props)) {
      if (isLive(value)) {
        Object.defineProperty(deps, name, { enumerable: true, get: () => value.get() });
        adoptSubscribe(value)(() => { if (inst) update(inst); }, { signal });
      } else {
        deps[name] = value;
      }
    }
    Object.freeze(deps);
  }
  // 起動の途中で止まることがある(connect が、読んでいるストアの提供を終わらせる、など)。外す処理は起動の前に付ける
  signal.addEventListener("abort", () => root.remove(), { once: true });
  // 起動に失敗したら(ストアが提供されていない、など)、足した要素を外して投げ直す
  try { inst = start(def, root, signal, deps); }
  catch (error) { own.abort(); runtimeWrite(() => root.remove()); throw error; }
  return { element: root, stop: () => own.abort() };
}

/**
 * mount の置き先は、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素、フォリオの根)か、島(Island)の中だけ。
 * スタンザが描いた要素の中に置くと、描き直しで消されたり、持ち主の判定が二重になったりする
 */
function checkPlacement(def: Def, element: Element) {
  if (element === rootElement) return;
  const owner = ownerElement(element);
  if (!owner) return;
  const island = element.closest("[data-island]");
  if (island && owner.contains(island)) return;   // 持ち主のスタンザの島の中(中身はスタンザの外)
  throw new Error(`${def.id}: mount の置き先 <${element.localName}> は、スタンザ ${owner.getAttribute("data-stanza")} が描いた要素の中です。置けるのは、静的な HTML か既存のコードの要素、フォリオの根、島(Island)の中だけです`);
}

interface StateCell<S> extends StateView<S> {
  /** 状態を変える。書き手には渡さない(アクションだけが呼ぶ) */
  set(next: S): void;
  /** 書き手に渡す、読むだけの実体 */
  view: StateView<S>;
  /** 前に知らせてから変わったか */
  changed: boolean;
  notify(): void;
}

/** 状態。set するとその場で描き直し(update)、描き終えてから subscribe の関数を呼ぶ。 */
function createState<S extends object>(owner: string, initial: S, onChange: () => void): StateCell<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  const cell: StateCell<S> = {
    changed: false,
    view: undefined as unknown as StateView<S>,
    get: () => value,
    set(next: S) {
      if (Object.is(next, value)) return;
      value = next;
      cell.changed = true;
      onChange();
    },
    subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
    notify() {
      cell.changed = false;
      // 1 つが投げても、残りの知らせる先(ストアを読むほかのスタンザを含む)には届ける
      for (const listener of [...listeners]) guard(owner, "subscribe", () => userCode(() => listener(value)));
    },
  };
  cell.view = Object.freeze({ get: cell.get, subscribe: cell.subscribe });
  return cell;
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザと、島(Island)の中は含めない。 */
function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root && !islandInside(root, el));
}

/** el が、root の中にある島(Island)の中にあるか。root ごと外の島の中に mount されている場合は数えない(その島は root の持ち物ではない)。 */
function islandInside(root: Element, el: Element): boolean {
  const island = el.parentElement?.closest("[data-island]");
  return Boolean(island) && (island === root || root.contains(island!));
}

/**
 * el を持つスタンザの根の要素(el がスタンザの根なら el 自身)。
 * 差し込み口(data-slot)の要素は、それを書いたスタンザ(置かれた側)のもの。
 * 差し込み口の中身は、その差し込み口を持つスタンザを置いた側のもの。
 */
function ownerElement(el: Element): Element | null {
  const hit = el.closest("[data-stanza], [data-slot]");
  if (!hit || hit.hasAttribute("data-stanza")) {
    // フォリオの根(<html> / <body>)の中でフォリオが持つのは、自分が置いたノードの中だけ。静的な HTML と既存のコードの要素は誰のものでもない
    return hit === rootElement && el !== hit && !placedByRoot(el) ? null : hit;
  }
  if (hit === el) return el.parentElement && ownerElement(el.parentElement);   // 差し込み口の要素そのもの
  const host = ownerElement(hit);   // 差し込み口を持つスタンザ(置かれた側)
  return host && placementOwner(host);
}

/** el が、フォリオが置いたノード(根の直下の中身)の中にあるか。 */
function placedByRoot(el: Element): boolean {
  return rootPlaced.some(node => node === el || node.contains(el));
}

/**
 * フォリオが根の直下に書いた条件(present)は、テンプレートの隣に、後から要素を置く。
 * その要素もフォリオが置いたノードに数える(持ち主の判定、見張り、stop で外す対象)。
 */
function adoptPlaced(template: Element, el: Element) {
  if (rootPlaced.includes(template)) rootPlaced.push(el);
}
function forgetPlaced(el: Element) {
  const at = rootPlaced.indexOf(el);
  if (at >= 0) rootPlaced.splice(at, 1);
}

/** スタンザの根の要素を置いた側(親)のスタンザの根の要素。差し込み口の直下なら、中身の持ち主。 */
function placementOwner(stanzaRoot: Element): Element | null {
  if (rootElement && rootPlaced.includes(stanzaRoot)) return rootElement;   // 根の直下に置いたのはフォリオ
  const parent = stanzaRoot.parentElement;
  if (!parent) return null;
  if (parent.hasAttribute("data-slot")) {
    const host = ownerElement(parent);   // 差し込み口を持つスタンザ
    return host && placementOwner(host);
  }
  return ownerElement(parent);
}

function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps,
    signal: AbortSignal.any([parentSignal, own.signal]),
    mounted: false,
    states: [], actions: [], children: new Map(), rows: [], eachSites: [], eachAbsent: [], eachState: [], table: createTable(root), deriveRound: undefined, attached: new Map(),
    rendering: false, dirty: false,
    derived: def.derives.map(() => ({ last: undefined, listeners: new Set() })), inputs: undefined,
    stores: [],
    stop: () => own.abort(),
  };
  inst.states = def.states.map(s => createState(def.id, s.initial, () => update(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  inst.actions.push(Object.fromEntries(def.tasks.map((task, i) => [`$task${i}`, createTask(inst, task)])));
  if (def.needs && !deps) throw new Error(`${def.id} は定義関数の引数で props を受け取りますが、置き場所で属性が渡されていません`);
  // 起動に失敗したら、ここまでに付けた購読と提供を外す(親が生きていても残らない)
  try { boot(inst); } catch (error) { own.abort(); throw error; }
  return inst;
}

function boot(inst: Instance) {
  const { def, root } = inst;
  // フォリオが提供するストア(子が起動する前に)
  for (const p of def.provides) {
    const by = `フォリオ ${def.id}`;
    if ("live" in p.source) {
      // 外の値:get はメソッドとして呼び、subscribe は解除関数も中断のときに呼ぶ
      const live = p.source.live;
      provide(p.store, { get: () => live.get(), subscribe: adoptSubscribe(live) as StoreEntry["subscribe"], actions: p.source.actions as StoreEntry["actions"], by }, inst.signal);
      continue;
    }
    const cell = inst.states[p.source.state]!;
    provide(p.store, { get: cell.get, subscribe: cell.subscribe as StoreEntry["subscribe"], actions: Object.freeze(inst.actions[p.source.actions]!), by }, inst.signal);
  }
  // 外の値(LiveValue)を写すチャネル。変わったら、そのチャネルだけを書き直す(フォリオは描き直さない)
  for (const write of def.writes) {
    if (!("live" in write.source)) continue;
    adoptSubscribe(write.source.live)(() => {
      if (!inst.signal.aborted) guard(def.id, "channel", () => runtimeWrite(() => writeChannel(inst, write)));
    }, { signal: inst.signal });
  }
  // useStore したストア。変わったら描き直す
  inst.stores = def.stores.map(store => {
    const entry = provided.get(store);
    if (!entry) {
      throw new Error(`${def.id}: ストア ${store.name} が提供されていません。フォリオの stores に ${store.name}.from(state, actions) を書きます`);
    }
    // 外の値のストアなら、外の subscribe に例外を返さない
    entry.subscribe(() => guard(def.id, "subscribe", () => update(inst)), { signal: inst.signal });
    return entry;
  });
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 束縛・条件の表を作る(子を動かす前に。子の記録が、置いた単位に載る)
  inst.deriveRound = new Map();   // 表を作る間は、派生を 1 回だけ計算する
  try { registerSubtree(inst, root); } finally { inst.deriveRound = undefined; }

  // 1. 子を動かす。一覧の行のスタンザは描画時に動かす。
  for (const el of ownedStanzas(root)) {
    if (inst.signal.aborted) break;   // 子の connect が単位を止めた。残りの子は起動しない
    if (el.hasAttribute("data-key") || inst.children.has(el) || instances.has(el)) continue;   // 先に mount したものは別に動いている
    const childDef = defById(el.getAttribute("data-stanza")!);
    inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el)));
    trackChild(inst, el);
  }

  // 2. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と条件の子もここで動く
  update(inst);
  inst.mounted = true;
  inst.inputs = inputsOf(inst);   // 親が次に描き直すとき、入力が変わっていなければ描き直さない

  // 3. connect は最初の描画後に動かす
  connectInstance(inst);
}

function defById(id: string): Def {
  const def = defs.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が見つかりません。HTML とページの置き場所が食い違っています`);
  return def;
}

/** root が直接持つ子のスタンザの根の要素。 */
function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => placementOwner(el) === root);
}

interface NeedSpec { action?: string; need?: string; store?: string; arg?: string; state?: number; bind?: string; value?: unknown }

/** 置き場所で受け取った束縛の名前(親が描き直したら、値が変わったときだけ子も描き直す)。要素ごとに覚える。 */
const boundCache = new WeakMap<Element, string[]>();
function boundNeeds(el: Element): string[] {
  let names = boundCache.get(el);
  if (!names) {
    const text = el.getAttribute("data-stanza-needs");
    names = text === null ? [] : Object.entries(JSON.parse(text) as Record<string, NeedSpec>).filter(([, need]) => need.bind !== undefined).map(([name]) => name);
    boundCache.set(el, names);
  }
  return names;
}

/** 子が親の束縛から受け取る値。浅く比べる。 */
function inputsOf(child: Instance): unknown[] {
  return boundNeeds(child.root).map(name => child.deps?.[name]);
}

/** 入力が前と変わっていれば描き直す。 */
function updateIfChanged(child: Instance) {
  const next = inputsOf(child);
  const prev = child.inputs;
  if (prev && prev.length === next.length && prev.every((v, i) => Object.is(v, next[i]))) return;
  child.inputs = next;
  update(child);
}

/** 起動に失敗した、後から置いたスタンザの根の要素。行や条件が外すまで、起動し直さない */
const failed = new WeakSet<Element>();

/**
 * 描き直しの中で子のスタンザを起動する。親が起動を終えていれば(一覧の行、条件、差し込み口の中身)、子の失敗は子で閉じ込める:
 * 知らせて、要素は置いたまま動かさない(親の描き直しのたびに起動し直さない)。親の起動の中なら、呼び出し元に投げる
 */
function startChild(inst: Instance, el: Element): Instance | undefined {
  const def = defById(el.getAttribute("data-stanza")!);
  if (!inst.mounted) return start(def, el, inst.signal, resolveDeps(inst, el));
  if (failed.has(el)) return undefined;
  try { return start(def, el, inst.signal, resolveDeps(inst, el)); }
  catch (error) { failed.add(el); fail(def.id, "start", error); return undefined; }
}

/**
 * useTask の実行。状態(TaskStatus)を書き、終わったら done / fail の操作を呼ぶ。
 * replace は前の実行を中断して結果を捨て、queue は前が終わるのを待ち、drop は実行中なら呼び出しを捨てる。
 */
function createTask(inst: Instance, task: Def["tasks"][number]): (arg?: unknown) => Promise<void> {
  const cell = inst.states[task.state]!;
  let running = 0;          // 実行中の数(queue で待っているものを含む)
  let latest = 0;           // 最後に始めた実行の番号(replace で古い結果を捨てる)
  let current: AbortController | undefined;
  let tail: Promise<void> = Promise.resolve();
  const set = (next: { pending: boolean; error: string | null }) => {
    const prev = cell.get() as { pending: boolean; error: string | null };
    if (prev.pending !== next.pending || prev.error !== next.error) cell.set(next);
  };
  const once = async (arg: unknown, id: number) => {
    if (inst.signal.aborted) { running--; return; }   // queue で待っている間にスタンザが止まった
    const controller = new AbortController();
    if (task.mode === "replace") { current?.abort(); current = controller; }
    const signal = AbortSignal.any([inst.signal, controller.signal]);
    let result: unknown, failure: unknown, failed = false;
    try { result = await task.fn(arg, { signal }); } catch (error) { failure = error; failed = true; }
    running--;
    const stale = inst.signal.aborted || signal.aborted || (task.mode === "replace" && id !== latest);
    if (stale) { if (!inst.signal.aborted && running === 0) set({ pending: false, error: (cell.get() as { error: string | null }).error }); return; }
    if (failed) {
      const message = failure instanceof Error ? failure.message : String(failure);
      set({ pending: running > 0, error: message });
      if (task.fail) operation(inst, task.fail)(message);
    } else {
      set({ pending: running > 0, error: null });
      if (task.done) operation(inst, task.done)(result);
    }
  };
  return (arg?: unknown) => {
    if (inst.signal.aborted) return Promise.resolve();
    if (task.mode === "drop" && running > 0) return Promise.resolve();
    const id = ++latest;
    running++;
    set({ pending: true, error: (cell.get() as { error: string | null }).error });
    if (task.mode === "queue") {
      const run = tail.then(() => once(arg, id));
      tail = run.catch(() => {});   // done / fail の操作が投げても、待っている次の実行は続ける(投げた分は run の呼び出し元に返る)
      return run;
    }
    return once(arg, id);
  };
}

/** 操作の名前から関数を引く。@ で始まるなら置き場所で受け取った依存の関数、^ で始まるならストアのアクション("^番号.名前")。 */
function operation(inst: Instance, target: string): (...args: unknown[]) => void {
  let fn: unknown;
  if (target.startsWith("@")) fn = (inst.deps as Record<string, unknown> | undefined)?.[target.slice(1)];
  else if (target.startsWith("^")) {
    const dot = target.indexOf(".");
    fn = inst.stores[Number(target.slice(1, dot))]?.actions[target.slice(dot + 1)];
  }
  else {
    // 自分のアクションは "番号.名前"(useState ごとの番号。名前が同じでも取り違えない)。useTask の実行は "$task番号"
    const dot = target.indexOf(".");
    fn = dot < 0 ? inst.actions.at(-1)?.[target] : inst.actions[Number(target.slice(0, dot))]?.[target.slice(dot + 1)];
  }
  if (typeof fn !== "function") throw new Error(`${inst.def.id}: 操作 ${target} がありません`);
  return fn as (...args: unknown[]) => void;
}

/**
 * 子の根の要素の data-stanza-needs(置き場所の属性)から、子に渡す依存を作る。
 * アクションは呼べる関数、状態は読むだけの実体。束縛は親の現在値を返す。
 */
function resolveDeps(inst: Instance, el: Element): Record<string, unknown> | undefined {
  const text = el.getAttribute("data-stanza-needs");
  if (text === null) return undefined;
  const spec = JSON.parse(text) as Record<string, NeedSpec>;
  const deps: Record<string, unknown> = {};
  for (const [name, need] of Object.entries(spec)) {
    if (need.action !== undefined || need.need !== undefined || need.store !== undefined) {
      const action = operation(inst, need.action ?? (need.need !== undefined ? `@${need.need}` : `^${need.store}`));
      deps[name] = need.arg ? () => action(argValue(inst, el, need.arg!)) : action;
    } else if (need.state !== undefined) {
      deps[name] = inst.states[need.state]!.view;
    } else if (need.bind !== undefined) {
      // 親の束縛(props)。読むたびに親のいまの値を引く
      Object.defineProperty(deps, name, { enumerable: true, get: () => valueAt(inst, el, need.bind!) });
    } else {
      deps[name] = need.value;
    }
  }
  return Object.freeze(deps);
}

/** 置かれたインスタンスの振る舞いを起動する。DOM を外すと signal が中断される。 */
function connectInstance(inst: Instance) {
  const { signal } = inst;
  if (signal.aborted) return;
  userCode(() => {
    for (const connect of inst.def.connects) {
      connect({
        signal,
        use: handle => useIn(inst, handle),
        unsafeElement: handle => rawOf(handle) as HTMLElement,
      });
    }
  });
}

function useIn(inst: Instance, handle: unknown): never {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info) throw new TypeError(`${inst.def.id}: use に渡せない値です`);
  if (info.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザ(${info.owner.id})のハンドルを use しています`);
  switch (info.kind) {
    case "state": return inst.states[info.index]!.view as never;
    case "actions": return inst.actions[info.index] as never;
    case "needs": return inst.deps as never;
    case "store": {
      const entry = inst.stores[info.index]!;
      // 知らせる関数が投げたら、読んでいるこのスタンザの例外として知らせる(外の値のストアなら、外の subscribe に返さない)
      const subscribe: StoreEntry["subscribe"] = (listener, options) =>
        entry.subscribe(state => guard(inst.def.id, "subscribe", () => listener(state)), options);
      return Object.freeze({ get: entry.get, subscribe, actions: entry.actions }) as never;
    }
    case "task": {
      const cell = inst.states[inst.def.tasks[info.index]!.state]!;
      const run = operation(inst, `$task${info.index}`) as unknown as (arg?: unknown) => Promise<void>;
      return Object.freeze({ get: cell.get, subscribe: cell.subscribe, run }) as never;
    }
    case "derive": {
      const cell = inst.derived[info.index]!;
      return Object.freeze({
        get: () => deriveAt(inst, info.index),
        subscribe(listener: (value: object) => void, options?: { signal?: AbortSignal }) {
          if (cell.last === undefined) cell.last = deriveAt(inst, info.index);
          cell.listeners.add(listener);
          const off = () => { cell.listeners.delete(listener); };
          options?.signal?.addEventListener("abort", off, { once: true });
          return off;
        },
      }) as never;
    }
    case "each": return rowsLive(inst, info.index) as never;
    case "ref": {
      const tag = inst.def.refs[info.name]!;
      if (tag === "island") {
        // 島は生の要素を渡す。中はランタイムの外で、外のライブラリが自由に書いてよい
        if (owned(inst.root, "template[data-each]").some(t => (t as HTMLTemplateElement).content.querySelector(`[data-island][data-ref="${info.name}"]`))) {
          throw new Error(`${inst.def.id}: 島 ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
        }
        const el = owned(inst.root, `[data-island][data-ref="${info.name}"]`)[0];
        if (!el) throw new Error(`${inst.def.id}: 島 ${info.name} の要素が見つかりません`);
        return islandOf(el) as never;
      }
      // 一覧の行の中の ref は行ごとにあるので、use(rows).ref(key, ref) で引く
      for (const template of owned(inst.root, "template[data-each]") as HTMLTemplateElement[]) {
        const inRow = [...template.content.querySelectorAll(`[data-ref="${info.name}"]`)].some(el => !el.closest("[data-stanza]"));
        if (inRow) throw new Error(`${inst.def.id}: ref ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
      }
      const el = owned(inst.root, `[data-ref="${info.name}"]`)[0];
      if (!el) throw new Error(`${inst.def.id}: ref ${info.name} の要素が見つかりません`);
      if (el.localName !== tag) throw new Error(`${inst.def.id}: ref ${info.name} は <${tag}> のはずですが <${el.localName}> です`);
      return handleOf(el) as never;
    }
  }
}

// ---- 島 ----

/** 島の生の要素に setTrustedHTML を足して返す。型(IslandElement)は innerHTML などの書き込みを禁じ、書き込みをここに集める。 */
function islandOf(el: Element): Element {
  if (!Object.hasOwn(el, "setTrustedHTML")) {
    Object.defineProperty(el, "setTrustedHTML", {
      value(html: TrustedHTML) { (this as { innerHTML: string | TrustedHTML }).innerHTML = html; },
    });
  }
  return el;
}

// ---- 要素の取っ手 ----

const RAW = Symbol("poetic.stanza.raw");
const handles = new WeakMap<Element, ElementHandle>();

function rawOf(value: unknown): Node | null {
  if (value instanceof Node) return value;
  const raw = (value as { [RAW]?: Element } | null)?.[RAW];
  if (!raw) throw new TypeError("要素の取っ手ではありません");
  return raw;
}

/** 取っ手で value を書けない <input> の type(value が content 属性に映る、または書けない)。値は JSX の属性と状態で書く */
const FIXED_VALUE_TYPES = new Set(["checkbox", "radio", "hidden", "button", "submit", "reset", "image", "file"]);

/** 見た目を作らない操作だけを持つ取っ手。属性・テキスト・構造・スタイルには触れない。 */
function handleOf(el: Element): ElementHandle {
  const cached = handles.get(el);
  if (cached) return cached;
  const html = el as HTMLElement;
  const handle: Record<string | symbol, unknown> = {
    [RAW]: el,
    addEventListener(type: string, listener: (event: Event) => void, options: { signal?: AbortSignal }) {
      if (!options?.signal) throw new Error("addEventListener には connect の signal を渡します");
      el.addEventListener(type, listener, options);
    },
    focus: (options?: FocusOptions) => html.focus(options),
    blur: () => html.blur(),
    scrollIntoView: (options?: boolean | ScrollIntoViewOptions) => el.scrollIntoView(options),
    getBoundingClientRect: () => el.getBoundingClientRect(),
    setPointerCapture: (id: number) => el.setPointerCapture(id),
    releasePointerCapture: (id: number) => el.releasePointerCapture(id),
    hasPointerCapture: (id: number) => el.hasPointerCapture(id),
    contains: (other: unknown) => other !== null && el.contains(rawOf(other)),
  };
  const property = (name: string, writable: boolean, check?: () => void) => Object.defineProperty(handle, name, {
    enumerable: true,
    get: () => (el as unknown as Record<string, unknown>)[name],
    set: writable ? (value: unknown) => { check?.(); (el as unknown as Record<string, unknown>)[name] = value; } : undefined,
  });
  // 取っ手で value を書けるのは、利用者が編集する値を持つ欄だけ。ほかの type は、value が content 属性に映る(DOM を書くことになる)か、書けない
  const editable = () => {
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (!FIXED_VALUE_TYPES.has(type)) return;
    const hint = type === "checkbox" || type === "radio" ? "チェックの状態は取っ手の checked で動かします"
      : type === "file" ? "選んだファイルは利用者の操作だけが決めます"
      : "";
    throw new Error(`<input type="${type}"> の value は、取っ手では書けません(利用者が編集する値ではありません)。value は JSX の属性に書き、変わる値は状態から束縛します(value={state.bind.x})${hint && `。${hint}`}`);
  };
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    property("value", true, el instanceof HTMLInputElement ? editable : undefined);
    property("selectionStart", false);
    property("selectionEnd", false);
    handle.select = () => el.select();
    handle.setSelectionRange = (start: number | null, end: number | null, direction?: "forward" | "backward" | "none") => el.setSelectionRange(start, end, direction);
  }
  if (el instanceof HTMLInputElement) property("checked", true);
  if (el instanceof HTMLSelectElement) property("value", true);
  if (el instanceof HTMLDialogElement) {
    handle.showModal = () => el.showModal();
    handle.close = (returnValue?: string) => el.close(returnValue);
    property("open", false);
  }
  Object.freeze(handle);
  handles.set(el, handle as unknown as ElementHandle);
  return handle as unknown as ElementHandle;
}

/** use(rows):一覧の行の要素と、行の中の ref を引く。 */
function rowsLive(inst: Instance, index: number): RowsLive {
  // 一覧が present の付いた要素の中にあって、いまは置かれていないなら、行はない(空の一覧と同じに扱う)
  const container = () => eachSite(inst, index)?.container;
  const rowElement = (key: string) => eachSite(inst, index)?.byKey.get(key);
  const checkRef = (ref: RefMarker) => {
    if (ref.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザの ref です`);
  };
  return {
    element(key) {
      const el = rowElement(key);
      return el && handleOf(el);
    },
    ref(key: string, ref: RefMarker): never {
      checkRef(ref);
      const row = rowElement(key);
      if (!row) return undefined as never;
      const el = rowRef(inst, row, ref.name);
      if (el && ref.tag === "island") return islandOf(el) as never;   // 島は生の要素
      return (el && handleOf(el)) as never;
    },
    keyOf(event, ref) {
      if (ref) checkRef(ref);
      const box = container();
      if (!box) return undefined;
      let inRef = !ref;
      for (let el = event.target instanceof Element ? event.target : null; el && el !== box; el = el.parentElement) {
        if (ref && el.getAttribute("data-ref") === ref.name) inRef = true;
        if (el.parentElement === box) {
          const key = el.getAttribute("data-key");
          return key !== null && inRef ? key : undefined;
        }
      }
      return undefined;
    },
  };
}

// ---- 描き直し ----

/** 描き直したら、focus の束縛が true になった要素へフォーカスを移す(描き終えてから)。 */
const pendingFocus: Element[] = [];

/**
 * 状態が変わったら、その場で描き直す。描き直しの最中に変わったら、終わってからもう一度描く。
 * 描き終えてから、変わった状態の subscribe の関数を、最後の値で呼ぶ。
 */
function update(inst: Instance) {
  inst.deriveRound?.clear();   // 状態が変わったので、覚えた派生の値は古い
  if (inst.signal.aborted) return;
  if (inst.rendering) { inst.dirty = true; return; }
  inst.rendering = true;
  try {
    let rounds = 0;
    do {
      if (++rounds > 100) throw new Error(`${inst.def.id}: 描き直しの中で状態が変わり続けています`);
      inst.dirty = false;
      runtimeWrite(() => render(inst));
    } while (inst.dirty);
  } catch (error) {
    inst.deriveRound = undefined;
    // 最初の描画(起動の中)は呼び出し元に投げる。起動した後は、このスタンザで閉じ込める:
    // 描きかけの DOM はそのまま、止まった記録は次の描き直しでやり直し、変わった状態の知らせは続けて配る
    if (!inst.mounted) throw error;
    fail(inst.def.id, "render", error);
  } finally {
    inst.rendering = false;
  }
  flushFocus();
  if (DEV) renders[inst.def.id] = (renders[inst.def.id] ?? 0) + 1;
  // subscribe の関数が状態を変えると、ここに入れ子で戻ってくる。変え続けるなら、スタックが溢れる前に知らせる
  if (++notifying > 100) { notifying = 0; inst.deriveRound = undefined; throw new Error(`${inst.def.id}: subscribe の中で状態が変わり続けています`); }
  try {
    for (const state of inst.states) if (state.changed) state.notify();
    // 購読された派生の値は、浅く比べて変わったときだけ知らせる
    inst.derived.forEach((cell, index) => {
      if (!cell.listeners.size) return;
      let next: object;
      try { next = deriveAt(inst, index); } catch (error) { fail(inst.def.id, "render", error); return; }
      if (cell.last && shallowEqual(cell.last, next)) return;
      cell.last = next;
      for (const listener of [...cell.listeners]) guard(inst.def.id, "subscribe", () => userCode(() => listener(next)));
    });
  } finally {
    if (notifying > 0) notifying--;
    inst.deriveRound = undefined;
  }
}

/** 知らせ(subscribe の関数の呼び出し)の入れ子の深さ。 */
let notifying = 0;

function shallowEqual(a: object, b: object): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** 一覧と派生の値の出どころの、いまの値。 */
function sourceAt(inst: Instance, source: Source): object {
  if (typeof source === "number") return inst.states[source]!.get();
  if (source !== "needs") return inst.stores[Number(source.slice(1))]!.get();
  return inst.deps ?? {};
}

function deriveAt(inst: Instance, index: number): object {
  const cache = inst.deriveRound;
  const hit = cache?.get(index);
  if (hit) return hit;
  const derive = inst.def.derives[index]!;
  const value = derive.fn(sourceAt(inst, derive.state));
  cache?.set(index, value);
  return value;
}

function flushFocus() {
  for (const el of pendingFocus.splice(0)) {
    if (el.isConnected && !el.contains(document.activeElement)) (el as HTMLElement).focus();
  }
}

/** チャネルの値を <html> に書く(ルートの根が <body> でも。チャネルのセレクタは :root を見る)。 */
/** チャネルが <html> に書く属性の名前(見張りは、これだけを持ち主の書き込みとして見る) */
const channelAttrs = new Set<string>();
/** いまのフォリオが <html> に書いた属性と CSS 変数の名前。stop と起動失敗の巻き戻しで、これだけを外す */
const written = { attrs: new Set<string>(), vars: new Set<string>(), styleAdded: false };

function writeSlot(root: Element, channel: ChannelValue<Shape>, key: string, value: unknown) {
  const slot = channel.slot(key);
  if (slot.target === "attr") { channelAttrs.add(slot.name); written.attrs.add(slot.name); }
  else {
    if (!written.vars.size) written.styleAdded = !root.hasAttribute("style");
    written.vars.add(slot.name);
  }
  const text = channel.shape[key]!.format(value);
  if (slot.target === "attr") root.setAttribute(slot.name, text);
  else (root as HTMLElement).style.setProperty(slot.name, text);
}

/** チャネル 1 つを、元(フォリオの状態か、外の LiveValue)のいまの値で <html> に書く(呼ぶ側が runtimeWrite で囲む) */
function writeChannel(inst: Instance, write: WriteEntry) {
  const source = "live" in write.source ? write.source.live.get() : inst.states[write.source.state]!.get();
  const values = write.map(source);
  for (const key of Object.keys(write.channel.shape)) writeSlot(document.documentElement, write.channel, key, values[key]);
}

/** フォリオが書いたチャネルの値を外す。もとからあった属性と、ほかの style の宣言は残す(呼ぶ側が runtimeWrite で囲む)。 */
function clearSlots(root: Element) {
  for (const name of written.attrs) root.removeAttribute(name);
  for (const name of written.vars) (root as HTMLElement).style.removeProperty(name);
  // style 属性ごとチャネルが作ったなら、空になった属性も外す
  if (written.styleAdded && root.getAttribute("style")?.trim() === "") root.removeAttribute("style");
  written.attrs.clear();
  written.vars.clear();
  written.styleAdded = false;
}

// ---- 束縛の表と索引(W34) ----
// 束縛(data-bind)、条件(present / &&)、束縛を受け取る子を「記録(Rec)」にして、インスタンスごとに持つ。
// 記録は、場所(出どころと欄)から引ける索引に載る。状態が変わったら、変わった欄の記録だけを当て直す。
// 記録は、構造が変わるとき(行の複製・取り外し、条件で置く・外す)だけ足し引きする。DOM を探し直すのは、そのときの部分木だけ。

type RecKind = "bind" | "when" | "stanza-when" | "child";
const NONE = Symbol("none");

interface UnitNode {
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

interface Rec {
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
}

interface Table {
  root: UnitNode;
  units: Map<Element, UnitNode>;
  pending: Record<RecKind, Set<Rec>>;
  watch: Map<string, Watch>;
  /** "一覧の番号:行のキー" → その行の項目を読む記録 */
  rowRecs: Map<string, Set<Rec>>;
  /** 単位を足し引きした数(置かれていない一覧を、構造が変わるまで探し直さないために数える) */
  version: number;
}

function createTable(root: Element): Table {
  const rootUnit: UnitNode = { root, recs: new Set(), kids: new Set(), parent: undefined, childEls: new Set() };
  return {
    root: rootUnit, units: new Map(),
    pending: { bind: new Set(), when: new Set(), "stanza-when": new Set(), child: new Set() },
    watch: new Map(), rowRecs: new Map(), version: 0,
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

function ensureUnit(inst: Instance, el: Element): UnitNode {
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
function dropUnit(inst: Instance, el: Element) {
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

/** 記録が読む場所を、索引に載せる。 */
function linkPath(inst: Instance, rec: Rec, parsed: ParsedPath, single: boolean) {
  const { source, key } = parsed;
  if (source.startsWith("r")) {
    const rowKey = rec.el.closest("[data-key]")?.getAttribute("data-key");
    if (rowKey == null) return;
    const id = `${source.slice(1)}:${rowKey}`;
    let set = inst.table.rowRecs.get(id);
    if (!set) inst.table.rowRecs.set(id, set = new Set());
    set.add(rec);
    rec.unlinks.push(() => { set.delete(rec); if (!set.size) inst.table.rowRecs.delete(id); });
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
function linkEq(inst: Instance, rec: Rec, other: ParsedPath) {
  if (other.source.startsWith("r")) { linkPath(inst, rec, other, false); return; }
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

function addRec(inst: Instance, rec: Rec, pending: boolean) {
  const unit = unitFor(inst, rec.el);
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
  if (pending) inst.table.pending[rec.kind].add(rec);
}

/** 子の根の data-stanza-needs にある、束縛(props)の場所。 */
function childPaths(el: Element): string[] {
  const text = el.getAttribute("data-stanza-needs");
  if (text === null) return [];
  return Object.values(JSON.parse(text) as Record<string, NeedSpec>).flatMap(need => need.bind !== undefined ? [need.bind] : []);
}

const TABLE_SELECTOR = "[data-bind],[data-key],[data-when-shown],[data-stanza],template[data-when],template[data-stanza-when]";

/** scope(とその中)にある、inst の束縛・条件・単位を表に足す。起動時と、行や条件で要素を置いたときに呼ぶ。 */
function registerSubtree(inst: Instance, scope: Element) {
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
  return { kind, el, name, path, parsed: undefined, unit: undefined, dead: false, unlinks: [], row: undefined, eq: undefined };
}

/** inst が置いた子のインスタンスを、表に足す(止める単位と、束縛を受け取る子の記録)。 */
function trackChild(inst: Instance, el: Element) {
  const unit = unitFor(inst, el);
  unit.childEls.add(el);
  if (childPaths(el).length) addRec(inst, newRec("child", el, "", ""), false);
}

/** 変わった出どころの欄を読む記録を、当て直す対象に積む。描き直しの最初に呼ぶ。 */
function detectChanges(inst: Instance) {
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

/** 項目の変わった行の、項目を読む記録を、当て直す対象に積む。 */
function markRow(inst: Instance, index: number, key: string, item: object) {
  const recs = inst.table.rowRecs.get(`${index}:${key}`);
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
function rememberRow(inst: Instance, rec: Rec) {
  if (!rec.row || !rec.parsed) return;
  const row = rec.el.closest("[data-key]");
  const item = row && inst.rows[Number(rec.parsed.source.slice(1))]?.get(row.getAttribute("data-key")!);
  rec.row.last = item === undefined ? NONE : rec.row.top === undefined ? item : (item as Record<string, unknown>)[rec.row.top];
}

// ---- 一覧 ----

/**
 * 一覧ごとに、キーから項目への表を作る。行の中の条件(present)と束縛がこの表を引くので、描き直しの最初に作る。
 * 出どころが前と同じ(状態とストア)なら項目も同じなので、一覧ごと飛ばす。項目が前と違う行は、その行の記録を当て直す対象に積む。
 */
function collectRows(inst: Instance) {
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
function eachSite(inst: Instance, index: number): EachSite | undefined {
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

function rowRef(inst: Instance, row: Element, name: string): Element | undefined {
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
function reconcile(inst: Instance) {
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

const stanzaTemplates = new Map<string, HTMLTemplateElement>();

function stanzaTemplate(id: string): HTMLTemplateElement {
  let template = stanzaTemplates.get(id);
  if (!template) {
    template = [...document.querySelectorAll("template[data-stanza-template]")].find(t => t.getAttribute("data-stanza-template") === id) as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    stanzaTemplates.set(id, template);
  }
  return template;
}

/** el(とその中)にある、inst が置いたインスタンスを止めて忘れる。 */
function stopInside(inst: Instance, el: Element) {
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

// ---- 記録の当て直し ----

/**
 * present={束縛}:条件を見て、要素を複製して置く・外す。置いた要素の中に固定で置いたスタンザは、ここで動かす
 * (一覧の行は、続く reconcile が作る)。置いた要素の中の条件も、続けて見る。
 */
function runWhens(inst: Instance) {
  const set = inst.table.pending.when;
  const deferred: Rec[] = [];
  while (set.size) {
    const batch = [...set];
    set.clear();
    let at = 0;
    try {
      for (; at < batch.length; at++) {
        const rec = batch[at]!;
        if (rec.dead) continue;
        if (inGoneRow(inst, rec.el, rec.path)) { deferred.push(rec); continue; }   // なくなった行は、続く reconcile が外す
        evalWhen(inst, rec);
        if (inst.signal.aborted) return;
      }
    } catch (error) {
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
      for (const rec of deferred) set.add(rec);
      throw error;
    }
  }
  for (const rec of deferred) set.add(rec);
}

function evalWhen(inst: Instance, rec: Rec) {
  const template = rec.el as HTMLTemplateElement;
  const next = template.nextElementSibling;
  const shown = next?.hasAttribute("data-when-shown") ? next : null;
  const want = Boolean(valueAt(inst, template, rec.path, rec));
  if (want && !shown) {
    const el = template.content.firstElementChild!.cloneNode(true) as Element;
    template.after(el);
    adoptPlaced(template, el);
    ensureUnit(inst, el);
    registerSubtree(inst, el);
    for (const childEl of [el, ...el.querySelectorAll("[data-stanza]")]) {
      if (inst.signal.aborted) return;   // 置いた子の connect が単位を止めた。続きは置かない
      if (!childEl.hasAttribute("data-stanza") || placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key")) continue;
      const child = startChild(inst, childEl);
      if (!child) continue;
      inst.children.set(childEl, child);
      trackChild(inst, childEl);
    }
  } else if (!want && shown) {
    stopInside(inst, shown);
    dropUnit(inst, shown);
    shown.remove();
    forgetPlaced(shown);
  }
}

/** 行の項目を引く条件が、項目のなくなった行の中にあるか。 */
function inGoneRow(inst: Instance, el: Element, path: string): boolean {
  const source = parsePath(path).source;
  if (!source.startsWith("r")) return false;
  const key = el.closest("[data-key]")?.getAttribute("data-key");
  return key != null && !inst.rows[Number(source.slice(1))]?.has(key);
}

/**
 * 条件(&&)を見て、子のスタンザを DOM ごと置く・外す。
 * 置いた子の差し込み口に自分の中身(children)があれば、その中のスタンザと条件もここで動かす。置いたら true を返す(中身の束縛を描き直す)。
 */
function lifecycle(inst: Instance): boolean {
  let placed = false;
  const set = inst.table.pending["stanza-when"];
  const batch = [...set];
  set.clear();
  let at = 0;
  try {
  for (; at < batch.length; at++) {
    const rec = batch[at]!;
    if (inst.signal.aborted) return false;   // 置いた子の connect が単位を止めた
    if (rec.dead) continue;
    const template = rec.el as HTMLTemplateElement;
    const id = template.content.firstElementChild!.getAttribute("data-stanza")!;
    const next = template.nextElementSibling;
    // 置いた子(起動に失敗して動いていない子も、置いたものに数える)
    const current = next?.getAttribute("data-stanza") === id && (instances.has(next!) || failed.has(next!)) ? next : undefined;
    const want = Boolean(valueAt(inst, template, rec.path, rec));
    if (want && !current) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      adoptPlaced(template, el);
      ensureUnit(inst, el);
      registerSubtree(inst, el);
      const child = startChild(inst, el);
      if (child) {
        inst.children.set(el, child);
        trackChild(inst, el);
        // 差し込み口の中身にある、自分が置いたスタンザと条件
        for (const childEl of el.querySelectorAll("[data-stanza]")) {
          if (inst.signal.aborted) return false;
          if (placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key") || inst.children.has(childEl)) continue;
          const inner = startChild(inst, childEl);
          if (!inner) continue;
          inst.children.set(childEl, inner);
          trackChild(inst, childEl);
        }
      }
      placed = true;
    } else if (!want && current) {
      stopInside(inst, next!);   // 差し込み口の中身に自分が置いたスタンザ
      dropUnit(inst, next!);
      next!.remove();
      forgetPlaced(next!);
    }
  }
  } catch (error) {
    for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
    throw error;
  }
  return placed;
}

/** data-bind / data-on の値の場所(Binding.path)から、いまの値を引く。is(…) / not() の比較も当てる。 */
function valueAt(inst: Instance, el: Element, path: string, rec?: Rec): unknown {
  const parsed = rec?.parsed ?? parsePath(path);
  const raw = rawValueAt(inst, el, parsed.source, parsed.key, path);
  if (parsed.test?.bind === undefined) return applyTest(parsed, raw);
  const other = parsePath(parsed.test.bind);
  if (rec?.eq) moveBucket(rec, raw);
  return applyTest({ test: { not: parsed.test.not, bind: true } }, raw, rawValueAt(inst, el, other.source, other.key, parsed.test.bind));
}

/** 「行の値と比べる」束縛を、こちら側の値の群に載せ替える。 */
function moveBucket(rec: Rec, value: unknown) {
  const eq = rec.eq!;
  if (Object.is(eq.value, value)) return;
  const old = eq.group.byValue.get(eq.value);
  if (old) { old.delete(rec); if (!old.size) eq.group.byValue.delete(eq.value); }
  let bucket = eq.group.byValue.get(value);
  if (!bucket) eq.group.byValue.set(value, bucket = new Set());
  bucket.add(rec);
  eq.value = value;
}

/** 操作の引数の値。束縛の場所か、名前付きの値(argPath が "%7B" で始めて書いたもの) */
function argValue(inst: Instance, el: Element, text: string): unknown {
  if (!text.startsWith("%7B")) return valueAt(inst, el, text);
  const spec = JSON.parse(decodeURIComponent(text)) as Record<string, { b?: string; v?: unknown }>;
  const value: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(spec)) value[key] = entry.b !== undefined ? valueAt(inst, el, entry.b) : entry.v;
  return value;
}

function rawValueAt(inst: Instance, el: Element, source: string, key: string | undefined, path: string): unknown {
  if (source === "n" && key !== undefined) {
    const dot = key.indexOf(".");
    const value = inst.deps?.[dot < 0 ? key : key.slice(0, dot)];
    return dot < 0 ? value : dig(value, key.slice(dot + 1));
  }
  if (source.startsWith("s")) return dig(inst.stores[Number(source.slice(1))]!.get(), key);
  if (source.startsWith("d")) return dig(deriveAt(inst, Number(source.slice(1))), key);
  if (source.startsWith("r")) {
    const row = el.closest("[data-key]");
    const item = row && inst.rows[Number(source.slice(1))]?.get(row.getAttribute("data-key")!);
    if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${path})`);
    return dig(item, key);
  }
  return dig(inst.states[Number(source)]!.get(), key);
}

/** bind の記録を当て直す:束縛の値を DOM に書く。 */
function evalBind(inst: Instance, rec: Rec) {
  const { el, name } = rec;
  const value = valueAt(inst, el, rec.path, rec);
  rememberRow(inst, rec);
  if (name === "#text") {
    const text = value === undefined || value === null ? "" : String(value);
    if (el.textContent !== text) el.textContent = text;
    return;
  }
  if (name === "focus") {
    // false から true になったときだけ動かす。最初の描画にある要素は動かさない(新しく複製した行は動かす)
    const want = Boolean(value);
    const before = focused.get(el) ?? (inst.mounted ? false : want);
    focused.set(el, want);
    if (want && !before) pendingFocus.push(el);
    return;
  }
  const text = attrText(el.localName, name, value);
  if (el.namespaceURI === "http://www.w3.org/2000/svg" && name.toLowerCase() === "xlink:href") {
    const namespace = "http://www.w3.org/1999/xlink";
    if (text === null) el.removeAttributeNS(namespace, "href");
    else if (el.getAttributeNS(namespace, "href") !== text) el.setAttributeNS(namespace, "xlink:href", text);
    return;
  }
  if (text === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
  else if (el.getAttribute(name) !== text) el.setAttribute(name, text);
}

/** 溜まった記録を当て直す。当て直しの途中で増えた記録も、続けて当て直す。 */
function flushPending(inst: Instance, kind: "bind" | "child") {
  const set = inst.table.pending[kind];
  while (set.size) {
    const batch = [...set];
    set.clear();
    let at = 0;
    try {
      for (; at < batch.length; at++) {
        const rec = batch[at]!;
        if (rec.dead) continue;
        if (kind === "bind") evalBind(inst, rec);
        else {
          const child = inst.children.get(rec.el) ?? inst.attached.get(rec.el);
          if (child) updateIfChanged(child);
        }
        if (inst.signal.aborted) return;
      }
    } catch (error) {
      for (const rec of batch.slice(at)) set.add(rec);   // 例外で止まった記録と残りは、次の描き直しでやり直す
      throw error;
    }
  }
}

function render(inst: Instance) {
  inst.deriveRound = new Map();
  detectChanges(inst);
  collectRows(inst);
  runWhens(inst);
  reconcile(inst);
  for (;;) {
    runWhens(inst);
    // 子を起動した先(connect)で、この単位が止まることがある。止まったら、外したチャネルの値を書き戻さず、続きも描かない
    if (inst.signal.aborted) return;
    for (const write of inst.def.writes) writeChannel(inst, write);
    flushPending(inst, "bind");
    if (inst.signal.aborted) return;
    // 差し込み口の中身を置いたら、その束縛と一覧も描く
    if (!lifecycle(inst)) break;
    if (inst.signal.aborted) return;
    reconcile(inst);
  }
  // 親の束縛を受け取っている子は、その値が変わったときだけ描き直す(一覧の行の子も、ここで描き直す)
  flushPending(inst, "child");
}

/** focus の束縛の、前の値。 */
const focused = new WeakMap<Element, boolean>();

/** data-on の操作を、document に付けた 1 つのリスナーで配る。イベントの種類ごとに 1 回だけ付ける */
const listening = new Set<string>();

/** source(とその中のテンプレート)にある data-on のイベントの種類に、まだなら委譲のリスナーを付ける */
function listenFor(source: Document | DocumentFragment | Element) {
  const types = new Set<string>();
  const scan = (from: Document | DocumentFragment | Element) => {
    const all = from instanceof Element && from.hasAttribute("data-on") ? [from, ...from.querySelectorAll("[data-on]")] : [...from.querySelectorAll("[data-on]")];
    for (const el of all) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
    }
    for (const template of from.querySelectorAll("template")) scan((template as HTMLTemplateElement).content);
  };
  scan(source);
  for (const type of types) {
    if (listening.has(type)) continue;
    listening.add(type);
    // 泡立たないイベント(focus、blur、mouseenter など)は、document まで上がってこないので捕獲で受ける
    const capture = NON_BUBBLING.has(type);
    document.addEventListener(type, event => {
      // Text ノードは親の要素から辿る。document や window(ページ本体の scroll など)は照合しない
      const target = event.target;
      for (let el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const spec = entry.slice(type.length + 1);
        const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
        const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
        // 操作(アクションの関数、依存の関数、ストアのアクション)が投げても、ブラウザのイベントの配送には返さない
        guard(inst.def.id, "event", () => {
          const action = operation(inst, name);
          if (arg) action(argValue(inst, el, arg));
          else action();
        });
        return;
      }
    }, { signal: app.signal, capture });
  }
}

const NON_BUBBLING = new Set(["focus", "blur", "mouseenter", "mouseleave", "pointerenter", "pointerleave", "load", "error", "scroll", "toggle", "invalid"]);

// ---- 開発時の見張り ----
// DOM を書いてよいのはランタイムの描き直しだけ。それ以外の変化(connect の中で属性やテキストを書くなど)を見つけて知らせ、
// スタンザごとに数える(window.__stanza.violations)。本番の束には入らない。

let observer: MutationObserver | null = null;
/** ランタイムが書いている最中の深さ。0 のときの変化は、ランタイム以外のもの */
let depth = 0;
const violations: Record<string, number> = {};
/** スタンザごとの描き直しの回数(開発時だけ) */
const renders: Record<string, number> = {};

function watch(signal: AbortSignal) {
  observer = new MutationObserver(report);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  (globalThis as { __stanza?: unknown }).__stanza = { violations, renders };
  signal.addEventListener("abort", () => { observer?.disconnect(); observer = null; }, { once: true });
}

/** ランタイムが DOM を書く区間。前にたまった変化はランタイム以外のものとして知らせ、区間の中の変化は捨てる。 */
function runtimeWrite<T>(fn: () => T): T {
  if (!observer) return fn();
  if (depth++ === 0) report(observer.takeRecords());
  try { return fn(); }
  finally { if (--depth === 0) observer?.takeRecords(); }
}

/** 書き手のコード(connect、subscribe)を呼ぶ区間。描き直しの中から呼んでも、ここでの変化は見張る。 */
function userCode<T>(fn: () => T): T {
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
    if (record.type === "attributes" && target === document.documentElement && target !== rootElement) {
      if (rootElement && channelAttrs.has(record.attributeName!)) report1(rootElement.getAttribute("data-stanza")!, record, target);
      continue;
    }
    // 持ち主のスタンザに数える(差し込み口の中身は、置いた側のもの)
    const host = ownerElement(target);
    if (!host || (host === rootElement && !placedByRoot(target))) continue;
    report1(host.getAttribute("data-stanza")!, record, target);
  }
}

function report1(id: string, record: MutationRecord, target: Element) {
  violations[id] = (violations[id] ?? 0) + 1;
  const what = record.type === "attributes" ? `属性 ${record.attributeName}` : record.type === "characterData" ? "テキスト" : "子要素";
  console.error(`[stanza] ${id}: 描き直し以外で DOM が変わりました(${what})`, target);
}
