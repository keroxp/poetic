import { Page } from "poetic/stanza";
import { settingsChannel } from "./settings.channel.ts";
import { Settings } from "./settings.stanza.tsx";

export default Page(({ html, css }) => {
  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>設定ダイアログ(stanza)— Poetic</title>
        <link rel="stylesheet" href="/samples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>設定ダイアログ:active / present / attach</h1>
          <p>パネルはタブを開いている間だけ動き(active)、プレビューは見た目のタブを開いている間だけ DOM ごとある(present)。ショートカットの行は行ごとにインスタンスができる(attach)。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Settings />
          <article class="preview">
            <h2>本文</h2>
            <p>設定の「見た目」で変えた配色と文字の大きさが、この本文に写ります。値は Settings がチャネルに書き、ページは CSS で読むだけです。</p>
          </article>
        </main>
      </body>
    </html>
  );

  css`
    main { max-width: 720px; padding: 12px 16px; }
    .preview { margin-top: 16px; padding: 12px 16px; border: 1px solid var(--border); border-radius: 8px; font-size: ${settingsChannel.var("fontSize")}; }
    ${settingsChannel.is("mode", "dark")} .preview { background: #1d1d1d; color: #eee; }
  `;
});
