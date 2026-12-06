import { page, html, css } from "poetic";
import { statsChannel } from "./stats.channel.ts";
import { DomView } from "./dom-view.stanza.tsx";
import { Workspace } from "./workspace.stanza.tsx";

export default page(({ useState }) => {
  const [stats, actions] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });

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
            <h1>03 共有ストアと属性の観測:stanza で書いた版</h1>
            <p>操作対象の状態は作業領域が持ち、頻出語パネルの開閉はページが持つ。<a href="/index.html">一覧へ</a></p>
          </header>
          <Workspace statsOpen={stats.bind.open} toggleStats={actions.toggle} />
          <DomView />
        </body>
      </html>
    ),
    style: css`
      body { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: 100vh; }
    `,
    channels: [statsChannel.from(stats, st => ({ open: st.open }))],
  };
});
