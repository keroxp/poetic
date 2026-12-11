import { appearanceStore } from "./appearance.store.ts";
import { type StanzaDefinition, html, css, defineStore } from "poetic";
import { settingsChannel } from "./settings.channel.ts";
import { Settings } from "./settings.tsx";

export const App = (): StanzaDefinition => {
  const appearance = defineStore(appearanceStore);

  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>設定ダイアログ</h1>
          <p>選んだタブのパネルだけを表示します。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Settings mode={appearance.bind.mode} fontSize={appearance.bind.fontSize} setMode={appearance.actions.setMode} setFontSize={appearance.actions.setFontSize} />
          <article class="preview">
            <h2>本文</h2>
            <p>設定の「見た目」で変えた配色と文字の大きさが、この本文にも反映されます。</p>
          </article>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .preview { margin-top: 16px; padding: 12px 16px; border: 1px solid var(--border); border-radius: 8px; font-size: ${settingsChannel.var("fontSize")}; }
      ${settingsChannel.is("mode", "dark")} .preview { background: #1d1d1d; color: #eee; }
    `,
  };
};
