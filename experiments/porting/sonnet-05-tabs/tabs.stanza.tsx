import { stanza, html, css } from "poetic";
import * as model from "./view-model.ts";

const STORAGE_KEY = "poetic-05-tabs";

/**
 * 文書の一覧とタブ。状態は 1 つで、タブの並び・選択・プレビューに、ドラッグ中の印を添える。
 * タブはキーで使い回される。ドラッグ中の印は行の data-* に束縛し、見た目は CSS が決める。
 */
export const Tabs = stanza(({ useState, useRef, useEach, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.describe);
  const tabBar = useRef("div");
  const docs = useEach(state, model.docRows, row => row.id);
  const tabs = useEach(state, model.tabRows, row => row.id);

  return {
    view: html(
      <div class="tabs">
        <nav class="docs" aria-label="文書">
          <h2>文書</h2>
          <ul>
            {docs.map(row => (
              <li>
                <button
                  type="button"
                  class="doc"
                  aria-current={row.bind.current}
                  onClick={actions.open.with(row.bind.id)}
                  onDblClick={actions.openPinned.with(row.bind.id)}
                >{row.bind.title}</button>
              </li>
            ))}
          </ul>
          <p>クリックでプレビュー(斜体)、ダブルクリックで固定。タブはドラッグで並べ替え、Alt+1〜9 で選択(9 は最後)。</p>
        </nav>
        <section class="editor">
          <div class="tab-bar" role="tablist" aria-label="開いている文書" hidden={view.bind.noTabs} ref={tabBar}>
            {tabs.map(row => (
              <div
                class="tab"
                role="tab"
                draggable="true"
                aria-selected={row.bind.selected}
                data-preview={row.bind.preview}
                data-dragging={row.bind.dragging}
                data-drop={row.bind.drop}
                onDblClick={actions.pin.with(row.bind.id)}
              >
                <button type="button" class="tab-title" onClick={actions.open.with(row.bind.id)}>{row.bind.title}</button>
                <button type="button" class="tab-close" aria-label={row.bind.closeLabel} onClick={actions.close.with(row.bind.id)}>×</button>
              </div>
            ))}
          </div>
          <div class="content" role="tabpanel" data-empty={view.bind.empty}>{view.bind.text}</div>
        </section>
      </div>
    ),
    // 状態はすべて属性。見た目は CSS が決める。
    style: css`
      :scope { grid-column: 1 / -1; display: grid; grid-template-columns: 200px 1fr; min-height: 0; }
      .docs { border-right: 1px solid var(--border); padding: 8px; overflow: auto; }
      .docs h2 { font-size: 12px; color: var(--muted); margin: 0 0 6px; }
      .docs ul { list-style: none; margin: 0; padding: 0; }
      .doc { display: block; width: 100%; text-align: start; border: 0; background: none; padding: 4px 8px; }
      .doc[aria-current="true"] { background: var(--accent-soft); }
      .docs p { font-size: 12px; color: var(--muted); }
      .editor { display: flex; flex-direction: column; min-width: 0; }
      .tab-bar { display: flex; overflow-x: auto; border-bottom: 1px solid var(--border); background: var(--surface); }
      .tab-bar[hidden] { display: none; }
      .tab { position: relative; display: flex; align-items: center; border-right: 1px solid var(--border); }
      .tab button { border: 0; background: none; border-radius: 0; }
      .tab-title { padding: 6px 4px 6px 12px; }
      .tab-close { padding: 6px 8px; color: var(--muted); }
      .tab[aria-selected="true"] { background: var(--paper); }
      .tab[aria-selected="true"] .tab-title { color: var(--accent); }
      .tab[data-preview="true"] .tab-title { font-style: italic; }
      .tab[data-dragging="true"] { opacity: 0.5; }
      .tab[data-drop="before"]::after, .tab[data-drop="after"]::after { content: ""; position: absolute; top: 4px; bottom: 4px; width: 2px; background: var(--accent); }
      .tab[data-drop="before"]::after { left: -1px; }
      .tab[data-drop="after"]::after { right: -1px; }
      .content { padding: 16px; overflow: auto; white-space: pre-wrap; }
      .content[data-empty="true"] { color: var(--muted); }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const current = use(state);
      const bar = use(tabBar);
      const lines = use(tabs);

      // 保存した値は外部からの入力。形の検証は model.restore がする
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        live.restore(raw === null ? null : JSON.parse(raw));
      } catch { live.restore(null); }
      current.subscribe(st => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(model.persistent(st))); } catch { /* 保存できなくても動く */ }
      }, { signal });

      // 中クリックで閉じる(ボタンの種類を見るので、アクションではなくここで書く)
      bar.addEventListener("auxclick", event => {
        if (event.button !== 1) return;
        const id = lines.keyOf(event);
        if (id) live.close(id);
      }, { signal });

      // ドラッグ:並べ替え。印は状態(drag)に入れ、行の data-* に束縛される
      const isAfter = (id: string, event: MouseEvent) => {
        const rect = lines.element(id)!.getBoundingClientRect();
        return event.clientX > rect.left + rect.width / 2;
      };
      let dragging: string | null = null;   // ドラッグ中のタブ ID(ジェスチャーの間だけ)
      bar.addEventListener("dragstart", event => {
        const id = lines.keyOf(event);
        if (!id) return;
        dragging = id;
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", id);
        }
        // ドラッグ中の見た目(半透明)がドラッグ像に写らないよう、ブラウザが像を作った後に印を付ける
        requestAnimationFrame(() => { if (dragging === id) live.dragStart(id); });
      }, { signal });
      bar.addEventListener("dragover", event => {
        if (!dragging) return;
        event.preventDefault();
        const id = lines.keyOf(event);
        if (id) live.dragOver(id, isAfter(id, event) ? "after" : "before");
      }, { signal });
      bar.addEventListener("drop", event => {
        if (!dragging) return;
        event.preventDefault();
        const id = lines.keyOf(event);
        const moved = dragging;
        dragging = null;
        if (id) live.drop(moved, id, isAfter(id, event));
        else live.dragEnd();
      }, { signal });
      bar.addEventListener("dragend", () => {
        dragging = null;
        live.dragEnd();
      }, { signal });

      // Alt+数字:Alt で文字が変わる配列でも位置で判定する
      window.addEventListener("keydown", event => {
        if (event.isComposing || !event.altKey) return;
        const digit = Number(event.code.replace("Digit", ""));
        if (!(digit >= 1 && digit <= 9)) return;
        event.preventDefault();
        live.selectByDigit(digit);
      }, { signal });
    },
  };
});
