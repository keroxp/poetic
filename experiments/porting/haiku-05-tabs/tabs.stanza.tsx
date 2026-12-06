import { stanza, html, css } from "poetic";
import { persisted } from "../../../examples/support.ts";
import * as model from "./tabs-model.ts";

const STORAGE_KEY = "poetic-stanza-05-tabs";

/**
 * タブの画面。文書一覧、タブバー、本文を 1 つのスタンザに置く(一覧と本文が同じタブの状態を見るため)。
 * タブの遷移は tabs-model.ts の純粋関数、ここでは状態の宣言・マークアップ・ブラウザの操作だけを書く。
 */
export const Tabs = stanza(({ useState, useRef, useEach, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const docs = useEach(state, model.docRows, doc => doc.id);
  const tabs = useEach(state, model.tabRows, tab => tab.id);
  const bar = useRef("div");

  return {
    view: html(
      <div class="tabs-app">
        <nav class="docs" aria-label="文書">
          <h2>文書</h2>
          <ul>
            {docs.map(doc => (
              <li>
                <button
                  type="button"
                  class="doc"
                  aria-current={doc.bind.current}
                  onClick={actions.open.with(doc.bind.id)}
                  onDblClick={actions.openPinned.with(doc.bind.id)}
                >{doc.bind.title}</button>
              </li>
            ))}
          </ul>
          <p>クリックでプレビュー（斜体）、ダブルクリックで固定。タブはドラッグで並べ替え、Alt+1〜9 で選択（9 は最後）。</p>
        </nav>
        <section class="editor">
          <div class="tab-bar" role="tablist" aria-label="開いている文書" hidden={view.bind.barHidden} ref={bar}>
            {tabs.map(tab => (
              <div
                class="tab"
                role="tab"
                draggable="true"
                aria-selected={tab.bind.selected}
                data-preview={tab.bind.preview}
                data-dragging={tab.bind.dragging}
                data-drop={tab.bind.drop}
                onDblClick={actions.pin.with(tab.bind.id)}
              >
                <button type="button" class="tab-title" onClick={actions.open.with(tab.bind.id)}>{tab.bind.title}</button>
                <button type="button" class="tab-close" aria-label={tab.bind.closeLabel} onClick={actions.close.with(tab.bind.id)}>×</button>
              </div>
            ))}
          </div>
          <div class="content" role="tabpanel" data-empty={view.bind.empty}>{view.bind.text}</div>
        </section>
      </div>
    ),
    style: css`
      :scope { display: grid; grid-template-columns: 200px 1fr; min-height: 0; }
      .docs { border-right: 1px solid var(--border); padding: 8px; overflow: auto; }
      .docs h2 { font-size: 12px; color: var(--muted); margin: 0 0 6px; }
      .docs ul { list-style: none; margin: 0; padding: 0; }
      .doc { display: block; width: 100%; text-align: start; border: 0; background: none; padding: 4px 8px; }
      .doc[aria-current="true"] { background: var(--accent-soft); }
      .docs p { font-size: 12px; color: var(--muted); }
      .editor { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
      .tab-bar { display: flex; overflow-x: auto; border-bottom: 1px solid var(--border); background: var(--surface); }
      .tab-bar[hidden] { display: none; }
      .tab { position: relative; display: flex; align-items: center; border-right: 1px solid var(--border); }
      .tab button { border: 0; background: none; border-radius: 0; }
      .tab-title { padding: 6px 4px 6px 12px; }
      .tab-close { padding: 6px 8px; color: var(--muted); }
      /* 状態はすべて属性。見た目は CSS が決める。 */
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
      const barBox = use(bar);
      const rows = use(tabs);
      const live = use(actions);
      const current = use(state);

      // 保存:起動時に復元してから、タブの並びや選択が変わるたびに書く(ドラッグの途中は書かない)
      const saved = persisted<unknown>(localStorage, STORAGE_KEY, null);
      live.restore(saved.read());
      let lastTabs = current.get().tabs;
      current.subscribe(st => {
        if (st.tabs === lastTabs) return;
        lastTabs = st.tabs;
        saved.write(st.tabs);
      }, { signal });

      // 中クリックで閉じる。ボタンはイベントの値で見る
      barBox.addEventListener("auxclick", event => {
        if (event.button !== 1) return;
        const id = rows.keyOf(event);
        if (id) live.close(id);
      }, { signal });

      // ドラッグ。タブの左右どちらの半分に重ねたかは、位置を測って決める
      const isAfter = (id: string, event: MouseEvent) => {
        const element = rows.element(id);
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        return event.clientX > rect.left + rect.width / 2;
      };
      barBox.addEventListener("dragstart", event => {
        const id = rows.keyOf(event);
        if (!id) return;
        live.startDrag(id);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", id);
        }
        // 見た目(半透明)は、ブラウザがドラッグの絵を撮ったあとに付ける
        requestAnimationFrame(() => live.lift());
      }, { signal });
      barBox.addEventListener("dragover", event => {
        if (!current.get().drag) return;
        const id = rows.keyOf(event);
        if (!id) return;
        event.preventDefault();
        live.dragOver(id, isAfter(id, event));
      }, { signal });
      barBox.addEventListener("drop", event => {
        if (!current.get().drag) return;
        const id = rows.keyOf(event);
        if (!id) return;
        event.preventDefault();
        live.drop(id, isAfter(id, event));
      }, { signal });
      barBox.addEventListener("dragend", () => live.endDrag(), { signal });

      // Alt+数字で選ぶ。Alt で文字が変わる配列でも、キーの位置(code)で判定する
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
