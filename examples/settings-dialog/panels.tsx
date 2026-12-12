import { type StanzaDefinition, html, css, type Props, defineState, defineRef, defineDerived, defineEach } from "poetic";
import { settingsChannel } from "./settings.channel.ts";
import * as model from "./settings.model.ts";

/**
 * タブを開くたびに秒数を 0 から数える。開いた累計は親が持つ。
 */
export const GeneralPanel = (props: Props<{
  visits: number;
  visit: () => void;
}>): StanzaDefinition => {
  const [state, actions] = defineState({ seconds: 0 }, {
    tick: st => ({ seconds: st.seconds + 1 }),
  });

  return {
    view: html(
      <section class="panel general-panel" aria-label="一般">
        <h2>一般</h2>
        <p>このタブを開いてから <output>{state.bind.seconds}</output> 秒(タブを開いている間だけ数える)</p>
        <p>開いた回数: <output>{props.bind.visits}</output></p>
      </section>
    ),
    style: css`output { font-variant-numeric: tabular-nums; font-weight: 600; }`,
    connect: ({ use, signal }) => {
      use(props).visit();
      const timer = setInterval(use(actions).tick, 1000);
      signal.addEventListener("abort", () => clearInterval(timer), { once: true });
    },
  };
};

interface AppearanceProps extends model.Appearance {
  setMode(mode: model.Mode): void;
  setFontSize(size: number): void;
}

/** 見た目のパネル。ページが持つ配色と文字サイズを編集する。 */
export const AppearancePanel = (props: Props<AppearanceProps>): StanzaDefinition => {
  const light = defineRef("input");
  const dark = defineRef("input");
  const size = defineRef("input");

  return {
    view: html(
      <section class="panel appearance-panel" aria-label="見た目">
        <h2>見た目</h2>
        <fieldset>
          <legend>配色</legend>
          <label><input type="radio" name="mode" value="light" ref={light} /> 明るい</label>
          <label><input type="radio" name="mode" value="dark" ref={dark} /> 暗い</label>
        </fieldset>
        <label>文字の大きさ <input type="range" min="12" max="24" step="1" ref={size} /></label>
      </section>
    ),
    style: css`
      fieldset { border: 1px solid var(--border); border-radius: 6px; margin: 0 0 12px; }
      label { display: inline-flex; gap: 6px; align-items: center; margin-right: 12px; }
    `,
    connect: ({ use, signal }) => {
      const { mode, fontSize, setMode, setFontSize } = use(props);
      const lightRadio = use(light);
      const darkRadio = use(dark);
      const slider = use(size);
      // フォームの値はブラウザが持つ状態。開くたびに、いまの設定から入れ直す
      lightRadio.checked = mode === "light";
      darkRadio.checked = mode === "dark";
      slider.value = String(fontSize);
      for (const radio of [lightRadio, darkRadio]) {
        radio.addEventListener("change", () => setMode(radio.value as model.Mode), { signal });
      }
      slider.addEventListener("input", () => setFontSize(Number(slider.value)), { signal });
    },
  };
};

/**
 * 文字のプレビュー。<FontPreview present={…} /> で置かれ、見た目のタブを開いている間だけ DOM ごとある。
 * 外すと状態も捨てるので、開き直すと最初の文に戻る。
 */
export const FontPreview = (): StanzaDefinition => {
  const [state, actions] = defineState({ sample: 0 }, { next: st => ({ sample: (st.sample + 1) % model.SAMPLES.length }) });
  const view = defineDerived(state, st => ({ text: model.SAMPLES[st.sample]!, number: `${st.sample + 1} / ${model.SAMPLES.length}` }));

  return {
    view: html(
      <section class="font-preview" aria-label="プレビュー">
        <p class="sample">{view.bind.text}</p>
        <p class="meta"><span>{view.bind.number}</span> <button type="button" onClick={actions.next}>別の文にする</button></p>
      </section>
    ),
    style: css`
      :scope { border: 1px dashed var(--border); border-radius: 6px; padding: 8px 12px; margin-top: 12px; }
      .sample { font-size: ${settingsChannel.var("fontSize")}; margin: 0 0 6px; }
      ${settingsChannel.is("mode", "dark")} .sample { color: #eee; background: #222; padding: 4px 6px; }
      .meta { color: var(--muted); font-size: 12px; margin: 0; }
    `,
  };
};

interface ShortcutRowProps extends model.Shortcut {
  setCombo: (id: string, combo: string) => void;
}

/** ショートカットの 1 行。記録中かどうかは自分の状態に持つ。 */
export const ShortcutRow = (props: Props<ShortcutRowProps>): StanzaDefinition => {
  const [state, actions] = defineState({ recording: false }, {
    start: () => ({ recording: true }),
    stop: () => ({ recording: false }),
  });
  const keys = defineEach(props, p => model.comboKeys(p.combo), key => key.name);

  return {
    view: html(
      <li class="shortcut" data-recording={state.bind.recording}>
        <span class="label">{props.bind.label}</span>
        <span class="keys" role="group" aria-label={props.bind.combo}>
          {keys.map(key => <kbd title={key.bind.name}>{key.bind.label}</kbd>)}
        </span>
        <button type="button" onClick={actions.start}>変更</button>
        <span class="hint">キーを押してください(Esc で取り消し)</span>
      </li>
    ),
    style: css`
      :scope { display: flex; gap: 8px; align-items: center; }
      .label { flex: 1; }
      .keys { display: inline-flex; gap: 4px; }
      kbd { font-family: ui-monospace, monospace; border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; }
      .hint { display: none; color: var(--accent); font-size: 12px; }
      :scope[data-recording="true"] .hint { display: inline; }
      :scope[data-recording="true"] kbd { outline: 2px solid var(--accent); }
    `,
    connect: ({ use, signal }) => {
      const current = use(state);
      const live = use(actions);
      const shortcut = use(props);
      // 記録中だけキーを横取りする。Esc はダイアログを閉じずに取り消しにする
      window.addEventListener("keydown", event => {
        if (!current.get().recording) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") return live.stop();
        const combo = model.comboOf(event);
        if (!combo) return;
        shortcut.setCombo(shortcut.id, combo);
        live.stop();
      }, { signal, capture: true });
    },
  };
};

/**
 * ショートカットのパネル。一覧の行にスタンザ(ShortcutRow)を置くので、行ごとにインスタンスができる(attach)。
 */
export const ShortcutsPanel = (props: Props<{
  shortcuts: model.Shortcut[];
  setCombo: ShortcutRowProps["setCombo"];
}>): StanzaDefinition => {
  const rows = defineEach(props, p => p.shortcuts, s => s.id);

  return {
    view: html(
      <section class="panel shortcuts-panel" aria-label="ショートカット">
        <h2>ショートカット</h2>
        <ul class="shortcuts">
          {rows.map(row => <ShortcutRow id={row.bind.id} label={row.bind.label} combo={row.bind.combo} setCombo={props.setCombo} />)}
        </ul>
      </section>
    ),
    style: css`.shortcuts { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }`,
  };
};
