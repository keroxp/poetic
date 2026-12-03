// スタンザとページの定義。定義関数はモジュールを読み込んだときに 1 回だけ動き、
// ハンドル(宣言)と登録を集める。インスタンスごとの実体は runtime.ts が作る。

import type { ChannelValue, Shape, Values, ValueOf } from "./channel.ts";
import type { JSX } from "./jsx-runtime.ts";

/** 実体の型を運ぶための印。実行時には存在しない。 */
declare const LIVE: unique symbol;
type Live<L> = { readonly [LIVE]?: L };
export const DEF = Symbol("poetic.stanza.def");

// ---- 宣言の顔(マークアップに書ける値) ----

export class Binding<T = unknown> {
  declare readonly __value?: T;
  readonly owner: Def;
  readonly state: number;
  readonly key: string;
  constructor(owner: Def, state: number, key: string) { this.owner = owner; this.state = state; this.key = key; }
}

export class ActionRef<Args extends unknown[] = unknown[]> {
  declare readonly __args?: Args;
  readonly owner: Def;
  readonly name: string;
  constructor(owner: Def, name: string) { this.owner = owner; this.name = name; }
}

export class RefMarker<E extends Element = Element> {
  declare readonly __element?: E;
  readonly owner: Def;
  readonly name: string;
  readonly tag: string;
  constructor(owner: Def, name: string, tag: string) { this.owner = owner; this.name = name; this.tag = tag; }
}

// ---- ハンドル ----

export interface StateLive<S> {
  get(): S;
  set(next: S): void;
  subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }): () => void;
}

export type StateHandle<S extends object> = Live<StateLive<S>> & {
  readonly kind: "state";
  readonly bind: { readonly [K in keyof S]: Binding<S[K]> };
};

type Rest<F> = F extends (state: any, ...args: infer A) => any ? A : never;
export type ActionsLive<F> = { readonly [K in keyof F]: (...args: Rest<F[K]>) => void };
export type ActionsHandle<F> = Live<ActionsLive<F>> & { readonly [K in keyof F]: ActionRef<Rest<F[K]>> };

type Tag = keyof HTMLElementTagNameMap;
export type RefsLive<R extends Record<string, Tag>> = { readonly [K in keyof R]: HTMLElementTagNameMap[R[K]] };
export type RefsHandle<R extends Record<string, Tag>> = Live<RefsLive<R>> & {
  readonly [K in keyof R]: RefMarker<HTMLElementTagNameMap[R[K]]>;
};

export type NeedsHandle<T> = Live<T> & { readonly kind: "needs" };

export interface Lease<T> {
  set(value: T): void;
  release(): void;
}

/** 依存として渡せる値:API そのものか、その API を持つ配置済みのスタンザ。 */
export type Provided<T> = { [K in keyof T]: T[K] | StanzaValue<T[K]> };

export interface Use {
  <L>(handle: Live<L>): L;
}

export interface ConnectTools {
  use: Use;
  signal: AbortSignal;
  borrow<S extends Shape, K extends keyof S & string>(channel: ChannelValue<S>, key: K): Lease<ValueOf<S[K]>>;
}

export interface WireTools {
  use: Use;
  signal: AbortSignal;
  provide<N>(child: StanzaValue<any, N>, deps: Provided<N>): void;
}

declare const NEEDS: unique symbol;
declare const EXPOSED: unique symbol;
export interface Exposed<A> { readonly [EXPOSED]: A }

interface CommonTools {
  State<S extends object>(initial: S): StateHandle<S>;
  Actions<S extends object, F extends Record<string, (state: S, ...args: any[]) => S>>(state: StateHandle<S>, actions: F): ActionsHandle<F>;
  Refs<R extends Record<string, Tag>>(refs: R): RefsHandle<R>;
  write<S extends object, C extends Shape>(channel: ChannelValue<C>, state: StateHandle<S>, map: (state: S) => Values<C>): void;
  html(tree: JSX.Element): void;
  css(strings: TemplateStringsArray, ...values: (string | number)[]): void;   // プラグインが css({ raw }, …) にも書き下す
  wire(fn: (tools: WireTools) => void): void;
  connect(fn: (tools: ConnectTools) => void): void;
}

/** N は親から受け取る依存の型。定義関数の引数に型注釈 `StanzaTools<{ … }>` を付けて決める。 */
export interface StanzaTools<N = {}> extends CommonTools {
  Needs(): NeedsHandle<N>;
  expose<A>(fn: (tools: { use: Use }) => A): Exposed<A>;
}

export type PageTools = CommonTools;

export interface PlaceProps {
  /** 状態が true の間だけ動かす(PoC 2 で実装する) */
  active?: Binding<boolean>;
  /** 状態が true の間だけ DOM ごと置く(PoC 2 で実装する) */
  present?: Binding<boolean>;
}

/** 配置できる値。JSX の部品として型が通るように関数の形をしているが、呼んではいけない。 */
export type StanzaValue<A, N = {}> = ((props: PlaceProps) => JSX.Element) & Live<A> & { readonly [DEF]: Def; readonly [NEEDS]?: N };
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
  tree?: JSX.Element;
  css: string[];
  wires: ((tools: WireTools) => void)[];
  connects: ((tools: ConnectTools) => void)[];
  expose?: (tools: { use: Use }) => unknown;
  sealed: boolean;
}

/** ID → 定義。ブラウザで data-stanza から定義を引くのに使う。 */
export const registry = new Map<string, Def>();

// ハンドルが内部に持つ情報
export const HANDLE = Symbol("poetic.stanza.handle");
export type HandleInfo =
  | { kind: "state"; owner: Def; index: number }
  | { kind: "actions"; owner: Def; index: number }
  | { kind: "refs"; owner: Def }
  | { kind: "needs"; owner: Def };

function noNew(name: string, target: unknown, usage: string) {
  if (target) throw new TypeError(`${name} は new なしで呼びます: ${usage}`);
}

function createTools(def: Def) {
  const guard = (name: string) => {
    if (def.sealed) throw new Error(`${def.id}: 定義関数が return した後に ${name} を呼んでいます。登録は定義関数の中で同期的に行います`);
  };

  function State<S extends object>(this: unknown, initial: S): StateHandle<S> {
    noNew("State", new.target, "State(initial)");
    guard("State");
    const index = def.states.push({ initial: structuredClone(initial) }) - 1;
    const bind = new Proxy({}, {
      get: (_, key) => {
        if (typeof key !== "string") return undefined;
        if (!(key in initial)) throw new TypeError(`${def.id}: 状態にキー ${key} はありません`);
        return new Binding(def, index, key);
      },
    });
    return { kind: "state", bind, [HANDLE]: { kind: "state", owner: def, index } } as unknown as StateHandle<S>;
  }

  function Actions(this: unknown, state: StateHandle<object>, fns: Record<string, (s: any, ...a: any[]) => any>) {
    noNew("Actions", new.target, "Actions(state, { … })");
    guard("Actions");
    const info = handleInfo(state, "state", def);
    const index = def.actions.push({ state: info.index, fns }) - 1;
    const handle: Record<string | symbol, unknown> = { [HANDLE]: { kind: "actions", owner: def, index } };
    for (const name of Object.keys(fns)) handle[name] = new ActionRef(def, name);
    return handle as never;
  }

  function Refs(this: unknown, refs: Record<string, string>) {
    noNew("Refs", new.target, "Refs({ name: \"tag\" })");
    guard("Refs");
    Object.assign(def.refs, refs);
    const handle: Record<string | symbol, unknown> = { [HANDLE]: { kind: "refs", owner: def } };
    for (const [name, tag] of Object.entries(refs)) handle[name] = new RefMarker(def, name, tag);
    return handle as never;
  }

  function Needs(this: unknown) {
    noNew("Needs", new.target, "Needs()");
    guard("Needs");
    def.needs = true;
    return { kind: "needs", [HANDLE]: { kind: "needs", owner: def } } as never;
  }

  const tools = {
    State,
    Actions,
    Refs,
    Needs,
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
    wire(fn: (tools: WireTools) => void) { guard("wire"); def.wires.push(fn); },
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
    id, kind, states: [], actions: [], refs: {}, needs: false, writes: [], css: [], wires: [], connects: [], sealed: false,
  };
  const tools = createTools(def);
  if (kind === "page") {
    delete (tools as Partial<typeof tools>).Needs;
    delete (tools as Partial<typeof tools>).expose;
  }
  fn(tools);
  def.sealed = true;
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
  return def;
}
