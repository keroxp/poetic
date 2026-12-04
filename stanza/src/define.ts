// スタンザとページの定義。定義関数はモジュールを読み込んだときに 1 回だけ動き、
// ハンドル(宣言)と登録を集める。インスタンスごとの実体は runtime.ts が作る。

import type { ChannelValue, Shape, Values, ValueOf } from "./channel.ts";
import type { JSX } from "./jsx-runtime.ts";

/** 実体の型を運ぶための印。実行時には存在しない。 */
declare const LIVE: unique symbol;
type Live<L> = { readonly [LIVE]?: L };
export const DEF = Symbol("poetic.stanza.def");

// ---- 宣言の顔(マークアップに書ける値) ----

/**
 * 値への束縛。source は値の出どころで、data-bind / data-on にもそのまま書く。
 * - "0":状態(`state.bind.x`、State の番号)
 * - "r0":一覧の行の項目(`row.bind.x`、Each の番号)
 * - "d0":状態から計算した値(`view.bind.x`、Derive の番号)
 * - "i":このスタンザを置いた一覧の行の項目(`item.bind.x`、attach)
 */
export class Binding<T = unknown> {
  declare readonly __value?: T;
  readonly owner: Def;
  readonly source: string;
  readonly key: string;
  constructor(owner: Def, source: string, key: string) { this.owner = owner; this.source = source; this.key = key; }
  get path() { return `${this.source}.${this.key}`; }
}

/**
 * 操作への参照。via が "action" なら自分の useState のアクション、"need" なら置き場所で受け取った依存(useNeeds)の関数。
 */
export class ActionRef<Args extends unknown[] = unknown[]> {
  declare readonly __args?: Args;
  readonly owner: Def;
  readonly name: string;
  readonly arg: Binding | undefined;
  readonly via: "action" | "need";
  constructor(owner: Def, name: string, arg?: Binding, via: "action" | "need" = "action") { this.owner = owner; this.name = name; this.arg = arg; this.via = via; }
  /** 引数を 1 つ取る操作に、束縛した値を渡す:`onClick={actions.select.with(row.bind.id)}`。値はイベントのときに引く */
  with<T>(this: ActionRef<[T]>, arg: Binding<T>): ActionRef<[]> {
    if (this.arg) throw new Error(`${this.owner.id}: 操作 ${this.name} にはもう引数を渡しています`);
    return new ActionRef(this.owner, this.name, arg, this.via);
  }
  /** data-on と data-stanza-needs に書く名前。依存の関数は @ を付ける */
  get target() { return this.via === "need" ? `@${this.name}` : this.name; }
}

/** 要素への参照。tag はタグ名の文字列そのもので、JSX の ref はタグ名が一致する要素にしか付けられない。 */
export class RefMarker<T extends string = string> {
  readonly owner: Def;
  readonly name: string;
  readonly tag: T;
  constructor(owner: Def, name: string, tag: T) { this.owner = owner; this.name = name; this.tag = tag; }
}

// ---- ハンドル ----

/**
 * 状態の実体。読むだけ:状態を変えられるのは、useState で一緒に宣言したアクションだけ。
 * subscribe の関数は、描き直した後に最後の値で呼ばれる。
 */
export interface StateView<S> {
  get(): S;
  subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }): () => void;
}

export type StateHandle<S extends object> = Live<StateView<S>> & {
  readonly kind: "state";
  readonly bind: { readonly [K in keyof S]: Binding<S[K]> };
};

type Rest<F> = F extends (state: any, ...args: infer A) => any ? A : never;
export type ActionsLive<F> = { readonly [K in keyof F]: (...args: Rest<F[K]>) => void };
export type ActionsHandle<F> = Live<ActionsLive<F>> & { readonly [K in keyof F]: ActionRef<Rest<F[K]>> };

type Tag = keyof HTMLElementTagNameMap;

// ---- 要素の取っ手 ----
// connect に渡す要素は生の DOM ではなく、見た目を作らない操作だけを持つ取っ手にする。
// 聞く(イベント)・測る(位置や大きさを読む)・ブラウザが持つ状態(フォーカス、選択、フォームの値、ダイアログ)を動かす。
// 属性・テキスト・構造・スタイルは、ランタイムだけが状態から書く。

export interface ListenOptions {
  /** 振る舞いの寿命。connect の signal を渡す */
  signal: AbortSignal;
  capture?: boolean;
  passive?: boolean;
  once?: boolean;
}

export interface ElementHandle {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (event: HTMLElementEventMap[K]) => void, options: ListenOptions): void;
  addEventListener(type: string, listener: (event: Event) => void, options: ListenOptions): void;
  focus(options?: FocusOptions): void;
  blur(): void;
  scrollIntoView(options?: boolean | ScrollIntoViewOptions): void;
  getBoundingClientRect(): DOMRect;
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
  hasPointerCapture(pointerId: number): boolean;
  /** other(要素、取っ手、イベントの target)がこの要素の中にあるか */
  contains(other: EventTarget | ElementHandle | null): boolean;
}

/** 入力欄の値はブラウザが持つ状態。始めるときに入れ、確定のときに読む */
export interface TextFieldHandle extends ElementHandle {
  value: string;
  select(): void;
  setSelectionRange(start: number | null, end: number | null, direction?: "forward" | "backward" | "none"): void;
}
export interface InputHandle extends TextFieldHandle {
  checked: boolean;
}
export interface SelectHandle extends ElementHandle {
  value: string;
}
export interface DialogHandle extends ElementHandle {
  showModal(): void;
  close(returnValue?: string): void;
  readonly open: boolean;
}

export type HandleOf<E> =
  E extends HTMLInputElement ? InputHandle
  : E extends HTMLTextAreaElement ? TextFieldHandle
  : E extends HTMLSelectElement ? SelectHandle
  : E extends HTMLDialogElement ? DialogHandle
  : ElementHandle;

export type ElementOf<T extends string> = T extends Tag ? HTMLElementTagNameMap[T] : HTMLElement;
/** useRef の戻り値。JSX の ref に書き、connect で use(ref) すると要素の取っ手になる。 */
export type RefHandle<T extends string> = RefMarker<T> & Live<HandleOf<ElementOf<T>>>;

/**
 * 置き場所で受け取る依存。connect で use(deps) すると実体になる。
 * 関数の依存は、マークアップでも操作として書ける(onClick={deps.select.with(item.bind.path)}、<Child select={deps.select} />)。
 */
export type NeedsHandle<T> = Live<T> & { readonly kind: "needs" } & {
  readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? K : never]: T[K] extends (...args: infer P) => unknown ? ActionRef<P> : never;
};

/** 状態から計算した値。`view.bind.x` で束縛する(テキスト、属性、active / present、.with の引数)。 */
export interface DeriveHandle<D> {
  readonly bind: { readonly [K in keyof D]-?: Binding<D[K]> };
}

/** 一覧の行に置かれたスタンザが受け取る、その行の項目。 */
export type ItemHandle<T> = Live<{ get(): T }> & {
  readonly kind: "item";
  readonly bind: { readonly [K in keyof T]-?: Binding<T[K]> };
};

/** 一覧の行。`row.bind.x` で行の項目に束縛する。 */
export interface RowHandle<I> {
  readonly bind: { readonly [K in keyof I]-?: Binding<I[K]> };
}

/** connect で一覧の行を引く。行の要素は data-key で、行の中の ref は ref(key, refs.x) で。 */
export interface RowsLive {
  /** 行の根の要素 */
  element(key: string): ElementHandle | undefined;
  /** 行の中の ref の要素 */
  ref<T extends string>(key: string, ref: RefMarker<T>): HandleOf<ElementOf<T>> | undefined;
  /** イベントが起きた行のキー。ref を渡すと、その ref の中で起きたときだけ */
  keyOf(event: Event, ref?: RefMarker): string | undefined;
}

/** 一覧の宣言。`rows.map(row => <li>…</li>)` で行のマークアップを書く。 */
export type EachHandle<I> = Live<RowsLive> & {
  map(row: (row: RowHandle<I>) => JSX.Element): JSX.Element;
};

export interface Lease<T> {
  set(value: T): void;
  release(): void;
}

/**
 * 置き場所の JSX で、子の依存(useNeeds)に渡せる値。どれも名前で指せるので、ビルドが HTML に書き出せる。
 * - 関数 → 親のアクション(actions.x。.with(…) で引数を束縛してもよい)
 * - 読むだけの状態(StateView)→ 親の状態のハンドル
 * - 文字列・数値・真偽値 → そのまま
 * - それ以外(API)→ その API を expose する、同じ親に置いたスタンザ
 */
export type NeedsProps<N> = { [K in keyof N]: SourceOf<N[K]> };
type SourceOf<T> =
  [T] extends [(...args: infer P) => unknown] ? ActionRef<P>
  : [T] extends [StateView<infer S extends object>] ? StateHandle<S>
  : [T] extends [string | number | boolean | null | undefined] ? T
  : { readonly [DEF]: Def } & Live<T>;

export interface Use {
  <L>(handle: Live<L>): L;
}

export interface ConnectTools {
  use: Use;
  signal: AbortSignal;
  /**
   * 取っ手から生の要素を取り出す出口。読むだけに使う(MutationObserver で観察する、など)。
   * 書くと、開発中はランタイムが「描き直し以外で DOM が変わった」と知らせる
   */
  unsafeElement(handle: ElementHandle): HTMLElement;
  borrow<S extends Shape, K extends keyof S & string>(channel: ChannelValue<S>, key: K): Lease<ValueOf<S[K]>>;
}

declare const NEEDS: unique symbol;
declare const EXPOSED: unique symbol;
export interface Exposed<A> { readonly [EXPOSED]: A }

// use* の道具は React のフックではない。定義関数の最上位で const に代入する宣言で、モジュールを読み込んだときに 1 回だけ動く。
// 宣言(useXX)を connect の中で use(xx) すると、インスタンスごとの実体になる。

interface CommonTools {
  /**
   * 状態と、それを変えるアクションを組で宣言する。アクションは (state, ...args) => 新しい state の純粋な関数。
   * 状態を変えられるのはアクションだけ(use(state) は読むだけ)。
   */
  useState<S extends object, F extends Record<string, (state: S, ...args: any[]) => S>>(initial: S, actions: F): readonly [StateHandle<S>, ActionsHandle<F>];
  /** 要素への参照。名前は変数名からプラグインが差し込む。タグ名が型になる */
  useRef<T extends Tag>(tag: T): RefHandle<T>;
  /** 状態から値を計算する。描画のたびに計算し直す。 */
  useDerive<S extends object, D extends object>(state: StateHandle<S>, fn: (state: S) => D): DeriveHandle<D>;
  /** 状態から一覧の項目を作る。key は行の同一性で、並べ替えても同じ要素が使い回される。 */
  useEach<S extends object, I extends object>(state: StateHandle<S>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** 一覧の行に置かれたスタンザが、受け取った項目から一覧を作る(木を再帰で描く) */
  useEach<T extends object, I extends object>(item: ItemHandle<T>, items: (item: T) => readonly I[], key: (item: I) => string): EachHandle<I>;
  write<S extends object, C extends Shape>(channel: ChannelValue<C>, state: StateHandle<S>, map: (state: S) => Values<C>): void;
  html(tree: JSX.Element): void;
  css(strings: TemplateStringsArray, ...values: (string | number)[]): void;   // プラグインが css({ raw }, …) にも書き下す
  connect(fn: (tools: ConnectTools) => void): void;
}

/** N は親から受け取る依存の型。定義関数の引数に型注釈 `StanzaTools<{ … }>` を付けて決める。 */
export interface StanzaTools<N = {}> extends CommonTools {
  useNeeds(): NeedsHandle<N>;
  /** 一覧の行(rows.map(row => <X />))に置かれたとき、その行の項目を受け取る。T は親の項目の型 */
  useItem<T extends object>(): ItemHandle<T>;
  expose<A>(fn: (tools: { use: Use }) => A): Exposed<A>;
}

export type PageTools = CommonTools;

export interface PlaceProps {
  /** 状態が true の間だけ、子と子孫の connect / expose を動かす */
  active?: Binding<boolean>;
  /** 状態が true の間だけ DOM ごと置く */
  present?: Binding<boolean>;
}

/**
 * 配置できる値。JSX の部品として型が通るように関数の形をしているが、呼んではいけない。
 * 置き場所の属性は、active / present と、子が useNeeds で受け取る依存(N)。
 */
export type StanzaValue<A, N = {}> = ((props: PlaceProps & NeedsProps<N>) => JSX.Element) & Live<A> & { readonly [DEF]: Def; readonly [NEEDS]?: N };
export type Api<S> = S extends Live<infer A> ? A : never;
export type PageValue = { readonly [DEF]: Def };

// ---- 定義の中身(内部) ----

export interface WriteEntry {
  channel: ChannelValue<Shape>;
  state: number;
  map: (state: any) => Record<string, unknown>;
}

export interface Def {
  readonly id: string;
  readonly kind: "stanza" | "page";
  states: { initial: object }[];
  actions: { state: number; fns: Record<string, (state: any, ...args: any[]) => any> }[];
  refs: Record<string, string>;
  needs: boolean;
  writes: WriteEntry[];
  /** state が "item" なら、置かれた一覧の行の項目から作る */
  eaches: { state: number | "item"; items: (state: any) => readonly object[]; key: (item: any) => string }[];
  derives: { state: number; fn: (state: any) => object }[];
  item: boolean;
  tree?: JSX.Element;
  css: string[];
  connects: ((tools: ConnectTools) => void)[];
  expose?: (tools: { use: Use }) => unknown;
  sealed: boolean;
}

/** 定義関数を、初めて使われるときに動かす(スタンザが自分自身を html に置けるように)。 */
const pending = new WeakMap<Def, () => void>();

export function ensureDefined(def: Def): Def {
  const run = pending.get(def);
  if (run) { pending.delete(def); run(); }
  return def;
}

/** ID → 定義。ブラウザで data-stanza から定義を引くのに使う。 */
export const registry = new Map<string, Def>();

// ハンドルが内部に持つ情報
export const HANDLE = Symbol("poetic.stanza.handle");
export type HandleInfo =
  | { kind: "state"; owner: Def; index: number }
  | { kind: "actions"; owner: Def; index: number }
  | { kind: "ref"; owner: Def; name: string }
  | { kind: "needs"; owner: Def }
  | { kind: "item"; owner: Def }
  | { kind: "each"; owner: Def; index: number };


function noNew(name: string, target: unknown, usage: string) {
  if (target) throw new TypeError(`${name} は new なしで呼びます: ${usage}`);
}

function createTools(def: Def) {
  const guard = (name: string) => {
    if (def.sealed) throw new Error(`${def.id}: 定義関数が return した後に ${name} を呼んでいます。登録は定義関数の中で同期的に行います`);
  };

  function useState(initial: object, fns: Record<string, (s: any, ...a: any[]) => any>) {
    guard("useState");
    if (!fns || typeof fns !== "object") throw new TypeError(`${def.id}: useState には初期値とアクションを渡します:useState(initial, { name: (state, …) => next })`);
    const index = def.states.push({ initial: structuredClone(initial) }) - 1;
    const bind = new Proxy({}, {
      get: (_, key) => {
        if (typeof key !== "string") return undefined;
        if (!(key in initial)) throw new TypeError(`${def.id}: 状態にキー ${key} はありません`);
        return new Binding(def, String(index), key);
      },
    });
    const state = { kind: "state", bind, [HANDLE]: { kind: "state", owner: def, index } };
    const actionIndex = def.actions.push({ state: index, fns }) - 1;
    const actions: Record<string | symbol, unknown> = { [HANDLE]: { kind: "actions", owner: def, index: actionIndex } };
    for (const name of Object.keys(fns)) actions[name] = new ActionRef(def, name);
    return [state, actions] as const;
  }

  function useRef(name: unknown, tag?: unknown) {
    guard("useRef");
    if (typeof name !== "string" || typeof tag !== "string") {
      throw new Error(`${def.id}: useRef に名前が付いていません。const x = useRef("tag") と、定義関数の最上位で const に代入します`);
    }
    if (name in def.refs) throw new Error(`${def.id}: ref ${name} はもう宣言しています`);
    def.refs[name] = tag;
    const marker = new RefMarker(def, name, tag);
    Object.defineProperty(marker, HANDLE, { value: { kind: "ref", owner: def, name } });
    return marker;
  }

  function useEach(source: StateHandle<object>, items: (s: any) => readonly object[], key: (item: any) => string) {
    guard("useEach");
    const info = (source as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (info?.kind === "item" && info.owner !== def) throw new Error(`${def.id}: 別のスタンザの項目です`);
    const from = info?.kind === "item" ? "item" as const : handleInfo(source, "state", def).index;
    const index = def.eaches.push({ state: from, items, key }) - 1;
    const bind = new Proxy({}, {
      get: (_, name) => typeof name === "string" ? new Binding(def, `r${index}`, name) : undefined,
    });
    return {
      map(row: (row: { bind: object }) => unknown) {
        return { kind: "each", owner: def, index, row: row({ bind }) };
      },
      [HANDLE]: { kind: "each", owner: def, index },
    } as never;
  }

  function useDerive(state: StateHandle<object>, fn: (s: any) => object) {
    guard("useDerive");
    const index = def.derives.push({ state: handleInfo(state, "state", def).index, fn }) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `d${index}`, key) : undefined });
    return { bind } as never;
  }

  function useItem() {
    guard("useItem");
    def.item = true;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, "i", key) : undefined });
    return { kind: "item", bind, [HANDLE]: { kind: "item", owner: def } } as never;
  }

  function useNeeds() {
    guard("useNeeds");
    def.needs = true;
    const info = { kind: "needs", owner: def };
    // deps.x は、受け取った関数をマークアップで呼ぶための参照
    return new Proxy({ kind: "needs" }, {
      get: (target, key) => key === HANDLE ? info : typeof key === "symbol" || key === "kind" ? (target as Record<string | symbol, unknown>)[key] : new ActionRef(def, key, undefined, "need"),
    }) as never;
  }

  const tools = {
    useState,
    useRef,
    useEach,
    useDerive,
    useItem,
    useNeeds,
    write(channel: ChannelValue<Shape>, state: StateHandle<object>, map: (s: any) => Record<string, unknown>) {
      guard("write");
      def.writes.push({ channel, state: handleInfo(state, "state", def).index, map });
    },
    html(tree: JSX.Element) {
      guard("html");
      if (def.tree !== undefined) throw new Error(`${def.id}: html は 1 回だけ呼びます`);
      def.tree = tree;
    },
    css(strings: TemplateStringsArray, ...values: (string | number)[]) {
      guard("css");
      def.css.push(String.raw(strings, ...values));   // 生の文字列を使う(CSS のエスケープ "\2014" を保つ)
    },
    connect(fn: (tools: ConnectTools) => void) { guard("connect"); def.connects.push(fn); },
    expose(fn: (tools: { use: Use }) => unknown) {
      guard("expose");
      if (def.expose) throw new Error(`${def.id}: expose は 1 回だけ呼びます`);
      def.expose = fn;
      return { exposed: true } as never;
    },
  };
  return tools;
}

export function handleInfo<K extends HandleInfo["kind"]>(handle: unknown, kind: K, owner?: Def): Extract<HandleInfo, { kind: K }> {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info || info.kind !== kind) throw new TypeError(`${kind} のハンドルではありません`);
  if (owner && info.owner !== owner) throw new Error(`${owner.id}: 別のスタンザ(${info.owner.id})のハンドルを使っています`);
  return info as never;
}

function define(kind: "stanza" | "page", id: unknown, fn: unknown) {
  if (typeof id !== "string" || typeof fn !== "function") {
    throw new Error(`${kind === "stanza" ? "Stanza" : "Page"} に ID が付いていません。スタンザのファイルは Vite のプラグインを通して読み込みます`);
  }
  const def: Def = {
    id, kind, states: [], actions: [], refs: {}, needs: false, writes: [], eaches: [], derives: [], item: false, css: [], connects: [], sealed: false,
  };
  // 定義関数は、モジュールを読み終えてから(初めて使われるときに)1 回だけ動く。
  // そのため html の中で、後ろで定義したスタンザや自分自身を置ける
  pending.set(def, () => {
    const tools = createTools(def);
    if (kind === "page") {
      delete (tools as Partial<typeof tools>).useNeeds;
      delete (tools as Partial<typeof tools>).useItem;
      delete (tools as Partial<typeof tools>).expose;
    }
    (fn as (tools: unknown) => void)(tools);
    def.sealed = true;
  });
  // ID はパスと変数名から決まるので重複しない。同じ ID が来るのは、開発中にモジュールを評価し直したときだけ
  registry.set(id, def);
  return def;
}

// プラグインが ID を第 1 引数に差し込む。型は書き手から見た形だけを公開する。

export function Stanza<A, N = {}>(fn: (tools: StanzaTools<N>) => Exposed<A>): StanzaValue<A, N>;
export function Stanza<N = {}>(fn: (tools: StanzaTools<N>) => void): StanzaValue<void, N>;
export function Stanza(this: unknown, id: unknown, fn?: unknown): unknown {
  noNew("Stanza", new.target, "Stanza(({ … }) => { … })");
  const def = define("stanza", id, fn);
  const value = function placed() {
    throw new Error(`${def.id}: スタンザは関数として呼ばず、html の中に <X /> として置きます`);
  };
  Object.defineProperty(value, DEF, { value: def });
  Object.defineProperty(value, "name", { value: def.id });
  return value;
}

export function Page(fn: (tools: PageTools) => void): PageValue;
export function Page(this: unknown, id: unknown, fn?: unknown): unknown {
  noNew("Page", new.target, "Page(({ … }) => { … })");
  return { [DEF]: define("page", id, fn) };
}

export function defOf(value: unknown): Def {
  const def = (value as { [DEF]?: Def } | null)?.[DEF];
  if (!def) throw new TypeError("スタンザではありません");
  return ensureDefined(def);
}
