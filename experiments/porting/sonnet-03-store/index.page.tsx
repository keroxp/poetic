import { page, html, css } from "poetic";
import { statsChannel } from "./stats.channel.ts";
import { DomView } from "./dom-view.stanza.tsx";
import * as model from "./store-model.ts";
import { Editors, Stats, StatsToggle, Status } from "./store.stanza.tsx";

export default page(({ useState, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);

  return {
    view: html(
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
            <p>ページが操作対象と集計結果を持ち、各パネルに props で渡す。パネルの開閉は &lt;html&gt; の data-* 属性にも反映する。<a href="/index.html">一覧へ</a></p>
          </header>
          <StatsToggle open={state.bind.open} toggle={actions.toggle} />
          <div class="workspace">
            <Editors aActive={view.bind.aActive} bActive={view.bind.bActive} activate={actions.activate} edit={actions.edit} />
            <Stats top={state.bind.top} computed={state.bind.computed} />
          </div>
          <Status name={view.bind.name} length={view.bind.length} />
          <DomView />
        </body>
      </html>
    ),
    style: css`
      body { display: grid; grid-template-rows: auto auto 1fr auto auto; height: 100vh; }
      .workspace { display: grid; grid-template-columns: 1fr var(--panel-size, 0px); min-height: 0; }
      ${statsChannel.is("open", true)} .workspace { --panel-size: 220px; }
    `,
    channels: [statsChannel.from(state, st => ({ open: st.open }))],
  };
});
