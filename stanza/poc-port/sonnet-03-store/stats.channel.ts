import { Channel, bool } from "poetic/stanza";

/** 頻出語パネルの開閉。<html data-stats-open> に写り、CSS が見た目を決める。 */
export const statsChannel = Channel("stats", {
  open: bool({ default: false }),
});
