// Poetic パターンの小さな道具箱。
// パターン自体はライブラリを必要としない。ここにあるのは、各サンプルで繰り返し書くことになる数行の関数だけである。

/** 存在が前提の要素を取り出す。見つからなければ例外にする(HTML とのずれを早く見つけるため)。 */
export function $(selector, root = document) {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`要素が見つかりません: ${selector}`);
  return element;
}

export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/**
 * モジュール間で共有する値。変わったときだけ購読者を呼ぶ。
 * subscribe は解除用の関数を返す。
 */
export function createStore(initial) {
  let value = initial;
  const listeners = new Set();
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

/**
 * 描画フレームごとに1回だけ fn を呼ぶ。ドラッグなど高頻度の更新をまとめる。
 * 戻り値の関数を何度呼んでも、次のフレームで1回だけ実行される。cancel で取り消せる。
 */
export function perFrame(fn) {
  let frame = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; fn(); });
  };
  schedule.cancel = () => { cancelAnimationFrame(frame); frame = 0; };
  return schedule;
}

/**
 * localStorage に JSON で保存する値。読めない・壊れているときは fallback を返す。
 * storage を引数で受け取るので、テストでは Map などで差し替えられる。
 */
export function persisted(storage, key, fallback) {
  return {
    read() {
      try {
        const text = storage.getItem(key);
        return text == null ? structuredClone(fallback) : JSON.parse(text);
      } catch {
        return structuredClone(fallback);
      }
    },
    write(value) {
      try { storage.setItem(key, JSON.stringify(value)); } catch {}
    },
  };
}

/** Map で localStorage の代わりをする(テスト用)。 */
export function memoryStorage() {
  const map = new Map();
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
  };
}

/** <html> の属性を文字列にする。サンプルで「いま DOM に何が書かれているか」を見せるために使う。 */
export function describeRoot(root = document.documentElement) {
  const attributes = Array.from(root.attributes)
    .filter(attribute => attribute.name.startsWith("data-") || attribute.name === "style")
    .map(attribute => `${attribute.name}="${attribute.value}"`);
  return `<html ${attributes.join(" ")}>`;
}
