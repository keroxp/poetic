import { type Blueprint, html, css } from "poetic";
import { Events } from "./events.tsx";

export const App = (): Blueprint => {
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>イベントの扱い:.on({"{ prevent, bubble }"})</h1>
          <p>宣言したイベントに、preventDefault と外側へのディスパッチを宣言で付ける。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Events />
        </main>
      </div>
    ),
    style: css`
      main { max-width: 640px; padding: 12px 16px; }
    `,
  };
};
