import { page, html, css } from "poetic";
import { editorChannel } from "./editor.channel.ts";
import { fontSizeActions, fontSizeInitial } from "./tabs-model.ts";
import { Workspace } from "./tabs.stanza.tsx";

export default page(({ useState }) => {
  const [font, actions] = useState(fontSizeInitial, fontSizeActions);

  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>種類の混ざったタブ — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>種類の混ざったタブ:種類で選ぶ、値を束縛で渡す</h1>
            <p>タブの行のスタンザが、項目の kind で中身のスタンザ(文書・画像・設定)を選ぶ。中身には項目の値を束縛で渡す。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <Workspace fontSize={font.bind.fontSize} fontUp={actions.fontUp} fontDown={actions.fontDown} />
            <p class="log">「文書 ⇄ 画像」は、選んでいるタブの種類を入れ替える。画像は z キーで拡大する。</p>
          </main>
        </body>
      </html>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .log { color: var(--muted); font-size: 13px; }
    `,
    channels: [editorChannel.from(font, st => ({ fontSize: st.fontSize }))],
  };
});
