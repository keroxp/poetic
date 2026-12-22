import { type Blueprint, html, css } from "poetic";
import { Note } from "./rich-text.tsx";

export const App = (): Blueprint => {
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>リッチテキストの欄:Island</h1>
          <p>本文は contenteditable の Island の中にあり、構造はブラウザが作る。ランタイムは Island の中を描かず、DOM 変更検査もしない。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Note />
          <p class="log">
            操作: 書式のボタンか Ctrl/⌘+B・I で書式、保存ボタンか Ctrl/⌘+S で保存、「戻す」で保存した内容に戻す。<br />
            保存した本文だけが状態に入り、localStorage に書かれます。編集欄を閉じると未保存の変更は捨てられ、開き直すと保存した本文から始まります。
          </p>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
