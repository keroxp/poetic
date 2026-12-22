import { type Blueprint, html, css } from "poetic";
import { Board } from "./panels.tsx";

export const App = (): Blueprint => {
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>ラッパーと子要素:children と Slot</h1>
          <p>ラッパー(開閉パネル、カード)は渡される子要素を知らず、親スタンザが children を渡す。子要素の所有者は書いたスタンザ。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Board />
          <p class="log">
            同じ「開閉パネル」を、子要素の違う 3 か所(と入れ子)で使っています。ラッパーの CSS は子要素に届かず(ラッパーの button の幅は子要素のボタンに効かない)、Board の CSS はラッパーの中の子要素に効きます。<br />
            ヒントのカードは条件でラッパーごと出し入れします。子要素の Counter も、配置した Board が動かし・止めます。
          </p>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 640px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
