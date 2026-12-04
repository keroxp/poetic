import { Page } from "poetic/stanza";
import { SplitPanes } from "./split-panes.stanza.tsx";

export default Page(({ html, css }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>04 分割ペイン(stanza)— Poetic</title>
        <link rel="stylesheet" href="/samples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>04 分割ペイン:stanza で書いた版</h1>
          <p>分割の木から、ペインと境界線を平らな一覧として描き、位置は data-* から CSS が決める。箱を作らないので、ペインの要素は動かない。<a href="/index.html">一覧へ</a></p>
        </header>
        <SplitPanes />
      </body>
    </html>
  );

  css`
    body { display: grid; grid-template-rows: auto 1fr; height: 100vh; }
  `;
});
