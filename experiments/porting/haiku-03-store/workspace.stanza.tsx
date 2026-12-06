import { stanza, html, css, type Props } from "poetic";
import { statsChannel } from "./stats.channel.ts";
import * as model from "./workspace-model.ts";

/**
 * 作業領域。エディタ 2 つ、頻出語パネル、ステータスバーを 1 つの状態に持つ。
 * 操作対象のエディタは状態に、文字数と頻出語は測ったものを状態に入れる(入力の値そのものは textarea が持つ)。
 */
export const Workspace = stanza(({ useState, useRef, useEach, useDerive }, props: Props<{
  statsOpen: boolean;
  toggleStats: () => void;
}>) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const rows = useEach(state, st => st.top, item => item.char);
  const toggle = useRef("button");
  const areaA = useRef("textarea");
  const areaB = useRef("textarea");

  return {
    view: html(
      <div class="app">
        <div class="toolbar">
          <button type="button" aria-pressed={props.bind.statsOpen} ref={toggle}>頻出語パネル</button>
        </div>
        <div class="workspace">
          <section class="editor" data-editor="a" data-active={view.bind.aActive}>
            <h2>エディタ A</h2>
            <textarea aria-label="エディタ A" ref={areaA}>春はあけぼの。やうやう白くなりゆく山ぎは、すこしあかりて、紫だちたる雲のほそくたなびきたる。</textarea>
          </section>
          <section class="editor" data-editor="b" data-active={view.bind.bActive}>
            <h2>エディタ B</h2>
            <textarea aria-label="エディタ B" ref={areaB}>夏は夜。月のころはさらなり。やみもなほ、蛍の多く飛びちがひたる。</textarea>
          </section>
          <aside class="stats" aria-label="頻出語">
            <h2>頻出する文字（操作対象のエディタ）</h2>
            <ol data-stats-list>{rows.map(row => <li>{row.bind.label}</li>)}</ol>
            <p class="stats-note">計算した回数: <output data-stats-count>{state.bind.computed}</output>（閉じている間は計算しない）</p>
          </aside>
        </div>
        <footer class="status" aria-live="polite">
          <span>操作対象: <output data-status-name>{view.bind.activeName}</output></span>
          <span>文字数: <output data-status-length>{state.bind.length}</output></span>
        </footer>
      </div>
    ),
    style: css`
      :scope { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-height: 0; }
      .toolbar { display: flex; gap: 8px; padding: 8px 16px; border-bottom: 1px solid var(--border); }
      .workspace { display: grid; grid-template-columns: 1fr 1fr 0px; min-height: 0; }
      ${statsChannel.is("open", true)} .workspace { grid-template-columns: 1fr 1fr 220px; }
      ${statsChannel.is("open", false)} .stats { display: none; }
      .editor { display: flex; flex-direction: column; border-right: 1px solid var(--border); min-height: 0; }
      .editor h2 { font-size: 13px; margin: 0; padding: 6px 12px; color: var(--muted); border-bottom: 1px solid var(--border); }
      /* 操作対象のエディタ。状態から決まる data-active を CSS が読む */
      .editor[data-active="true"] h2 { color: var(--accent); background: var(--accent-soft); }
      textarea { flex: 1; resize: none; border: 0; padding: 12px; font: inherit; color: inherit; background: transparent; }
      textarea:focus { outline: none; }
      .stats { padding: 8px 12px; overflow: auto; font-size: 13px; }
      .stats h2 { font-size: 13px; margin: 0 0 6px; color: var(--muted); }
      .stats ol { margin: 0; padding-left: 20px; }
      .stats-note { color: var(--muted); }
      .status { display: flex; gap: 16px; padding: 4px 16px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const current = use(state);
      const page = use(props);
      const button = use(toggle);
      const a = use(areaA);
      const b = use(areaB);
      const areas = { a, b };

      // 測り直す。文字列は textarea から読んで渡す(頻出語は開いているときだけ数える)。
      // 呼ぶのは操作の後だけなので、呼び終わった時点で DOM は新しい状態に揃っている
      const remeasure = () => {
        const st = current.get();
        const text = areas[st.active].value;
        live.measure(text.length, page.statsOpen ? model.frequencies(text) : null);
      };

      button.addEventListener("click", () => {
        page.toggleStats();
        remeasure();
      }, { signal });

      a.addEventListener("focus", () => { live.activate("a"); remeasure(); }, { signal });
      b.addEventListener("focus", () => { live.activate("b"); remeasure(); }, { signal });
      a.addEventListener("input", remeasure, { signal });
      b.addEventListener("input", remeasure, { signal });

      remeasure();
    },
  };
});
