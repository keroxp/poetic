// スタンザを単体で確かめるためのテスト用ルート。

import { track } from "./dom.ts";
import { afterEach } from "node:test";
import { createRoot as startRoot, type Mounted, type RootHandle, type StanzaComponent } from "../index.ts";
import type { ErrorInfo, MountArgs, RootOptions } from "../runtime/index.ts";
import type { StanzaProps } from "../define.ts";

let current: RootHandle | null = null;
let pendingOnError: RootOptions["onError"];

afterEach(() => { current = null; pendingOnError = undefined; });

export function createRoot(options?: RootOptions): RootHandle {
  const handle = startRoot(options);
  const wrapped: RootHandle = {
    mount: (stanza, element, ...args) => handle.mount(stanza, element, ...args),
    stop() {
      if (current === wrapped) current = null;
      handle.stop();
    },
  };
  current = wrapped;
  return wrapped;
}

/** テスト用にルートを作り、引数なしのスタンザを配置する。 */
export function mountApp(App: () => ReturnType<StanzaComponent>, element: Element, options?: RootOptions): RootHandle {
  const root = createRoot(options);
  try { root.mount(App, element); } catch (error) { root.stop(); throw error; }
  return root;
}

/** 次に mount が作るルートの onError に届いた例外を集める。 */
export function collectErrors(): { error: unknown; info: ErrorInfo }[] {
  if (current) throw new Error("collectErrors は最初の mount より前に呼びます");
  const errors: { error: unknown; info: ErrorInfo }[] = [];
  pendingOnError = (error, info) => { errors.push({ error, info }); };
  return errors;
}

/** ルートを省いてスタンザを置く。暗黙のルートはテスト終了時に止める。 */
export function mount<S extends StanzaComponent>(stanza: S, element: Element, ...options: MountArgs<StanzaProps<S>>): Mounted {
  if (!current) {
    const onError = pendingOnError;
    pendingOnError = undefined;
    track(createRoot({ onError }));
  }
  return current!.mount(stanza, element, ...options);
}
