import { Page } from "poetic/stanza";
import { NoteList } from "./note-list.stanza.tsx";

export default Page(({ html, css }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>02 ID で持つリスト(stanza)— Poetic</title>
        <link rel="stylesheet" href="/samples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>02 ID で持つリスト:stanza で書いた版</h1>
          <p>行はキー(ID)で使い回し、新しい ID の行だけテンプレートを複製する。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <NoteList />
          <p class="log">
            操作: クリックで選択、ダブルクリックか F2 で名前を変更、Delete で削除、↑↓ で移動。<br />
            並べ替えや追加・削除をしても、行の要素が使い回されるので、選択・星・フォーカスはそのまま残ります。
          </p>
        </main>
      </body>
    </html>
  );

  css`
    main { max-width: 640px; padding: 12px 16px; }
    .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
  `;
});
