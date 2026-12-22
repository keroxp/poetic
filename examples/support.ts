// 例で共有する小さなユーティリティ(保存と、<html> の表示)。Poetic の一部ではない。

/** persisted が必要とする Storage の一部。localStorage でも、テスト用の memoryStorage でもよい。 */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * localStorage に JSON で保存する値。読めない・壊れているときは fallback を返す。
 * storage を引数で受け取るので、テストでは Map などで差し替えられる。
 * 保存されている値の形は保証されないので、read() の結果は呼ぶ側で検証する(sidebar の restore のように)。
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

/** <html> の属性を文字列にする。例で「いま DOM に何が書かれているか」を見せるために使う。 */
export function describeRoot(root: Element = document.documentElement): string {
  const attributes = Array.from(root.attributes)
    .filter(attribute => attribute.name.startsWith("data-") || attribute.name === "style")
    .map(attribute => `${attribute.name}="${attribute.value}"`);
  return `<html ${attributes.join(" ")}>`;
}
