// 03 共有ストアの状態と遷移。DOM を知らない純粋な関数だけを置く。

export type EditorId = "a" | "b";

export const names: Record<EditorId, string> = { a: "エディタ A", b: "エディタ B" };

/** エディタの初めの文章。初期値なので乱数や時刻を使わない。 */
export const texts: Record<EditorId, string> = {
  a: "春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。",
  b: "夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。",
};

export interface Top { char: string; label: string }

interface StoreState {
  open: boolean;
  active: EditorId;
  texts: Record<EditorId, string>;
  top: Top[];
  computed: number;
}

export const initial: StoreState = { open: false, active: "a", texts, top: [], computed: 0 };

/** 頻出する文字の上位 8 件。空白と句読点は数えない。 */
export const top = (text: string): Top[] => {
  const counts = new Map<string, number>();
  for (const char of text.replace(/[\s、。]/g, "")) counts.set(char, (counts.get(char) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([char, n]) => ({ char, label: `${char} × ${n}` }));
};

function measure(state: StoreState): StoreState {
  if (!state.open) return state;
  return { ...state, top: top(state.texts[state.active]), computed: state.computed + 1 };
}

export const actions = {
  toggle: (state: StoreState): StoreState => measure({ ...state, open: !state.open }),
  activate: (state: StoreState, id: EditorId): StoreState =>
    state.active === id ? state : measure({ ...state, active: id }),
  edit: (state: StoreState, id: EditorId, text: string): StoreState =>
    measure({ ...state, texts: { ...state.texts, [id]: text } }),
};

export const view = (state: StoreState) => ({
  aActive: state.active === "a",
  bActive: state.active === "b",
  name: names[state.active],
  length: state.texts[state.active].length,
});
