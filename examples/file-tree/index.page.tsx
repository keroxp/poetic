import { page, html, css } from "poetic";
import { FileTree } from "./file-tree.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>ファイルツリー — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>ファイルツリー:再帰と、条件で出し入れする要素</h1>
            <p>項目のスタンザが、自分の子の一覧に自分自身を置く。閉じたフォルダの子は DOM にない。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <FileTree />
            <p class="log">▸ で開閉、名前で選択。追加は選んだフォルダ(ファイルならその隣)に入る。開閉はフォルダごとのインスタンスが持つ。</p>
          </main>
        </body>
      </html>
    ),
    style: css`
      main { max-width: 520px; padding: 12px 16px; }
      .log { color: var(--muted); font-size: 13px; }
    `,
  };
});
