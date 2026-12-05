import { Page } from "poetic/stanza";
import { libraryContext } from "./library.context.ts";
import * as model from "./library-model.ts";
import { Detail, DocList, Header } from "./library.stanza.tsx";

export default Page(({ useState, provide, html, css }) => {
  const [state, actions] = useState(model.initial, model.actions);
  provide(libraryContext, state, actions);

  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>文書の一覧 — stanza</title>
        <link rel="stylesheet" href="/examples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>文書の一覧:共有状態、項目ごとの props、差分の描き直し</h1>
          <p>状態はページが持ち、共有状態として provide する。一覧、件数、詳細はそれぞれ useContext で受け取る。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Header />
          <div class="cols">
            <DocList />
            <Detail />
          </div>
        </main>
      </body>
    </html>
  );

  css`
    main { max-width: 960px; padding: 12px 16px; }
    .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
  `;
});
