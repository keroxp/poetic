import { createChannel, oneOf, px } from "poetic";

/** 設定の見た目への写し。ページとプレビューの CSS が共有する。 */
export const settingsChannel = createChannel("settings", {
  mode: oneOf(["light", "dark"], { default: "light" }),
  fontSize: px({ min: 12, max: 24, default: 16 }),
});
