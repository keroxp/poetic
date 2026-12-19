// ランタイムが共有する型と、文書に 1 つの状態(インスタンスの表、定義の表、文書全体の後片付け)。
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
  /** 固定で置いた子(条件 && で置いた子を含む)。根の要素 → インスタンス。同じスタンザを何度置いてもよい */
  children: Map<Element, Instance>;
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 外側の一覧ごとの索引(テンプレート・コンテナ・キー → 行の要素)。querySelector で探さずに引く */
  eachSites: (EachSite | undefined)[];
  /** 行の要素の親 → 一覧の置き場所(行の中の一覧は、外側の行ごとに置き場所がある) */
  sites: WeakMap<Element, EachSite>;
  /** 置き場所に振る番号(行の記録の索引のキーに使う) */
  siteSerial: number;
  /** 置かれていなかった一覧を探した時の table.version(構造が変わるまで探し直さない) */
  eachAbsent: number[];
  /** 一覧ごとの、前に作った項目の表の元(出どころ・項目の配列・キーの並び) */
  eachState: ({ source: unknown; items: readonly object[]; keys: string[] } | undefined)[];
  /** 束縛・条件・子の記録と、出どころの欄の索引(W34) */
  table: Table;
  /** 1 回の描き直しの間だけ覚えておく派生の値(番号 → 値) */
  deriveRound: Map<number, object> | undefined;
  /** 一覧の行に置いたスタンザのインスタンス(attach)。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 描き直しの最中か。最中に状態が変わったら dirty を立て、終わってからもう一度描く */
  rendering: boolean;
  dirty: boolean;
  /** use(derive) で購読された派生の値(前の値と、知らせる先) */
  derived: {
    last: object | undefined;
    listeners: Set<(value: object) => void>;
    observed?: { value: object; listeners: Set<() => void> };
  }[];
  /** 親の束縛から受け取った値の前回値。変わったときだけ描き直す */
  inputs: unknown[] | undefined;
  /** defineStore したストアの実体(番号は def.stores と同じ) */
  stores: StoreEntry[];
  /** このインスタンスが子孫へ引き継ぐ静的コンテキストの表 */
  contexts: Map<ContextContract<any>, unknown> | undefined;
  /** defineContext した依存の実体(番号は def.contexts と同じ。マウント時に 1 回だけ解決する) */
  contextValues: unknown[];
  stop(): void;
}

/** 一覧 1 つぶんの索引。テンプレートが DOM から外れたら(present で外された)作り直す。 */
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

/** ストアの実体。読むだけの状態と、呼べるアクション。 */
export interface StoreEntry {
  get(): object;
  subscribe(listener: (state: object) => void, options?: { signal?: AbortSignal }): () => void;
  actions: Readonly<Record<string, (...args: unknown[]) => void>>;
}

export interface StateCell<S> extends StateView<S> {
  /** 状態を変える。書き手には渡さない(アクションだけが呼ぶ) */
  set(next: S): void;
  /** 書き手に渡す、読むだけの実体 */
  view: StateView<S>;
  observe(listener: () => void, options?: { signal?: AbortSignal }): () => void;
  /** 前に知らせてから変わったか */
  changed: boolean;
  prepareNotification(): (() => void) | undefined;
}

export interface NeedSpec { action?: string; need?: string; store?: string; context?: string; arg?: string; state?: number; bind?: string; value?: unknown }


/** 定義(ID → 定義)。boot と mount で、出会った順に ID を振る。 */
export const defs = new Map<string, Def>();
/** 文書全体の後片付け(イベントの委譲、見張り) */
export const app = new AbortController();
