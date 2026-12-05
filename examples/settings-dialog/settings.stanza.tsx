import { Stanza } from "poetic/stanza";
import { AppearancePanel, FontPreview, GeneralPanel, ShortcutsPanel } from "./panels.stanza.tsx";
import { settingsChannel } from "./settings.channel.ts";
import * as model from "./settings-model.ts";

/**
 * 開いているタブのパネルだけを置き、再表示するときに使う状態は設定側が持つ。
 * 配色と文字の大きさはチャネルに書き、ページの本文が CSS で読む。
 */
export const Settings = Stanza(({ useState, useDerive, useRef, write, html, css, connect }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const dialog = useRef("dialog");

  write(settingsChannel, state, st => ({ mode: st.mode, fontSize: st.fontSize }));

  html(
    <div class="settings">
      <button type="button" onClick={actions.open}>設定を開く</button>
      <dialog aria-label="設定" ref={dialog}>
        <nav class="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view.bind.isGeneral} onClick={actions.showGeneral}>一般</button>
          <button type="button" role="tab" aria-selected={view.bind.isAppearance} onClick={actions.showAppearance}>見た目</button>
          <button type="button" role="tab" aria-selected={view.bind.isShortcuts} onClick={actions.showShortcuts}>ショートカット</button>
        </nav>
        {view.bind.generalOpen && <GeneralPanel visits={state.bind.generalVisits} visit={actions.visitGeneral} />}
        {view.bind.appearanceOpen && <AppearancePanel settings={state} setMode={actions.setMode} setFontSize={actions.setFontSize} />}
        {view.bind.appearanceOpen && <FontPreview />}
        {view.bind.shortcutsOpen && <ShortcutsPanel shortcuts={state.bind.shortcuts} setCombo={actions.setCombo} />}
        <footer><button type="button" onClick={actions.close}>閉じる</button></footer>
      </dialog>
    </div>
  );

  css`
    dialog { width: min(520px, 90vw); border: 1px solid var(--border); border-radius: 10px; padding: 16px; background: var(--paper); color: var(--text); }
    .tabs { display: flex; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid var(--border); }
    .tabs button { border: 0; border-radius: 6px 6px 0 0; background: none; }
    .tabs button[aria-selected="true"] { background: var(--accent-soft); color: var(--accent); }
    footer { display: flex; justify-content: flex-end; margin-top: 16px; }
  `;

  connect(({ use, signal }) => {
    const box = use(dialog);
    const current = use(state);
    const live = use(actions);
    // 開閉はブラウザの <dialog> に任せ、状態と揃える。Esc で閉じたときも状態に戻す
    current.subscribe(st => {
      if (st.open && !box.open) box.showModal();
      if (!st.open && box.open) box.close();
    }, { signal });
    box.addEventListener("close", () => live.close(), { signal });
  });
});
