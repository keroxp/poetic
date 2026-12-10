import { type FolioDefinition, html, css } from "poetic";

// ページは文書に 1 つ。<body> を引き継ぎ、文書全体の見た目だけを持つ。一覧は index.html の #notes に mount で置く。見出しや説明は index.html のまま
export const App = (): FolioDefinition => {
  return {
    kind: "folio",
    view: html(<body />),
    style: css`
      main { max-width: 640px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
};
