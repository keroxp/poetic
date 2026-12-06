import { page, html, css } from "poetic";
import { Workspace } from "./editor.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>分割エディタ — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>分割エディタ</h1>
            <p>ツールバーは選択したペインの入力欄を操作します。下書き A と B は内容を入れ替えられます。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <Workspace />
            <p class="log">ペインを選んで「大文字に」「文字数」。「← 移動」で並べ替えても、入力中の本文と折り返しの状態はペインに残る。</p>
          </main>
        </body>
      </html>
    ),
    style: css`
      main { max-width: 960px; padding: 12px 16px; }
      .log { color: var(--muted); font-size: 13px; }
    `,
  };
});
