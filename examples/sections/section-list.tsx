import { type EachHandle, type StanzaDefinition, html, css, defineState, defineRef, defineEach } from "poetic";
import * as model from "./sections.model.ts";

/**
 * セクション付きの作業の一覧。1 つのスタンザの中で、一覧を 3 段に入れ子にする(セクション → 作業 → タグ)。
 * - 内側の一覧は、外側の行の map の中で row.each(…) と宣言する
 * - 内側の行から、外側の行(section.bind.title)と状態(state.bind.current)を束縛でき、操作の引数にも渡せる
 * - connect では、外側から内側までのキーの列で行を引く(tasks.ref(["todo", "1"], main))
 */
export const SectionList = (): StanzaDefinition => {
  const [state, actions] = defineState(model.initial, model.actions);
  const reverse = defineRef("button");
  const board = defineRef("div");
  const add = defineRef("button");    // セクションの行の中
  const main = defineRef("button");   // 作業の行の中
  const sections = defineEach(state, model.rows, section => section.id);
  // 作業の一覧はセクションの行の中で宣言する。connect で引くために、ここに取っておく
  let tasks!: EachHandle<model.Task, readonly [string, string]>;

  return {
    view: html(
      <div class="board" ref={board}>
        <div class="toolbar">
          <button type="button" ref={reverse}>セクションの並びを逆にする</button>
          <span class="hint">タグを押すと、同じタグの作業を強調</span>
        </div>
        <div class="sections">{sections.map(section => {
          tasks = section.each(s => s.tasks, task => task.id);
          return (
            <section class="section" data-open={section.bind.open}>
              <header>
                <button type="button" class="fold" aria-expanded={section.bind.open} onClick={actions.toggleOpen.with(section.bind.id)}>
                  <span class="title">{section.bind.title}</span>
                  <span class="count">{section.bind.count}</span>
                </button>
                <button type="button" class="add" ref={add}>追加</button>
              </header>
              {/* 閉じたセクションは CSS で隠す(行ごとに要素を出し入れしない。中の要素とフォーカスは残る) */}
              <ul class="tasks">
                {tasks.map(task => (
                  <li class="task" data-done={task.bind.done} data-active={task.bind.id.is(state.bind.current)}>
                    <button type="button" class="check" aria-label="済みにする" aria-pressed={task.bind.done} onClick={actions.toggleDone.with(task.bind.id)}>✓</button>
                    <button type="button" class="main" ref={main} onClick={actions.select.with(task.bind.id)}>
                      <span class="task-title">{task.bind.title}</span>
                      {/* 内側の行から、外側の行の欄を読む */}
                      <span class="where">{section.bind.title}</span>
                    </button>
                    <span class="tags">
                      {task.each(t => t.tags, tag => tag.id).map(tag => (
                        <button type="button" class="tag" data-hit={tag.bind.label.is(state.bind.tag)} onClick={actions.pickTag.with(tag.bind.label)}>{tag.bind.label}</button>
                      ))}
                    </span>
                    {/* 外側の行と内側の行の値を、まとめて引数に渡す */}
                    <button type="button" class="send" aria-label="次のセクションへ送る" onClick={actions.sendNext.with({ section: section.bind.id, task: task.bind.id })}>→</button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}</div>
      </div>
    ),
    // 開閉・済み・選択・強調は、どれも属性で表して CSS が見た目を決める
    style: css`
      .toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
      .hint { color: var(--muted); font-size: 13px; }
      .section { border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px; }
      header { display: flex; align-items: center; gap: 8px; padding: 6px 8px; }
      .fold { flex: 1; display: flex; gap: 8px; align-items: baseline; text-align: start; background: none; border: 0; }
      .fold::before { content: "▸"; color: var(--muted); }
      .fold[aria-expanded="true"]::before { content: "▾"; }
      .title { font-weight: 600; }
      .count { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
      .tasks { list-style: none; margin: 0; padding: 0 8px 8px; }
      .tasks:not(:has(> li)), .section:not([data-open="true"]) .tasks { display: none; }
      .task { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 6px; }
      .task[data-active="true"] { background: var(--accent-soft); }
      .task[data-done="true"] .task-title { text-decoration: line-through; color: var(--muted); }
      .check { padding: 0 6px; color: var(--muted); }
      .main { flex: 1; display: flex; gap: 8px; align-items: baseline; min-width: 0; text-align: start; background: none; border: 0; }
      .task-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .where { color: var(--muted); font-size: 11px; }
      .tags { display: flex; gap: 4px; }
      .tag { font-size: 12px; padding: 0 6px; border-radius: 10px; }
      .tag[data-hit="true"] { background: var(--accent-soft); border-color: var(--accent); }
      .send { padding: 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const current = use(state);
      const outer = use(sections);
      const rows = use(tasks);
      const focus = (at: readonly [string, string] | undefined) => { if (at) rows.ref(at, main)?.focus(); };

      use(reverse).addEventListener("click", () => live.reverse(), { signal });

      // 追加:押したセクションのキーを外側の一覧から引き、足した作業にフォーカスを移す。アクションから戻った時点で、DOM は描き直し済み
      use(board).addEventListener("click", event => {
        const section = outer.keyOf(event, add);
        if (!section) return;
        live.add(section);
        focus([section, current.get().current]);
      }, { signal });

      // ↑↓ で開いている作業を順にたどり、Alt+↑↓ でセクションの中で動かす。keyOf は [セクション, 作業] を返す
      use(board).addEventListener("keydown", event => {
        const at = rows.keyOf(event, main);
        if (!at) return;
        const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!by) return;
        event.preventDefault();
        if (event.altKey) {
          live.move({ task: at[1], by });
          focus(at);
          return;
        }
        const order = model.visible(current.get());
        const index = order.findIndex(([s, t]) => s === at[0] && t === at[1]);
        const next = order[index + by];
        if (next) { live.select(next[1]); focus(next); }
      }, { signal });
    },
  };
};
