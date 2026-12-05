// 作業領域(共有ストア相当)の状態と遷移。DOM を知らない純粋な関数だけを置く。

export type EditorId = "a" | "b";

export const NAMES: Record<EditorId, string> = { a: "エディタ A", b: "エディタ B" };

export const TOP = 8;

export interface Freq {
  char: string;
  count: number;
  /** 一覧の 1 行に写す文字列 */
  label: string;
}

export interface WorkspaceState {
  /** 操作対象のエディタ */
  active: EditorId;
  /** 頻出語パネルの開閉 */
  statsOpen: boolean;
  /** 操作対象の文字数(ステータスバー) */
  length: number;
  /** 操作対象の頻出語(開いているときだけ計算する) */
  top: Freq[];
  /** 頻出語を計算した回数 */
  computed: number;
}

export const initial: WorkspaceState = { active: "a", statsOpen: false, length: 0, top: [], computed: 0 };

/** 頻出する文字。空白と読点・句点は数えない。同数なら先に出た文字を先にする。 */
export function frequencies(text: string): Freq[] {
  const counts = new Map<string, number>();
  for (const char of text.replace(/[\s、。]/g, "")) counts.set(char, (counts.get(char) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP)
    .map(([char, count]) => ({ char, count, label: `${char} × ${count}` }));
}

export const activate = (st: WorkspaceState, id: EditorId): WorkspaceState =>
  st.active === id ? st : { ...st, active: id };

export const toggleStats = (st: WorkspaceState): WorkspaceState => ({ ...st, statsOpen: !st.statsOpen });

/**
 * 操作対象の測定結果を写す。top が null なら頻出語は計算していない(パネルが閉じている)ので触らない。
 * 文字列は呼ぶ側が読んで渡す。遷移は読まない。
 */
export const measure = (st: WorkspaceState, length: number, top: Freq[] | null): WorkspaceState =>
  top === null
    ? { ...st, length }
    : { ...st, length, top, computed: st.computed + 1 };

/** 描画に使う派生値 */
export const view = (st: WorkspaceState) => ({
  aActive: st.active === "a",
  bActive: st.active === "b",
  activeName: NAMES[st.active],
});

export const actions = { activate, toggleStats, measure };
