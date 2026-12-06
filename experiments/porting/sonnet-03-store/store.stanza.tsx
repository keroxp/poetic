import { stanza, html, css, type Props } from "poetic";
import { statsChannel } from "./stats.channel.ts";
import * as model from "./store-model.ts";

/** ページが持つ頻出語パネルの開閉を切り替える。 */
export const StatsToggle = stanza((_, props: Props<{ open: boolean; toggle: () => void }>) => {
  return {
    view: html(
      <div class="toolbar">
        <button type="button" aria-pressed={props.bind.open} onClick={props.toggle}>頻出語パネル</button>
      </div>
    ),
    style: css`:scope { display: flex; gap: 8px; padding: 8px 16px; border-bottom: 1px solid var(--border); }`,
  };
});

/** エディタ群。入力とフォーカスを、ページのアクションへ渡す。 */
export const Editors = stanza(({ useRef }, props: Props<{
  aActive: boolean;
  bActive: boolean;
  activate: (id: model.EditorId) => void;
  edit: (id: model.EditorId, text: string) => void;
}>) => {
  const textA = useRef("textarea");
  const textB = useRef("textarea");

  return {
    view: html(
      <div class="editors">
        <section class="editor" data-editor="a" data-active={props.bind.aActive}>
          <h2>{model.names.a}</h2>
          <textarea aria-label={model.names.a} ref={textA}>{model.texts.a}</textarea>
        </section>
        <section class="editor" data-editor="b" data-active={props.bind.bActive}>
          <h2>{model.names.b}</h2>
          <textarea aria-label={model.names.b} ref={textB}>{model.texts.b}</textarea>
        </section>
      </div>
    ),
    // 操作対象のエディタは data-active で表し、CSS が見た目を決める
    style: css`
      :scope { display: grid; grid-template-columns: 1fr 1fr; min-height: 0; }
      .editor { display: flex; flex-direction: column; border-right: 1px solid var(--border); min-height: 0; }
      .editor h2 { font-size: 13px; margin: 0; padding: 6px 12px; color: var(--muted); border-bottom: 1px solid var(--border); }
      .editor[data-active="true"] h2 { color: var(--accent); background: var(--accent-soft); }
      textarea { flex: 1; resize: none; border: 0; padding: 12px; font: inherit; color: inherit; background: transparent; }
      textarea:focus { outline: none; }
    `,
    connect: ({ use, signal }) => {
      const live = use(props);
      const fields = { a: use(textA), b: use(textB) };
      for (const id of ["a", "b"] as const) {
        fields[id].addEventListener("focus", () => live.activate(id), { signal });
        fields[id].addEventListener("input", () => live.edit(id, fields[id].value), { signal });
      }
    },
  };
});

/** ページが計算した操作対象と文字数を表示する。 */
export const Status = stanza((_, props: Props<{ name: string; length: number }>) => {
  return {
    view: html(
      <footer class="status" aria-live="polite">
        <span>操作対象: <output>{props.bind.name}</output></span>
        <span>文字数: <output>{props.bind.length}</output></span>
      </footer>
    ),
    style: css`:scope { display: flex; gap: 16px; padding: 4px 16px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }`,
  };
});

/** ページが計算した頻出語を表示する。開閉はチャネルを CSS で読む。 */
export const Stats = stanza(({ useEach }, props: Props<{
  top: model.Top[];
  computed: number;
}>) => {
  const rows = useEach(props, p => p.top, row => row.char);

  return {
    view: html(
      <aside class="stats" aria-label="頻出語">
        <h2>頻出する文字(操作対象のエディタ)</h2>
        <ol>
          {rows.map(row => <li>{row.bind.label}</li>)}
        </ol>
        <p class="stats-note">計算した回数: <output>{props.bind.computed}</output>(閉じている間は計算しない)</p>
      </aside>
    ),
    style: css`
      :scope { padding: 8px 12px; overflow: auto; font-size: 13px; }
      ${statsChannel.is("open", false)} { display: none; }
      h2 { font-size: 13px; margin: 0 0 6px; color: var(--muted); }
      ol { margin: 0; padding-left: 20px; }
      .stats-note { color: var(--muted); }
    `,
  };
});
