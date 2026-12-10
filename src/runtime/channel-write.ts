// チャネルの値を <html> に書く・外す。

import type { ChannelValue, Shape } from "../channel.ts";
import type { WriteEntry } from "../define.ts";
import type { Instance } from "./context.ts";

/** チャネルが <html> に書く属性の名前(見張りは、これだけを持ち主の書き込みとして見る) */
export const channelAttrs = new Set<string>();
/** いまのフォリオが <html> に書いた属性と CSS 変数の名前。stop と起動失敗の巻き戻しで、これだけを外す */
const written = { attrs: new Set<string>(), vars: new Set<string>(), styleAdded: false };

function writeSlot(root: Element, channel: ChannelValue<Shape>, key: string, value: unknown) {
  const slot = channel.slot(key);
  if (slot.target === "attr") { channelAttrs.add(slot.name); written.attrs.add(slot.name); }
  else {
    if (!written.vars.size) written.styleAdded = !root.hasAttribute("style");
    written.vars.add(slot.name);
  }
  const text = channel.shape[key]!.format(value);
  if (slot.target === "attr") root.setAttribute(slot.name, text);
  else (root as HTMLElement).style.setProperty(slot.name, text);
}

/** チャネル 1 つを、元(フォリオの状態か、外の LiveValue)のいまの値で <html> に書く(呼ぶ側が runtimeWrite で囲む) */
export function writeChannel(inst: Instance, write: WriteEntry) {
  const source = "live" in write.source ? write.source.live.get() : inst.states[write.source.state]!.get();
  const values = write.map(source);
  for (const key of Object.keys(write.channel.shape)) writeSlot(document.documentElement, write.channel, key, values[key]);
}

/** フォリオが書いたチャネルの値を外す。もとからあった属性と、ほかの style の宣言は残す(呼ぶ側が runtimeWrite で囲む)。 */
export function clearSlots(root: Element) {
  for (const name of written.attrs) root.removeAttribute(name);
  for (const name of written.vars) (root as HTMLElement).style.removeProperty(name);
  // style 属性ごとチャネルが作ったなら、空になった属性も外す
  if (written.styleAdded && root.getAttribute("style")?.trim() === "") root.removeAttribute("style");
  written.attrs.clear();
  written.vars.clear();
  written.styleAdded = false;
}
