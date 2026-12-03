// サイドバーの状態と遷移。純粋な関数だけで、DOM も保存先も知らない。

export interface Layout {
  readonly open: boolean;
  readonly width: number;
}

export const MIN_WIDTH = 160;
export const MAX_WIDTH = 480;
export const DEFAULT_WIDTH = 240;

export const initial: Layout = { open: true, width: DEFAULT_WIDTH };

const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));

export const toggle = (layout: Layout): Layout => ({ ...layout, open: !layout.open });
export const resize = (layout: Layout, width: number): Layout => ({ ...layout, width: clamp(width) });
export const nudge = (layout: Layout, delta: number): Layout => resize(layout, layout.width + delta);
export const resetWidth = (layout: Layout): Layout => ({ ...layout, width: DEFAULT_WIDTH });
export const reset = (): Layout => initial;

/** 保存されていた値を検証して状態にする。形が違えば既定値に戻す。 */
export function restore(value: unknown): Layout {
  if (typeof value !== "object" || value === null) return initial;
  const { open, width } = value as Record<string, unknown>;
  return {
    open: typeof open === "boolean" ? open : initial.open,
    width: typeof width === "number" && Number.isFinite(width) ? clamp(width) : initial.width,
  };
}

/** 状態の遷移。スタンザは useState(initial, actions) で使う。 */
export const actions = {
  toggle,
  resize,
  nudge,
  resetWidth,
  reset,
  /** 保存した値から戻す。壊れた値なら初期値 */
  restore: (_layout: Layout, saved: unknown): Layout => restore(saved),
};
