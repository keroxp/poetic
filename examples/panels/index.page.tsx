import { page, html, css } from "poetic";
import { Board } from "./panels.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>枠と中身 — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>枠と中身:children と Slot</h1>
            <p>枠(開閉する枠、カード)は中身を知らず、置いた側が children を渡す。中身の持ち主は書いた側。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <Board />
            <p class="log">
              同じ「開閉する枠」を、中身の違う 3 か所(と入れ子)で使っています。枠の CSS は中身に届かず(枠の button の幅は中身のボタンに効かない)、Board の CSS は枠の中の中身に効きます。<br />
              ヒントのカードは条件で枠ごと出し入れします。中身の Counter も、置いた Board が動かし・止めます。
            </p>
          </main>
        </body>
      </html>
    ),
    style: css`
      main { max-width: 640px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
});
