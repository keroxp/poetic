import { stanza, html, css, Attach } from "poetic";
import { NoteList } from "./note-list.stanza.tsx";

// ページは文書に 1 つ。静的な index.html の #notes に一覧を置く。見出しや説明は index.html のまま
export const App = stanza(() => {
  return {
    view: html(
      <body>
        <Attach to="#notes">
          <NoteList />
        </Attach>
      </body>
    ),
    style: css`
      main { max-width: 640px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
});
