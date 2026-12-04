// 頻出語パネルの開閉をチャネルに写す。<html data-stats-open> になり、CSS と DomView が読む。書くのは Workspace だけ。
import { Channel, bool } from "poetic/stanza";

export const statsChannel = Channel("stats", {
  open: bool({ default: false }),
});
