import { createStore } from "poetic";

export interface Entry { id: string; stanza: string; phase: string; message: string }

/** onError が受けた例外の記録。ページ側(createRoot の onError)が書き、ErrorLog が読む。 */
export const errorStore = createStore({
  initial: { entries: [] as Entry[], nextId: 1 },
  actions: {
    report: (st, entry: Omit<Entry, "id">) => ({
      entries: [{ ...entry, id: String(st.nextId) }, ...st.entries].slice(0, 6),
      nextId: st.nextId + 1,
    }),
    clear: st => ({ ...st, entries: [] }),
  },
});
