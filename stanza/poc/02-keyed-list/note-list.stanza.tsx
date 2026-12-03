import { Stanza } from "poetic/stanza";
import * as model from "./notes-model.ts";

/** メモの一覧。行はキー(ID)で使い回されるので、並べ替えても選択・フォーカス・入力中の値が残る。 */
export const NoteList = Stanza(({ State, Actions, Refs, Each, html, css, connect }) => {
  const state = State(model.initial);
  const actions = Actions(state, {
    add: model.add,
    remove: model.remove,
    select: model.select,
    toggleStar: model.toggleStar,
    setSort: model.setSort,
    touch: model.touch,
    startRename: model.startRename,
    finishRename: model.finishRename,
  });
  const refs = Refs({ add: "button", shuffle: "button", sort: "select", list: "ul" });
  const rows = Each(state, model.rows, row => row.id);

  html(
    <div class="note-list">
      <div class="toolbar">
        <button type="button" ref={refs.add}>追加</button>
        <button type="button" ref={refs.shuffle}>ランダムに更新日を変える</button>
        <label for="sort">並び順</label>
        <select id="sort" ref={refs.sort}>
          <option value="updated">更新日の新しい順</option>
          <option value="title">タイトル順</option>
          <option value="starred">星付きを先に</option>
        </select>
      </div>
      <ul class="list" aria-label="メモ" ref={refs.list}>
        {rows.map(row => (
          <li class="row" data-selected={row.bind.selected} data-editing={row.bind.editing}>
            <button
              type="button"
              class="row-main"
              onClick={actions.select.with(row.bind.id)}
              onDblClick={actions.startRename.with(row.bind.id)}
            >
              <span class="row-title">{row.bind.title}</span>
              <span class="row-meta">{row.bind.meta}</span>
            </button>
            <input class="rename" aria-label="新しい名前" />
            <button type="button" class="star" aria-label="星を付ける" aria-pressed={row.bind.starred} onClick={actions.toggleStar.with(row.bind.id)}>★</button>
          </li>
        ))}
      </ul>
      <p class="empty">メモがありません</p>
    </div>
  );

  // 選択・星・名前の変更中は、すべて属性で表して CSS が見た目を決める
  css`
    .toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
    label { color: var(--muted); font-size: 13px; }
    select { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 3px 6px; }
    .list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: 8px; }
    .list li + li { border-top: 1px solid var(--border); }
    .list:has(> li) + .empty { display: none; }
    .row { display: flex; align-items: center; gap: 8px; padding: 4px 8px; }
    .row-main {
      flex: 1; display: flex; align-items: baseline; gap: 8px; min-width: 0;
      text-align: start; background: none; border: 0; padding: 4px 6px; border-radius: 6px;
    }
    .row-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .row-meta { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .row[data-selected="true"] { background: var(--accent-soft); }
    .row[data-editing="true"] .row-main, .row:not([data-editing="true"]) .rename { display: none; }
    .star { border: 0; background: none; padding: 2px 6px; color: var(--muted); }
    .star[aria-pressed="true"] { color: #d99a00; background: none; }
    .rename { flex: 1; font: inherit; color: inherit; background: var(--paper); border: 1px solid var(--accent); border-radius: 4px; padding: 2px 6px; }
    .empty { padding: 12px; color: var(--muted); }
  `;

  connect(({ use, signal }) => {
    const { add, shuffle, sort, list } = use(refs);
    const live = use(actions);
    const current = use(state);

    // 行の要素は data-key で引く。描画はマイクロタスクなので、描画の後に動かす処理は queueMicrotask で後ろに並べる
    const rowOf = (id: string) => list.querySelector(`:scope > [data-key="${CSS.escape(id)}"]`);
    const focusRow = (id: string | null) => queueMicrotask(() => {
      if (id) rowOf(id)?.querySelector<HTMLElement>(".row-main")?.focus();
    });
    const idOf = (el: EventTarget | null) => (el instanceof Element ? el.closest("[data-key]")?.getAttribute("data-key") ?? null : null);

    add.addEventListener("click", () => {
      const id = String(current.get().nextId);
      live.add(Date.now());
      focusRow(id);
    }, { signal });

    // 乱数と現在時刻は遷移の外で決めて渡す
    shuffle.addEventListener("click", () => {
      const times: Record<string, number> = {};
      for (const note of current.get().notes) times[note.id] = Date.now() - Math.floor(Math.random() * 7 * 24 * 3600 * 1000);
      live.touch(times);
    }, { signal });

    // フォームの値はブラウザが持つ状態なので、読んでよい
    sort.addEventListener("change", () => live.setSort(sort.value as model.Sort), { signal });

    // 名前の変更が始まったら、入力欄に今の名前を入れて選択する
    let editing: string | null = null;
    current.subscribe(st => {
      if (st.editing === editing) return;
      editing = st.editing;
      if (!editing) return;
      const id = editing;
      queueMicrotask(() => {
        const input = rowOf(id)?.querySelector<HTMLInputElement>(".rename");
        if (!input) return;
        input.value = st.notes.find(note => note.id === id)?.title ?? "";
        input.focus();
        input.select();
      });
    }, { signal });

    const finish = (value: string | null) => {
      const id = current.get().editing;
      if (id === null) return;
      live.finishRename(value, Date.now());
      focusRow(id);
    };

    list.addEventListener("keydown", event => {
      if (event.isComposing) return;   // IME 変換の確定 Enter では確定しない
      const target = event.target as HTMLElement;
      if (target.matches(".rename")) {
        if (event.key === "Enter") finish((target as HTMLInputElement).value);
        if (event.key === "Escape") finish(null);
        return;
      }
      const id = idOf(target);
      if (!id || !target.matches(".row-main")) return;
      const order = model.ordered(current.get()).map(note => note.id);
      const index = order.indexOf(id);
      const keys: Record<string, () => void> = {
        ArrowDown: () => focusRow(order[index + 1] ?? null),
        ArrowUp: () => focusRow(order[index - 1] ?? null),
        Delete: () => { const next = model.neighbor(current.get(), id); live.remove(id); focusRow(next); },
        Backspace: () => keys.Delete!(),
        F2: () => live.startRename(id),
      };
      const action = keys[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    }, { signal });

    // 入力欄からフォーカスが外れたら確定する(blur は泡立たないので focusout)
    list.addEventListener("focusout", event => {
      const target = event.target as HTMLElement;
      if (target.matches(".rename")) finish((target as HTMLInputElement).value);
    }, { signal });
  });
});
