// html(…) の中の JSX を、ビルド時に HTML へ書き出すための静的な木にする。
// ブラウザ向けのバンドルからは html(…) ごと取り除かれるので、ここはビルド時にしか動かない。

import type { ActionRef, Binding, Def, DEF, PlaceProps, RefMarker, StanzaValue } from "./define.ts";

export const Fragment = Symbol("poetic.fragment");

export interface ElementNode {
  readonly kind: "element";
  readonly tag: string;
  readonly props: Record<string, unknown>;
  readonly children: readonly Child[];
}

export interface PlaceNode {
  readonly kind: "place";
  readonly stanza: StanzaValue<unknown>;
  /** active / present と、子の依存(useNeeds)に渡す値 */
  readonly props: PlaceProps & Record<string, unknown>;
}

/** `rows.map(row => …)` が返す一覧。row は行のマークアップ(根の要素 1 つ)。 */
export interface EachNode {
  readonly kind: "each";
  readonly owner: Def;
  readonly index: number;
  readonly row: Child;
}

export type Child = string | number | boolean | null | undefined | ElementNode | PlaceNode | EachNode | Binding | readonly Child[];

function flatten(children: unknown): Child[] {
  if (children === undefined) return [];
  return Array.isArray(children) ? children.flat(Infinity) : [children as Child];
}

export function jsx(type: unknown, props: Record<string, unknown>): Child {
  const { children, ...rest } = props;
  if (type === Fragment) return flatten(children);
  if (typeof type === "string") return { kind: "element", tag: type, props: rest, children: flatten(children) };
  if (typeof type === "function") {
    if (children !== undefined) throw new Error("配置したスタンザに子要素は渡せません");
    return { kind: "place", stanza: type as StanzaValue<unknown>, props: rest as PlaceProps & Record<string, unknown> };
  }
  throw new TypeError(`JSX に使えない要素です: ${String(type)}`);
}
export const jsxs = jsx;

/** 属性に書ける値。実行時の値(関数、オブジェクト)は書けない。 */
type AttrValue = string | number | boolean | null | undefined | Binding<string | number | boolean>;

/** T はタグ名。ref はタグ名が一致する useRef("T") だけを受け付ける。 */
type Attributes<T extends string> = {
  [name: string]: AttrValue | ActionRef<[]> | RefMarker | JSX.Element;
} & {
  [event: `on${Capitalize<string>}`]: ActionRef<[]>;
} & {
  /** 見た目は css で書き、状態はチャネルで渡す。style 属性は書けない。 */
  style?: never;
  ref?: RefMarker<T>;
  /** true になったときにフォーカスを移す(属性は書かない)。最初の描画では動かさない */
  focus?: Binding<boolean>;
  children?: JSX.Element;
};

type KnownElements = { [K in keyof HTMLElementTagNameMap]: Attributes<K> };

export declare namespace JSX {
  type Element = Child;
  type ElementType = string | (((props: any) => Child) & { readonly [DEF]: Def });
  interface IntrinsicElements extends KnownElements {
    [tag: string]: Attributes<string>;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
}
