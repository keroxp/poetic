import { Channel, px } from "poetic/stanza";

/** 文書の見た目への写し。ページが書き、DocView が CSS で読む。 */
export const editorChannel = Channel("editor", {
  fontSize: px({ min: 10, max: 28, default: 15 }),
});
