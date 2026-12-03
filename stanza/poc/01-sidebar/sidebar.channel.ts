// サイドバーのチャネル:CSS と他のスタンザが読む契約。書けるのは Sidebar だけ。
import { Channel, bool, px } from "poetic/stanza";
import { DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH } from "./sidebar-model.ts";

export const sidebarChannel = Channel("sidebar", {
  open: bool({ default: true }),
  width: px({ min: MIN_WIDTH, max: MAX_WIDTH, default: DEFAULT_WIDTH }),
  resizing: bool({ default: false }),
});
