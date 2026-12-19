import { type StanzaDefinition, html, css } from "poetic";
import { ErrorLog, Flaky, Healthy } from "./boundary.tsx";

export const App = (): StanzaDefinition => {
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>例外の境界:createRoot の onError</h1>
          <p>起動した後の例外は、スタンザごとに閉じ込めて onError に送る。呼び出し元には投げない。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <h2>投げるスタンザ</h2>
          <Flaky />
          <h2>隣のスタンザ</h2>
          <Healthy />
          <h2>onError が受けた例外</h2>
          <ErrorLog />
          <p class="note">
            phase は例外の起きた所(event / render など)。stanza は例外が起きたスタンザの ID です。<br />
            「描き直しで投げる」の後も、状態は進んでいて隣は動き続けます。「直す」で次の描き直しがやり直されます。
          </p>
        </main>
      </div>
    ),
    style: css`
      main { max-width: 640px; padding: 12px 16px; display: grid; gap: 8px; }
      h2 { margin: 12px 0 0; font-size: 15px; }
      .note { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
