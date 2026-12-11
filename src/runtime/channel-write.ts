// ルートが指定したチャネルの値を <html> に書き、停止すると外す。

import { ChannelWrite } from "../channel.ts";
import { isLive } from "../define.ts";
import { guard } from "./error.ts";
import { adoptSubscribe } from "./live.ts";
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
  // 値の検査を終えてから書き始める。1 つでも無効なら、既存の HTML に手を加えない。
  const initial = entries.map(readChannel);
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

  try {
    runtimeWrite(() => initial.forEach(apply));
    for (const write of entries) {
      adoptSubscribe(write.source)(() => {
        if (!signal.aborted) guard("root", "channel", () => runtimeWrite(() => apply(readChannel(write))));
      }, { signal });
    }
  } catch (error) {
    runtimeWrite(clear);
    throw error;
  }
  return clear;
}
