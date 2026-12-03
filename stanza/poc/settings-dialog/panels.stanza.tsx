import { Stanza, type StanzaTools } from "poetic/stanza";
import { settingsChannel } from "./settings.channel.ts";
import * as model from "./settings-model.ts";

/**
 * 一般のパネル。active で置かれ、タブを開いている間だけ connect が動く。
 * 開いている秒数を数えるタイマーは、閉じると signal で止まる。
 */
export const GeneralPanel = Stanza(({ useState, html, css, connect }) => {
  const [state, actions] = useState({ seconds: 0, activations: 0 }, {
    activated: st => ({ seconds: 0, activations: st.activations + 1 }),
    tick: st => ({ ...st, seconds: st.seconds + 1 }),
  });

  html(
    <section class="panel general-panel" aria-label="一般">
      <h2>一般</h2>
      <p>このタブを開いてから <output>{state.bind.seconds}</output> 秒(タブを開いている間だけ数える)</p>
      <p>有効になった回数: <output>{state.bind.activations}</output></p>
    </section>
  );

  css`output { font-variant-numeric: tabular-nums; font-weight: 600; }`;

  connect(({ use, signal }) => {
    const live = use(actions);
    live.activated();
    const timer = setInterval(live.tick, 1000);
    signal.addEventListener("abort", () => clearInterval(timer), { once: true });
  });
});

export interface SettingsApi {
  get(): model.SettingsState;
  setMode(mode: model.Mode): void;
  setFontSize(size: number): void;
}

/** 見た目のパネル。値は親(Settings)の状態にあり、useNeeds で受け取った API で変える。 */
export const AppearancePanel = Stanza(({ useNeeds, useRef, html, css, connect }: StanzaTools<{ settings: SettingsApi }>) => {
  const deps = useNeeds();
  const light = useRef("input");
  const dark = useRef("input");
  const size = useRef("input");

  html(
    <section class="panel appearance-panel" aria-label="見た目">
      <h2>見た目</h2>
      <fieldset>
        <legend>配色</legend>
        <label><input type="radio" name="mode" value="light" ref={light} /> 明るい</label>
        <label><input type="radio" name="mode" value="dark" ref={dark} /> 暗い</label>
      </fieldset>
      <label>文字の大きさ <input type="range" min="12" max="24" step="1" ref={size} /></label>
    </section>
  );

  css`
    fieldset { border: 1px solid var(--border); border-radius: 6px; margin: 0 0 12px; }
    label { display: inline-flex; gap: 6px; align-items: center; margin-right: 12px; }
  `;

  connect(({ use, signal }) => {
    const { settings } = use(deps);
    const lightRadio = use(light);
    const darkRadio = use(dark);
    const slider = use(size);
    // フォームの値はブラウザが持つ状態。開くたびに、いまの設定から入れ直す
    const current = settings.get();
    lightRadio.checked = current.mode === "light";
    darkRadio.checked = current.mode === "dark";
    slider.value = String(current.fontSize);
    for (const radio of [lightRadio, darkRadio]) {
      radio.addEventListener("change", () => settings.setMode(radio.value as model.Mode), { signal });
    }
    slider.addEventListener("input", () => settings.setFontSize(Number(slider.value)), { signal });
  });
});

/**
 * 文字のプレビュー。present で置かれ、見た目のタブを開いている間だけ DOM ごとある。
 * 外すと状態も捨てるので、開き直すと最初の文に戻る。
 */
export const FontPreview = Stanza(({ useState, useDerive, html, css }) => {
  const [state, actions] = useState({ sample: 0 }, { next: st => ({ sample: (st.sample + 1) % model.SAMPLES.length }) });
  const view = useDerive(state, st => ({ text: model.SAMPLES[st.sample]!, number: `${st.sample + 1} / ${model.SAMPLES.length}` }));

  html(
    <section class="font-preview" aria-label="プレビュー">
      <p class="sample">{view.bind.text}</p>
      <p class="meta"><span>{view.bind.number}</span> <button type="button" onClick={actions.next}>別の文にする</button></p>
    </section>
  );

  css`
    :scope { border: 1px dashed var(--border); border-radius: 6px; padding: 8px 12px; margin-top: 12px; }
    .sample { font-size: ${settingsChannel.var("fontSize")}; margin: 0 0 6px; }
    ${settingsChannel.is("mode", "dark")} .sample { color: #eee; background: #222; padding: 4px 6px; }
    .meta { color: var(--muted); font-size: 12px; margin: 0; }
  `;
});

/** ショートカットの 1 行。項目は useItem() で受け取り、記録中かどうかは自分の状態に持つ。 */
export const ShortcutRow = Stanza(({ useState, useItem, useNeeds, html, css, connect }: StanzaTools<{ setCombo: (id: string, combo: string) => void }>) => {
  const item = useItem<model.Shortcut>();
  const deps = useNeeds();
  const [state, actions] = useState({ recording: false }, {
    start: () => ({ recording: true }),
    stop: () => ({ recording: false }),
  });

  html(
    <li class="shortcut" data-recording={state.bind.recording}>
      <span class="label">{item.bind.label}</span>
      <kbd>{item.bind.combo}</kbd>
      <button type="button" onClick={actions.start}>変更</button>
      <span class="hint">キーを押してください(Esc で取り消し)</span>
    </li>
  );

  css`
    :scope { display: flex; gap: 8px; align-items: center; }
    .label { flex: 1; }
    kbd { font-family: ui-monospace, monospace; border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; }
    .hint { display: none; color: var(--accent); font-size: 12px; }
    :scope[data-recording="true"] .hint { display: inline; }
    :scope[data-recording="true"] kbd { outline: 2px solid var(--accent); }
  `;

  connect(({ use, signal }) => {
    const current = use(state);
    const live = use(actions);
    const { setCombo } = use(deps);
    const shortcut = use(item);
    // 記録中だけキーを横取りする。Esc はダイアログを閉じずに取り消しにする
    window.addEventListener("keydown", event => {
      if (!current.get().recording) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return live.stop();
      const combo = model.comboOf(event);
      if (!combo) return;
      setCombo(shortcut.get().id, combo);
      live.stop();
    }, { signal, capture: true });
  });
});

/**
 * ショートカットのパネル。一覧の行にスタンザ(ShortcutRow)を置くので、行ごとにインスタンスができる(attach)。
 */
export const ShortcutsPanel = Stanza(({ useState, useEach, html, css, wire }) => {
  const [state, actions] = useState(model.initialShortcuts, model.shortcutActions);
  const rows = useEach(state, st => st.shortcuts, s => s.id);

  html(
    <section class="panel shortcuts-panel" aria-label="ショートカット">
      <h2>ショートカット</h2>
      <ul class="shortcuts">{rows.map(() => <ShortcutRow />)}</ul>
    </section>
  );

  css`.shortcuts { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }`;

  wire(({ use, provide }) => {
    provide(ShortcutRow, { setCombo: use(actions).setCombo });
  });
});
