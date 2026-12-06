import { createChannel, px } from "poetic";

/** 文書の見た目への写し。ページが書き、DocView が CSS で読む。 */
export const editorChannel = createChannel("editor", {
  fontSize: px({ min: 10, max: 28, default: 15 }),
});
