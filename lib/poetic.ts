// Poetic パターンの小さな道具箱。
// パターン自体はライブラリを必要としない。ここにあるのは、各サンプルで繰り返し書くことになる数行の関数だけである。

/**
 * 存在が前提の要素を取り出す。見つからなければ例外にする(HTML とのずれを早く見つけるため)。
 * 要素の型は呼ぶ側が指定する: $<HTMLInputElement>("[data-name]")
 */
export function $<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`要素が見つかりません: ${selector}`);
  return element;
}

export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(selector));

export interface Store<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: (value: T) => void): () => void;
}

/**
 * モジュール間で共有する値。変わったときだけ購読者を呼ぶ。
 * subscribe は解除用の関数を返す。
 */
export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener(value);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export interface PerFrame {
  (): void;
  cancel(): void;
}

/**
 * 描画フレームごとに1回だけ fn を呼ぶ。ドラッグなど高頻度の更新をまとめる。
 * 戻り値の関数を何度呼んでも、次のフレームで1回だけ実行される。cancel で取り消せる。
 */
export function perFrame(fn: () => void): PerFrame {
  let frame = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; fn(); });
  };
  schedule.cancel = () => { cancelAnimationFrame(frame); frame = 0; };
  return schedule;
}

/** persisted が必要とする Storage の一部。localStorage でも、テスト用の memoryStorage でもよい。 */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * localStorage に JSON で保存する値。読めない・壊れているときは fallback を返す。
 * storage を引数で受け取るので、テストでは Map などで差し替えられる。
 * 保存されている値の形は保証されないので、read() の結果は呼ぶ側で検証する(05 の restore のように)。
 */
export function persisted<T>(storage: StorageLike, key: string, fallback: T) {
  return {
    read(): T {
      try {
        const text = storage.getItem(key);
        return text == null ? structuredClone(fallback) : JSON.parse(text) as T;
      } catch {
        return structuredClone(fallback);
      }
    },
    write(value: T): void {
      try { storage.setItem(key, JSON.stringify(value)); } catch {}
    },
  };
}

/** Map で localStorage の代わりをする(テスト用)。 */
export function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
  };
}

/** <html> の属性を文字列にする。サンプルで「いま DOM に何が書かれているか」を見せるために使う。 */
export function describeRoot(root: Element = document.documentElement): string {
  const attributes = Array.from(root.attributes)
    .filter(attribute => attribute.name.startsWith("data-") || attribute.name === "style")
    .map(attribute => `${attribute.name}="${attribute.value}"`);
  return `<html ${attributes.join(" ")}>`;
}
