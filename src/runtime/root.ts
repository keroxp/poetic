// 文書に 1 つのルート。チャネルの接続、スタンザの配置と停止を管理する。

import type { IslandElement, Stanza, StanzaProps } from "../define.ts";
import { startChannels } from "./channel-write.ts";
import { buildContextMap } from "./di.ts";
import { type MountArgs, type Mounted, place } from "./mount.ts";
import { ensureWatch, runtimeWrite } from "./watch.ts";
import { type RootOptions, setErrorSink } from "./error.ts";
import { assertSupported } from "./support.ts";

export interface RootHandle {
  /** 既存の要素にスタンザをマウントする。ルートを止めると一緒にアンマウントされる。 */
  mount<S extends Stanza>(stanza: S, element: Element | IslandElement, ...options: MountArgs<StanzaProps<S>>): Mounted;
  /** マウントしたスタンザとチャネルの購読を止め、書いたチャネルの値を削除する。 */
  stop(): void;
}

let active = false;

export function createRoot(options: RootOptions = {}): RootHandle {
  if (!options || typeof options !== "object") throw new TypeError("createRoot には設定を渡します。スタンザは mount でマウントします");
  if (options.onError !== undefined && typeof options.onError !== "function") throw new TypeError("createRoot の onError には関数を渡します");
  assertSupported();   // 対応ブラウザの下限(W20)。足りなければここで分かる例外にする
  if (active) throw new Error("ルートは文書に 1 つです。ほかの場所には mount でマウントします");

  const own = new AbortController();
  const { signal } = own;
  active = true;
  setErrorSink(options.onError);

  let clearChannels: (() => void) | undefined;
  let rootContexts: ReturnType<typeof buildContextMap>;
  function stop() {
    if (signal.aborted) return;
    try {
      runtimeWrite(() => {
        own.abort();
        clearChannels?.();
      });
    } finally {
      setErrorSink(undefined);
      active = false;
    }
  }
  try {
    ensureWatch();
    rootContexts = buildContextMap(options.context);
    clearChannels = startChannels(options.channels ?? [], signal);
  } catch (error) {
    stop();
    throw error;
  }

  return {
    mount: (stanza, element, ...args) => {
      if (signal.aborted) throw new Error("止めたルートには mount できません。createRoot し直します");
      return place(stanza, element as Element, args[0] ?? {}, signal, rootContexts);
    },
    stop,
  };
}
