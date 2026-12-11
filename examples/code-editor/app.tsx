import { type StanzaDefinition, html, css, defineStore } from "poetic";
import { editorsStore } from "./editors.store.ts";
import { FormatBar, Outline, Scratch, StatusBar, Workbench } from "./code-editor.tsx";

export const App = (): StanzaDefinition => {
  const state = defineStore(editorsStore);

  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>コードエディタ:CodeMirror を島に置く</h1>
          <p>EditorView は島(Island)の中に connect で作り、signal が切れたら destroy する。アクティブなエディタは共有ストアにあり、ステータスバー・アウトライン・書式バーが共有する。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <FormatBar />
          <div class="cols">
            <Workbench />
            <Outline />
          </div>
          <Scratch present={state.bind.scratchOpen} />
          <StatusBar />
          <p class="log">
            操作: Ctrl/⌘+S で保存、Ctrl/⌘+B で太字。書式バーとアウトラインは、最後にフォーカスしたエディタに効く。
            「←」で並べ替えても、エディタの中身・取り消しの履歴・(moveBefore のある環境では)フォーカスが残る。
          </p>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 1100px; padding: 12px 16px; }
      .cols { display: grid; grid-template-columns: minmax(0, 1fr) 180px; gap: 12px; align-items: start; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
