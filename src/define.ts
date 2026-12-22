// スタンザの定義。スタンザは初めて使われるときに 1 回だけ実行され、
// ハンドル(宣言)と登録を集める。インスタンスごとの値は runtime/ が作る。

import { isStore } from "./runtime/store.ts";
export { createStore } from "./runtime/store.ts";
import type { JSX } from "./jsx-runtime.ts";

/** 値の型を運ぶためのマーカー。実行時には存在しない。 */
declare const LIVE: unique symbol;
type Live<L> = { readonly [LIVE]?: L };

// ---- 宣言の顔(マークアップに書ける値) ----

/**
 * 値へのバインディング。source は値のソースで、data-bind / data-on にもそのまま書く。
 * - "0":状態(`state.bind.x`、State の番号)
 * - "r0":一覧の行の項目(`row.value`、`row.bind.x`、Each の番号)
 * - "d0":状態から計算した値(`view.bind.x`、Derive の番号)
 * - "n":親から受け取った値(`props.bind.x`)
 * - "s0":ストアの値(`editor.bind.x`、defineStore の番号)
 */
/** バインディングに当てる比べ方。eq は固定の値、bind は相手のバインディング(行と状態を比べる選択:`row.bind.id.is(state.bind.cursor)`)。 */
export interface BindingTest { not: boolean; eq?: unknown; set?: true; bind?: Binding }

export class Binding<T = unknown> {
  declare readonly __value?: T;
  readonly owner: Def;
  readonly source: string;
  readonly key: string | undefined;
  /** 値をそのまま使わず、比べた結果(真偽値)にする。is(…) と not() が作る。set は「null / undefined でない」(present(…) が作る) */
  readonly test: BindingTest | undefined;
  /** 比べた結果または生の値に当てる変換の番号(Def.transforms)。map(…) と when(…) が作る */
  readonly transform: number | undefined;
  constructor(owner: Def, source: string, key?: string, test?: BindingTest, transform?: number) {
    this.owner = owner; this.source = source; this.key = key; this.test = test; this.transform = transform;
  }
  /**
   * data-bind などに書くパス。比べるときは "!" と "=値" を付ける(値は JSON を URI の形に):
   * "0.open"、"!0.open"、"r0"(項目全体)、"r0.kind=%22doc%22"、"0.doc=?"(null / undefined でない)、"0.ratio|0"(変換 0)
   */
  get path(): string {
    // undefined は JSON にないので、そのまま "undefined" と書く(parsePath が読み戻す)
    // 相手のバインディングは "=@パス" と書く(固定の値は JSON なので "@" で始まらない)。set は "=?"
    const eq: string = this.test?.set ? "=?" : this.test?.bind ? `=@${this.test.bind.path}`
      : this.test && "eq" in this.test ? `=${this.test.eq === undefined ? "undefined" : encodeURIComponent(JSON.stringify(this.test.eq))}` : "";
    const field = this.key === undefined ? "" : `.${this.key}`;
    const transform = this.transform === undefined ? "" : `|${this.transform}`;
    return `${this.test?.not ? "!" : ""}${this.source}${field}${eq}${transform}`;
  }
  /**
   * バインディングは値ではない。`${b}` や "t" + b で文字列にすると、黙って "[object Object]" になるので、例外にする(W21)。
   * テキストは要素のただ 1 つの子に書き(<span>{x.bind.a}</span>)、組み合わせた値は defineDerived で作る
   */
  [Symbol.toPrimitive](): never {
    throw new Error(`${this.owner.id}: バインディング(${this.path})は値ではないので、文字列や数値にできません。テキストは <span>{x.bind.a}</span> のように要素のただ 1 つの子に書き、組み合わせた値は defineDerived で作ります`);
  }
  /**
   * 値が value と等しいか:`<DocView present={props.bind.kind.is("doc")} />`。
   * 相手に別のバインディングを渡すこともできる(選択中の表示:`<li data-active={row.bind.id.is(state.bind.cursor)}>`)。
   * 相手のバインディングが変わっても、再描画するのは、変わる前と後の値を持つ行だけ。
   */
  is(value: T | Binding<T>): Binding<boolean> {
    if (this.transform !== undefined) {
      if (value instanceof Binding) throw new Error(`${this.owner.id}: 変換したバインディング(map / when)の is(…) には、別のバインディングを渡せません。変換の前に比べてください`);
      assertDefining(this.owner, "is");
      const prev = this.owner.transforms[this.transform]!;
      const index = this.owner.transforms.push(raw => prev(raw) === value) - 1;
      return new Binding(this.owner, this.source, this.key, this.test, index);
    }
    if (this.test) throw new Error(`${this.owner.id}: is(…) はバインディングそのものに付けます(${this.key})`);
    if (value instanceof Binding) {
      if (value.owner !== this.owner) throw new Error(`${this.owner.id}: is(…) の相手に、別のスタンザのバインディングは渡せません`);
      if (value.test) throw new Error(`${this.owner.id}: is(…) の相手に、比べたバインディング(is / not)は渡せません`);
      if (value.transform !== undefined) throw new Error(`${this.owner.id}: is(…) の相手に、変換したバインディング(map / when)は渡せません`);
      return new Binding(this.owner, this.source, this.key, { not: false, bind: value });
    }
    return new Binding(this.owner, this.source, this.key, { not: false, eq: value });
  }
  /**
   * バインディングの値を軽く変換する:`{props.bind.ratio.map(r => Math.round(r * 100))}`。
   * 変換した値は属性・テキスト・条件に書ける。複数の値を合わせる場合は defineDerived を使う。
   */
  map<U>(fn: (value: T) => U): Binding<U> {
    assertDefining(this.owner, "map");
    if (typeof fn !== "function") throw new TypeError(`${this.owner.id}: map には値を変換する関数を渡します`);
    const prev = this.transform === undefined ? undefined : this.owner.transforms[this.transform]!;
    const index = this.owner.transforms.push(prev ? raw => fn(prev(raw) as T) : raw => fn(raw as T)) - 1;
    return new Binding(this.owner, this.source, this.key, this.test, index);
  }
  /**
   * 真偽値のバインディングから、true のときと false のときの値を選ぶ(既定の false 側は null で属性を削除する)。
   * `data-active={flag.when("")}`、`aria-invalid={invalid.when("true")}`、`aria-label={open.when("隠す", "表示")}`
   */
  when<A, B = null>(this: Binding<boolean>, whenTrue: A, whenFalse?: B): Binding<A | B> {
    const fallback = (arguments.length >= 2 ? whenFalse : null) as B;
    return this.map(value => (value ? whenTrue : fallback));
  }
  /**
   * 値がオブジェクトなら、そのフィールドへのバインディング:`props.bind.doc.bind.title`。パスは "n.doc.title" になる。
   * オブジェクトごと子に渡すときは、バインディングそのもの(`doc={props.bind.doc}`)を渡す。
   */
  get bind(): FieldsOf<T> {
    if (this.test) throw new Error(`${this.owner.id}: 比べたバインディング(is / not)のフィールドは読めません`);
    if (this.transform !== undefined) throw new Error(`${this.owner.id}: 変換したバインディング(map / when)のフィールドは読めません`);
    return new Proxy({}, {
      get: (_, field) => typeof field === "string" ? new Binding(this.owner, this.source, this.key === undefined ? field : `${this.key}.${field}`) : undefined,
    }) as never;
  }
  /**
   * 値が null / undefined でない間だけ、render が返した要素かスタンザを DOM ごと配置する。render には、同じパスを指し、型から null を外したバインディングを渡す:
   * `{cur.bind.doc.present(doc => <DocEditor doc={doc} />)}`。render は定義のときに 1 回だけ呼ぶ
   */
  present(render: (value: Binding<NonNullable<T>>) => JSX.Element): JSX.Element {
    if (this.test) throw new Error(`${this.owner.id}: present(…) はバインディングそのものに付けます(比べたバインディング ${this.path} には付けられません)`);
    if (this.transform !== undefined) throw new Error(`${this.owner.id}: present(…) は変換していないバインディングに付けます(${this.path} には付けられません)`);
    if (typeof render !== "function") throw new TypeError(`${this.owner.id}: present には、バインディングを受け取って要素かスタンザを返す関数を渡します(doc => <X doc={doc} />)`);
    const node = render(this as unknown as Binding<NonNullable<T>>) as { kind?: string; when?: unknown; island?: boolean } | null;
    const condition = new Binding<boolean>(this.owner, this.source, this.key, { not: false, set: true });
    if (node && node.kind === "place" && node.when === undefined) return { ...node, when: condition } as JSX.Element;
    if (node && node.kind === "element" && !node.island) return { kind: "when", condition, child: node } as unknown as JSX.Element;
    if (node && (node.kind === "when" || node.kind === "place")) throw new Error(`${this.owner.id}: present(…) が返す要素に present 属性は付けられません(条件は 1 つにします)`);
    throw new Error(`${this.owner.id}: present(…) の関数は、要素かスタンザを 1 つ返します(Island、一覧、文字列、配列は返せません)`);
  }
  /** 真偽を反転する:`hidden={props.bind.active.not()}` */
  not(): Binding<boolean> {
    if (this.transform !== undefined) {
      assertDefining(this.owner, "not");
      const prev = this.owner.transforms[this.transform]!;
      const index = this.owner.transforms.push(raw => !prev(raw)) - 1;
      return new Binding(this.owner, this.source, this.key, this.test, index);
    }
    return new Binding(this.owner, this.source, this.key, { ...this.test, not: !this.test?.not });
  }
}

/** バインディングの元の値に、is(…) / not() の比較を当てる。 */
export function applyTest(binding: { test?: { not: boolean; eq?: unknown; set?: true; bind?: unknown } }, raw: unknown, other?: unknown): unknown {
  const test = binding.test;
  if (!test) return raw;
  const value = test.set ? raw !== null && raw !== undefined : test.bind !== undefined ? raw === other : "eq" in test ? raw === test.eq : raw;
  return test.not ? !value : value;
}

/** 比べた結果または生の値に、map(…) / when(…) の変換を当てる。 */
export function applyTransform(def: Def, binding: { transform?: number }, value: unknown): unknown {
  return binding.transform === undefined ? value : def.transforms[binding.transform]!(value);
}

/** オブジェクトのバインディングのフィールド。unknown / any のときは何でも通す(Binding<unknown> に入れられるように) */
export type FieldsOf<T> = unknown extends T ? any
  : [NonNullable<T>] extends [object]
    // null / undefined を含むなら、フィールドも undefined になりうる(dig は途中の null で止まる)
    ? { readonly [K in keyof NonNullable<T>]-?: Binding<NonNullable<T>[K] | (null extends T ? undefined : never) | (undefined extends T ? undefined : never)> }
    : never;

/** バインディングの key("doc.title")で、値の中を下りる。 */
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
export interface ParsedPath { source: string; key: string | undefined; test?: { not: boolean; eq?: unknown; set?: true; bind?: string }; transform?: number }
const parsedPaths = new Map<string, ParsedPath>();
/** 同じパスは同じ結果を返す(パスの種類は定義に書いた数だけなので、覚えておく)。結果は読むだけに使う */
export function parsePath(path: string): ParsedPath {
  let parsed = parsedPaths.get(path);
  if (!parsed) parsedPaths.set(path, parsed = Object.freeze(parseFresh(path)) as ParsedPath);
  return parsed;
}
function parseFresh(path: string): ParsedPath {
  let transform: number | undefined;
  const tail = /\|(\d+)$/.exec(path);
  if (tail) {
    transform = Number(tail[1]);
    path = path.slice(0, tail.index);
  }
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
  const parsed = dot === -1 ? { source: rest, key: undefined, test } : { source: rest.slice(0, dot), key: rest.slice(dot + 1), test };
  return transform === undefined ? parsed : { ...parsed, transform };
}

/** 宣言したイベントの扱い(.on)。どちらも既定は false */
export interface EventOptions {
  /** アクションの前に event.preventDefault() する(<form onsubmit> の遷移、リンクの移動を止める) */
  prevent?: boolean;
  /** アクションの後も、外側の要素に宣言した同じ種類のイベントへディスパッチし続ける。既定では、いちばん内側の宣言だけが動く */
  bubble?: boolean;
}

function checkOptions(owner: Def, name: string, previous: Readonly<EventOptions> | undefined, options: EventOptions) {
  if (previous) throw new Error(`${owner.id}: アクション ${name} にはもう .on でイベントの扱いを付けています`);
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError(`${owner.id}: ${name}.on には { prevent, bubble } を渡します`);
  for (const [key, value] of Object.entries(options)) {
    if (key !== "prevent" && key !== "bubble") throw new TypeError(`${owner.id}: ${name}.on に書けるのは prevent と bubble です(${key} は書けません)`);
    if (typeof value !== "boolean") throw new TypeError(`${owner.id}: ${name}.on の ${key} には真偽値を渡します`);
  }
  return Object.freeze({ ...options });
}

/** イベントを受けたスタンザの use と、インスタンスが止まると中断される signal。 */
export interface HandlerTools {
  use: Use;
  signal: AbortSignal;
}
type Handler<E extends Event> = (tools: HandlerTools, event: E) => unknown;

/** JSX のイベント専用。引数の型はそのイベントを受け取れる方向で照合する。 */
export class HandlerRef<E extends Event> {
  declare private readonly accepts: (event: E) => void;
  readonly owner: Def;
  readonly target: string;
  readonly options: Readonly<EventOptions> | undefined;
  constructor(owner: Def, target: string, options?: Readonly<EventOptions>) {
    this.owner = owner;
    this.target = target;
    this.options = options;
  }
  on(options: EventOptions): HandlerRef<E> {
    return new HandlerRef(this.owner, this.target, checkOptions(this.owner, this.target, this.options, options));
  }
}

/**
 * マークアップに書くアクション。呼ぶ関数そのものではなく、名前で指す(イベントが起きたときに、インスタンスの関数を引く)。via が "action" なら自分の defineState のアクション、"need" なら親から受け取った props の関数、
 * "store" なら defineStore したストアのアクション(name は "番号.名前")、
 * "context" なら defineContext で受け取った値の関数(name は "番号.名前")。
 */
export class ActionRef<Args extends unknown[] = unknown[]> {
  declare readonly __args?: Args;
  readonly owner: Def;
  readonly name: string;
  readonly arg: ArgSpec | undefined;
  readonly via: "action" | "need" | "store" | "context";
  readonly options: Readonly<EventOptions> | undefined;
  constructor(owner: Def, name: string, arg?: ArgSpec, via: "action" | "need" | "store" | "context" = "action", options?: Readonly<EventOptions>) {
    this.owner = owner; this.name = name; this.arg = arg; this.via = via; this.options = options;
  }
  /**
   * イベントの扱いを付けた変種を作る。スタンザの中で作り、マークアップのイベントに書く。
   * `const submit = actions.save.on({ prevent: true })` → `<form onsubmit={submit}>`。`.with(…)` と組み合わせられる(順は問わない)。
   * 扱いはイベントを宣言した要素で効く。子に props で渡すことはできない(子の側で .on する)
   */
  on(options: EventOptions): ActionRef<Args> {
    const checked = checkOptions(this.owner, this.name, this.options, options);
    return new ActionRef(this.owner, this.name, this.arg, this.via, checked);
  }
  /**
   * 引数を 1 つ取るアクションに、値を渡す。値はイベントのときに引く。
   * - バインディング:`onclick={actions.select.with(row.bind.id)}`
   * - 名前付きの値:`onclick={actions.open.with({ id: row.bind.id, mode: "pin" })}`。フィールドごとにバインディングか定数(文字列、数値、真偽値、null)を書き、
   *   アクションは 1 つのオブジェクトで受け取る(`open: (st, { id, mode }) => …`)。複数の値の要るアクションはこの形にする
   */
  with<T>(this: ActionRef<[T]>, arg: Binding<T> | NamedArg<T>): ActionRef<[]> {
    if (this.arg) throw new Error(`${this.owner.id}: アクション ${this.name} にはもう引数を渡しています`);
    if (!(arg instanceof Binding)) {
      if (!arg || typeof arg !== "object" || Array.isArray(arg)) throw new TypeError(`${this.owner.id}: ${this.name}.with にはバインディングか、フィールドごとの値のオブジェクトを渡します`);
      for (const [key, value] of Object.entries(arg)) {
        if (value instanceof Binding || value === null || ["string", "number", "boolean"].includes(typeof value)) continue;
        throw new TypeError(`${this.owner.id}: ${this.name}.with の ${key} に書けるのは、バインディングか、文字列・数値・真偽値・null です`);
      }
    }
    return new ActionRef(this.owner, this.name, arg as ArgSpec, this.via, this.options);
  }
  /** data-on と data-stanza-needs に書く名前。props の関数は @、ストアのアクションは ^、コンテキストの関数は ~ を付ける */
  get target() { return this.via === "need" ? `@${this.name}` : this.via === "store" ? `^${this.name}` : this.via === "context" ? `~${this.name}` : this.name; }
}

/** 名前付きの引数:フィールドごとに、同じ型のバインディングか定数。 */
export type NamedArg<T> = T extends object
  ? { readonly [K in keyof T]: Binding<T[K]> | Extract<T[K], string | number | boolean | null> }
  : never;
/** アクションに渡す引数:バインディングか、フィールドごとのバインディングと定数 */
export type ArgSpec = Binding | { readonly [key: string]: Binding | string | number | boolean | null };

/** 引数に含まれるバインディング(描くときに、使える場所かを確かめる) */
export function argBindings(arg: ArgSpec): Binding[] {
  return arg instanceof Binding ? [arg] : Object.values(arg).filter((v): v is Binding => v instanceof Binding);
}

/**
 * data-on と data-stanza-needs に書く引数。バインディングはパス("r0.id")のまま、名前付きの値は
 * {"フィールド": {"b": パス} | {"v": 定数}} の JSON を URI の形にする("%7B" で始まる。空白を含まない)。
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

/** フォームコントロールの初期値に入れられる値。 */
export type FormValue = string | number | boolean | null | undefined;

/**
 * defineInitial のマーカー。フォームの値(`<input value>`、`checked`、`<option selected>`、`<textarea>` の中身)にだけ書ける。
 * 配置したときに 1 回だけ値を計算して入れ、その後は追わない(バインディングではない)。Row が true なら一覧の行ごとの初期値。
 */
export class InitialMarker<T extends FormValue = FormValue, Row extends boolean = boolean> {
  declare readonly __value?: T;
  declare readonly __row?: Row;
  readonly owner: Def;
  readonly index: number;
  /** 行ごとの初期値なら、その defineEach の番号 */
  readonly row: number | undefined;
  constructor(owner: Def, index: number, row: number | undefined) { this.owner = owner; this.index = index; this.row = row; }
  /** 初期値は値ではない。文字列にすると黙って "[object Object]" になるので、例外にする */
  [Symbol.toPrimitive](): never {
    throw new Error(`${this.owner.id}: defineInitial の初期値は値ではありません。フォームコントロールの value / checked / selected か、<textarea> の中身に書きます`);
  }
}

// ---- Island ----

/**
 * Island:中の DOM をランタイムの外に置く要素。外のライブラリや contenteditable のように、ランタイム以外が構造を作る部分に使う。
 * `const body = defineRef(Island)`、`<Island ref={body} />` と書き、connect で `use(body)` すると DOM 要素を受け取る。
 * 中にはランタイムが何も描かず(バインディング・イベント・子を書けない)、開発時の DOM 変更検査も入らない。
 */
export const ISLAND = Symbol("poetic.stanza.island");
/** Island の属性。書けるのは ref と、バインディングでない値(class、contenteditable、aria-* など)だけ */
export interface IslandProps {
  ref: IslandRef;
  children?: never;
  [attribute: string]: string | number | boolean | undefined | IslandRef;
  /** イベント属性は書けない(onclick="…" は文字列がそのまま実行される)。on で始まる名前は型でも実行時でも拒否する */
  [event: `on${string}`]: never;
}
/**
 * Island の DOM 要素。HTML を文字列で書き込む API(innerHTML、outerHTML、insertAdjacentHTML、setHTMLUnsafe)は型から外し、
 * innerHTML と outerHTML は読み取り専用にする。書き込みは、文字列を受けて必ず消す setHTML と、
 * TrustedHTML を受ける setTrustedHTML(既定は同じ消し方)に集める。
 * 型で止められるのは、この型を通した書き込みだけ。document.querySelector などで取った生の DOM には効かない。
 */
export type IslandElement =
  & Omit<HTMLElement, "innerHTML" | "outerHTML" | "insertAdjacentHTML" | "setHTMLUnsafe">
  & {
    readonly innerHTML: string;
    readonly outerHTML: string;
    /**
     * Island の中身を HTML の文字列に入れ替える。Sanitizer API の既定と同じく、スクリプトになりうるもの
     * (script、イベントの属性、javascript: の URL など)を消す。ブラウザに Element.setHTML があればそれを使い、なければ同じ方針の簡易な消し方に落とす
     */
    setHTML(html: string): void;
    /**
     * Island の中身を、ポリシーを通った HTML に入れ替える。既定は setHTML と同じ消し方で、
     * 消さずにそのまま入れるには `{ sanitize: false }`(呼び出し側のポリシーが安全を保証するとき)
     */
    setTrustedHTML(html: TrustedHTML, options?: { sanitize?: boolean }): void;
  };
export type IslandRef = RefMarker<"island"> & Live<IslandElement>;
export const Island = Object.assign(
  (_props: IslandProps): never => { throw new Error("Island は view の中に <Island ref={…} /> と書きます"); },
  { [ISLAND]: true as const },
);

// ---- スロット ----

/**
 * スロット:親から渡された children を描く位置。`<Panel title="…">中身</Panel>` と配置されたスタンザが、自分の html に `<Slot />` と書く。
 * 子要素の所有者は、それを書いたスタンザ。中のバインディング・イベント・ref・配置したスタンザは、すべて親のものになる。
 */
export const SLOT = Symbol("poetic.stanza.slot");
export interface SlotProps {
  /** スロットの要素(<div data-slot>)のクラス。子要素の並べ方は、受け取ったスタンザがこの要素に書く */
  class?: string;
  children?: never;
}
export const Slot = Object.assign(
  (_props: SlotProps): never => { throw new Error("Slot は view の中に <Slot /> と書きます"); },
  { [SLOT]: true as const },
);

// ---- ストア ----

/** ストアのアクションの形。 */
export type StoreActions<A = any> = { readonly [K in keyof A]: (...args: any[]) => void };

/** ストア本体。同じオブジェクトを参照するスタンザで状態を共有する。 */
export type Store<S extends object, A extends StoreActions<A>> = StoreLive<S, A>;

/**
 * コマンドの契約。型と名前だけを持ち、ファイルに置いて送る側と受ける側が import する(ストアやチャネルと同じ)。
 * コマンドは一度きりの出来事で、状態には残らない。送ると、いま受けているインスタンスの関数がその場で呼ばれる。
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
  if (typeof name !== "string" || !/^[a-zA-Z][\w-]*$/.test(name)) throw new TypeError(`コマンドの名前は英数字とハイフンにします(createCommand("bold"))`);
  return new CommandContract<A>(name);
}

/** createRoot({ context }) や mount(…, { context }) に渡す提供エントリ。 */
export interface ContextEntry<T = unknown> {
  readonly context: ContextContract<T>;
  readonly value: T;
}

/**
 * コンテキスト(依存性注入)の契約。型と名前(と既定値)を持ち、マウント時に 1 回だけ解決する(再描画は起こさない)。
 *
 * ```ts
 * export const libraryContext = createContext<LibraryActions>("library");
 * ```
 */
export class ContextContract<T> {
  declare readonly __value?: T;
  readonly name: string;
  readonly hasDefault: boolean;
  readonly defaultValue: T | undefined;
  constructor(name: string, options?: { default: T }) {
    this.name = name;
    this.hasDefault = options !== undefined;
    this.defaultValue = options?.default;
  }
  provide(value: T): ContextEntry<T> {
    return Object.freeze({ context: this, value });
  }
}

export function createContext<T>(name: string, options?: { default: T }): ContextContract<T> {
  if (typeof name !== "string" || !/^[a-zA-Z][\w-]*$/.test(name)) throw new TypeError(`コンテキストの名前は英数字とハイフンにします(createContext("library"))`);
  if (options !== undefined && (typeof options !== "object" || options === null || !("default" in options))) {
    throw new TypeError(`createContext の第 2 引数には { default: 値 } を渡します`);
  }
  return new ContextContract<T>(name, options);
}

/** defineContext の戻り値。connect / defineHandler では use(ctx) で値を引き、オブジェクト型の関数のフィールドは JSX のイベントにも直接書ける。 */
export type ContextHandle<T> = Live<T> & { readonly kind: "context" } & ([T] extends [object]
  ? { readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? K : never]: T[K] extends (...args: infer P) => unknown ? ActionRef<P> : never }
  : {});

/** connect で use(command) すると得られる値 */
export interface CommandLive<A> {
  /** コマンドを送る。受けているインスタンスの関数を、受けた順にその場で呼ぶ(受け手がなければ何もしない) */
  send(...args: TaskArgs<A>): void;
  /** コマンドを受ける。connect の signal で解除される(signal は必須) */
  handle(fn: (arg: A) => void, options: { signal: AbortSignal }): () => void;
}
/** defineCommand の戻り値 */
export type CommandHandle<A> = Live<CommandLive<A>> & {
  readonly kind: "command";
  /** マークアップに書く送信:`onclick={bold.send}`、引数があれば `onclick={jump.send.with({ line: row.bind.line })}` */
  readonly send: ActionRef<TaskArgs<A>>;
};

/** connect で use(store) すると得られる値。読むだけの状態と、呼べるアクション */
export interface StoreLive<S, A> extends StateView<S> {
  readonly actions: A;
}

/** defineStore の戻り値。自分の状態と同じく、バインディング・一覧・派生値のソース・アクションに使える */
export type StoreHandle<S extends object, A extends StoreActions<A>> = Live<StoreLive<S, A>> & {
  readonly kind: "store";
  readonly bind: { readonly [K in keyof S]-?: Binding<S[K]> };
  readonly actions: { readonly [K in keyof A]: ActionRef<Parameters<A[K]>> };
};

// ---- ハンドル ----

/**
 * 状態の値。読むだけ:状態を変えられるのは、defineState で一緒に宣言したアクションだけ。
 * subscribe の関数は、再描画した後に最後の値で呼ばれる。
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

/** タスクの状態。ランタイムが書き、`task.bind.pending` などで読む */
export interface TaskStatus {
  /** 実行中か */
  readonly pending: boolean;
  /** 最後の実行が失敗したときのエラーメッセージ(成功したら null) */
  readonly error: string | null;
}
/** 実行の引数。引数がなければ run() / send() */
type TaskArgs<A> = [A] extends [void] ? [] : [A];
/** connect で use(task) すると得られる値。run は終わったら(取り消された・捨てられたときも)解決する */
export interface TaskLive<A> extends StateView<TaskStatus> {
  run(...args: TaskArgs<A>): Promise<void>;
}
export type TaskHandle<A> = Live<TaskLive<A>> & {
  readonly kind: "task";
  readonly bind: { readonly [K in keyof TaskStatus]: Binding<TaskStatus[K]> };
  /** マークアップに書くアクション:`onclick={save.run}`、引数があれば `onclick={load.run.with(row.bind.id)}` */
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
  /** 成功したら、結果をこのアクションに渡す(自分のアクションか、受け取った関数) */
  done?: ActionRef<[R]>;
  /** 失敗したら、エラーメッセージ(文字列)をこのアクションに渡す */
  fail?: ActionRef<[string]>;
}

type Tag = keyof HTMLElementTagNameMap;

// ---- 要素ハンドル ----
// connect に渡す要素は生の DOM ではなく、見た目を作らない操作だけを持つ要素ハンドルにする。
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
  /** other(要素、要素ハンドル、イベントの target)がこの要素の中にあるか */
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
   * 書けるのは、ユーザーが編集する値を持つフォームコントロールだけ。type が checkbox / radio / hidden / button / submit / reset / image のときは、
   * 書くと例外(value は JSX の属性に書き、変わる値は状態からバインドする)。type は型で区別できないので、実行時に確かめる
   */
  value: string;
  /** type=file の選択。リセットは value = "" だけを許す。 */
  readonly files: FileList | null;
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
/** defineRef の戻り値。JSX の ref に書き、connect で use(ref) すると要素ハンドルになる。 */
export type RefHandle<T extends string> = RefMarker<T> & Live<HandleOf<ElementOf<T>>>;

/**
 * 親から受け取る props。connect で use(props) すると値が得られる。
 * 関数の props は、マークアップでもアクションと同じように書ける(onclick={props.select.with(props.bind.path)}、<Child select={props.select} />)。
 */
export type PropsHandle<T> = Live<T> & { readonly kind: "needs" } & {
  readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? K : never]: T[K] extends (...args: infer P) => unknown ? ActionRef<P> : never;
} & {
  /** 親から受け取った値へのバインディング:`<span>{props.bind.title}</span>`。親がバインディングを渡していれば、親の再描画で変わる */
  readonly bind: { readonly [K in keyof T as T[K] extends (...args: any[]) => unknown ? never : K]-?: Binding<T[K]> };
};

/**
 * 状態または props から計算した値。`view.bind.x` でバインドする(テキスト、属性、条件、.with の引数)。
 * connect で use(view) すると get() と subscribe()。subscribe は、再描画した後に値が(浅く比べて)変わったときに呼ばれる。
 */
export type DeriveHandle<D> = Live<StateView<D>> & {
  readonly bind: { readonly [K in keyof D]-?: Binding<D[K]> };
};

/** connect で use(init) すると、いまのソースから初期値を計算し直した値を返す(フォームコントロールに入っている値ではない)。 */
export interface InitialLive<T> {
  get(): T;
}
/** 一覧の行ごとの初期値。use(init).get(key) は、その行のいまの項目から計算した値 */
export interface RowInitialLive<T, K extends RowKey = string> {
  get(key: K): T | undefined;
}
/** defineInitial の戻り値。`<input value={init} />` のように、フォームの値にそのまま書く */
export type InitialHandle<T extends FormValue> = InitialMarker<T, false> & Live<InitialLive<T>>;
/** 一覧の行ごとの defineInitial の戻り値。その defineEach の rows.map(…) の中にだけ書ける */
export type RowInitialHandle<T extends FormValue, K extends RowKey = string> = InitialMarker<T, true> & Live<RowInitialLive<T, K>>;

/** 一覧の行。`row.value` は項目全体、`row.bind.x` は項目のフィールドへのバインディング。 */
export interface RowHandle<I, K extends RowKey = string> {
  readonly value: Binding<I>;
  readonly bind: { readonly [K in keyof I]-?: Binding<I[K]> };
  /**
   * 行の中の一覧:`g.each(g => g.items, i => i.id).map(i => <li>…</li>)`。この行の map の中でだけ書ける。
   * 内側の行からも、外側の行(g.bind.x)と状態をバインドできる。キーは外側の行の中で一意ならよい。
   * connect では、外側から内側までのキーの列で行を引く(use(items).element(["g1", "i3"]))
   */
  each<J extends object>(items: (item: I) => readonly J[], key: (item: J) => string): EachHandle<J, InnerKey<K>>;
}
/** 行の中の一覧のキー:外側の行のキーの列に、内側のキーを足したもの */
type InnerKey<K> = K extends readonly string[] ? readonly [...K, string] : readonly [string, string];

/** 行のキー。外側の一覧は文字列、行の中の一覧は外側から内側までのキーの列 */
export type RowKey = string | readonly string[];

/** connect で一覧の行を引く。行の要素は data-key で、行の中の ref は ref(key, refs.x) で。 */
export interface RowsLive<K extends RowKey = string> {
  /** 行のルート要素 */
  element(key: K): ElementHandle | undefined;
  /** 行の中の ref の要素 */
  /** 行の中の Island:DOM 要素 */
  ref(key: K, ref: IslandRef): IslandElement | undefined;
  ref<T extends string>(key: K, ref: RefMarker<T>): HandleOf<ElementOf<T>> | undefined;
  /** イベントが起きた行のキー。ref を渡すと、その ref の中で起きたときだけ */
  keyOf(event: Event, ref?: RefMarker): K | undefined;
}

/** 一覧の宣言。`rows.map(row => <li>…</li>)` で行のマークアップを書く。 */
export type EachHandle<I, K extends RowKey = string> = Live<RowsLive<K>> & {
  map(row: (row: RowHandle<I, K>) => JSX.Element): JSX.Element;
};

/**
 * JSX の属性で、子の props に渡せる値。どれも名前で指せるので、ビルドが HTML に書き出せる。
 * - 関数 → 親のアクション(actions.x。.with(…) で引数をバインドしてもよい)
 * - 読むだけの状態(StateView)→ 親の状態のハンドル
 * - 文字列・数値・真偽値 → そのままか、親のバインディング(子は props.bind.x で読み、親の再描画で変わる)
 */
type PlacementProps<N> = [N] extends [never] ? never
  : { [K in keyof N]: SourceOf<N[K]> } & { children?: JSX.Element; present?: Binding<boolean> | boolean };
type SourceOf<T> =
  [T] extends [(...args: infer P) => unknown] ? ActionRef<P>
  : [T] extends [StateView<infer S extends object>] ? StateHandle<S>
  : [T] extends [string | number | boolean | null | undefined] ? T | Binding<T>
  // オブジェクトは親のバインディングで渡す(doc={row.bind.doc})
  : Binding<T>;

export interface Use {
  <L>(handle: Live<L>): L;
}

export interface ConnectTools extends HandlerTools {
  /**
   * 要素ハンドルから DOM 要素を取り出す手段。読むだけに使う(MutationObserver で観察する、など)。
   * 書くと、開発中はランタイムが「再描画以外で DOM が変わった」と通知する
   */
  unsafeElement(handle: ElementHandle): HTMLElement;
  /**
   * Island の DOM 要素を、HTMLElement を受け取る外のライブラリ(`new EditorView({ parent })`、地図など)に渡す手段。
   * IslandElement の型の守り(HTML の書き込みは setHTML と setTrustedHTML だけ)はここで終わり、中で何を書くかはライブラリが受け持つ。
   * Island の中なので、書いても開発時の DOM 変更検査は数えない
   */
  unsafeElement(island: IslandElement): HTMLElement;
}


// デファイナ(defineState など)は React のフックではない。poetic から import し、スタンザが実行されるとき(1 回だけ)に宣言する。
// 宣言したハンドルを connect の中で use(xx) すると、インスタンスごとの値になる。
// 状態・派生・一覧・ref は宣言した順に番号が付き、ビルドとブラウザで同じ順に宣言されることを前提にする。

/** スタンザの中で呼ぶデファイナ(defineState、defineRef など)の型。内部用で、公開しない */
interface Definers {
  /** DOM イベントをその場で受け、use で発火時の props や状態を引く。 */
  defineHandler<E extends Event = Event>(fn: Handler<E>): HandlerRef<E>;
  /**
   * 状態と、それを変えるアクションを組で宣言する。アクションは (state, ...args) => 新しい state の純粋な関数。
   * 状態を変えられるのはアクションだけ(use(state) は読むだけ)。
   */
  defineState<S extends object, F extends Record<string, (state: S, ...args: any[]) => S>>(initial: S, actions: F): readonly [StateHandle<S>, ActionsHandle<F>];
  /** 要素への参照。タグ名が型になる。名前は宣言した順に付く */
  defineRef<T extends Tag>(tag: T): RefHandle<T>;
  /** Island への参照:`const body = defineRef(Island)`、`<Island ref={body} />`。use(body) は DOM 要素(中はランタイムの外) */
  defineRef(island: typeof Island): IslandRef;
  /** 状態から値を計算する。描画のたびに計算し直す。 */
  defineDerived<S extends object, D extends object>(state: StateHandle<S>, fn: (state: S) => D): DeriveHandle<D>;
  /** 親から受け取った値から計算する(親のバインディングが変われば計算し直す) */
  defineDerived<T, D extends object>(props: PropsHandle<T>, fn: (props: T) => D): DeriveHandle<D>;
  /** ストアの値から計算する(ストアが変われば計算し直す) */
  defineDerived<S extends object, D extends object>(store: StoreHandle<S, any>, fn: (state: S) => D): DeriveHandle<D>;
  /**
   * フォームコントロールの初期値。要素を配置したとき(起動、一覧の行を足したとき、present で配置したとき)に 1 回だけ計算して入れ、その後は追わない。
   * `<input value={title} />`、`<input type="checkbox" checked={done} />`、`<option selected={…}>`、`<textarea>{body}</textarea>` に書く。
   * フォームの値はバインドできない(ユーザーが触った後は、属性を書いても表示が変わらないため)。入れ直すときは connect で要素ハンドルに書く
   */
  defineInitial<S extends object, T extends FormValue>(state: StateHandle<S>, fn: (state: S) => T): InitialHandle<T>;
  /** 親から受け取った値から初期値を計算する */
  defineInitial<P, T extends FormValue>(props: PropsHandle<P>, fn: (props: P) => T): InitialHandle<T>;
  /** ストアの値から初期値を計算する */
  defineInitial<S extends object, T extends FormValue>(store: StoreHandle<S, any>, fn: (state: S) => T): InitialHandle<T>;
  /** 一覧の行の項目から、行ごとの初期値を計算する。その defineEach の rows.map(…) の中にだけ書ける */
  defineInitial<I extends object, T extends FormValue, K extends RowKey>(rows: EachHandle<I, K>, fn: (item: I) => T): RowInitialHandle<T, K>;
  /** 状態から一覧の項目を作る。key は行の同一性で、並べ替えても同じ要素が再利用される。 */
  defineEach<S extends object, I extends object>(state: StateHandle<S>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** 親から受け取った値から一覧を作る */
  defineEach<T, I extends object>(props: PropsHandle<T>, items: (props: T) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /** ストアの値から一覧を作る */
  defineEach<S extends object, I extends object>(store: StoreHandle<S, any>, items: (state: S) => readonly I[], key: (item: I) => string): EachHandle<I>;
  /**
   * グローバルな名前(`@keyframes`、`@property`、`@font-face` の `font-family`)に使う、ほかのスタンザと衝突しない名前を返す。
   * `defineName("spin")` は "spin-3" のような文字列で、css`@keyframes ${spin} { … } .x { animation: ${spin} 1s; }` と埋め込む。
   * `@property` はカスタムプロパティ名なので `--${prop}` と書く。
   * スタンザの style にこれらを書くときは、defineName の名前を使う(直書きはビルドエラー)。名前は CSS のためのもので、状態の保存などには使わない。
   */
  defineName(label: string): string;
  /**
   * タスクを宣言する。fn は非同期の処理(保存、読み込み、IPC)で、結果は done のアクションで状態に入れる。
   * 状態を変えるのはアクションだけなので、fn は状態を書かない。実行中か・失敗かは `task.bind.pending` / `task.bind.error` で読む。
   * 同時に呼ばれたときの扱いは mode(既定は replace)。インスタンスがアンマウントされたら signal が中断される。
   */
  defineTask<A = void, R = void>(fn: (arg: A, context: { signal: AbortSignal }) => Promise<R> | R, options?: TaskOptions<R>): TaskHandle<A>;
  /**
   * 共有ストアを読む。`editor.bind.x` でバインドし、`editor.actions.save` でアクションを呼ぶ。
   * 間のスタンザは何も中継しない。ストアが変わると、defineStore したインスタンスを再描画する
   */
  defineStore<S extends object, A extends StoreActions<A>>(store: Store<S, A>): StoreHandle<S, A>;
  /**
   * コマンド(createCommand の契約)を送受信するハンドルを定義する。送るのはマークアップの `onclick={bold.send}` か
   * connect の `use(bold).send()`、受けるのは connect の `use(bold).handle(fn, { signal })`
   */
  defineCommand<A>(command: CommandContract<A>): CommandHandle<A>;
  /**
   * コンテキスト(createContext の契約)を読むハンドルを定義する。値は createRoot({ context }) / mount(…, { context }) / 既定値から
   * マウント時に 1 回だけ解決され、再描画は起こさない。use(ctx) で値を、関数のフィールドは onclick={ctx.open.with(…)} のように書ける
   */
  defineContext<T>(context: ContextContract<T>): ContextHandle<T>;
}

declare const STYLE: unique symbol;
/** css`…` が返す CSS。ブループリントの style フィールドに書く */
export type StyleSheet = string & { readonly [STYLE]: true };

/** css.island`…` が返す、Island の中身に向けた CSS。ブループリントの style フィールドに、css`…` と並べて書く */
export class IslandSheet {
  declare private readonly brand: never;
  readonly text: string;
  /** @internal */
  constructor(text: string) { this.text = text; Object.freeze(this); }
}

/** style フィールドに書けるもの:1 つか、並べたもの */
export type Style = StyleSheet | IslandSheet | readonly (StyleSheet | IslandSheet)[];

export interface CssTag {
  /**
   * CSS を書く。生の文字列を使う(CSS のエスケープ "\2014" を保つ)。ブループリントの style フィールドに渡すと、自分の領域にだけ効く。
   * レイヤー poetic に入るので、ホストアプリの CSS(レイヤーの外)が上書きできる。状態も文脈も持たない、ただの関数。
   */
  (strings: TemplateStringsArray, ...values: (string | number)[]): StyleSheet;
  /**
   * Island(外のライブラリが中身を作る領域)の中身に向けた CSS。Island の要素の下に入れ子にして、レイヤーの外に置くので、
   * ライブラリが挿す CSS と詳細度で勝負できる。セレクタは Island の中の要素を指し、Island の要素そのものは & で指す。:scope は書けない。
   * `style: [css`…`, css.island`.cm-scroller { line-height: 1.6; }`]`
   */
  island(strings: TemplateStringsArray, ...values: (string | number)[]): IslandSheet;
}

export const css: CssTag = Object.assign(
  (strings: TemplateStringsArray, ...values: (string | number)[]) => String.raw(strings, ...values) as StyleSheet,
  { island: (strings: TemplateStringsArray, ...values: (string | number)[]) => new IslandSheet(String.raw(strings, ...values)) },
);

declare const VIEW: unique symbol;
/** html(…) が返すマークアップの木。ブループリントの view フィールドに書く */
export type View = JSX.Element & { readonly [VIEW]: true };

/**
 * マークアップを view フィールドに渡すマーカー。何もせず、受け取った木をそのまま返す(css`…` と同じく、ビルドが見分けるための名前)。
 * 木はスタンザの中で評価され、スタンザの実行時に確定する。
 */
export function html(tree: JSX.Element): View {
  return tree as View;
}

/** スタンザが返すもの。フィールドはどれも 1 つずつ */
export interface Blueprint {
  /** マークアップ:`view: html(<div>…</div>)`。ルート要素を 1 つ。スタンザの実行時に確定する */
  view: View;
  /** 自分の領域にだけ効く CSS。Island の中身に向けた css.island`…` と並べるときは配列にする */
  style?: Style;
  /** ブラウザでの命令的な処理。インスタンスごとに、最初の描画の後に呼ばれる */
  connect?: (tools: ConnectTools) => void;
  /** 文書のチャネルは createRoot の設定にだけ書く。 */
  channels?: never;
  stores?: never;
  kind?: never;
}

/** JSX に配置するか、mount でマウントするスタンザ。 */
export type Stanza<P = never> = (props: P) => Blueprint;

type PropsOf<S extends Stanza> =
  Parameters<S> extends [] ? {} :
  Parameters<S>[0] extends { readonly kind: "needs" } & Live<infer P> ? P : never;

/** 候補が複数なら、すべての関数に渡せる引数の型を得る。 */
type CommonProps<F> = [F] extends [(props: infer P) => void] ? P : never;

/** mount がスタンザに渡す props の、もとになる型。 */
export type StanzaProps<S extends Stanza> = CommonProps<
  S extends Stanza ? (props: PropsOf<S>) => void : never
>;

/** JSX では、候補ごとに属性に変換したうえで全部に渡せる型を得る。 */
export type StanzaPlacementProps<S extends Stanza> = CommonProps<
  S extends Stanza ? (props: PlacementProps<PropsOf<S>>) => void : never
>;

// ---- 定義の中身(内部) ----

/**
 * フィード:get でいまの値を読み、subscribe で変化を通知する(StateView と同じ形)。
 * subscribe は options.signal の中断で外れるのが望ましい。解除関数を返せば、ランタイムが中断のときにそれも 1 回だけ呼ぶ
 * (signal を見ないアダプタでも漏れない)。何も返さなくてもよい
 */
export interface Feed<T> {
  get(): T;
  subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }): (() => void) | void;
}

export const isLive = (value: unknown): value is Feed<unknown> =>
  typeof value === "object" && value !== null && typeof (value as Feed<unknown>).get === "function" && typeof (value as Feed<unknown>).subscribe === "function";

/** 一覧と派生の値のソース。自分の状態の番号か、受け取った props か、ストア("s" と番号)。 */
export type Source = number | "needs" | `s${number}`;

/** jsxDEV が開発時にだけ付ける JSX の位置。 */
export const JSX_LOCATION = Symbol("poetic.jsx.location");

export interface Def {
  readonly name?: string;
  /** 文書の中での ID。createRoot と mount で、出会った順に振る(collectDefs) */
  id: string;
  states: { initial: object }[];
  actions: { state: number; fns: Record<string, (state: any, ...args: any[]) => any> }[];
  refs: Record<string, string>;
  needs: boolean;
  /** 一覧の宣言。parent があれば行の中の一覧で、items は外側の行の項目から作る(state は使わない) */
  eaches: { state: Source; parent?: number; items: (state: any) => readonly object[]; key: (item: any) => string }[];
  derives: { state: Source; fn: (state: any) => object }[];
  /** defineInitial の宣言。row があれば一覧の行の項目から、なければ state から計算する */
  initials: { state: Source | undefined; row: number | undefined; fn: (input: any) => FormValue }[];
  tree?: JSX.Element;
  css: string[];
  /** css.island`…` の CSS。Island の要素の下に入れ子にし、レイヤーの外に置く */
  islandCss: string[];
  /** defineName が返した名前。グローバルな at-rule に使ってよい名前 */
  names: string[];
  /** defineTask の宣言。state は状態(TaskStatus)の番号。アクションの名前は $task<番号> */
  tasks: { state: number; fn: (arg: any, context: { signal: AbortSignal }) => unknown; mode: TaskMode; done?: string; fail?: string }[];
  connects: ((tools: ConnectTools) => void)[];
  /** defineStore したストア(番号はバインディングのパス "s0" の番号) */
  stores: Store<object, any>[];
  /** defineCommand したコマンド(番号はアクションの名前 $cmd<番号>) */
  commands: CommandContract<any>[];
  /** defineContext したコンテキスト(番号はアクションの名前 ~<番号>.<名前>) */
  contexts: ContextContract<any>[];
  /** Binding.map / when の変換関数(番号は Binding.path の末尾 "|<番号>") */
  transforms: ((value: unknown) => unknown)[];
  /** data-on の $handler番号から引く。値はイベントを受けたときに解決する。 */
  handlers: Handler<Event>[];
}

/** スタンザを、初めて使われるときに実行する(スタンザが自分自身を html に配置できるように)。 */
const definitions = new WeakMap<Function, Def>();
const pending = new WeakMap<Def, () => void>();

export function ensureDefined(def: Def): Def {
  const run = pending.get(def);
  if (run) {
    pending.delete(def);
    // スタンザが投げたら、次に使われたときも同じ例外にする(未完成の定義を黙って返さない)
    try { run(); } catch (error) { pending.set(def, () => { throw error; }); throw error; }
  }
  return def;
}

/**
 * ページからスタンザを辿り、出会った順に定義へ ID を振る。ビルドとブラウザで同じ順になるので、
 * HTML の data-stanza から定義を引ける。同じ定義を別のページで使えば、ページごとに振り直す。
 */
export function collectDefs(start: Def, ids = new Map<string, Def>()): Map<string, Def> {
  // 既に ID を振った定義(先に mount したものなど)はそのまま使い、新しい定義にだけ続きの番号を振る
  const seen = new Set<Def>(ids.values());
  const discovered: Def[] = [];
  const visit = (def: Def) => {
    if (seen.has(def)) return;
    seen.add(def);
    discovered.push(def);
    walkPlacements(ensureDefined(def).tree, visit);
  };
  // 途中の定義が投げても、再試行で検査を飛ばさないよう、辿り終えてから登録する
  visit(start);
  for (const def of discovered) {
    def.id = String(ids.size);
    ids.set(def.id, def);
  }
  return ids;
}

function walkPlacements(child: unknown, visit: (def: Def) => void): void {
  if (!child || typeof child !== "object") return;
  if (Array.isArray(child)) { for (const c of child) walkPlacements(c, visit); return; }
  const node = child as { kind?: string; children?: unknown; stanza?: unknown; row?: unknown; child?: unknown };
  if (node.kind === "place") {
    visit(defOf(node.stanza, false));
    walkPlacements(node.children, visit);
  } else if (node.kind === "element") walkPlacements(node.children, visit);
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
  | { kind: "initial"; owner: Def; index: number }
  | { kind: "task"; owner: Def; index: number }
  | { kind: "store"; owner: Def; index: number }
  | { kind: "command"; owner: Def; index: number }
  | { kind: "context"; owner: Def; index: number };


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
 * いま実行中のスタンザのデファイナ(入れ子で実行されることがあるので積む)。デファイナは、いちばん上のスタンザにハンドルを定義する。
 * スタンザは初めて使われるときに同期的に 1 回だけ実行されるので、React のフックと同じく、呼び出しの文脈から所有者が決まる
 */
const defining: Definers[] = [];
const definingDefs: Def[] = [];

function assertDefining(owner: Def, method: string): void {
  if (definingDefs.at(-1) !== owner) {
    throw new Error(`${owner.id}: バインディングの ${method}(…) は、そのスタンザの中で同期的に呼びます`);
  }
}

function definersFor(name: keyof Definers): Definers {
  const definers = defining.at(-1);
  if (!definers) throw new Error(`${name} はスタンザの中で、同期的に呼びます(const Example = () => { const … = ${name}(…); return { view }; };)。connect の中やモジュールの最上位、スタンザが return した後には呼べません`);
  return definers;
}

/** スタンザを、デファイナの所有者を def にして実行する */
function withDefiners<T>(def: Def, run: () => T): T {
  defining.push(createDefiners(def));
  definingDefs.push(def);
  try { return run(); } finally { definingDefs.pop(); defining.pop(); }
}

export const defineState: Definers["defineState"] = (initial, actions) => definersFor("defineState").defineState(initial, actions);
export const defineRef = ((tag: never) => definersFor("defineRef").defineRef(tag)) as Definers["defineRef"];
export const defineDerived = ((source: never, fn: never) => definersFor("defineDerived").defineDerived(source, fn)) as Definers["defineDerived"];
export const defineEach = ((source: never, items: never, key: never) => definersFor("defineEach").defineEach(source, items, key)) as Definers["defineEach"];
export const defineInitial = ((source: never, fn: never) => definersFor("defineInitial").defineInitial(source, fn)) as Definers["defineInitial"];
export const defineName: Definers["defineName"] = label => definersFor("defineName").defineName(label);
export const defineTask: Definers["defineTask"] = (fn, options) => definersFor("defineTask").defineTask(fn, options);
export const defineStore: Definers["defineStore"] = store => definersFor("defineStore").defineStore(store);
export const defineHandler: Definers["defineHandler"] = fn => definersFor("defineHandler").defineHandler(fn);
export const defineCommand: Definers["defineCommand"] = command => definersFor("defineCommand").defineCommand(command);
export const defineContext: Definers["defineContext"] = context => definersFor("defineContext").defineContext(context);

/** defineName の通し番号。スタンザが実行される順に振るので、スタンザの ID(ページごと)とは別に、プロセスの中で一意 */
let nameSerial = 0;

function createDefiners(def: Def) {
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

  /** ハンドル(状態または props)から、一覧と派生の値のソースを決める */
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
    if (typeof items !== "function" || typeof key !== "function") throw new TypeError(`${def.id}: defineEach にはソースと、項目の配列を返す関数と、キーを返す関数を渡します`);
    return eachHandle(def.eaches.push({ state: sourceOf(source, "defineEach"), items, key }) - 1);
  }

  /** 一覧のハンドル。map の中でだけ、行の中の一覧(row.each)を宣言できる */
  function eachHandle(index: number) {
    const value = new Binding<object>(def, `r${index}`);
    const bind = value.bind;
    let mapped = false;
    let mapping = false;
    const each = (inner: (item: any) => readonly object[], key: (item: any) => string) => {
      if (!mapping) throw new Error(`${def.id}: row.each(…) は、その行の map(…) の中でだけ書けます`);
      if (typeof inner !== "function" || typeof key !== "function") throw new TypeError(`${def.id}: row.each には、行の項目から配列を返す関数と、キーを返す関数を渡します(g.each(g => g.items, i => i.id))`);
      const outer = def.eaches[index]!;
      return eachHandle(def.eaches.push({ state: outer.state, parent: index, items: inner, key }) - 1);
    };
    return {
      map(row: (row: RowHandle<object>) => unknown) {
        // 1 つの defineEach は 1 か所に描く。2 か所に描くと、行の要素(element / ref)がどちらの行か決まらない
        if (mapped) throw new Error(`${def.id}: 1 つの defineEach の map は 1 か所にだけ書きます。同じ一覧を 2 か所に描くときは defineEach を 2 つ宣言します`);
        mapped = true;
        mapping = true;
        try { return { kind: "each", owner: def, index, row: row({ value, bind, each } as never) }; }
        finally { mapping = false; }
      },
      [HANDLE]: { kind: "each", owner: def, index },
    } as never;
  }

  function defineDerived(source: StateHandle<object>, fn: (s: any) => object) {
    const index = def.derives.push({ state: sourceOf(source, "defineDerived"), fn }) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `d${index}`, key) : undefined });
    return { bind, [HANDLE]: { kind: "derive", owner: def, index } } as never;
  }

  function defineInitial(source: unknown, fn: (input: any) => FormValue) {
    if (typeof fn !== "function") throw new TypeError(`${def.id}: defineInitial にはソースと、初期値を返す関数を渡します(defineInitial(props, p => p.title))`);
    const info = (source as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    const row = info?.kind === "each" && info.owner === def ? info.index : undefined;
    const state = row === undefined ? sourceOf(source, "defineInitial") : undefined;
    const index = def.initials.push({ state, row, fn }) - 1;
    const marker = new InitialMarker(def, index, row);
    Object.defineProperty(marker, HANDLE, { value: { kind: "initial", owner: def, index } });
    return marker as never;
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
        if (!Object.hasOwn(initial, key)) throw new TypeError(`${def.id}: タスクの状態に ${key} はありません(pending、error)`);
        return new Binding(def, String(state), key);
      },
    });
    return { kind: "task", bind, run: new ActionRef(def, `$task${index}`), [HANDLE]: { kind: "task", owner: def, index } };
  }

  function defineStore(store: Store<object, any>) {
    if (!isStore(store)) throw new TypeError(`${def.id}: defineStore には createStore(…) で作ったストアを渡します`);
    if (def.stores.includes(store)) throw new Error(`${def.id}: 同じストアを 2 回 defineStore しています`);
    const index = def.stores.push(store) - 1;
    const bind = new Proxy({}, { get: (_, key) => typeof key === "string" ? new Binding(def, `s${index}`, key) : undefined });
    const actions = new Proxy({}, { get: (_, key) => typeof key === "string" ? new ActionRef(def, `${index}.${key}`, undefined, "store") : undefined });
    return { kind: "store", bind, actions, [HANDLE]: { kind: "store", owner: def, index } };
  }

  function defineHandler<E extends Event>(fn: Handler<E>) {
    if (typeof fn !== "function") throw new TypeError(`${def.id}: defineHandler には DOM イベントを受け取る関数を渡します`);
    const index = def.handlers.push(fn as Handler<Event>) - 1;
    return new HandlerRef<E>(def, `$handler${index}`);
  }

  function defineCommand(command: CommandContract) {
    if (!(command instanceof CommandContract)) throw new TypeError(`${def.id}: defineCommand には createCommand(…) で作った契約を渡します`);
    if (def.commands.includes(command)) throw new Error(`${def.id}: コマンド ${command.name} を 2 回 defineCommand しています`);
    const index = def.commands.push(command) - 1;
    return { kind: "command", send: new ActionRef(def, `$cmd${index}`), [HANDLE]: { kind: "command", owner: def, index } };
  }

  function defineContext<T>(context: ContextContract<T>) {
    if (!(context instanceof ContextContract)) throw new TypeError(`${def.id}: defineContext には createContext(…) で作った契約を渡します`);
    if (def.contexts.includes(context)) throw new Error(`${def.id}: コンテキスト ${context.name} を 2 回 defineContext しています`);
    const index = def.contexts.push(context) - 1;
    const info: HandleInfo = { kind: "context", owner: def, index };
    return new Proxy({ kind: "context" }, {
      get: (target, key) => key === HANDLE ? info : typeof key === "symbol" || key === "kind"
        ? (target as Record<string | symbol, unknown>)[key]
        : new ActionRef(def, `${index}.${key}`, undefined, "context"),
    }) as never;
  }

  return { defineState, defineRef, defineEach, defineDerived, defineInitial, defineName, defineTask, defineStore, defineCommand, defineHandler, defineContext } as unknown as Definers;
}

const STANZA_KEYS = ["view", "style", "connect"];

/** スタンザが返したものを確かめて、定義に反映する。 */
function applyDefinition(def: Def, value: unknown): void {
  if (!value || typeof value !== "object") throw new TypeError(`${def.id}: スタンザは { view, style, connect } を返します`);
  const record = value as Partial<Blueprint>;
  for (const key of Object.keys(record)) {
    if (!STANZA_KEYS.includes(key)) {
      const hint = key === "channels" ? "。channels は createRoot の設定に書きます" : "";
      throw new TypeError(`${def.id}: 定義に ${key} は書けません(書けるのは ${STANZA_KEYS.join("、")})${hint}`);
    }
  }
  if (!record.view || typeof record.view !== "object") throw new TypeError(`${def.id}: view にはマークアップを渡します(view: html(<div>…</div>))`);
  const styles = record.style === undefined ? [] : Array.isArray(record.style) ? record.style : [record.style];
  for (const style of styles) {
    if (typeof style === "string") def.css.push(style);
    else if (style instanceof IslandSheet) def.islandCss.push(style.text);
    else throw new TypeError(`${def.id}: style には css\`…\` か css.island\`…\`、またはその配列を渡します`);
  }
  if (record.connect !== undefined) {
    if (typeof record.connect !== "function") throw new TypeError(`${def.id}: connect には関数を渡します`);
    def.connects.push(record.connect);
  }
  def.tree = record.view;
}

export function handleInfo<K extends HandleInfo["kind"]>(handle: unknown, kind: K, owner?: Def): Extract<HandleInfo, { kind: K }> {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info || info.kind !== kind) throw new TypeError(`${kind} のハンドルではありません`);
  if (owner && info.owner !== owner) throw new Error(`${owner.id}: 別のスタンザ(${info.owner.id})のハンドルを使っています`);
  return info as never;
}

/** 定義を関数ごとに 1 つ作り、初めて必要になったときに評価する。 */
export function defOf(value: unknown, run = true): Def {
  if (typeof value !== "function") throw new TypeError("スタンザを渡します");
  let def = definitions.get(value);
  if (!def) {
    const created: Def = {
      id: "stanza", name: value.name, states: [], actions: [], refs: {}, needs: false, eaches: [], derives: [], initials: [], css: [], islandCss: [], names: [], tasks: [], connects: [], stores: [], commands: [], contexts: [], transforms: [], handlers: [],
    };
    definitions.set(value, created);
    pending.set(created, () => {
      const props = value.length > 0 ? createProps(created) : undefined;
      applyDefinition(created, withDefiners(created, () => value(props)));
    });
    def = created;
  }
  return run ? ensureDefined(def) : def;
}
