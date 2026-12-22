// ランタイムが共有する型と、文書に 1 つの状態(インスタンスの表、定義の表、文書全体のクリーンアップ)。
// どのモジュールからも引かれる土台なので、ほかのモジュールの関数は持たない。

import type { ContextContract, Def, StateView } from "../define.ts";
import type { Table } from "./table.ts";

export interface Instance {
  def: Def;
  /** props を渡す側のスタンザ。 */
  parent?: Instance;
  root: Element;
  signal: AbortSignal;
  /** 最初の描画を終えたか */
  mounted: boolean;
  states: StateCell<object>[];
  actions: Record<string, (...args: unknown[]) => void>[];
  deps: Record<string, unknown> | undefined;
  /** 固定で配置した子(present で配置した子を含む)。ルート要素 → インスタンス。同じスタンザを何度配置してもよい */
  children: Map<Element, Instance>;
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 外側の一覧ごとのインデックス(テンプレート・コンテナ・キー → 行の要素)。querySelector で探さずに引く */
  eachSites: (EachSite | undefined)[];
  /** 行の要素の親 → 一覧の行コンテナ(行の中の一覧は、外側の行ごとに行コンテナがある) */
  sites: WeakMap<Element, EachSite>;
  /** 行コンテナに振る番号(行グループのインデックスのキーに使う) */
  siteSerial: number;
  /** 配置されていなかった一覧を探した時の table.version(構造が変わるまで探し直さない) */
  eachAbsent: number[];
  /** 一覧ごとの、前に作った項目の表のソース(ソース・項目の配列・キーの並び) */
  eachState: ({ source: unknown; items: readonly object[]; keys: string[] } | undefined)[];
  /** バインディング・条件・子のレコードと、ソースのフィールドのインデックス(W34) */
  table: Table;
  /** 1 回の再描画の間だけ覚えておく派生の値(番号 → 値) */
  deriveRound: Map<number, object> | undefined;
  /** 一覧の行に配置したスタンザのインスタンス。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 再描画の最中か。最中に状態が変わったら dirty を立て、終わってからもう一度描く */
  rendering: boolean;
  dirty: boolean;
  /** use(derive) で購読された派生の値(前の値と、通知する先) */
  derived: {
    last: object | undefined;
    listeners: Set<(value: object) => void>;
    observed?: { value: object; listeners: Set<() => void> };
  }[];
  /** 親のバインディングから受け取った値の前回値。変わったときだけ再描画する */
  inputs: unknown[] | undefined;
  /** defineStore したストア本体(番号は def.stores と同じ) */
  stores: StoreEntry[];
  /** このインスタンスが子孫へ引き継ぐコンテキストの表 */
  contexts: Map<ContextContract<any>, unknown> | undefined;
  /** defineContext で受け取る値(番号は def.contexts と同じ。マウント時に 1 回だけ解決する) */
  contextValues: unknown[];
  stop(): void;
}

/** 一覧 1 つぶんのインデックス。テンプレートが DOM から外れたら(present で外された)作り直す。 */
export interface EachSite {
  /** インスタンスの中で一意の番号 */
  id: number;
  /** 一覧の番号(def.eaches) */
  index: number;
  template: HTMLTemplateElement;
  container: Element;
  /** data-key → 行の要素。reconcile が行を足し引きするときに保つ */
  byKey: Map<string, Element>;
  /** 最後に行を合わせたキーの並び(いまのと同じ配列なら、並べ直しを飛ばす) */
  applied: string[] | undefined;
  /** まだインスタンスを作っていない、スタンザの行 */
  unstarted: Element[];
  /** 行の中の一覧の、キー → 項目(外側の一覧は inst.rows) */
  rows: Map<string, object> | undefined;
  /** 行の中の一覧の項目を作った元(外側の行の項目)と、作った項目の配列とキーの並び */
  from: object | undefined;
  items: readonly object[] | undefined;
  keys: string[] | undefined;
}

export const instances = new WeakMap<Element, Instance>();

/** ストア本体。読むだけの状態と、呼べるアクション。 */
export interface StoreEntry {
  get(): object;
  subscribe(listener: (state: object) => void, options?: { signal?: AbortSignal }): () => void;
  actions: Readonly<Record<string, (...args: unknown[]) => void>>;
}

export interface StateCell<S> extends StateView<S> {
  /** 状態を変える。開発者には渡さない(アクションだけが呼ぶ) */
  set(next: S): void;
  /** 開発者に渡す、読むだけの値 */
  view: StateView<S>;
  observe(listener: () => void, options?: { signal?: AbortSignal }): () => void;
  /** 前に通知してから変わったか */
  changed: boolean;
  prepareNotification(): (() => void) | undefined;
}

export interface NeedSpec { action?: string; need?: string; store?: string; context?: string; arg?: string; state?: number; bind?: string; value?: unknown }


/** 定義(ID → 定義)。boot と mount で、出会った順に ID を振る。 */
export const defs = new Map<string, Def>();
/** 文書全体のクリーンアップ(イベントの委譲、DOM 変更検査) */
export const app = new AbortController();
