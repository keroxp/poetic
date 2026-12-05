// html(…) の中の JSX を、ビルド時に HTML へ書き出すための静的な木にする。
// ブラウザ向けのバンドルからは html(…) ごと取り除かれるので、ここはビルド時にしか動かない。

import { Binding, Island, Slot, type ActionRef, type Def, type DEF, type PlacementProps, type RefMarker } from "./define.ts";
export { registerStanza, registerPage } from "./define.ts";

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
  readonly stanza: { readonly [DEF]: Def };
  /** 子の props に渡す値 */
  readonly props: Record<string, unknown>;
  /** `{条件 && <X />}` の条件。true の間だけ DOM ごと置く */
  readonly when?: Binding<boolean>;
  /** 子の差し込み口(<Slot />)に描く中身。持ち主は置いた側 */
  readonly children: readonly Child[];
}

/** <Slot />:置かれたスタンザが、渡された children を描く位置 */
export interface SlotNode {
  readonly kind: "slot";
  readonly props: Record<string, unknown>;
}

/** `rows.map(row => …)` が返す一覧。row は行のマークアップ(根の要素 1 つ)。 */
export interface EachNode {
  readonly kind: "each";
  readonly owner: Def;
  readonly index: number;
  readonly row: Child;
}

/** `{state.bind.open && <ul>…</ul>}`:条件が true の間だけ、要素を DOM ごと置く。プラグインが when(…) に書き換える。 */
export interface WhenNode {
  readonly kind: "when";
  readonly condition: Binding;
  readonly child: ElementNode;
}

export type Child = string | number | boolean | null | undefined | ElementNode | PlaceNode | EachNode | WhenNode | SlotNode | Binding | readonly Child[];

/**
 * html の中の `条件 && <X />`。条件が束縛なら、実行中に出し入れする(要素は WhenNode、スタンザは PlaceNode の when)。
 * 束縛でなければ、ふつうの && と同じ。
 */
export function when(condition: unknown, child: Child): Child {
  if (!(condition instanceof Binding)) return condition ? child : null;
  const node = child as ElementNode | PlaceNode | null;
  if (node && typeof node === "object" && !Array.isArray(node) && node.kind === "place") {
    if (node.when) throw new Error(`${condition.owner.id}: 条件 && を重ねられません。条件は useDerive で 1 つにまとめます`);
    return { ...node, when: condition as Binding<boolean> };
  }
  if (!node || typeof node !== "object" || Array.isArray(node) || node.kind !== "element") {
    throw new Error(`${condition.owner.id}: 条件 && の右には、要素かスタンザを 1 つ書きます`);
  }
  return { kind: "when", condition, child: node };
}

/** html の中の `条件 ? <A /> : <B />`。条件が束縛なら、条件と反転した条件の when を並べる。 */
export function choose(condition: unknown, yes: Child, no: Child): Child {
  if (!(condition instanceof Binding)) return condition ? yes : no;
  return [when(condition, yes), no === null || no === undefined ? null : when(condition.not(), no)];
}

function flatten(children: unknown): Child[] {
  if (children === undefined) return [];
  return Array.isArray(children) ? children.flat(Infinity) : [children as Child];
}

export function jsx(type: unknown, props: Record<string, unknown>): Child {
  const { children, ...rest } = props;
  if (type === Fragment) return flatten(children);
  if (typeof type === "string") return { kind: "element", tag: type, props: rest, children: flatten(children) };
  if (type === Island) {
    if (children !== undefined) throw new Error("Island に子要素は書けません。中身は connect で外のライブラリが作ります");
    return { kind: "element", tag: "div", props: rest, children: [], island: true };
  }
  if (type === Slot) {
    if (children !== undefined) throw new Error("Slot に子要素は書けません。中身は置き場所で渡されます");
    return { kind: "slot", props: rest };
  }
  if (typeof type === "function") {
    if ("present" in rest) throw new Error("present はなくなりました。DOM ごと出し入れするときは {条件 && <X />} と書きます");
    if ("ref" in rest) throw new Error("スタンザには ref を付けられません。ref は要素または Island に付けます");
    if ("active" in rest) throw new Error("active はなくなりました。DOM ごと出し入れするときは {条件 && <X />} と書きます");
    return { kind: "place", stanza: type as typeof type & PlaceNode["stanza"], props: rest, children: flatten(children) };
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
// 戻り値を無視できる関数ではなく、実際に値を返さない関数に限る。
type StanzaFunction = (props: never) => void | undefined;

export declare namespace JSX {
  type Element = Child;
  type ElementType = string | typeof Island | typeof Slot | StanzaFunction;
  type LibraryManagedAttributes<C, P> =
    C extends typeof Island | typeof Slot ? P
    : C extends (...args: infer Args) => void | undefined
      ? Args extends [] ? { children?: Element } : PlacementProps<P>
      : P;
  interface IntrinsicElements extends KnownElements {
    [tag: string]: Attributes<string>;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
}
