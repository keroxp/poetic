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
 * - "n":置き場所で受け取った値(`deps.bind.x`、props)
 */
export class Binding<T = unknown> {
  declare readonly __value?: T;
  readonly owner: Def;
  readonly source: string;
  readonly key: string;
  /** 値をそのまま使わず、比べた結果(真偽値)にする。is(…) と not() が作る */
  readonly test: { not: boolean; eq?: unknown } | undefined;
  constructor(owner: Def, source: string, key: string, test?: { not: boolean; eq?: unknown }) { this.owner = owner; this.source = source; this.key = key; this.test = test; }
  /**
   * data-bind などに書く場所。比べるときは "!" と "=値" を付ける(値は JSON を URI の形に):
   * "0.open"、"!0.open"、"i.kind=%22doc%22"、"!i.kind=%22doc%22"
   */
  get path() {
    const eq = this.test && "eq" in this.test ? `=${encodeURIComponent(JSON.stringify(this.test.eq))}` : "";
    return `${this.test?.not ? "!" : ""}${this.source}.${this.key}${eq}`;
  }
  /** 値が value と等しいか:`{item.bind.kind.is("doc") && <DocView />}` */
  is(value: T): Binding<boolean> {
    if (this.test) throw new Error(`${this.owner.id}: is(…) は束縛そのものに付けます(${this.key})`);
    return new Binding(this.owner, this.source, this.key, { not: false, eq: value });
  }
  /**
   * 値がオブジェクトなら、その欄への束縛:`deps.bind.doc.bind.title`。場所は "n.doc.title" になる。
   * オブジェクトごと子に渡すときは、束縛そのもの(`doc={deps.bind.doc}`)を渡す。
   */
  get bind(): FieldsOf<T> {
    if (this.test) throw new Error(`${this.owner.id}: 比べた束縛(is / not)の欄は読めません`);
    return new Proxy({}, {
      get: (_, field) => typeof field === "string" ? new Binding(this.owner, this.source, `${this.key}.${field}`) : undefined,
    }) as never;
  }
  /** 真偽を反転する:`hidden={item.bind.active.not()}` */
  not(): Binding<boolean> {
    return new Binding(this.owner, this.source, this.key, { ...this.test, not: !this.test?.not });
  }
}

/** 束縛の生の値に、is(…) / not() の比較を当てる。 */
export function applyTest(binding: { test?: { not: boolean; eq?: unknown } }, raw: unknown): unknown {
  const test = binding.test;
  if (!test) return raw;
  const value = "eq" in test ? raw === test.eq : raw;
  return test.not ? !value : value;
}

/** オブジェクトの束縛の欄。unknown / any のときは何でも通す(Binding<unknown> に入れられるように) */
export type FieldsOf<T> = unknown extends T ? any
  : [NonNullable<T>] extends [object]
    // null / undefined を含むなら、欄も undefined になりうる(dig は途中の null で止まる)
    ? { readonly [K in keyof NonNullable<T>]-?: Binding<NonNullable<T>[K] | (null extends T ? undefined : never) | (undefined extends T ? undefined : never)> }
    : never;

/** 束縛の key("doc.title")で、値の中を下りる。 */
export function dig(root: unknown, key: string): unknown {
  if (!key.includes(".")) return root === null || root === undefined ? undefined : (root as Record<string, unknown>)[key];
  let value = root;
  for (const field of key.split(".")) {
    if (value === null || value === undefined) return undefined;
    value = (value as Record<string, unknown>)[field];
  }
  return value;
}

/** Binding.path を読み戻す(ランタイムが使う)。 */
export function parsePath(path: string): { source: string; key: string; test?: { not: boolean; eq?: unknown } } {
  const not = path.startsWith("!");
  let rest = not ? path.slice(1) : path;
  let test: { not: boolean; eq?: unknown } | undefined = not ? { not } : undefined;
  const at = rest.indexOf("=");
  if (at >= 0) {
    test = { not, eq: JSON.parse(decodeURIComponent(rest.slice(at + 1))) };
    rest = rest.slice(0, at);
  }
  const dot = rest.indexOf(".");
  return { source: rest.slice(0, dot), key: rest.slice(dot + 1), test };
}

/**
 * 操作への参照。via が "action" なら自分の useState のアクション、"need" なら置き場所で受け取った依存(useNeeds)の関数。
 */
export class ActionRef<Args extends unknown[] = unknown[]> {
  declare readonly __args?: Args;
  readonly owner: Def;
  readonly name: string;
  readonly arg: Binding | undefined;
  readonly via: "action" | "need" | "context";
  /** via が "context" のとき、useContext の番号 */
  readonly context: number | undefined;
  constructor(owner: Def, name: string, arg?: Binding, via: "action" | "need" | "context" = "action", context?: number) {
    this.owner = owner; this.name = name; this.arg = arg; this.via = via; this.context = context;
  }
  /** 引数を 1 つ取る操作に、束縛した値を渡す:`onClick={actions.select.with(row.bind.id)}`。値はイベントのときに引く */
  with<T>(this: ActionRef<[T]>, arg: Binding<T>): ActionRef<[]> {
    if (this.arg) throw new Error(`${this.owner.id}: 操作 ${this.name} にはもう引数を渡しています`);
    return new ActionRef(this.owner, this.name, arg, this.via, this.context);
  }
  /** data-on と data-stanza-needs に書く名前。依存の関数は @、共有状態のアクションは ^番号. を付ける */
  get target() { return this.via === "need" ? `@${this.name}` : this.via === "context" ? `^${this.context}.${this.name}` : this.name; }
}

/** 要素への参照。tag はタグ名の文字列そのもので、JSX の ref はタグ名が一致する要素にしか付けられない。 */
export class RefMarker<T extends string = string> {
  readonly owner: Def;
  readonly name: string;
  readonly tag: T;
  constructor(owner: Def, name: string, tag: T) { this.owner = owner; this.name = name; this.tag = tag; }
}

// ---- 島 ----

/**
 * 島:中の DOM をランタイムの外に置く要素。外のライブラリや contenteditable のように、ランタイム以外が構造を作る部分に使う。
 * `const body = useRef(Island)`、`<Island ref={body} />` と書き、connect で `use(body)` すると生の要素を受け取る。
 * 中にはランタイムが何も描かず(束縛・イベント・子を書けない)、開発時の見張りも入らない。
 */
export const ISLAND = Symbol("poetic.stanza.island");
/** 島の属性。書けるのは ref と、束縛でない値(class、contenteditable、aria-* など)だけ */
export interface IslandProps {
  ref: IslandRef;
  children?: never;
  [attribute: string]: string | number | boolean | undefined | IslandRef;
}
export type IslandRef = RefMarker<"island"> & Live<HTMLElement>;
export const Island = Object.assign(
  (_props: IslandProps): never => { throw new Error("Island は html(…) の中に <Island ref={…} /> と書きます"); },
  { [ISLAND]: true as const },
);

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
  /** 選んでいる範囲(読むだけ。動かすのは setSelectionRange) */
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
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

/** スタンザのインスタンスへの参照。印の tag は "stanza:<ID>"。use(ref) で、そのインスタンスが expose した API(いなければ undefined)。 */
export type StanzaTag = `stanza:${string}`;
export type StanzaRef<A> = RefMarker<StanzaTag> & Live<A | undefined>;

/**
 * 置き場所で受け取る依存。connect で use(deps) すると実体になる。
 * 関数の依存は、マークアップでも操作として書ける(onClick={deps.select.with(item.bind.path)}、<Child select={deps.select} />)。
 */
export type NeedsHandle<T> = Live<T> & { readonly kind: "needs" } & {
  readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? K : never]: T[K] extends (...args: infer P) => unknown ? ActionRef<P> : never;
} & {
  /** 置き場所で受け取った値への束縛(props):`<span>{deps.bind.title}</span>`。親が束縛を渡していれば、親の描き直しで変わる */
  readonly bind: { readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? never : K]-?: Binding<T[K]> };
};

/**
 * 状態(または項目、受け取った値、共有状態)から計算した値。`view.bind.x` で束縛する(テキスト、属性、active / present、.with の引数)。
 * connect で use(view) すると get() と subscribe()。subscribe は、描き直した後に値が(浅く比べて)変わったときに呼ばれる。
 */
export type DeriveHandle<D> = Live<StateView<D>> & {
  readonly bind: { readonly [K in keyof D]-?: Binding<D[K]> };
};

// ---- 共有状態(Context) ----

/** 共有状態の契約。チャネルと同じく形(型)と名前だけを持ち、状態は provide したスタンザが持つ。 */
export interface ContextValue<S, F> {
  readonly kind: "context";
  readonly name: string;
  readonly __types?: { state: S; actions: F };
}

/** `export const libraryContext = Context<LibraryState, typeof actions>("library")` */
export function Context<S extends object, F>(name: string): ContextValue<S, F> {
  return Object.freeze({ kind: "context" as const, name });
}

export type ContextLive<S, F> = StateView<S> & { readonly actions: ActionsLive<F> };

/** useContext の戻り値。いちばん近い祖先が provide した状態とアクションを、自分のものと同じように書ける。 */
export type ContextHandle<S, F> = Live<ContextLive<S, F>> & {
  readonly kind: "context";
  readonly bind: { readonly [K in keyof S]-?: Binding<S[K]> };
  readonly actions: { readonly [K in keyof F]: ActionRef<Rest<F[K]>> };
};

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
  /** 行に置いたスタンザ(rows.map(() => <X ref={x} />))の API。止まっているか、行がなければ undefined */
  ref<A>(key: string, ref: StanzaRef<A>): A | undefined;
  /** 行の中の ref の要素 */
  /** 行の中の島:生の要素 */
  ref(key: string, ref: IslandRef): HTMLElement | undefined;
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
 * - 文字列・数値・真偽値 → そのままか、親の束縛(子は deps.bind.x で読み、親の描き直しで変わる)
 * - それ以外(API)→ その API を expose する、同じ親に置いたスタンザ
 */
export type NeedsProps<N> = { [K in keyof N]: SourceOf<N[K]> };
type SourceOf<T> =
  [T] extends [(...args: infer P) => unknown] ? ActionRef<P>
  : [T] extends [StateView<infer S extends object>] ? StateHandle<S>
  : [T] extends [string | number | boolean | null | undefined] ? T | Binding<T>
  // オブジェクトは、置いたスタンザの API か、親の束縛(項目ごと渡す props:doc={row.bind.doc})
  : ({ readonly [DEF]: Def } & Live<T>) | StanzaRef<T> | Binding<T>;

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
  /** 島への参照:`const body = useRef(Island)`、`<Island ref={body} />`。use(body) は生の要素(中はランタイムの外) */
  useRef(island: typeof Island): IslandRef;
  /** スタンザのインスタンスへの参照:`const left = useRef(Editor)`、`<Editor ref={left} />`。同じスタンザを何か所に置いても、ref で区別する */
  useRef<S extends { readonly [DEF]: Def }>(stanza: S): StanzaRef<Api<S>>;
  /** 状態から値を計算する。描画のたびに計算し直す。 */
  useDerive<S extends object, D extends object>(state: StateHandle<S>, fn: (state: S) => D): DeriveHandle<D>;
  /** 共有状態から値を計算する */
  useDerive<S extends object, D extends object>(context: ContextHandle<S, any>, fn: (state: S) => D): DeriveHandle<D>;
  /** 共有状態を、いちばん近い祖先(provide したスタンザかページ)から受け取る */
  useContext<S extends object, F>(context: ContextValue<S, F>): ContextHandle<S, F>;
  /** 自分の状態とアクションを、子孫に共有状態として渡す。子孫は useContext で受け取る */
  provide<S extends object, F>(context: ContextValue<S, F>, state: StateHandle<S>, actions: ActionsHandle<F>): void;
  /** 状態から一覧の項目を作る。key は行の同一性で、並べ替えても同じ要素が使い回される。 */
  useEach<S extends object, I extends object>(state: StateHandle<S>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** 一覧の行に置かれたスタンザが、受け取った項目から一覧を作る(木を再帰で描く) */
  useEach<T extends object, I extends object>(item: ItemHandle<T>, items: (item: T) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** 共有状態から一覧を作る */
  useEach<S extends object, I extends object>(context: ContextHandle<S, any>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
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
  // 継いだインターフェースで同名を宣言すると元の多重定義が隠れるので、状態と共有状態の形も書き直す
  useDerive<S extends object, D extends object>(state: StateHandle<S>, fn: (state: S) => D): DeriveHandle<D>;
  useDerive<S extends object, D extends object>(context: ContextHandle<S, any>, fn: (state: S) => D): DeriveHandle<D>;
  /** 項目から値を計算する */
  useDerive<T extends object, D extends object>(item: ItemHandle<T>, fn: (item: T) => D): DeriveHandle<D>;
  /** 置き場所で受け取った値から計算する(親の束縛が変われば計算し直す) */
  useDerive<T, D extends object>(deps: NeedsHandle<T>, fn: (deps: T) => D): DeriveHandle<D>;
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
export type StanzaValue<A, N = {}> = ((props: PlaceProps & NeedsProps<N> & {
  /** このインスタンスを指す参照(useRef(X))。同じスタンザを何か所に置くときに区別する */
  ref?: StanzaRef<A>;
}) => JSX.Element) & Live<A> & { readonly [DEF]: Def; readonly [NEEDS]?: N };
export type Api<S> = S extends Live<infer A> ? A : never;
export type PageValue = { readonly [DEF]: Def };

// ---- 定義の中身(内部) ----

export interface WriteEntry {
  channel: ChannelValue<Shape>;
  state: number;
  map: (state: any) => Record<string, unknown>;
}

/** 一覧と派生の値の出どころ:自分の状態の番号、置かれた行の項目、受け取った値、共有状態("c番号")。 */
export type Source = number | "item" | "needs" | `c${number}`;

export interface Def {
  readonly id: string;
  readonly kind: "stanza" | "page";
  states: { initial: object }[];
  actions: { state: number; fns: Record<string, (state: any, ...args: any[]) => any> }[];
  refs: Record<string, string>;
  needs: boolean;
  writes: WriteEntry[];
  /** state が "item" なら、置かれた一覧の行の項目から作る */
  eaches: { state: Source; items: (state: any) => readonly object[]; key: (item: any) => string }[];
  derives: { state: Source; fn: (state: any) => object }[];
  /** useContext で受け取る共有状態(番号 → 契約)。reads は値を読むか(束縛、一覧、派生)。アクションだけなら購読しない */
  contexts: { context: ContextValue<object, unknown>; reads: boolean }[];
  /** provide する共有状態 */
  provides: { context: ContextValue<object, unknown>; state: number; actions: number }[];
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
  | { kind: "each"; owner: Def; index: number }
  | { kind: "context"; owner: Def; index: number }
  | { kind: "derive"; owner: Def; index: number };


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
    // スタンザへの参照は tag を "stanza:<ID>" にする(定義はまだ動かさない。自分自身を指してもよい)
    const stanzaId = typeof tag === "function" && tag !== Island ? (tag as { [DEF]?: Def })[DEF]?.id : undefined;
    if (typeof name !== "string" || (typeof tag !== "string" && !stanzaId && tag !== Island)) {
      throw new Error(`${def.id}: useRef に名前が付いていません。const x = useRef("tag") / useRef(Stanza) と、定義関数の最上位で const に代入します`);
    }
    if (name in def.refs) throw new Error(`${def.id}: ref ${name} はもう宣言しています`);
    const resolved = tag === Island ? "island" : stanzaId ? `stanza:${stanzaId}` : tag as string;
    def.refs[name] = resolved;
    const marker = new RefMarker(def, name, resolved);
    Object.defineProperty(marker, HANDLE, { value: { kind: "ref", owner: def, name } });
    return marker;
  }

  /** ハンドル(状態、項目、受け取った値、共有状態)から、一覧と派生の値の出どころを決める */
  function sourceOf(handle: unknown, tool: string): Source {
    const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (!info) throw new TypeError(`${def.id}: ${tool} には状態、項目、受け取った値、共有状態のハンドルを渡します`);
    if (info.owner !== def) throw new Error(`${def.id}: 別のスタンザ(${info.owner.id})のハンドルです`);
    if (info.kind === "state") return info.index;
    if (info.kind === "item") return "item";
    if (info.kind === "needs") return "needs";
    if (info.kind === "context") { def.contexts[info.index]!.reads = true; return `c${info.index}`; }
    throw new TypeError(`${def.id}: ${tool} に ${info.kind} のハンドルは渡せません`);
  }

  function useEach(source: StateHandle<object>, items: (s: any) => readonly object[], key: (item: any) => string) {
    guard("useEach");
    const from = sourceOf(source, "useEach");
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

  function useDerive(source: StateHandle<object>, fn: (s: any) => object) {
    guard("useDerive");
    const index = def.derives.push({ state: sourceOf(source, "useDerive"), fn }) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `d${index}`, key) : undefined });
    return { bind, [HANDLE]: { kind: "derive", owner: def, index } } as never;
  }

  function useContext(context: ContextValue<object, unknown>) {
    guard("useContext");
    if (context?.kind !== "context") throw new TypeError(`${def.id}: useContext には Context(…) で作った契約を渡します`);
    const index = def.contexts.push({ context, reads: false }) - 1;
    const bind = new Proxy({}, { get: (_, key) => {
      if (typeof key !== "string") return undefined;
      def.contexts[index]!.reads = true;
      return new Binding(def, `c${index}`, key);
    } });
    const actions = new Proxy({}, { get: (_, name) => typeof name === "string" ? new ActionRef(def, name, undefined, "context", index) : undefined });
    return { kind: "context", bind, actions, [HANDLE]: { kind: "context", owner: def, index } } as never;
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
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, "n", key) : undefined });
    // deps.x は、受け取った関数をマークアップで呼ぶための参照
    return new Proxy({ kind: "needs" }, {
      get: (target, key) => key === HANDLE ? info : typeof key === "symbol" || key === "kind" ? (target as Record<string | symbol, unknown>)[key]
        : key === "bind" ? bind : new ActionRef(def, key, undefined, "need"),
    }) as never;
  }

  const tools = {
    useState,
    useRef,
    useEach,
    useDerive,
    useItem,
    useNeeds,
    useContext,
    provide(context: ContextValue<object, unknown>, state: StateHandle<object>, actions: unknown) {
      guard("provide");
      if (context?.kind !== "context") throw new TypeError(`${def.id}: provide には Context(…) で作った契約を渡します`);
      if (def.provides.some(p => p.context === context)) throw new Error(`${def.id}: ${context.name} はもう provide しています`);
      const stateIndex = handleInfo(state, "state", def).index;
      const actionIndex = handleInfo(actions, "actions", def).index;
      if (def.actions[actionIndex]!.state !== stateIndex) throw new Error(`${def.id}: provide には、組で宣言した状態とアクションを渡します`);
      def.provides.push({ context, state: stateIndex, actions: actionIndex });
    },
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
    id, kind, states: [], actions: [], refs: {}, needs: false, writes: [], eaches: [], derives: [], contexts: [], provides: [], item: false, css: [], connects: [], sealed: false,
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
