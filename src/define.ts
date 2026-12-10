// スタンザとページの定義。定義関数はモジュールを読み込んだときに 1 回だけ動き、
// ハンドル(宣言)と登録を集める。インスタンスごとの実体は runtime/ が作る。

import { ChannelWrite, type ChannelValue, type Shape } from "./channel.ts";
import type { JSX } from "./jsx-runtime.ts";

/** 実体の型を運ぶための印。実行時には存在しない。 */
declare const LIVE: unique symbol;
type Live<L> = { readonly [LIVE]?: L };
export const DEF = Symbol("poetic.stanza.def");

// ---- 宣言の顔(マークアップに書ける値) ----

/**
 * 値への束縛。source は値の出どころで、data-bind / data-on にもそのまま書く。
 * - "0":状態(`state.bind.x`、State の番号)
 * - "r0":一覧の行の項目(`row.value`、`row.bind.x`、Each の番号)
 * - "d0":状態から計算した値(`view.bind.x`、Derive の番号)
 * - "n":置き場所で受け取った値(`props.bind.x`)
 * - "s0":ストアの値(`editor.bind.x`、defineStore の番号)
 */
/** 束縛に当てる比べ方。eq は固定の値、bind は相手の束縛(行と状態を比べる選択:`row.bind.id.is(state.bind.cursor)`)。 */
export interface BindingTest { not: boolean; eq?: unknown; set?: true; bind?: Binding }

export class Binding<T = unknown> {
  declare readonly __value?: T;
  readonly owner: Def;
  readonly source: string;
  readonly key: string | undefined;
  /** 値をそのまま使わず、比べた結果(真偽値)にする。is(…) と not() が作る。set は「null / undefined でない」(present(…) が作る) */
  readonly test: BindingTest | undefined;
  constructor(owner: Def, source: string, key?: string, test?: BindingTest) { this.owner = owner; this.source = source; this.key = key; this.test = test; }
  /**
   * data-bind などに書く場所。比べるときは "!" と "=値" を付ける(値は JSON を URI の形に):
   * "0.open"、"!0.open"、"r0"(項目全体)、"r0.kind=%22doc%22"、"0.doc=?"(null / undefined でない)
   */
  get path(): string {
    // undefined は JSON にないので、そのまま "undefined" と書く(parsePath が読み戻す)
    // 相手の束縛は "=@場所" と書く(固定の値は JSON なので "@" で始まらない)。set は "=?"
    const eq: string = this.test?.set ? "=?" : this.test?.bind ? `=@${this.test.bind.path}`
      : this.test && "eq" in this.test ? `=${this.test.eq === undefined ? "undefined" : encodeURIComponent(JSON.stringify(this.test.eq))}` : "";
    const field = this.key === undefined ? "" : `.${this.key}`;
    return `${this.test?.not ? "!" : ""}${this.source}${field}${eq}`;
  }
  /**
   * 束縛は値ではない。`${b}` や "t" + b で文字列にすると、黙って "[object Object]" になるので、例外にする(W21)。
   * テキストは要素のただ 1 つの子に書き(<span>{x.bind.a}</span>)、組み合わせた値は defineDerived で作る
   */
  [Symbol.toPrimitive](): never {
    throw new Error(`${this.owner.id}: 束縛(${this.path})は値ではないので、文字列や数値にできません。テキストは <span>{x.bind.a}</span> のように要素のただ 1 つの子に書き、組み合わせた値は defineDerived で作ります`);
  }
  /**
   * 値が value と等しいか:`<DocView present={props.bind.kind.is("doc")} />`。
   * 相手に別の束縛を渡すこともできる(選択の印:`<li data-active={row.bind.id.is(state.bind.cursor)}>`)。
   * 相手の束縛が変わっても、描き直すのは、変わる前と後の値を持つ行だけ。
   */
  is(value: T | Binding<T>): Binding<boolean> {
    if (this.test) throw new Error(`${this.owner.id}: is(…) は束縛そのものに付けます(${this.key})`);
    if (value instanceof Binding) {
      if (value.owner !== this.owner) throw new Error(`${this.owner.id}: is(…) の相手に、別のスタンザの束縛は渡せません`);
      if (value.test) throw new Error(`${this.owner.id}: is(…) の相手に、比べた束縛(is / not)は渡せません`);
      return new Binding(this.owner, this.source, this.key, { not: false, bind: value });
    }
    return new Binding(this.owner, this.source, this.key, { not: false, eq: value });
  }
  /**
   * 値がオブジェクトなら、その欄への束縛:`props.bind.doc.bind.title`。場所は "n.doc.title" になる。
   * オブジェクトごと子に渡すときは、束縛そのもの(`doc={props.bind.doc}`)を渡す。
   */
  get bind(): FieldsOf<T> {
    if (this.test) throw new Error(`${this.owner.id}: 比べた束縛(is / not)の欄は読めません`);
    return new Proxy({}, {
      get: (_, field) => typeof field === "string" ? new Binding(this.owner, this.source, this.key === undefined ? field : `${this.key}.${field}`) : undefined,
    }) as never;
  }
  /**
   * 値が null / undefined でない間だけ、render が返した要素かスタンザを DOM ごと置く。render には、同じ場所を指し、型から null を外した束縛を渡す:
   * `{cur.bind.doc.present(doc => <DocEditor doc={doc} />)}`。render は定義のときに 1 回だけ呼ぶ
   */
  present(render: (value: Binding<NonNullable<T>>) => JSX.Element): JSX.Element {
    if (this.test) throw new Error(`${this.owner.id}: present(…) は束縛そのものに付けます(比べた束縛 ${this.path} には付けられません)`);
    if (typeof render !== "function") throw new TypeError(`${this.owner.id}: present には、束縛を受け取って要素かスタンザを返す関数を渡します(doc => <X doc={doc} />)`);
    const node = render(this as unknown as Binding<NonNullable<T>>) as { kind?: string; when?: unknown; island?: boolean } | null;
    const condition = new Binding<boolean>(this.owner, this.source, this.key, { not: false, set: true });
    if (node && node.kind === "place" && node.when === undefined) return { ...node, when: condition } as JSX.Element;
    if (node && node.kind === "element" && !node.island) return { kind: "when", condition, child: node } as unknown as JSX.Element;
    if (node && (node.kind === "when" || node.kind === "place")) throw new Error(`${this.owner.id}: present(…) が返す要素に present 属性は付けられません(条件は 1 つにします)`);
    throw new Error(`${this.owner.id}: present(…) の関数は、要素かスタンザを 1 つ返します(Island、一覧、文字列、配列は返せません)`);
  }
  /** 真偽を反転する:`hidden={props.bind.active.not()}` */
  not(): Binding<boolean> {
    return new Binding(this.owner, this.source, this.key, { ...this.test, not: !this.test?.not });
  }
}

/** 束縛の生の値に、is(…) / not() の比較を当てる。 */
export function applyTest(binding: { test?: { not: boolean; eq?: unknown; set?: true; bind?: unknown } }, raw: unknown, other?: unknown): unknown {
  const test = binding.test;
  if (!test) return raw;
  const value = test.set ? raw !== null && raw !== undefined : test.bind !== undefined ? raw === other : "eq" in test ? raw === test.eq : raw;
  return test.not ? !value : value;
}

/** オブジェクトの束縛の欄。unknown / any のときは何でも通す(Binding<unknown> に入れられるように) */
export type FieldsOf<T> = unknown extends T ? any
  : [NonNullable<T>] extends [object]
    // null / undefined を含むなら、欄も undefined になりうる(dig は途中の null で止まる)
    ? { readonly [K in keyof NonNullable<T>]-?: Binding<NonNullable<T>[K] | (null extends T ? undefined : never) | (undefined extends T ? undefined : never)> }
    : never;

/** 束縛の key("doc.title")で、値の中を下りる。 */
export function dig(root: unknown, key: string | undefined): unknown {
  if (key === undefined) return root;
  if (!key.includes(".")) return root === null || root === undefined ? undefined : (root as Record<string, unknown>)[key];
  let value = root;
  for (const field of key.split(".")) {
    if (value === null || value === undefined) return undefined;
    value = (value as Record<string, unknown>)[field];
  }
  return value;
}

/** Binding.path を読み戻す(ランタイムが使う)。 */
export interface ParsedPath { source: string; key: string | undefined; test?: { not: boolean; eq?: unknown; set?: true; bind?: string } }
export function parsePath(path: string): ParsedPath {
  const not = path.startsWith("!");
  let rest = not ? path.slice(1) : path;
  let test: { not: boolean; eq?: unknown; set?: true; bind?: string } | undefined = not ? { not } : undefined;
  const at = rest.indexOf("=");
  if (at >= 0) {
    const text = rest.slice(at + 1);
    test = text === "?" ? { not, set: true } : text.startsWith("@") ? { not, bind: text.slice(1) } : { not, eq: text === "undefined" ? undefined : JSON.parse(decodeURIComponent(text)) };
    rest = rest.slice(0, at);
  }
  const dot = rest.indexOf(".");
  if (dot === -1) return { source: rest, key: undefined, test };
  return { source: rest.slice(0, dot), key: rest.slice(dot + 1), test };
}

/**
 * 操作への参照。via が "action" なら自分の defineState のアクション、"need" なら置き場所で受け取った props の関数、
 * "store" なら defineStore したストアのアクション(name は "番号.名前")。
 */
/** 宣言したイベントの扱い(ActionRef.on)。どちらも既定は false */
export interface EventOptions {
  /** 操作の前に event.preventDefault() する(<form onSubmit> の遷移、リンクの移動を止める) */
  prevent?: boolean;
  /** 操作の後も、外側の要素に宣言した同じ種類のイベントへ配り続ける。既定では、いちばん内側の宣言だけが動く */
  bubble?: boolean;
}

export class ActionRef<Args extends unknown[] = unknown[]> {
  declare readonly __args?: Args;
  readonly owner: Def;
  readonly name: string;
  readonly arg: ArgSpec | undefined;
  readonly via: "action" | "need" | "store";
  readonly options: Readonly<EventOptions> | undefined;
  constructor(owner: Def, name: string, arg?: ArgSpec, via: "action" | "need" | "store" = "action", options?: Readonly<EventOptions>) {
    this.owner = owner; this.name = name; this.arg = arg; this.via = via; this.options = options;
  }
  /**
   * イベントの扱いを付けた変種を作る。定義関数の中で作り、マークアップのイベントに書く。
   * `const submit = actions.save.on({ prevent: true })` → `<form onSubmit={submit}>`。`.with(…)` と組み合わせられる(順は問わない)。
   * 扱いはイベントを宣言した要素で効く。子に props で渡すことはできない(子の側で .on する)
   */
  on(options: EventOptions): ActionRef<Args> {
    if (this.options) throw new Error(`${this.owner.id}: 操作 ${this.name} にはもう .on でイベントの扱いを付けています`);
    if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError(`${this.owner.id}: ${this.name}.on には { prevent, bubble } を渡します`);
    for (const [key, value] of Object.entries(options)) {
      if (key !== "prevent" && key !== "bubble") throw new TypeError(`${this.owner.id}: ${this.name}.on に書けるのは prevent と bubble です(${key} は書けません)`);
      if (typeof value !== "boolean") throw new TypeError(`${this.owner.id}: ${this.name}.on の ${key} には真偽値を渡します`);
    }
    return new ActionRef(this.owner, this.name, this.arg, this.via, Object.freeze({ ...options }));
  }
  /**
   * 引数を 1 つ取る操作に、値を渡す。値はイベントのときに引く。
   * - 束縛:`onClick={actions.select.with(row.bind.id)}`
   * - 名前付きの値:`onClick={actions.open.with({ id: row.bind.id, mode: "pin" })}`。欄ごとに束縛か定数(文字列、数値、真偽値、null)を書き、
   *   操作は 1 つのオブジェクトで受け取る(`open: (st, { id, mode }) => …`)。複数の値の要る操作はこの形にする
   */
  with<T>(this: ActionRef<[T]>, arg: Binding<T> | NamedArg<T>): ActionRef<[]> {
    if (this.arg) throw new Error(`${this.owner.id}: 操作 ${this.name} にはもう引数を渡しています`);
    if (!(arg instanceof Binding)) {
      if (!arg || typeof arg !== "object" || Array.isArray(arg)) throw new TypeError(`${this.owner.id}: ${this.name}.with には束縛か、欄ごとの値のオブジェクトを渡します`);
      for (const [key, value] of Object.entries(arg)) {
        if (value instanceof Binding || value === null || ["string", "number", "boolean"].includes(typeof value)) continue;
        throw new TypeError(`${this.owner.id}: ${this.name}.with の ${key} に書けるのは、束縛か、文字列・数値・真偽値・null です`);
      }
    }
    return new ActionRef(this.owner, this.name, arg as ArgSpec, this.via, this.options);
  }
  /** data-on と data-stanza-needs に書く名前。依存の関数は @、ストアのアクションは ^ を付ける */
  get target() { return this.via === "need" ? `@${this.name}` : this.via === "store" ? `^${this.name}` : this.name; }
}

/** 名前付きの引数:欄ごとに、同じ型の束縛か定数。 */
export type NamedArg<T> = T extends object
  ? { readonly [K in keyof T]: Binding<T[K]> | Extract<T[K], string | number | boolean | null> }
  : never;
/** 操作に渡す引数:束縛か、欄ごとの束縛と定数 */
export type ArgSpec = Binding | { readonly [key: string]: Binding | string | number | boolean | null };

/** 引数に含まれる束縛(描くときに、使える場所かを確かめる) */
export function argBindings(arg: ArgSpec): Binding[] {
  return arg instanceof Binding ? [arg] : Object.values(arg).filter((v): v is Binding => v instanceof Binding);
}

/**
 * data-on と data-stanza-needs に書く引数。束縛は場所("r0.id")のまま、名前付きの値は
 * {"欄": {"b": 場所} | {"v": 定数}} の JSON を URI の形にする("%7B" で始まる。空白を含まない)。
 */
export function argPath(arg: ArgSpec): string {
  if (arg instanceof Binding) return arg.path;
  const spec: Record<string, { b: string } | { v: unknown }> = {};
  for (const [key, value] of Object.entries(arg)) spec[key] = value instanceof Binding ? { b: value.path } : { v: value };
  return encodeURIComponent(JSON.stringify(spec));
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
 * `const body = defineRef(Island)`、`<Island ref={body} />` と書き、connect で `use(body)` すると生の要素を受け取る。
 * 中にはランタイムが何も描かず(束縛・イベント・子を書けない)、開発時の見張りも入らない。
 */
export const ISLAND = Symbol("poetic.stanza.island");
/** 島の属性。書けるのは ref と、束縛でない値(class、contenteditable、aria-* など)だけ */
export interface IslandProps {
  ref: IslandRef;
  children?: never;
  [attribute: string]: string | number | boolean | undefined | IslandRef;
}
/**
 * 島の生の要素。HTML を文字列で書き込む口(innerHTML、outerHTML、insertAdjacentHTML、setHTMLUnsafe)は型から外し、
 * innerHTML と outerHTML は読み取り専用にする。書き込みは TrustedHTML だけを受け取る setTrustedHTML に集める。
 * 型で止められるのは、この型を通した書き込みだけ。document.querySelector などで取った生の DOM には効かない。
 */
export type IslandElement =
  & Omit<HTMLElement, "innerHTML" | "outerHTML" | "insertAdjacentHTML" | "setHTMLUnsafe">
  & {
    readonly innerHTML: string;
    readonly outerHTML: string;
    /** 島の中身を、ポリシーを通った HTML に入れ替える */
    setTrustedHTML(html: TrustedHTML): void;
  };
export type IslandRef = RefMarker<"island"> & Live<IslandElement>;
export const Island = Object.assign(
  (_props: IslandProps): never => { throw new Error("Island は view の中に <Island ref={…} /> と書きます"); },
  { [ISLAND]: true as const },
);

// ---- 差し込み口 ----

/**
 * 差し込み口:置き場所で渡された children を描く位置。`<Panel title="…">中身</Panel>` と置かれたスタンザが、自分の html に `<Slot />` と書く。
 * 中身の持ち主は書いた側(置いた親)。中の束縛・イベント・ref・置いたスタンザは、すべて親のものになる。
 */
export const SLOT = Symbol("poetic.stanza.slot");
export interface SlotProps {
  /** 差し込み口の要素(<div data-slot>)のクラス。中身の並べ方は、置かれた側がこの要素に書く */
  class?: string;
  children?: never;
}
export const Slot = Object.assign(
  (_props: SlotProps): never => { throw new Error("Slot は view の中に <Slot /> と書きます"); },
  { [SLOT]: true as const },
);

// ---- ストア ----

/**
 * ストアの契約:フォリオが提供し、どの深さのスタンザでも defineStore で読む、文書に 1 つの状態と操作。
 * チャネルと同じく、型と名前だけをファイルに置く(`editor.store.ts`)。値は持たない。
 *
 * ```ts
 * export const editorStore = createStore<{ activeId: string | null }, { open(id: string): void; save(): void }>("editor");
 * ```
 */
export class StoreContract<S extends object = object, A extends StoreActions<A> = any> {
  declare readonly __state?: S;
  declare readonly __actions?: A;
  readonly name: string;
  constructor(name: string) { this.name = name; }
  /**
   * ストアを提供する(フォリオの stores 欄に並べる)。状態の型と、アクションの引数の型が契約と合わなければ型エラー。
   * - フォリオの状態とアクション:`stores: [editorStore.from(state, actions)]`
   * - 外の変わる値(LiveValue:既存のコードが持つ状態)と、契約の名前ごとの関数:`editorStore.from(app.editorLive, { open: id => app.open(id), save: () => app.save() })`
   */
  from(state: StateHandle<S>, actions: { readonly [K in keyof A]: ActionRef<Parameters<A[K]>> }): StoreProvide;
  from(source: LiveValue<S>, actions: A): StoreProvide;
  from(state: unknown, actions: unknown): StoreProvide {
    return new StoreProvide(this as StoreContract, state, actions);
  }
}
/** ストアのアクションの形:欄ごとに、引数を受け取り何も返さない関数(状態はアクションが変える)。interface でも書ける */
export type StoreActions<A = any> = { readonly [K in keyof A]: (...args: any[]) => void };

export function createStore<S extends object, A extends StoreActions<A>>(name: string): StoreContract<S, A> {
  if (typeof name !== "string" || !/^[a-zA-Z][\w-]*$/.test(name)) throw new TypeError(`ストアの名前は英数字とハイフンにします(createStore("editor"))`);
  return new StoreContract<S, A>(name);
}

/**
 * 命令の契約。型と名前だけを持ち、ファイルに置いて送る側と受ける側が import する(ストアやチャネルと同じ)。
 * 命令は一度きりの出来事で、状態には残らない。送ると、いま受けているスタンザの関数がその場で呼ばれる。
 * 宛先は受ける側が決める(「自分がアクティブなら実行する」)。
 *
 * ```ts
 * export const bold = createCommand("bold");
 * export const jump = createCommand<{ line: number }>("jump");
 * ```
 */
export class CommandContract<A = void> {
  declare readonly __arg?: (arg: A) => void;
  readonly name: string;
  constructor(name: string) { this.name = name; }
}

export function createCommand<A = void>(name: string): CommandContract<A> {
  if (typeof name !== "string" || !/^[a-zA-Z][\w-]*$/.test(name)) throw new TypeError(`命令の名前は英数字とハイフンにします(createCommand("bold"))`);
  return new CommandContract<A>(name);
}

/** connect で use(command) すると受け取る実体 */
export interface CommandLive<A> {
  /** 命令を送る。受けているスタンザの関数を、受けた順にその場で呼ぶ(受け手がなければ何もしない) */
  send(...args: TaskArgs<A>): void;
  /** 命令を受ける。connect の signal で外れる(signal は必須) */
  handle(fn: (arg: A) => void, options: { signal: AbortSignal }): () => void;
}
/** defineCommand の戻り値 */
export type CommandHandle<A> = Live<CommandLive<A>> & {
  readonly kind: "command";
  /** マークアップに書く送信:`onClick={bold.send}`、引数があれば `onClick={jump.send.with({ line: row.bind.line })}` */
  readonly send: ActionRef<TaskArgs<A>>;
};

/** フォリオの stores 欄に並べる、ストアの提供。 */
export class StoreProvide {
  readonly store: StoreContract;
  readonly state: unknown;
  readonly actions: unknown;
  constructor(store: StoreContract, state: unknown, actions: unknown) { this.store = store; this.state = state; this.actions = actions; }
}

/** connect で use(store) すると受け取る実体。読むだけの状態と、呼べるアクション */
export interface StoreLive<S, A> extends StateView<S> {
  readonly actions: A;
}

/** defineStore の戻り値。自分の状態と同じく、束縛・一覧・派生の元・操作に使える */
export type StoreHandle<S extends object, A extends StoreActions<A>> = Live<StoreLive<S, A>> & {
  readonly kind: "store";
  readonly bind: { readonly [K in keyof S]-?: Binding<S[K]> };
  readonly actions: { readonly [K in keyof A]: ActionRef<Parameters<A[K]>> };
};

// ---- ハンドル ----

/**
 * 状態の実体。読むだけ:状態を変えられるのは、defineState で一緒に宣言したアクションだけ。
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

/** 非同期の操作の状態。ランタイムが書き、`task.bind.pending` などで読む */
export interface TaskStatus {
  /** 実行中か */
  readonly pending: boolean;
  /** 最後の実行が失敗したときの知らせ(成功したら null) */
  readonly error: string | null;
}
/** 実行の引数。引数のない操作は run() */
type TaskArgs<A> = [A] extends [void] ? [] : [A];
/** connect で use(task) すると受け取る実体。run は終わったら(取り消された・捨てられたときも)解決する */
export interface TaskLive<A> extends StateView<TaskStatus> {
  run(...args: TaskArgs<A>): Promise<void>;
}
export type TaskHandle<A> = Live<TaskLive<A>> & {
  readonly kind: "task";
  readonly bind: { readonly [K in keyof TaskStatus]: Binding<TaskStatus[K]> };
  /** マークアップに書く操作:`onClick={save.run}`、引数があれば `onClick={load.run.with(row.bind.id)}` */
  readonly run: ActionRef<TaskArgs<A>>;
};
/**
 * 実行中にもう一度呼ばれたとき:
 * - replace:前の実行を取り消し(signal を中断し、結果を捨てる)、新しく始める。検索や文書の読み込み
 * - queue:前の実行が終わってから始める。保存の待ち行列
 * - drop:新しい呼び出しを捨てる。二重送信の防止
 */
export type TaskMode = "replace" | "queue" | "drop";
export interface TaskOptions<R> {
  mode?: TaskMode;
  /** 成功したら、結果をこの操作に渡す(自分のアクションか、受け取った関数) */
  done?: ActionRef<[R]>;
  /** 失敗したら、知らせ(文字列)をこの操作に渡す */
  fail?: ActionRef<[string]>;
}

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
  /**
   * 書けるのは、利用者が編集する値を持つ欄だけ。type が checkbox / radio / hidden / button / submit / reset / image / file のときは、
   * 書くと例外(value は JSX の属性に書き、変わる値は状態から束縛する)。type は型で区別できないので、実行時に確かめる
   */
  value: string;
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
/** defineRef の戻り値。JSX の ref に書き、connect で use(ref) すると要素の取っ手になる。 */
export type RefHandle<T extends string> = RefMarker<T> & Live<HandleOf<ElementOf<T>>>;

/**
 * 置き場所で受け取る依存。connect で use(props) すると実体になる。
 * 関数の依存は、マークアップでも操作として書ける(onClick={props.select.with(props.bind.path)}、<Child select={props.select} />)。
 */
export type PropsHandle<T> = Live<T> & { readonly kind: "needs" } & {
  readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? K : never]: T[K] extends (...args: infer P) => unknown ? ActionRef<P> : never;
} & {
  /** 置き場所で受け取った値への束縛:`<span>{props.bind.title}</span>`。親が束縛を渡していれば、親の描き直しで変わる */
  readonly bind: { readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? never : K]-?: Binding<T[K]> };
};

/**
 * 状態または props から計算した値。`view.bind.x` で束縛する(テキスト、属性、条件、.with の引数)。
 * connect で use(view) すると get() と subscribe()。subscribe は、描き直した後に値が(浅く比べて)変わったときに呼ばれる。
 */
export type DeriveHandle<D> = Live<StateView<D>> & {
  readonly bind: { readonly [K in keyof D]-?: Binding<D[K]> };
};

/** 一覧の行。`row.value` は項目全体、`row.bind.x` は項目の欄への束縛。 */
export interface RowHandle<I> {
  readonly value: Binding<I>;
  readonly bind: { readonly [K in keyof I]-?: Binding<I[K]> };
}

/** connect で一覧の行を引く。行の要素は data-key で、行の中の ref は ref(key, refs.x) で。 */
export interface RowsLive {
  /** 行の根の要素 */
  element(key: string): ElementHandle | undefined;
  /** 行の中の ref の要素 */
  /** 行の中の島:生の要素 */
  ref(key: string, ref: IslandRef): IslandElement | undefined;
  ref<T extends string>(key: string, ref: RefMarker<T>): HandleOf<ElementOf<T>> | undefined;
  /** イベントが起きた行のキー。ref を渡すと、その ref の中で起きたときだけ */
  keyOf(event: Event, ref?: RefMarker): string | undefined;
}

/** 一覧の宣言。`rows.map(row => <li>…</li>)` で行のマークアップを書く。 */
export type EachHandle<I> = Live<RowsLive> & {
  map(row: (row: RowHandle<I>) => JSX.Element): JSX.Element;
};

/**
 * 置き場所の JSX で、子の props に渡せる値。どれも名前で指せるので、ビルドが HTML に書き出せる。
 * - 関数 → 親のアクション(actions.x。.with(…) で引数を束縛してもよい)
 * - 読むだけの状態(StateView)→ 親の状態のハンドル
 * - 文字列・数値・真偽値 → そのままか、親の束縛(子は props.bind.x で読み、親の描き直しで変わる)
 */
type NeedsProps<N> = { [K in keyof N]: SourceOf<N[K]> };
/** 関数内で使うハンドルを、JSX の配置で渡す属性の型に戻す。 */
export type PlacementProps<P> = P extends { readonly kind: "needs" } & Live<infer N>
  ? NeedsProps<N> & { children?: JSX.Element; present?: Binding<boolean> | boolean }
  : never;
type SourceOf<T> =
  [T] extends [(...args: infer P) => unknown] ? ActionRef<P>
  : [T] extends [StateView<infer S extends object>] ? StateHandle<S>
  : [T] extends [string | number | boolean | null | undefined] ? T | Binding<T>
  // オブジェクトは親の束縛で渡す(doc={row.bind.doc})
  : Binding<T>;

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
  /**
   * 島の生の要素を、HTMLElement を受け取る外のライブラリ(`new EditorView({ parent })`、地図など)に渡す出口。
   * IslandElement の型の守り(HTML の書き込みは setTrustedHTML だけ)はここで終わり、中で何を書くかはライブラリが受け持つ。
   * 島の中なので、書いても開発中の見張りは数えない
   */
  unsafeElement(island: IslandElement): HTMLElement;
}


// 道具(defineState など)は React のフックではない。poetic から import し、定義関数が動くとき(1 回だけ)に宣言する。
// 宣言したハンドルを connect の中で use(xx) すると、インスタンスごとの実体になる。
// 状態・派生・一覧・ref は宣言した順に番号が付き、ビルドとブラウザで同じ順に宣言されることを前提にする。

/** 定義関数の中で呼ぶ道具の型。`import { defineState, defineRef } from "poetic"` */
export interface StanzaTools {
  /**
   * 状態と、それを変えるアクションを組で宣言する。アクションは (state, ...args) => 新しい state の純粋な関数。
   * 状態を変えられるのはアクションだけ(use(state) は読むだけ)。
   */
  defineState<S extends object, F extends Record<string, (state: S, ...args: any[]) => S>>(initial: S, actions: F): readonly [StateHandle<S>, ActionsHandle<F>];
  /** 要素への参照。タグ名が型になる。名前は宣言した順に付く */
  defineRef<T extends Tag>(tag: T): RefHandle<T>;
  /** 島への参照:`const body = defineRef(Island)`、`<Island ref={body} />`。use(body) は生の要素(中はランタイムの外) */
  defineRef(island: typeof Island): IslandRef;
  /** 状態から値を計算する。描画のたびに計算し直す。 */
  defineDerived<S extends object, D extends object>(state: StateHandle<S>, fn: (state: S) => D): DeriveHandle<D>;
  /** 置き場所で受け取った値から計算する(親の束縛が変われば計算し直す) */
  defineDerived<T, D extends object>(props: PropsHandle<T>, fn: (props: T) => D): DeriveHandle<D>;
  /** ストアの値から計算する(ストアが変われば計算し直す) */
  defineDerived<S extends object, D extends object>(store: StoreHandle<S, any>, fn: (state: S) => D): DeriveHandle<D>;
  /** 状態から一覧の項目を作る。key は行の同一性で、並べ替えても同じ要素が使い回される。 */
  defineEach<S extends object, I extends object>(state: StateHandle<S>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** 置き場所で受け取った値から一覧を作る */
  defineEach<T, I extends object>(props: PropsHandle<T>, items: (props: T) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** ストアの値から一覧を作る */
  defineEach<S extends object, I extends object>(store: StoreHandle<S, any>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /**
   * 大域の名前(`@keyframes`、`@property`、`@font-face` の `font-family`)に使う、ほかのスタンザと衝突しない名前を返す。
   * `defineName("spin")` は "spin-3" のような文字列で、css`@keyframes ${spin} { … } .x { animation: ${spin} 1s; }` と埋め込む。
   * `@property` はカスタムプロパティ名なので `--${prop}` と書く。
   * スタンザの style にこれらを書くときは、defineName の名前を使う(直書きはビルドエラー)。名前は CSS のためのもので、状態の保存などには使わない。
   */
  defineName(label: string): string;
  /**
   * 非同期の操作を宣言する。fn は非同期の処理(保存、読み込み、IPC)で、結果は done の操作で状態に入れる。
   * 状態を変えるのはアクションだけなので、fn は状態を書かない。実行中か・失敗かは `task.bind.pending` / `task.bind.error` で読む。
   * 同時に呼ばれたときの扱いは mode(既定は replace)。スタンザが外れたら signal が中断される。
   */
  defineTask<A = void, R = void>(fn: (arg: A, context: { signal: AbortSignal }) => Promise<R> | R, options?: TaskOptions<R>): TaskHandle<A>;
  /**
   * フォリオが提供するストアを読む。`editor.bind.x` で束縛し、`editor.actions.save` で操作する。
   * 間のスタンザは何も中継しない。ストアが変わると、defineStore したスタンザを描き直す
   */
  defineStore<S extends object, A extends StoreActions<A>>(store: StoreContract<S, A>): StoreHandle<S, A>;
  /**
   * 命令(createCommand の契約)を送る・受ける欄を定義する。送るのはマークアップの `onClick={bold.send}` か
   * connect の `use(bold).send()`、受けるのは connect の `use(bold).handle(fn, { signal })`
   */
  defineCommand<A>(command: CommandContract<A>): CommandHandle<A>;
}

declare const STYLE: unique symbol;
/** css`…` が返す CSS。定義の style 欄に書く */
export type StyleSheet = string & { readonly [STYLE]: true };

/** css.island`…` が返す、島の中身に向けた CSS。定義の style 欄に、css`…` と並べて書く */
export class IslandSheet {
  declare private readonly brand: never;
  readonly text: string;
  /** @internal */
  constructor(text: string) { this.text = text; Object.freeze(this); }
}

/** style 欄に書けるもの:1 つか、並べたもの */
export type Style = StyleSheet | IslandSheet | readonly (StyleSheet | IslandSheet)[];

export interface CssTag {
  /**
   * CSS を書く。生の文字列を使う(CSS のエスケープ "\2014" を保つ)。定義の style 欄に渡すと、自分の領域にだけ効く。
   * レイヤー poetic に入るので、導入先の CSS(レイヤーの外)が上書きできる。状態も文脈も持たない、ただの関数。
   */
  (strings: TemplateStringsArray, ...values: (string | number)[]): StyleSheet;
  /**
   * 島(外のライブラリが中身を作る領域)の中身に向けた CSS。島の要素の下に入れ子にして、レイヤーの外に置くので、
   * ライブラリが挿す CSS と詳細度で勝負できる。セレクタは島の中の要素を指し、島の要素そのものは & で指す。:scope は書けない。
   * `style: [css`…`, css.island`.cm-scroller { line-height: 1.6; }`]`
   */
  island(strings: TemplateStringsArray, ...values: (string | number)[]): IslandSheet;
}

export const css: CssTag = Object.assign(
  (strings: TemplateStringsArray, ...values: (string | number)[]) => String.raw(strings, ...values) as StyleSheet,
  { island: (strings: TemplateStringsArray, ...values: (string | number)[]) => new IslandSheet(String.raw(strings, ...values)) },
);

declare const VIEW: unique symbol;
/** html(…) が返すマークアップの木。定義の view 欄に書く */
export type View = JSX.Element & { readonly [VIEW]: true };

/**
 * マークアップを view 欄に渡す印。何もせず、受け取った木をそのまま返す(css`…` と同じく、ビルドが見分けるための名前)。
 * 木は定義関数の中で評価され、定義の時点で確定する。
 */
export function html(tree: JSX.Element): View {
  return tree as View;
}

/** スタンザの定義関数が返すもの。欄はどれも 1 つずつ */
export interface StanzaDefinition {
  /** マークアップ:`view: html(<div>…</div>)`。根の要素を 1 つ。定義の時点で確定する */
  view: View;
  /** 自分の領域にだけ効く CSS。島の中身に向けた css.island`…` と並べるときは配列にする */
  style?: Style;
  /** ブラウザでの命令的な処理。インスタンスごとに、最初の描画の後に呼ばれる */
  connect?: (tools: ConnectTools) => void;
  /**
   * フォリオ(`folio(…)`)だけの欄。スタンザに書くと型エラーにする
   * (返したオブジェクトの余分な欄は TypeScript が検査しないので、never で塞ぐ)
   */
  channels?: never;
  stores?: never;
}

/**
 * フォリオの定義関数が返すもの(`folio(…)`)。view の根は既存の <html> か <body> で、
 * スタンザの欄に加えて、文書全体に効く欄を書ける。
 */
export interface FolioDefinition extends Omit<StanzaDefinition, "channels" | "stores" | "view"> {
  /**
   * 引き継ぐ根(<html> / <body>)と、そこに足す中身:`view: html(<body><Sidebar /></body>)`。createRoot(App, document.body) で起動する。
   * 書かなければ、根を持たない「置き場所だけのフォリオ」になり、createRoot(App) で起動して handle.mount で置く
   */
  view?: View;
  /** 状態を共有チャネルに写す:`channels: [layout.from(state, st => ({ … }))]`。<html> の data-* と CSS 変数になる */
  channels?: readonly ChannelWrite[];
  /** 状態とアクションをストアとして提供する:`stores: [editorStore.from(state, actions)]`。どの深さのスタンザも defineStore で読める */
  stores?: readonly StoreProvide[];
}

/** 置き場所の JSX に書けるスタンザ。`stanza(…)` が返す。N は受け取る props の型(mount の型に使う) */
export type StanzaComponent<P, N = unknown> = ((props: P) => never) & { readonly [DEF]: Def; readonly __needs?: N };

/** フォリオの根に書けるタグ。既存の要素を引き継ぎ、作らない */
export const ROOT_TAGS = ["html", "body"] as const;
export type RootTag = typeof ROOT_TAGS[number];

declare const FOLIO: unique symbol;
/** フォリオ。`folio(…)` が返し、createRoot だけが受け取る。関数ではないので JSX に置けない(型エラー) */
export type FolioComponent = { readonly [DEF]: Def; readonly [FOLIO]: true };

// ---- 定義の中身(内部) ----

export interface WriteEntry {
  channel: ChannelValue<Shape>;
  /** 写す元:フォリオの defineState の番号か、外の変わる値(LiveValue) */
  source: { state: number } | { live: LiveValue<unknown> };
  map: (state: any) => Record<string, unknown>;
}

/**
 * 外から渡す、変わる値:get でいまの値を読み、subscribe で変化を知らせる(StateView と同じ形)。
 * subscribe は options.signal の中断で外れるのが望ましい。解除関数を返せば、ランタイムが中断のときにそれも 1 回だけ呼ぶ
 * (signal を見ないアダプタでも漏れない)。何も返さなくてもよい
 */
export interface LiveValue<T> {
  get(): T;
  subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }): (() => void) | void;
}

export const isLive = (value: unknown): value is LiveValue<unknown> =>
  typeof value === "object" && value !== null && typeof (value as LiveValue<unknown>).get === "function" && typeof (value as LiveValue<unknown>).subscribe === "function";

/** 一覧と派生の値の出どころ。自分の状態の番号か、受け取った props か、ストア("s" と番号)。 */
export type Source = number | "needs" | `s${number}`;

export interface Def {
  /** 文書の中での ID。createRoot と mount で、出会った順に振る(collectDefs) */
  id: string;
  /** root:folio(…) で定義したフォリオ(createRoot に渡す) */
  readonly kind: "stanza" | "folio";
  states: { initial: object }[];
  actions: { state: number; fns: Record<string, (state: any, ...args: any[]) => any> }[];
  refs: Record<string, string>;
  needs: boolean;
  writes: WriteEntry[];
  eaches: { state: Source; items: (state: any) => readonly object[]; key: (item: any) => string }[];
  derives: { state: Source; fn: (state: any) => object }[];
  tree?: JSX.Element;
  css: string[];
  /** css.island`…` の CSS。島の要素の下に入れ子にし、レイヤーの外に置く */
  islandCss: string[];
  /** defineName が返した名前。大域の at-rule に使ってよい名前 */
  names: string[];
  /** defineTask の宣言。state は状態(TaskStatus)の番号。操作の名前は $task<番号> */
  tasks: { state: number; fn: (arg: any, context: { signal: AbortSignal }) => unknown; mode: TaskMode; done?: string; fail?: string }[];
  connects: ((tools: ConnectTools) => void)[];
  /** defineStore したストア(番号は束縛の場所 "s0" の番号) */
  stores: StoreContract[];
  /** defineCommand した命令(番号は操作の名前 $cmd<番号>) */
  commands: CommandContract<any>[];
  /** フォリオが stores 欄で提供したストア。元は自分の defineState の番号か、外の変わる値と関数のアクション */
  provides: { store: StoreContract; source: { state: number; actions: number } | { live: LiveValue<object>; actions: Readonly<Record<string, (...args: any[]) => void>> } }[];
}

/** 定義関数を、初めて使われるときに動かす(スタンザが自分自身を html に置けるように)。 */
const pending = new WeakMap<Def, () => void>();

export function ensureDefined(def: Def): Def {
  const run = pending.get(def);
  if (run) {
    pending.delete(def);
    // 定義関数が投げたら、次に使われたときも同じ例外にする(未完成の定義を黙って返さない)
    try { run(); } catch (error) { pending.set(def, () => { throw error; }); throw error; }
  }
  return def;
}

/**
 * ページから置き場所を辿り、出会った順に定義へ ID を振る。ビルドとブラウザで同じ順になるので、
 * HTML の data-stanza から定義を引ける。同じ定義を別のページで使えば、ページごとに振り直す。
 */
export function collectDefs(start: Def, ids = new Map<string, Def>()): Map<string, Def> {
  // 既に ID を振った定義(先に mount したものなど)はそのまま使い、新しい定義にだけ続きの番号を振る
  const seen = new Set<Def>(ids.values());
  const visit = (def: Def) => {
    if (seen.has(def)) return;
    seen.add(def);
    // ID を振る前に定義関数を動かす(投げた定義に ID を振って登録すると、次に使われたとき未完成のまま通ってしまう)
    const tree = ensureDefined(def).tree;
    def.id = String(ids.size);
    ids.set(def.id, def);
    walkPlacements(tree, visit);
  };
  visit(start);
  return ids;
}

/** start と、そこから置き場所を辿って届く定義。 */
export function reachableDefs(start: Def): Set<Def> {
  const seen = new Set<Def>();
  const visit = (def: Def) => {
    if (seen.has(def)) return;
    seen.add(def);
    walkPlacements(ensureDefined(def).tree, visit);
  };
  visit(start);
  return seen;
}

function walkPlacements(child: unknown, visit: (def: Def) => void): void {
  if (!child || typeof child !== "object") return;
  if (Array.isArray(child)) { for (const c of child) walkPlacements(c, visit); return; }
  const node = child as { kind?: string; children?: unknown; stanza?: unknown; row?: unknown; child?: unknown };
  if (node.kind === "place") { visit(defOf(node.stanza, false)); walkPlacements(node.children, visit); }
  else if (node.kind === "element") walkPlacements(node.children, visit);
  else if (node.kind === "each") walkPlacements(node.row, visit);
  else if (node.kind === "when") walkPlacements(node.child, visit);
}

// ハンドルが内部に持つ情報
export const HANDLE = Symbol("poetic.stanza.handle");
export type HandleInfo =
  | { kind: "state"; owner: Def; index: number }
  | { kind: "actions"; owner: Def; index: number }
  | { kind: "ref"; owner: Def; name: string }
  | { kind: "needs"; owner: Def }
  | { kind: "each"; owner: Def; index: number }
  | { kind: "derive"; owner: Def; index: number }
  | { kind: "task"; owner: Def; index: number }
  | { kind: "store"; owner: Def; index: number }
  | { kind: "command"; owner: Def; index: number };


function createProps(def: Def): PropsHandle<unknown> {
  def.needs = true;
  const info = { kind: "needs", owner: def };
  const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, "n", key) : undefined });
  // props.x は、受け取った関数をマークアップで呼ぶための参照
  return new Proxy({ kind: "needs" }, {
    get: (target, key) => key === HANDLE ? info : typeof key === "symbol" || key === "kind" ? (target as Record<string | symbol, unknown>)[key]
      : key === "bind" ? bind : new ActionRef(def, key, undefined, "need"),
  }) as never;
}


/**
 * いま動いている定義関数の道具(入れ子で動くことがあるので積む)。道具は、いちばん上の定義に宣言する。
 * 定義関数は初めて使われるときに同期的に 1 回だけ動くので、React のフックと同じく、呼び出しの文脈から持ち主が決まる
 */
const defining: StanzaTools[] = [];

function toolsFor(name: keyof StanzaTools): StanzaTools {
  const tools = defining.at(-1);
  if (!tools) throw new Error(`${name} は定義関数の中で、同期的に呼びます(stanza(() => { const … = ${name}(…); return { view }; }))。connect の中やモジュールの最上位、定義関数が return した後には呼べません`);
  return tools;
}

/** 定義関数を、道具の持ち主を def にして動かす */
function withTools<T>(def: Def, run: () => T): T {
  defining.push(createTools(def));
  try { return run(); } finally { defining.pop(); }
}

export const defineState: StanzaTools["defineState"] = (initial, actions) => toolsFor("defineState").defineState(initial, actions);
export const defineRef = ((tag: never) => toolsFor("defineRef").defineRef(tag)) as StanzaTools["defineRef"];
export const defineDerived = ((source: never, fn: never) => toolsFor("defineDerived").defineDerived(source, fn)) as StanzaTools["defineDerived"];
export const defineEach = ((source: never, items: never, key: never) => toolsFor("defineEach").defineEach(source, items, key)) as StanzaTools["defineEach"];
export const defineName: StanzaTools["defineName"] = label => toolsFor("defineName").defineName(label);
export const defineTask: StanzaTools["defineTask"] = (fn, options) => toolsFor("defineTask").defineTask(fn, options);
export const defineStore: StanzaTools["defineStore"] = store => toolsFor("defineStore").defineStore(store);
export const defineCommand: StanzaTools["defineCommand"] = command => toolsFor("defineCommand").defineCommand(command);

/** defineName の通し番号。定義関数が動く順に振るので、スタンザの ID(ページごと)とは別に、プロセスの中で一意 */
let nameSerial = 0;

function createTools(def: Def) {
  function defineState(initial: object, fns: Record<string, (s: any, ...a: any[]) => any>) {
    if (!fns || typeof fns !== "object") throw new TypeError(`${def.id}: defineState には初期値とアクションを渡します:defineState(initial, { name: (state, …) => next })`);
    if (typeof initial !== "object" || initial === null) throw new TypeError(`${def.id}: defineState には初期値のオブジェクトとアクションを渡します:defineState({ open: false }, { … })`);
    const index = def.states.push({ initial: structuredClone(initial) }) - 1;
    const bind = new Proxy({}, {
      get: (_, key) => {
        if (typeof key !== "string") return undefined;
        if (!Object.hasOwn(initial, key)) throw new TypeError(`${def.id}: 状態にキー ${key} はありません`);
        return new Binding(def, String(index), key);
      },
    });
    const state = { kind: "state", bind, [HANDLE]: { kind: "state", owner: def, index } };
    const actionIndex = def.actions.push({ state: index, fns }) - 1;
    const actions: Record<string | symbol, unknown> = { [HANDLE]: { kind: "actions", owner: def, index: actionIndex } };
    // 名前は "番号.名前"。defineState を複数書いて同じ名前のアクションがあっても、自分の状態につながる
    for (const name of Object.keys(fns)) actions[name] = new ActionRef(def, `${actionIndex}.${name}`);
    return [state, actions] as const;
  }

  function defineRef(tag: unknown) {
    if (typeof tag !== "string" && tag !== Island) throw new Error(`${def.id}: defineRef にはタグ名か Island を渡します(defineRef("button"))`);
    const name = String(Object.keys(def.refs).length);   // 宣言した順の番号(data-ref に書く)
    const resolved = tag === Island ? "island" : tag as string;
    def.refs[name] = resolved;
    const marker = new RefMarker(def, name, resolved);
    Object.defineProperty(marker, HANDLE, { value: { kind: "ref", owner: def, name } });
    return marker;
  }

  /** ハンドル(状態または props)から、一覧と派生の値の出どころを決める */
  function sourceOf(handle: unknown, tool: string): Source {
    const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (!info) throw new TypeError(`${def.id}: ${tool} には状態か props のハンドルを渡します`);
    if (info.owner !== def) throw new Error(`${def.id}: 別のスタンザ(${info.owner.id})のハンドルです`);
    if (info.kind === "state") return info.index;
    if (info.kind === "needs") return "needs";
    if (info.kind === "store") return `s${info.index}`;
    throw new TypeError(`${def.id}: ${tool} に ${info.kind} のハンドルは渡せません`);
  }

  function defineEach(source: StateHandle<object>, items: (s: any) => readonly object[], key: (item: any) => string) {
    const from = sourceOf(source, "defineEach");
    const index = def.eaches.push({ state: from, items, key }) - 1;
    const value = new Binding<object>(def, `r${index}`);
    const bind = value.bind;
    let mapped = false;
    return {
      map(row: (row: RowHandle<object>) => unknown) {
        // 1 つの defineEach は 1 か所に描く。2 か所に描くと、行の要素(element / ref)がどちらの行か決まらない
        if (mapped) throw new Error(`${def.id}: 1 つの defineEach の map は 1 か所にだけ書きます。同じ一覧を 2 か所に描くときは defineEach を 2 つ宣言します`);
        mapped = true;
        return { kind: "each", owner: def, index, row: row({ value, bind }) };
      },
      [HANDLE]: { kind: "each", owner: def, index },
    } as never;
  }

  function defineDerived(source: StateHandle<object>, fn: (s: any) => object) {
    const index = def.derives.push({ state: sourceOf(source, "defineDerived"), fn }) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `d${index}`, key) : undefined });
    return { bind, [HANDLE]: { kind: "derive", owner: def, index } } as never;
  }

  function defineName(label: string) {
    if (typeof label !== "string" || !/^[a-zA-Z][\w]*(-[\w]+)*$/.test(label)) throw new Error(`${def.id}: defineName には英数字とハイフンの名前を渡します(defineName("spin"))`);
    const name = `${label}-${nameSerial++}`;
    def.names.push(name);
    return name;
  }

  function defineTask(fn: (arg: unknown, context: { signal: AbortSignal }) => unknown, options: TaskOptions<unknown> = {}) {
    if (typeof fn !== "function") throw new TypeError(`${def.id}: defineTask には非同期の関数を渡します(defineTask(async (arg, { signal }) => …))`);
    const mode = options.mode ?? "replace";
    if (!["replace", "queue", "drop"].includes(mode)) throw new TypeError(`${def.id}: defineTask の mode は replace、queue、drop のどれかです`);
    const target = (ref: unknown, name: string) => {
      if (ref === undefined) return undefined;
      if (!(ref instanceof ActionRef) || ref.owner !== def || ref.arg) throw new TypeError(`${def.id}: defineTask の ${name} には自分のアクションか、受け取った関数を渡します(.with なし)`);
      return ref.target;
    };
    const initial: TaskStatus = { pending: false, error: null };
    const state = def.states.push({ initial }) - 1;
    const index = def.tasks.push({ state, fn, mode, done: target(options.done, "done"), fail: target(options.fail, "fail") }) - 1;
    const bind = new Proxy({}, {
      get: (_, key) => {
        if (typeof key !== "string") return undefined;
        if (!Object.hasOwn(initial, key)) throw new TypeError(`${def.id}: 非同期の操作の状態に ${key} はありません(pending、error)`);
        return new Binding(def, String(state), key);
      },
    });
    return { kind: "task", bind, run: new ActionRef(def, `$task${index}`), [HANDLE]: { kind: "task", owner: def, index } };
  }

  function defineStore(store: StoreContract) {
    if (!(store instanceof StoreContract)) throw new TypeError(`${def.id}: defineStore には createStore(…) で作った契約を渡します`);
    if (def.stores.includes(store)) throw new Error(`${def.id}: ストア ${store.name} を 2 回 defineStore しています`);
    const index = def.stores.push(store) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `s${index}`, key) : undefined });
    const actions = new Proxy({}, { get: (_, key) => typeof key === "string" ? new ActionRef(def, `${index}.${key}`, undefined, "store") : undefined });
    return { kind: "store", bind, actions, [HANDLE]: { kind: "store", owner: def, index } };
  }

  function defineCommand(command: CommandContract) {
    if (!(command instanceof CommandContract)) throw new TypeError(`${def.id}: defineCommand には createCommand(…) で作った契約を渡します`);
    if (def.commands.includes(command)) throw new Error(`${def.id}: 命令 ${command.name} を 2 回 defineCommand しています`);
    const index = def.commands.push(command) - 1;
    return { kind: "command", send: new ActionRef(def, `$cmd${index}`), [HANDLE]: { kind: "command", owner: def, index } };
  }

  return { defineState, defineRef, defineEach, defineDerived, defineName, defineTask, defineStore, defineCommand } as unknown as StanzaTools;
}

const STANZA_KEYS = ["view", "style", "connect"];
const FOLIO_KEYS = [...STANZA_KEYS, "channels", "stores"];

/** 定義関数が返したものを確かめて、定義に写す。 */
function applyDefinition(def: Def, value: unknown): void {
  if (!value || typeof value !== "object") throw new TypeError(`${def.id}: 定義関数は { view, style, connect } を返します`);
  const record = value as Partial<FolioDefinition>;
  const allowed = def.kind === "folio" ? FOLIO_KEYS : STANZA_KEYS;
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      const hint = def.kind === "stanza" && FOLIO_KEYS.includes(key) ? `。${key} はフォリオ(folio(…))だけが書けます` : "";
      throw new TypeError(`${def.id}: 定義に ${key} は書けません(書けるのは ${allowed.join("、")})${hint}`);
    }
  }
  const viewless = def.kind === "folio" && record.view === undefined;
  if (!viewless && (!record.view || typeof record.view !== "object")) throw new TypeError(`${def.id}: view にはマークアップを渡します(view: html(<div>…</div>))`);
  if (record.style !== undefined && !styleParts(record.style).every(s => typeof s === "string" || s instanceof IslandSheet)) {
    throw new TypeError(`${def.id}: style には css\`…\` か css.island\`…\`、またはその配列を渡します`);
  }
  if (record.connect !== undefined && typeof record.connect !== "function") throw new TypeError(`${def.id}: connect には関数を渡します`);
  if (viewless) {
    // 置き場所だけのフォリオ:根がないので、style の範囲もない
    if (styleParts(record.style).length) throw new TypeError(`${def.id}: view のないフォリオには style を書けません(効かせる根がありません)。見た目は置くスタンザの style か、静的な CSS に書きます`);
    applyFields(def, record);
    return;
  }
  const tree = record.view;
  const nodes = (Array.isArray(tree) ? tree.flat(Infinity) : [tree]).filter(c => !(typeof c === "string" && c.trim() === ""));
  const top = nodes.length === 1 ? nodes[0] as { kind?: unknown; tag?: unknown; props?: Record<string, unknown>; children?: unknown[] } : undefined;
  const isRootTag = top?.kind === "element" && (ROOT_TAGS as readonly unknown[]).includes(top.tag);
  if (def.kind === "stanza" && isRootTag) throw new Error(`${def.id}: 根が <${top!.tag}> のスタンザは folio(…) で定義します(createRoot に渡す)`);
  if (def.kind === "folio" && !isRootTag) throw new Error(`${def.id}: folio(…) の view は、根を <html> か <body> 1 つにします(既存の要素を引き継ぐ)`);
  if (def.kind === "folio") {
    if (Object.keys(top!.props ?? {}).length) throw new Error(`${def.id}: フォリオの <${top!.tag}> には属性を書けません(既存の要素を引き継ぐだけで、書き換えない)`);
  }
  def.tree = tree as JSX.Element;
  applyFields(def, record);
}

function styleParts(style: unknown): unknown[] {
  return style === undefined ? [] : Array.isArray(style) ? style : [style];
}

/** view 以外の欄(style、connect、channels、stores)を定義に写す */
function applyFields(def: Def, record: Partial<FolioDefinition>) {
  for (const part of styleParts(record.style)) {
    if (part instanceof IslandSheet) def.islandCss.push(part.text);
    else def.css.push(part as StyleSheet);
  }
  if (record.connect) def.connects.push(record.connect);
  for (const entry of record.channels ?? []) {
    if (!(entry instanceof ChannelWrite)) throw new TypeError(`${def.id}: channels には channel.from(state, …) を並べます`);
    if (def.writes.some(w => w.channel.name === entry.channel.name)) throw new Error(`${def.id}: チャネル ${entry.channel.name} を channels に 2 回書いています`);
    // フォリオの defineState の状態か、外の変わる値(get / subscribe)。ハンドルは get を持たないので、先にハンドルかを見る
    const isHandle = typeof entry.state === "object" && entry.state !== null && HANDLE in entry.state;
    if (!isHandle && !isLive(entry.state)) throw new TypeError(`${def.id}: ${entry.channel.name}.from には、defineState の状態か、get と subscribe を持つ値を渡します`);
    const source = isHandle ? { state: handleInfo(entry.state, "state", def).index } : { live: entry.state as LiveValue<unknown> };
    def.writes.push({ channel: entry.channel, source, map: entry.map });
  }
  for (const entry of record.stores ?? []) {
    if (!(entry instanceof StoreProvide)) throw new TypeError(`${def.id}: stores には store.from(state, actions) を並べます`);
    if (def.provides.some(p => p.store === entry.store)) throw new Error(`${def.id}: ストア ${entry.store.name} を stores に 2 回書いています`);
    // フォリオの defineState の状態か、外の変わる値(get / subscribe)。ハンドルは get を持たないので、先にハンドルかを見る
    const isHandle = typeof entry.state === "object" && entry.state !== null && HANDLE in entry.state;
    if (isHandle) {
      def.provides.push({ store: entry.store, source: { state: handleInfo(entry.state, "state", def).index, actions: handleInfo(entry.actions, "actions", def).index } });
      continue;
    }
    if (!isLive(entry.state)) throw new TypeError(`${def.id}: ${entry.store.name}.from には、defineState の状態か、get と subscribe を持つ値を渡します`);
    const fns = entry.actions;
    const plain = typeof fns === "object" && fns !== null && !(HANDLE in fns) && Object.values(fns).every(f => typeof f === "function");
    if (!plain) throw new TypeError(`${def.id}: ${entry.store.name}.from に外の値を渡すときは、アクションを契約の名前ごとの関数で渡します({ save: () => … })`);
    def.provides.push({ store: entry.store, source: { live: entry.state as LiveValue<object>, actions: Object.freeze({ ...(fns as Record<string, (...args: any[]) => void>) }) } });
  }
}

export function handleInfo<K extends HandleInfo["kind"]>(handle: unknown, kind: K, owner?: Def): Extract<HandleInfo, { kind: K }> {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info || info.kind !== kind) throw new TypeError(`${kind} のハンドルではありません`);
  if (owner && info.owner !== owner) throw new Error(`${owner.id}: 別のスタンザ(${info.owner.id})のハンドルを使っています`);
  return info as never;
}

function define(kind: Def["kind"], run: (def: Def) => void): Def {
  const def: Def = {
    id: kind, kind, states: [], actions: [], refs: {}, needs: false, writes: [], eaches: [], derives: [], css: [], islandCss: [], names: [], tasks: [], connects: [], stores: [], commands: [], provides: [],
  };
  // 定義関数は、初めて使われるときに 1 回だけ動く。そのため view の中で、後ろで定義したスタンザや自分自身を置ける
  pending.set(def, () => {
    run(def);
  });
  return def;
}

/**
 * スタンザを定義する。定義関数は(受け取るなら)props を引数に取り、中で道具(defineState など)を呼び、{ view, style, connect } を返す。
 *
 * ```tsx
 * export const Title = stanza((props: Props<{ text: string }>) => {
 *   const [state, actions] = defineState({ open: false }, { toggle: st => ({ open: !st.open }) });
 *   return {
 *     view: html(<h1 onClick={actions.toggle}>{props.bind.text}</h1>),
 *     style: css`:scope { margin: 0; }`,
 *   };
 * });
 * ```
 */
export function stanza<P = {}>(setup: (props: PropsHandle<P>) => StanzaDefinition): StanzaComponent<PlacementProps<PropsHandle<P>>, P> {
  if (typeof setup !== "function") throw new TypeError("stanza には定義関数を渡します: stanza(() => ({ view: html(…) }))");
  const def = define("stanza", def => {
    // props を受け取る定義関数だけ、置き場所から依存を受け取る(def.needs)
    const props = (setup.length > 0 ? createProps(def) : undefined) as PropsHandle<P>;
    applyDefinition(def, withTools(def, () => setup(props)));
  });
  const component = (_props: unknown): never => { throw new Error("スタンザは view の JSX に <X /> と置きます"); };
  Object.defineProperty(component, DEF, { value: def });
  return component as StanzaComponent<PlacementProps<PropsHandle<P>>, P>;
}

/**
 * フォリオを定義する。view の根は既存の <html> か <body>(作らずに引き継ぐ)で、
 * 直下の子は根の末尾に足す。離れた場所には createRoot の戻り値の mount で置く。スタンザの欄に加えて channels と stores を書ける。
 *
 * ```tsx
 * export const App = folio(() => {
 *   const [state, actions] = defineState({ open: true }, { toggle: st => ({ open: !st.open }) });
 *   return {
 *     view: html(<body><Sidebar open={state.bind.open} toggle={actions.toggle} /></body>),
 *     channels: [layout.from(state, st => ({ open: st.open }))],
 *   };
 * });
 * createRoot(App, document.body);
 * ```
 */
export function folio(setup: () => FolioDefinition): FolioComponent {
  if (typeof setup !== "function") throw new TypeError("folio には定義関数を渡します: folio(() => ({ view: html(<body>…</body>) }))");
  if (setup.length > 0) throw new TypeError("folio の定義関数は引数を受け取りません(props はない。道具は poetic から import します)");
  const def = define("folio", def => applyDefinition(def, withTools(def, setup)));
  return { [DEF]: def } as FolioComponent;
}

export function defOf(value: unknown, run = true): Def {
  const def = (value as { [DEF]?: Def } | null)?.[DEF];
  if (!def) throw new TypeError("スタンザではありません");
  return run ? ensureDefined(def) : def;
}
