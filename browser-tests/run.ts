// 実ブラウザのテストのエントリーポイント(pnpm run test:browsers)。Vitest を包み、走らせた後に何も残さない。
//
// - この実行だけのフォルダを作り、Chrome と Firefox のプロファイルをその中に置く(vitest.config.ts が環境変数で受け取る)。
//   ドライバーに任せると、macOS では TMPDIR に従わずユーザーの一時フォルダにプロファイルを作り、ブラウザが signal で
//   止まると片付けられずに残すため。終わったらフォルダをまるごと消す。
// - Chrome のクラッシュレポートの保存先も、このフォルダに移す(プロファイルにもフラグにも従わない。Chrome 159、macOS)。
//   Firefox のクラッシュレポートは普段の Firefox のフォルダに書かれるので、止める。
// - Vitest は別のプロセスグループで起動し、SIGINT / SIGTERM はグループ全体に送る。Vitest だけが止まると、
//   ドライバーとブラウザが親のないまま走り続けるため。グループが空になり、このフォルダを使うプロセス
//   (別のグループで動く Chrome の crashpad など)がいなくなってから消す。
//
// 引数はそのまま Vitest に渡す(--project=firefox など)。

import { spawn, spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const vitest = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
const config = fileURLToPath(new URL("./vitest.config.ts", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "poetic-browser-tests-"));

const child = spawn(process.execPath, [vitest, "run", "--config", config, ...process.argv.slice(2).filter(arg => arg !== "--")], {
  stdio: "inherit",
  detached: true,
  env: {
    ...process.env,
    POETIC_BROWSER_PROFILES: work,
    BREAKPAD_DUMP_LOCATION: join(work, "Crashpad"),
    MOZ_CRASHREPORTER_DISABLE: "1",
  },
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** グループに送る。グループにもう誰もいなければ false */
function signal(sig: NodeJS.Signals | 0): boolean {
  try { process.kill(-child.pid!, sig); return true; } catch { return false; }
}

/** 引数にこのフォルダを含むプロセス(グループの外に出たものも含む) */
function users(): number[] {
  const found = spawnSync("pgrep", ["-f", work], { encoding: "utf8" });
  return found.stdout.split("\n").map(Number).filter(pid => pid > 0 && pid !== process.pid);
}

async function waitUntil(done: () => boolean, ms: number): Promise<boolean> {
  const deadline = performance.now() + ms;
  while (!done()) {
    if (performance.now() > deadline) return false;
    await sleep(50);
  }
  return true;
}

/** プロセスが止まるのを待ち(期限を過ぎたら SIGKILL)、フォルダを消す */
async function cleanUp() {
  if (!await waitUntil(() => !signal(0), 10_000)) { signal("SIGKILL"); await sleep(200); }
  if (!await waitUntil(() => users().length === 0, 5_000)) {
    for (const pid of users()) { try { process.kill(pid, "SIGKILL"); } catch { /* もう止まっている */ } }
    await sleep(200);
  }
  for (const dir of chromeSocketDirs()) rmSync(dir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/**
 * Chrome はユーザーの一時フォルダにも com.google.Chrome.* を作り、プロファイルの SingletonSocket からそこへリンクする。
 * 普段の Chrome も同じ名前を使うので、名前では消さず、テストのプロファイルのリンクが指す先だけを消す
 */
function chromeSocketDirs(): string[] {
  const dirs = new Set<string>();
  let entries: string[] = [];
  try { entries = readdirSync(work, { recursive: true }) as string[]; } catch { return []; }
  for (const entry of entries) {
    if (basename(entry) !== "SingletonSocket") continue;
    const link = join(work, entry);
    try {
      if (!lstatSync(link).isSymbolicLink()) continue;
      const dir = dirname(resolve(dirname(link), readlinkSync(link)));
      if (basename(dir).startsWith("com.google.Chrome.") && !dir.startsWith(work)) dirs.add(dir);
    } catch { /* 読めないリンクは飛ばす */ }
  }
  return [...dirs];
}

let stopped: number | undefined;
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.on(sig, () => { stopped ??= code; signal(sig); });
}

const exitCode = await new Promise<number>(resolve => {
  child.on("error", error => { console.error(error.message); resolve(1); });
  child.on("exit", (code, sig) => resolve(code ?? (sig ? 1 : 0)));
});
if (stopped === undefined) signal("SIGTERM");   // 残った子(ブラウザの helper など)を止める
await cleanUp();
process.exit(stopped ?? exitCode);
