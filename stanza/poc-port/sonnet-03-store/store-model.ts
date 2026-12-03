// 03 共有ストアの状態と遷移。DOM を知らない純粋な関数だけを置く。

export type EditorId = "a" | "b";

export const names: Record<EditorId, string> = { a: "エディタ A", b: "エディタ B" };

/** エディタの初めの文章。初期値なので乱数や時刻を使わない。 */
export const texts: Record<EditorId, string> = {
  a: "春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。",
  b: "夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。",
};

// ---- 頻出語パネルの開閉 ----

export interface ToggleState { open: boolean }
export const toggleInitial: ToggleState = { open: false };
export const toggleActions = {
  toggle: (st: ToggleState): ToggleState => ({ open: !st.open }),
};

// ---- エディタ(操作対象) ----

export interface EditorsState {
  /** 操作対象のエディタ。共有ストアの値に当たる */
  active: EditorId;
  /** 文章が編集された回数。文章そのものはブラウザの textarea が持つので、購読者への通知にだけ使う */
  edits: number;
}
export const editorsInitial: EditorsState = { active: "a", edits: 0 };
export const editorsActions = {
  activate: (st: EditorsState, id: EditorId): EditorsState => (st.active === id ? st : { ...st, active: id }),
  edited: (st: EditorsState): EditorsState => ({ ...st, edits: st.edits + 1 }),
};
export const editorsView = (st: EditorsState) => ({ aActive: st.active === "a", bActive: st.active === "b" });

// ---- ステータスバー ----

export interface StatusState { name: string; length: number }
export const statusInitial: StatusState = { name: names.a, length: texts.a.length };
export const statusActions = {
  show: (_: StatusState, name: string, length: number): StatusState => ({ name, length }),
};

// ---- 頻出語パネル ----

export interface Top { char: string; label: string }
export interface StatsState { top: Top[]; computed: number }
export const statsInitial: StatsState = { top: [], computed: 0 };

/** 頻出する文字の上位 8 件。空白と句読点は数えない。 */
export const top = (text: string): Top[] => {
  const counts = new Map<string, number>();
  for (const char of text.replace(/[\s、。]/g, "")) counts.set(char, (counts.get(char) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([char, n]) => ({ char, label: `${char} × ${n}` }));
};

export const statsActions = {
  /** 計算した結果を入れる。回数は結果が同じでも増える */
  show: (st: StatsState, top: Top[]): StatsState => ({ top, computed: st.computed + 1 }),
};
