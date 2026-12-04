// 画面の状態と遷移。タブの純粋な遷移(tabs-model.ts)に、ドラッグ中の印を足したもの。DOM を知らない。
import * as tabs from "./tabs-model.ts";
import type { TabsState } from "./tabs-model.ts";

export const documents = [
  { id: "spring", title: "春", text: "春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。" },
  { id: "summer", title: "夏", text: "夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。" },
  { id: "autumn", title: "秋", text: "秋は夕暮れ。夕日のさして山の端いと近うなりたるに、烏の寝どころへ行くとて、三つ四つ、二つ三つなど飛びいそぐさへあはれなり。" },
  { id: "winter", title: "冬", text: "冬はつとめて。雪の降りたるは言ふべきにもあらず、霜のいと白きも、またさらでもいと寒きに、火など急ぎおこして、炭もて渡るもいとつきづきし。" },
] as const;

export type Side = "before" | "after";

/** ドラッグ中の印(一時的な状態。保存しない) */
export interface Drag {
  readonly dragging: string | null;
  readonly over: string | null;
  readonly side: Side;
}

export interface ViewState {
  readonly tabs: TabsState;
  readonly drag: Drag;
}

const noDrag: Drag = { dragging: null, over: null, side: "before" };
export const initial: ViewState = { tabs: tabs.emptyTabs(), drag: noDrag };

const titleOf = (id: string) => documents.find(doc => doc.id === id)?.title ?? id;

export interface DocRow { id: string; title: string; current: boolean }
export interface TabRow {
  id: string;
  title: string;
  closeLabel: string;
  selected: boolean;
  preview: boolean;
  dragging: boolean;
  /** "none" | "before" | "after" */
  drop: string;
}

export const docRows = (st: ViewState): DocRow[] =>
  documents.map(doc => ({ id: doc.id, title: doc.title, current: doc.id === st.tabs.active }));

export const tabRows = (st: ViewState): TabRow[] => st.tabs.tabs.map(id => ({
  id,
  title: titleOf(id),
  closeLabel: `${titleOf(id)}を閉じる`,
  selected: id === st.tabs.active,
  preview: id === st.tabs.preview,
  dragging: id === st.drag.dragging,
  drop: id === st.drag.over ? st.drag.side : "none",
}));

export const describe = (st: ViewState) => {
  const doc = documents.find(d => d.id === st.tabs.active);
  return {
    noTabs: st.tabs.tabs.length === 0,
    empty: !doc,
    text: doc?.text ?? "左の一覧から文書を開いてください。",
  };
};

/** 保存する部分(ドラッグ中の印は保存しない) */
export const persistent = (st: ViewState): TabsState => st.tabs;

// ---- 遷移 ----
const lift = (st: ViewState, next: TabsState): ViewState => (next === st.tabs ? st : { ...st, tabs: next });

export const restore = (st: ViewState, saved: unknown): ViewState => lift(st, tabs.restore(saved));
export const open = (st: ViewState, id: string) => lift(st, tabs.open(st.tabs, id));
export const openPinned = (st: ViewState, id: string) => lift(st, tabs.open(st.tabs, id, { pin: true }));
export const pin = (st: ViewState, id: string) => lift(st, tabs.pin(st.tabs, id));
export const close = (st: ViewState, id: string) => lift(st, tabs.close(st.tabs, id));
export const selectByDigit = (st: ViewState, digit: number) => lift(st, tabs.selectByDigit(st.tabs, digit));

export const dragStart = (st: ViewState, id: string): ViewState => ({ ...st, drag: { ...noDrag, dragging: id } });

/** 自分自身の上には印を出さない。同じ値なら同じ状態を返す(描き直さない)。 */
export const dragOver = (st: ViewState, id: string, side: Side): ViewState => {
  const over = id === st.drag.dragging ? null : id;
  if (over === st.drag.over && (over === null || side === st.drag.side)) return st;
  return { ...st, drag: { ...st.drag, over, side } };
};

export const dragEnd = (st: ViewState): ViewState => (st.drag === noDrag ? st : { ...st, drag: noDrag });

/** moved を target の前か後ろへ落とす。 */
export const drop = (st: ViewState, moved: string, target: string, after: boolean): ViewState => {
  const index = st.tabs.tabs.indexOf(target) + (after ? 1 : 0);
  return { tabs: tabs.move(st.tabs, moved, index), drag: noDrag };
};

export const actions = { restore, open, openPinned, pin, close, selectByDigit, dragStart, dragOver, dragEnd, drop };
