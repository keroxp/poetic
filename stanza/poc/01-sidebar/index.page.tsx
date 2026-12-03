import { Page } from "poetic/stanza";
import { DomView } from "./dom-view.stanza.tsx";
import { sidebarChannel } from "./sidebar.channel.ts";
import { Sidebar, Toolbar } from "./sidebar.stanza.tsx";

export default Page(({ html, css, wire }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>01 サイドバー(stanza)— Poetic</title>
        <link rel="stylesheet" href="/samples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>01 サイドバー:stanza で書いた版</h1>
          <p>状態はスタンザの中にあり、チャネルを通して data-* と CSS 変数に写る。<a href="/index.html">一覧へ</a></p>
        </header>
        <Sidebar />
        <main>
          <h2 class="main-title">本文</h2>
          <Toolbar />
          <p>境界をドラッグすると幅が変わります。ドラッグ中は幅を借りて直接書き、離したときに確定します。</p>
          <p>再読み込みしても、開閉と幅は localStorage から復元されます。下の欄に、いま &lt;html&gt; に書かれている内容が出ます。</p>
        </main>
        <DomView />
      </body>
    </html>
  );

  // ページの配置と、文書全体の見た目。サイドバーのチャネルを読むだけで、書かない
  css`
    body {
      --left-size: ${sidebarChannel.var("width")};
      display: grid;
      grid-template-columns: var(--left-size) 1fr;
      grid-template-rows: auto 1fr auto;
      height: 100vh;
    }
    ${sidebarChannel.is("open", false)} body { --left-size: 0px; }
    ${sidebarChannel.is("resizing", true)} body { cursor: col-resize; user-select: none; }
    ${sidebarChannel.is("open", false)} .main-title::before { content: "(サイドバーは閉じています) "; color: var(--muted); }
    .sample-header { grid-column: 1 / -1; }
    main { padding: 12px 16px; overflow: auto; }
    .main-title { font-size: 15px; margin: 0 0 8px; }
  `;

  wire(({ provide }) => {
    provide(Toolbar, { sidebar: Sidebar });
  });
});
