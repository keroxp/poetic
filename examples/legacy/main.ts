// 既存の命令的なコード(のまね)。Poetic を知らない store と DOM の書き換えがあり、一部にだけスタンザを mount する。
import { mount } from "poetic";
import { Summary } from "./summary.stanza.tsx";

/** 既存の store:get と subscribe を持つ(mount の props にそのまま渡せる形) */
function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    set(next: T) { value = next; for (const l of [...listeners]) l(value); },
    subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
  };
}

const items = createStore<readonly string[]>([]);

// 既存の DOM のコード
const count = document.getElementById("count")!;
const input = document.getElementById("input") as HTMLInputElement;
items.subscribe(list => { count.textContent = String(list.length); });
input.addEventListener("keydown", event => {
  if (event.key !== "Enter" || !input.value.trim()) return;
  items.set([...items.get(), input.value.trim()]);
  input.value = "";
});

// ここだけスタンザ。同じスタンザを 2 か所に置く
const clear = () => items.set([]);
mount(Summary, document.getElementById("summary")!, { props: { items, clear, label: "スタンザ 1" } });
mount(Summary, document.getElementById("summary-2")!, { props: { items, clear, label: "スタンザ 2" } });
