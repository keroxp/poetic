import { type StanzaDefinition, html, css, defineName } from "poetic";
import { Spinner, Pulse } from "./animations.tsx";

export const App = (): StanzaDefinition => {
  const appear = defineName("page-appear");
  return {
    view: html(
      <div>
        <header class="sample-header">
          <h1>アニメーションの名前:defineName</h1>
          <p>@keyframes と @property は @scope の中でも大域。名前は defineName で得て、スタンザどうしで衝突させない。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Spinner />
          <Pulse />
          <p class="log">
            どちらも defineName("spin") で名前を得ています。返る名前が違う(spin-N)ので、別々の @keyframes になります。<br />
            見出しの出現アニメーションも、App の defineName で名前を付けています。
          </p>
        </main>
      </div>
    ),
    style: css`
      @keyframes ${appear} { from { opacity: 0; translate: 0 -4px; } }
      .sample-header { animation: ${appear} .4s ease-out; }
      main { max-width: 640px; padding: 12px 16px; display: grid; gap: 12px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
