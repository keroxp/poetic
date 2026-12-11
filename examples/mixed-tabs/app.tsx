import { fontStore } from "./font.store.ts";
import { type StanzaDefinition, html, css, defineStore } from "poetic";
import { Workspace } from "./tabs.tsx";

export const App = (): StanzaDefinition => {
  const font = defineStore(fontStore);

  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>種類の混ざったタブ:種類で選ぶ、値を束縛で渡す</h1>
          <p>タブの行のスタンザが、項目の kind で中身のスタンザ(文書・画像・設定)を選ぶ。中身には項目の値を束縛で渡す。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Workspace fontSize={font.bind.fontSize} fontUp={font.actions.fontUp} fontDown={font.actions.fontDown} />
          <p class="log">「文書 ⇄ 画像」は、選んでいるタブの種類を入れ替える。画像は z キーで拡大する。</p>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .log { color: var(--muted); font-size: 13px; }
    `,
  };
};
