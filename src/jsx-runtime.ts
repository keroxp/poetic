// view の JSX を、静的な木にする。ビルドはこの木から HTML を書き、ブラウザは起動時にこの木からスタンザを辿る(ID を振る)。
// 構文の書き換えはしない。TS / oxc の標準の JSX 変換(jsxImportSource: "poetic")だけで動く。

import { EVENTS, ELEMENT_ATTRS, GLOBAL_ATTRS, type INITIAL_ATTRS } from "./dom-names.ts";
import { Binding, Island, Slot, type ActionRef, type HandlerRef, type Def, type InitialMarker, type RefMarker, type Stanza, type StanzaPlacementProps } from "./define.ts";

export const Fragment = Symbol("poetic.fragment");

export interface ElementNode {
  readonly kind: "element";
  readonly tag: string;
  readonly props: Record<string, unknown>;
  readonly children: readonly Child[];
  /** <Island />:中をランタイムの外に置く要素(<div data-island>) */
  readonly island?: true;
}

export interface PlaceNode {
  readonly kind: "place";
  readonly stanza: Stanza;
  /** 子の props に渡す値 */
  readonly props: Record<string, unknown>;
  /** `<X present={バインディング} />` の条件。true の間だけ DOM ごと配置する */
  readonly when?: Binding<boolean>;
  /** 子のスロット(<Slot />)に描く子要素。所有者は親スタンザ */
  readonly children: readonly Child[];
}

/** <Slot />:配置されたスタンザが、渡された children を描く位置 */
export interface SlotNode {
  readonly kind: "slot";
  readonly props: Record<string, unknown>;
}

/** `rows.map(row => …)` が返す一覧。row は行のマークアップ(ルート要素 1 つ)。 */
export interface EachNode {
  readonly kind: "each";
  readonly owner: Def;
  readonly index: number;
  readonly row: Child;
}

/** `<ul present={state.bind.open}>…</ul>`:条件が true の間だけ、要素を DOM ごと配置する。 */
export interface WhenNode {
  readonly kind: "when";
  readonly condition: Binding;
  readonly child: ElementNode;
}

export type Child = string | number | boolean | null | undefined | ElementNode | PlaceNode | EachNode | WhenNode | SlotNode | Binding | readonly Child[];

/**
 * present 属性:バインディングなら、実行中に出し入れする(要素は WhenNode、スタンザは PlaceNode の when)。
 * 真偽値なら、配置するかしないかをその場で決める。`条件 && <X />` は使えない(バインディングはオブジェクトで、常に真になる)。
 */
function applyPresent(node: ElementNode | PlaceNode, present: unknown): Child {
  if (present === undefined) return node;
  if (typeof present === "boolean") return present ? node : null;
  if (!(present instanceof Binding)) throw new TypeError("present には真偽値のバインディング(state.bind.open、view.bind.x.is(…) など)か真偽値を渡します");
  if (node.kind === "place") return { ...node, when: present as Binding<boolean> };
  if (node.island) throw new Error(`${present.owner.id}: Island に present は付けられません。Island を持つスタンザに present を付けます`);
  return { kind: "when", condition: present, child: node };
}

function flatten(children: unknown): Child[] {
  if (children === undefined) return [];
  return Array.isArray(children) ? children.flat(Infinity) : [children as Child];
}

export function jsx(type: unknown, props: Record<string, unknown>, key?: unknown): Child {
  // key は React の習慣。Poetic では一覧のキーを defineEach が決めるので、書いても効かない。黙って捨てずに通知する
  if (key !== undefined || "key" in props) throw new Error("key は書けません。一覧の行のキーは defineEach(元, 項目の一覧, 項目 => キー) の関数で決めます");
  const { children, present, ...rest } = props;
  if (type === Fragment) {
    if (present !== undefined) throw new Error("Fragment(<>…</>)に present は付けられません。出し入れする要素かスタンザに present を付けます");
    return flatten(children);
  }
  if (typeof type === "string" && /^[a-zA-Z][^\s"'<>/=\u0000-\u001f]*$/.test(type)) return applyPresent({ kind: "element", tag: type, props: rest, children: flatten(children) }, present);
  if (type === Island) {
    if (children !== undefined) throw new Error("Island に子要素は書けません。中身は connect で外のライブラリが作ります");
    return applyPresent({ kind: "element", tag: "div", props: rest, children: [], island: true }, present);
  }
  if (type === Slot) {
    if (children !== undefined) throw new Error("Slot に子要素は書けません。子要素は、スタンザを使う親が渡します");
    if (present !== undefined) throw new Error("Slot に present は付けられません。子要素の出し入れは、親スタンザが present で書きます");
    return { kind: "slot", props: rest };
  }
  if (typeof type === "function") {
    if ("ref" in rest) throw new Error("スタンザには ref を付けられません。ref は要素または Island に付けます");
    return applyPresent({ kind: "place", stanza: type as Stanza, props: rest, children: flatten(children) }, present);
  }
  throw new TypeError(`JSX に使えない要素です: ${String(type)}`);
}
export const jsxs = jsx;

/** 属性に書ける値。実行時の値(関数、オブジェクト)は書けない。 */
type AttrValue = string | number | boolean | null | undefined | Binding<string | number | boolean | null | undefined>;

/** フォームの値の属性(INITIAL_ATTRS)に書ける値。input の value / checked はバインディングも書け、option の selected は初期値か定数だけ */
type InitialValue<T, K> = T extends "input"
  ? K extends "value" ? string | number | null | undefined | InitialMarker<string | number | null | undefined> | Binding<string | number | null | undefined>
  : boolean | null | undefined | InitialMarker<boolean | null | undefined> | Binding<boolean | null | undefined>
  : boolean | null | undefined | InitialMarker<boolean | null | undefined>;
/** <textarea> の中身:定数の文字列、defineInitial の初期値、またはバインディング(プロパティのバインディング) */
type TextareaChildren = string | number | InitialMarker<string | number | null | undefined> | Binding<string | number | null | undefined> | readonly (string | number)[];
/** <select> / <textarea> の value はバインディング(プロパティのバインディング)で書く */
type FormValueProp<T extends string> = T extends "select" | "textarea"
  ? { value?: Binding<string | number | null | undefined> }
  : {};

/** style に書けるもの:カスタムプロパティ(`--x`)の数値かそのバインディング */
type StyleVars = { readonly [name: `--${string}`]: number | null | undefined | Binding<number | null | undefined> };

/** どの要素にも書ける、Poetic の属性。T はタグ名で、ref はタグ名が一致する defineRef("T") だけを受け付ける。 */
type PoeticProps<T extends string> = {
  /** 見た目は css で書き、状態はチャネルで渡す。style 属性は書けず、要素ごとの数値だけをカスタムプロパティで渡せる(`style={{ "--x": row.bind.x }}`)。 */
  style?: StyleVars;
  ref?: RefMarker<T>;
  /** true の間だけ、要素を DOM ごと配置する(属性は書かない)。`条件 && <X />` の代わり */
  present?: Binding<boolean> | boolean;
  // 名前を照合しない要素(string)は、<textarea> の中身も含めて受ける(要素ごとの型が、この型に収まるように)
  children?: string extends T ? JSX.Element | InitialMarker : T extends "textarea" ? TextareaChildren : JSX.Element;
};

/** onclick のような on + DOM のイベント名は、引数なしのアクションか、対応する DOM イベントを受け取れるハンドラ。文字列は書けない。 */
type EventProps = {
  [K in (typeof EVENTS)[number] as `on${K}`]?: ActionRef<[]> | HandlerRef<HTMLElementEventMap[K]>
};

/** HTML 要素 T に書ける属性の名前(dom-names.ts の許可の一覧) */
type AttrName<T extends string> = (typeof GLOBAL_ATTRS)[number] | (T extends keyof typeof ELEMENT_ATTRS ? (typeof ELEMENT_ATTRS)[T][number] : never);

/**
 * HTML 要素の属性。許可の一覧にない名前(書き間違い、要素に合わない属性、React の名前)は型エラー。
 * ハイフンを含む名前(data-*、aria-*)は TypeScript の JSX が照合しないので、どれでも書ける。
 */
type HtmlAttributes<T extends string> = {
  [K in AttrName<T>]?: T extends keyof typeof INITIAL_ATTRS ? K extends (typeof INITIAL_ATTRS)[T][number] ? InitialValue<T, K> : AttrValue : AttrValue;
} & FormValueProp<T> & EventProps & PoeticProps<T>;

/** SVG、MathML、カスタム要素の属性。要素ごとの一覧がないので名前は照合しない(イベント名は実行時に EVENTS で確かめる。onclik のような書き間違いは型では止められず、実行時の例外になる) */
type OtherAttributes = {
  [name: string]: AttrValue | StyleVars | InitialMarker | EventProps[keyof EventProps] | RefMarker | JSX.Element;
} & EventProps & {
  /** onclick のような React の書き方(on の後ろが大文字)は書けない。onclick と書く(onCLICK など混在も実行時に例外) */
  [event: `on${Capitalize<string>}`]: never;
} & {
  /** React の名前は書けない。class と書く */
  className?: never;
  /** React の名前は書けない。for と書く */
  htmlFor?: never;
  /** 一覧のキーは defineEach(元, 項目の一覧, 項目 => キー) で決める。key は書けない */
  key?: never;
} & PoeticProps<string>;

type KnownElements = { [K in keyof HTMLElementTagNameMap]: HtmlAttributes<K> };

export declare namespace JSX {
  type Element = Child;
  type ElementType = string | typeof Island | typeof Slot | Stanza;
  type LibraryManagedAttributes<C, P> = [C] extends [typeof Island | typeof Slot] ? P
    : [C] extends [Stanza] ? StanzaPlacementProps<C>
    : P;
  interface IntrinsicElements extends KnownElements {
    [tag: string]: OtherAttributes;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
}
