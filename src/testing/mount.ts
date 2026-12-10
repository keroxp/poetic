/**
 * テストの小道具:フォリオを書かずにスタンザを置く。
 *
 * ランタイムの入口はフォリオだけ(`createRoot(App, 根?)` と、その戻り値の `mount`)。スタンザ 1 つの振る舞いを確かめるテストのために、
 * ここの `mount` は、テストごとに view のないフォリオを 1 つ起動して、その `mount` で置く。
 * - `provide(store, state, actions)` は、そのフォリオの stores に足す(最初の `mount` より前に呼ぶ)。戻り値はフォリオを止める。
 *   ストアの提供はフォリオと一緒に終わるので、止めると、そのテストで置いたものはすべて止まる。
 * - ここの `createRoot` を使うと、その後の `mount` は、そのルートの `mount` で置く。`mount` や `provide` の後には呼べない
 *   (フォリオは文書に 1 つ)。
 * - `collectErrors()` は、次に mount が起動するフォリオの onError で受けた例外を集める配列を返す(最初の `mount` より前に呼ぶ)。
 * - どれも afterEach で止まる(testing/dom.ts の track)。
 *
 * testing/dom.ts を先に import してから使う(このファイルも先頭で import する)。
 */

import { track } from "./dom.ts";
import { afterEach } from "node:test";
import { createRoot as startRoot, type FolioDefinition, type FolioComponent, type LiveValue, type Mounted, type RootHandle, type StanzaComponent } from "../index.ts";
import type { ErrorInfo, MountArgs, RootOptions } from "../runtime/index.ts";
import type { StanzaProps, StoreActions, StoreContract, StoreProvide } from "../define.ts";

/** いま動いているルート。implicit は mount が起動した、view のないフォリオ */
let current: { handle: RootHandle; implicit: boolean } | null = null;
/** 次に mount が起動するフォリオに足すストア */
let pending: StoreProvide[] = [];
/** 次に mount が起動するフォリオの onError */
let pendingOnError: RootOptions["onError"];

afterEach(() => { current = null; pending = []; pendingOnError = undefined; });

function remember(handle: RootHandle, implicit: boolean): RootHandle {
  const wrapped: RootHandle = {
    get element() { return handle.element; },
    mount: (stanza, element, ...options) => handle.mount(stanza, element, ...options),
    stop() {
      if (current?.handle === wrapped) current = null;
      handle.stop();
    },
  };
  current = { handle: wrapped, implicit };
  return wrapped;
}

/** createRoot と同じ。この後の mount は、このルートの mount で置く */
export function createRoot(App: FolioComponent, el?: Element, options?: RootOptions): RootHandle {
  if (current?.implicit) throw new Error("テストの小道具:mount の後には createRoot できません(フォリオは文書に 1 つ)。createRoot を先に呼びます");
  if (pending.length) throw new Error("テストの小道具:provide の後には createRoot できません。フォリオの stores に書きます");
  return remember(el ? startRoot(App, el, options) : startRoot(App, options), false);
}

/** 次に mount が起動するフォリオの onError で受けた例外を、この配列に集める */
export function collectErrors(): { error: unknown; info: ErrorInfo }[] {
  if (current) throw new Error("テストの小道具:collectErrors は最初の mount より前に呼びます");
  const errors: { error: unknown; info: ErrorInfo }[] = [];
  pendingOnError = (error, info) => { errors.push({ error, info }); };
  return errors;
}

/** スタンザを 1 つ置く。ルートがなければ、view のないフォリオを起動する(provide したストアを提供する) */
export function mount<S extends StanzaComponent>(stanza: S, element: Element, ...options: MountArgs<StanzaProps<S>>): Mounted {
  if (!current) {
    const stores = pending;
    pending = [];
    const onError = pendingOnError;
    pendingOnError = undefined;
    const App = (): FolioDefinition => {
      return { kind: "folio", stores };
    };
    track(remember(startRoot(App, { onError }), true));
  }
  return current!.handle.mount(stanza, element, ...options);
}

/** 次に mount が起動するフォリオに、外の値のストアを足す。戻り値は、そのフォリオを止める(ストアの提供が終わる) */
export function provide<S extends object, A extends StoreActions<A>>(store: StoreContract<S, A>, state: LiveValue<S>, actions: A): () => void {
  if (current) throw new Error("テストの小道具:provide は最初の mount より前に呼びます(フォリオの stores は起動の時点で決まる)");
  pending.push(store.from(state, actions));
  return () => current?.handle.stop();
}
