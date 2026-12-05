import { Channel, oneOf, px } from "poetic/stanza";

/** 設定の見た目への写し。ページとプレビューの CSS が共有する。 */
export const settingsChannel = Channel("settings", {
  mode: oneOf(["light", "dark"], { default: "light" }),
  fontSize: px({ min: 12, max: 24, default: 16 }),
});
