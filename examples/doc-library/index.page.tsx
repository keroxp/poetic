import { page, html, css } from "poetic";
import * as model from "./library-model.ts";
import { Detail, DocList, Header } from "./library.stanza.tsx";

export default page(({ useState, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const sum = useDerive(state, model.summary);
  const list = useDerive(state, st => ({ rows: model.rows(st) }));
  const cur = useDerive(state, model.selection);

  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>文書の一覧 — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>文書の一覧:置き場所の依存、項目ごとの props、差分の描き直し</h1>
            <p>状態はページが持ち、計算した値を束縛で、アクションを依存で子に渡す。一覧は行にアクションを中継する。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <Header count={sum.bind.count} starred={sum.bind.starred} filterLabel={sum.bind.filterLabel} add={actions.add} toggleStarredOnly={actions.toggleStarredOnly} />
            <div class="cols">
              <DocList rows={list.bind.rows} toggleStar={actions.toggleStar} select={actions.select} />
              <Detail doc={cur.bind.doc} none={cur.bind.none} rename={actions.rename} />
            </div>
          </main>
        </body>
      </html>
    ),
    style: css`
      main { max-width: 960px; padding: 12px 16px; }
      .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
    `,
  };
});
