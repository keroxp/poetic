// 実ブラウザで走らせるテストの小さな基盤。ページの中でテストを順に走らせ、結果を表に出し、実行器(run.ts)へ送る。
// happy-dom では確かめられないこと(CSS の適用、@property、@scope / @layer、入れ子、フォーカス)を、ブラウザごとに確かめる。

import { createRoot, type RootHandle } from "poetic";

export interface Result { name: string; ok: boolean; detail: string; ms: number }
interface Case { name: string; fn: () => unknown }

const cases: Case[] = [];

/** テストを登録する。例外を投げずに戻れば通る。detail を返すと結果に添える */
export function test(name: string, fn: () => unknown) {
  cases.push({ name, fn });
}

/** 値が等しいか(数や文字は Object.is、ほかは JSON で比べる) */
export function equal(actual: unknown, expected: unknown, label = "") {
  if (Object.is(actual, expected) || JSON.stringify(actual) === JSON.stringify(expected)) return;
  throw new Error(`${label ? `${label}: ` : ""}期待 ${JSON.stringify(expected)}、実際 ${JSON.stringify(actual)}`);
}

export function ok(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

let root: RootHandle | undefined;
/** ページに 1 つだけのルート(createRoot は 1 回しか呼べない)。最初の呼び出しが入口の判定を通る */
export function getRoot(): RootHandle {
  return root ??= createRoot();
}

/** テストごとの置き場所 */
export function host(): HTMLElement {
  const el = document.createElement("div");
  document.querySelector("#stage")!.append(el);
  return el;
}

/** 開発時の見張りが数えた違反の合計 */
export function violations(): number {
  const counts = (globalThis as { __stanza?: { violations?: Record<string, number> } }).__stanza?.violations ?? {};
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/**
 * 条件が満たされるのを待つ(満たされなければ timeout ms で失敗)。実行器はページを背面のタブで開くので、
 * 描画の更新(requestAnimationFrame、scroll)は止まり、タイマーは 1 秒ごとに間引かれる。待つのはタスクで届くものだけにする
 */
export function waitFor(check: () => boolean, label: string, timeout = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const tick = () => {
      if (check()) return resolve();
      if (performance.now() - start > timeout) return reject(new Error(`${label} が ${timeout} ms 以内に起きませんでした`));
      setTimeout(tick, 10);
    };
    tick();
  });
}

/** 登録した順に走らせる。1 つが失敗しても続ける */
export async function runAll(): Promise<Result[]> {
  const results: Result[] = [];
  for (const { name, fn } of cases) {
    const start = performance.now();
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail === undefined ? "" : String(detail), ms: performance.now() - start });
    } catch (error) {
      results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error), ms: performance.now() - start });
    }
  }
  return results;
}

/** 結果を表に出し、実行器から開かれたなら(?run=…&browser=…)送る */
export async function report(results: Result[]) {
  const failed = results.filter(r => !r.ok).length;
  const out = document.querySelector("#out")!;
  out.textContent = `${navigator.userAgent}\n\n${results.map(r => `${r.ok ? "OK" : "NG"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`).join("\n")}\n\n${failed ? `${failed} 件失敗` : "すべて通過"}`;
  document.documentElement.dataset.result = failed ? "fail" : "pass";
  (globalThis as { __browserTests?: unknown }).__browserTests = results;
  const params = new URLSearchParams(location.search);
  const run = params.get("run"), browser = params.get("browser");
  if (run && browser) {
    await fetch("/__browser-tests/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ run, browser, userAgent: navigator.userAgent, results }),
    });
  }
}
