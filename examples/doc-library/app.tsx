import { type StanzaDefinition, html, css } from "poetic";
import { Detail, DocList, Header } from "./library.tsx";

export const App = (): StanzaDefinition => {
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>文書の一覧:ストア、項目ごとの props、差分の描き直し</h1>
          <p>共有状態はストアが持つ。件数・一覧・詳細は defineStore で読み、間では何も中継しない。行は一覧から props を受け取る。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Header />
          <div class="cols">
            <DocList />
            <Detail />
          </div>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 960px; padding: 12px 16px; }
      .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
    `,
  };
};
