import { page, html, css } from "poetic";
import { Tabs } from "./tabs.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>05 タブ(stanza)— Poetic</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>05 タブ:判断は純粋関数、UI は render するだけ</h1>
            <p>タブの状態遷移は tabs-model.ts の純粋関数に切り出している。スタンザは入力をアクションに渡し、状態から描くだけ。<a href="/index.html">一覧へ</a></p>
          </header>
          <Tabs />
        </body>
      </html>
    ),
    style: css`
      :scope { display: block; }
      body { display: grid; grid-template-rows: auto 1fr; height: 100vh; }
      .sample-header { grid-column: 1 / -1; }
    `,
  };
});
