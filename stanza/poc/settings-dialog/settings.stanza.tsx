import { Stanza } from "poetic/stanza";
import { AppearancePanel, FontPreview, GeneralPanel, ShortcutsPanel } from "./panels.stanza.tsx";
import { settingsChannel } from "./settings.channel.ts";
import * as model from "./settings-model.ts";

/**
 * 設定ダイアログ。パネルの DOM は最初からあり(active)、プレビューだけは開いている間だけある(present)。
 * 配色と文字の大きさはチャネルに書き、ページの本文が CSS で読む。
 */
export const Settings = Stanza(({ State, Actions, Derive, Refs, write, html, css, wire, connect }) => {
  const state = State(model.initial);
  const actions = Actions(state, {
    open: model.open,
    close: model.close,
    showGeneral: model.showGeneral,
    showAppearance: model.showAppearance,
    showShortcuts: model.showShortcuts,
    setMode: model.setMode,
    setFontSize: model.setFontSize,
  });
  const view = Derive(state, model.view);
  const refs = Refs({ dialog: "dialog" });

  write(settingsChannel, state, st => ({ mode: st.mode, fontSize: st.fontSize }));

  html(
    <div class="settings">
      <button type="button" onClick={actions.open}>設定を開く</button>
      <dialog aria-label="設定" data-tab={state.bind.tab} ref={refs.dialog}>
        <nav class="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view.bind.isGeneral} onClick={actions.showGeneral}>一般</button>
          <button type="button" role="tab" aria-selected={view.bind.isAppearance} onClick={actions.showAppearance}>見た目</button>
          <button type="button" role="tab" aria-selected={view.bind.isShortcuts} onClick={actions.showShortcuts}>ショートカット</button>
        </nav>
        <GeneralPanel active={view.bind.generalActive} />
        <AppearancePanel active={view.bind.appearanceActive} />
        <FontPreview present={view.bind.appearanceActive} />
        <ShortcutsPanel active={view.bind.shortcutsActive} />
        <footer><button type="button" onClick={actions.close}>閉じる</button></footer>
      </dialog>
    </div>
  );

  // 選んでいないタブのパネルは CSS で隠す(パネルの根の要素は、親の CSS から指せる)
  css`
    dialog { width: min(520px, 90vw); border: 1px solid var(--border); border-radius: 10px; padding: 16px; background: var(--paper); color: var(--text); }
    .tabs { display: flex; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid var(--border); }
    .tabs button { border: 0; border-radius: 6px 6px 0 0; background: none; }
    .tabs button[aria-selected="true"] { background: var(--accent-soft); color: var(--accent); }
    dialog:not([data-tab="general"]) > .general-panel,
    dialog:not([data-tab="appearance"]) > .appearance-panel,
    dialog:not([data-tab="shortcuts"]) > .shortcuts-panel { display: none; }
    footer { display: flex; justify-content: flex-end; margin-top: 16px; }
  `;

  wire(({ use, provide }) => {
    const current = use(state);
    const live = use(actions);
    provide(AppearancePanel, { settings: { get: current.get, setMode: live.setMode, setFontSize: live.setFontSize } });
  });

  connect(({ use, signal }) => {
    const { dialog } = use(refs);
    const current = use(state);
    const live = use(actions);
    // 開閉はブラウザの <dialog> に任せ、状態と揃える。Esc で閉じたときも状態に戻す
    current.subscribe(st => {
      if (st.open && !dialog.open) dialog.showModal();
      if (!st.open && dialog.open) dialog.close();
    }, { signal });
    dialog.addEventListener("close", () => live.close(), { signal });
  });
});
