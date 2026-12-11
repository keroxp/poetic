// ルートが指定したチャネルの値を <html> に書き、停止すると外す。

import { ChannelWrite } from "../channel.ts";
import { isLive } from "../define.ts";
import { queueChannel } from "./batch.ts";
import { guard } from "./error.ts";
import { adoptSubscribe } from "./live.ts";
import { observeStore } from "./store.ts";
import { runtimeWrite } from "./watch.ts";

/** チャネルが書いている属性。開発時の見張りが使う。 */
export const channelAttrs = new Set<string>();

function readChannel(write: ChannelWrite) {
  const { channel, source, map } = write;
  const values = map(source.get());
  return Object.keys(channel.shape).map(key => ({
    ...channel.slot(key),
    text: channel.shape[key]!.format(values[key]),
  }));
}

export function startChannels(channels: readonly ChannelWrite[], signal: AbortSignal): () => void {
  if (!Array.isArray(channels)) throw new TypeError("channels には配列を渡します");
  const entries: readonly ChannelWrite[] = [...channels];
  const names = new Set<string>();
  for (const write of entries) {
    if (!(write instanceof ChannelWrite) || !isLive(write.source)) {
      throw new TypeError("channels には channel.from(store または LiveValue, …) を並べます");
    }
    if (names.has(write.channel.name)) throw new Error(`チャネル ${write.channel.name} を channels に 2 回書いています`);
    names.add(write.channel.name);
  }
  const root = document.documentElement;
  const vars = new Set<string>();
  const hadStyle = root.hasAttribute("style");

  const apply = (values: ReturnType<typeof readChannel>) => {
    for (const { target, name, text } of values) {
      if (signal.aborted) return;
      if (target === "attr") {
        channelAttrs.add(name);
        root.setAttribute(name, text);
      } else {
        vars.add(name);
        root.style.setProperty(name, text);
      }
    }
  };
  const clear = () => {
    for (const name of channelAttrs) root.removeAttribute(name);
    for (const name of vars) root.style.removeProperty(name);
    if (vars.size && !hadStyle && root.getAttribute("style")?.trim() === "") root.removeAttribute("style");
    channelAttrs.clear();
    vars.clear();
  };

  let ready = false;
  try {
    for (const write of entries) {
      const refresh = () => {
        if (!signal.aborted) guard("root", "channel", () => runtimeWrite(() => apply(readChannel(write))));
      };
      const changed = () => { if (ready && !signal.aborted) queueChannel(refresh); };
      observeStore(write.source, changed, { signal }) ?? adoptSubscribe(write.source)(changed, { signal });
    }
    // 購読の開始で値が変わることがある。すべての購読を設定してから初期値を読み、検査する。
    const initial = entries.map(readChannel);
    runtimeWrite(() => initial.forEach(apply));
    ready = true;
  } catch (error) {
    runtimeWrite(clear);
    throw error;
  }
  return clear;
}
