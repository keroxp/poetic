// チャネル:状態を data-* 属性と CSS 変数に写すための契約。
// 形(名前、値の範囲、既定値)だけを持ち、状態も DOM も知らない。
// 書くのはページの定義の channels 欄:`channels: [layout.from(state, st => ({ … }))]`。

import type { StateHandle } from "./define.ts";

/** 属性に書く値の範囲(セレクタ `is()` で読む)。 */
export interface AttrDomain<T> {
  readonly target: "attr";
  readonly default: T;
  /** 値を属性の文字列にする。範囲外なら例外。 */
  format(value: T): string;
}

/** CSS 変数に書く値の範囲(`var()` で読む)。 */
export interface VarDomain<T> {
  readonly target: "var";
  readonly default: T;
  format(value: T): string;
}

export type Domain<T> = AttrDomain<T> | VarDomain<T>;
export type Shape = Record<string, Domain<any>>;
export type ValueOf<D> = D extends Domain<infer T> ? T : never;
export type Values<S extends Shape> = { [K in keyof S]: ValueOf<S[K]> };
type KeysOf<S extends Shape, Target> = { [K in keyof S]: S[K] extends { target: Target } ? K : never }[keyof S] & string;

export function bool(options: { default: boolean }): AttrDomain<boolean> {
  return {
    target: "attr",
    default: options.default,
    format(value) {
      if (typeof value !== "boolean") throw new TypeError(`bool に真偽値以外が渡されました: ${String(value)}`);
      return String(value);
    },
  };
}

export function oneOf<const V extends string>(values: readonly V[], options: { default: V }): AttrDomain<V> {
  return {
    target: "attr",
    default: options.default,
    format(value) {
      if (!values.includes(value)) throw new TypeError(`oneOf の候補にない値です: ${String(value)}`);
      return value;
    },
  };
}

/** 数値を px の CSS 変数にする。範囲外の値は丸めて範囲に収める。 */
export function px(options: { min: number; max: number; default: number }): VarDomain<number> {
  return {
    target: "var",
    default: options.default,
    format(value) {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`px に数値以外が渡されました: ${String(value)}`);
      return `${Math.min(options.max, Math.max(options.min, Math.round(value)))}px`;
    },
  };
}

/** チャネルへの書き込み:ページの状態と、そこからチャネルの値への写し。`channel.from(state, map)` が作る */
export class ChannelWrite {
  readonly channel: ChannelValue<Shape>;
  readonly state: unknown;
  readonly map: (state: any) => Record<string, unknown>;
  constructor(channel: ChannelValue<Shape>, state: unknown, map: (state: any) => Record<string, unknown>) {
    this.channel = channel;
    this.state = state;
    this.map = map;
  }
}

const kebab = (name: string) => name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());

export interface ChannelValue<S extends Shape> {
  readonly name: string;
  readonly shape: S;
  /**
   * その値のときに一致するセレクタ。既定値なら、まだ書かれていない状態も含める。
   * 単独で書けば自分の根の要素、後ろに子孫セレクタを続ければ自分の中の要素を指す。
   */
  is<K extends KeysOf<S, "attr">>(key: K, value: ValueOf<S[K]>): string;
  /** 既定値をフォールバックに持つ `var()`。 */
  var<K extends KeysOf<S, "var">>(key: K): string;
  /** ページの状態をこのチャネルに写す。ページの定義の channels 欄に並べる。map はチャネルのキーをすべて返す */
  from<T extends object>(state: StateHandle<T>, map: (state: T) => Values<S>): ChannelWrite;
  /** 内部用:キーに対応する属性名か CSS 変数名。 */
  slot(key: keyof S & string): { target: "attr" | "var"; name: string };
}

export function Channel<const S extends Shape>(name: string, shape: S): ChannelValue<S> {
  if (new.target) throw new TypeError("Channel は new なしで呼びます: Channel(name, shape)");
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new TypeError(`チャネルの名前は小文字の英数字とハイフンにします: ${name}`);
  const slot = (key: string) => {
    const domain = shape[key];
    if (!domain) throw new TypeError(`チャネル ${name} にキー ${key} はありません`);
    return domain.target === "attr"
      ? { target: "attr" as const, name: `data-${name}-${kebab(key)}` }
      : { target: "var" as const, name: `--${name}-${kebab(key)}` };
  };
  const channel: ChannelValue<S> = {
    name,
    shape,
    slot,
    from(state, map) {
      return new ChannelWrite(channel as unknown as ChannelValue<Shape>, state, map as (state: any) => Record<string, unknown>);
    },
    is(key, value) {
      const domain = shape[key]!;
      const attr = slot(key).name;
      const text = CSS_escape(domain.format(value));
      const root = value === domain.default
        ? `:root:is([${attr}="${text}"], :not([${attr}]))`
        : `:root[${attr}="${text}"]`;
      // CSS はスタンザごとの @scope の中に置かれる。スコープの中のセレクタは、:scope を含まないと
      // 暗黙に「スコープの根の子孫」に限られ、外側の <html> を条件にできない。
      // そこで「スコープの根が、条件を満たす <html> 自身か、その子孫であること」として書く。
      // 根が <html> のページでも、入れ子のスタンザでも同じ形で一致する。
      return `:scope:where(${root}, ${root} *)`;
    },
    var(key) {
      const domain = shape[key]!;
      return `var(${slot(key).name}, ${domain.format(domain.default)})`;
    },
  };
  return channel;
}

// ビルド時(Node)には CSS.escape がないので、属性値に使う範囲だけを自前で逃がす。
function CSS_escape(text: string) {
  return text.replace(/["\\]/g, c => "\\" + c);
}
