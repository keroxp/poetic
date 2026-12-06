import { page, html, css } from "poetic";
import { Spinner, Pulse } from "./animations.stanza.tsx";

export default page(() => {
  return {
    view: html(
      <html lang="ja">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>アニメーションの名前 — stanza</title>
          <link rel="stylesheet" href="/examples/shared.css" />
        </head>
        <body>
          <header class="sample-header">
            <h1>アニメーションの名前:useName</h1>
            <p>@keyframes と @property は @scope の中でも大域。名前は useName で得て、スタンザどうしで衝突させない。<a href="/index.html">一覧へ</a></p>
          </header>
          <main>
            <Spinner />
            <Pulse />
            <p class="log">
              どちらも useName("spin") で名前を得ています。返る名前が違う(spin-N)ので、別々の @keyframes になります。<br />
              スタンザの style に @keyframes spin と直書きするとビルドエラーです。全体で 1 つのものは、ページの style に直書きできます(この見出しの出現)。
            </p>
          </main>
        </body>
      </html>
    ),
    style: css`
      @keyframes page-appear { from { opacity: 0; translate: 0 -4px; } }
      .sample-header { animation: page-appear .4s ease-out; }
      main { max-width: 640px; padding: 12px 16px; display: grid; gap: 12px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
});
