import { Context } from "poetic/stanza";
import type { LibraryState, actions } from "./library-model.ts";

/** アプリ全体の文書の一覧。ページが provide し、どの深さのスタンザも useContext で受け取る */
export const libraryContext = Context<LibraryState, typeof actions>("library");
