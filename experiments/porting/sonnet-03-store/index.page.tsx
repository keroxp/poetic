import { Page } from "poetic/stanza";
import { statsChannel } from "./stats.channel.ts";
import { DomView } from "./dom-view.stanza.tsx";
import { toggleActions, toggleInitial } from "./store-model.ts";
import { Editors, Stats, StatsToggle, Status } from "./store.stanza.tsx";

export default Page(({ useState, write, html, css }) => {
  const [stats, actions] = useState(toggleInitial, toggleActions);
  write(statsChannel, stats, st => ({ open: st.open }));

  html(
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>03 共有ストアと属性の観測(stanza)— Poetic</title>
        <link rel="stylesheet" href="/examples/shared.css" />
      </head>
      <body>
        <header class="sample-header">
          <h1>03 共有ストアと属性の観測:モジュール間の伝達</h1>
          <p>モジュール同士は直接呼び合わず、公開された状態の購読と、&lt;html&gt; の data-* 属性(チャネル)でつながる。<a href="/index.html">一覧へ</a></p>
        </header>
        <StatsToggle open={stats.bind.open} toggle={actions.toggle} />
        <div class="workspace">
          <Editors />
          <Stats editors={Editors} toggle={stats} />
        </div>
        <Status editors={Editors} />
        <DomView />
      </body>
    </html>
  );

  css`
    body { display: grid; grid-template-rows: auto auto 1fr auto auto; height: 100vh; }
    .workspace { display: grid; grid-template-columns: 1fr var(--panel-size, 0px); min-height: 0; }
    ${statsChannel.is("open", true)} .workspace { --panel-size: 220px; }
  `;
});
