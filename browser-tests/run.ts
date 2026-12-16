// 実ブラウザのテストの実行器:Vite の開発サーバーを立て、手元のブラウザでテストのページを開き、ページが送ってきた結果を集める。
// ブラウザを操る道具(WebDriver や Playwright)は使わない。ページは開いた先で自分で走り、結果を開発サーバーへ送る。
//
//   pnpm run test:browsers                          手元の Chrome と Firefox を両方
//   pnpm run test:browsers -- --browsers=firefox    選んだものだけ
//   pnpm run test:browsers -- --headed              画面に出して走らせる(調べるとき)
//   pnpm run test:browsers -- --manual              URL を出して待つ(ほかのブラウザで開くとき)
//   pnpm run test:browsers -- --manual --host=0.0.0.0   ほかの端末から開くとき(同じネットワークに開く)
//   ほかに --timeout=秒(既定 60)、--port=番号(既定 4330、使われていれば次)
//
// ブラウザは、使い捨てのプロファイル(一時フォルダ)で別のプロセスとして起動し、headless で走らせる。
// 普段のプロファイル(履歴、Cookie、パスワード、拡張機能)は読みも書きもしない。終わったらプロセスを止め、一時フォルダを消す。
// Safari は別のプロファイルで起動できないので、ここでは開かない(普段のデータがある)。
// 結果が来ないブラウザは --timeout 秒(既定 60)で失敗にする。

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createHttpServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { createServer, type Plugin } from "vite";

interface Result { name: string; ok: boolean; detail: string; ms: number }
interface Report { run: string; browser: string; userAgent: string; results: Result[] }

interface Browser {
  /** 実行ファイルの候補(環境変数で上書きできる) */
  env: string;
  paths: string[];
  commands: string[];
  /** プロファイルのフォルダを用意し、起動の引数を返す */
  args(profile: string, url: string, headed: boolean): Promise<string[]>;
  /** 起動に足す環境変数 */
  environment?(profile: string): Record<string, string>;
}

const BROWSERS: Record<string, Browser> = {
  chrome: {
    env: "CHROME_PATH",
    paths: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
    commands: ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"],
    async args(profile, url, headed) {
      return [
        `--user-data-dir=${profile}`, ...(headed ? [] : ["--headless=new"]),
        "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
        "--disable-background-networking", "--disable-component-update", "--password-store=basic", "--use-mock-keychain",
        url,
      ];
    },
    // クラッシュレポートの置き場所(crashpad の database)は --user-data-dir に従わず、普段のプロファイルの中になる。
    // --disable-crash-reporter や --crash-dumps-dir では変わらない(Chrome 159、macOS)。環境変数で一時のプロファイルの中に移す
    environment: profile => ({ BREAKPAD_DUMP_LOCATION: join(profile, "Crashpad") }),
  },
  firefox: {
    env: "FIREFOX_PATH",
    paths: ["/Applications/Firefox.app/Contents/MacOS/firefox"],
    commands: ["firefox"],
    async args(profile, url, headed) {
      // 新しいプロファイルの初回の案内と、更新・送信を止める
      const prefs: Record<string, unknown> = {
        "browser.shell.checkDefaultBrowser": false,
        "browser.startup.homepage_override.mstone": "ignore",
        "browser.aboutwelcome.enabled": false,
        "datareporting.policy.dataSubmissionEnabled": false,
        "toolkit.telemetry.reportingpolicy.firstRun": false,
        "app.update.disabledForTesting": true,
        "browser.tabs.warnOnClose": false,
      };
      await writeFile(join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(""));
      return ["-no-remote", "-profile", profile, ...(headed ? [] : ["-headless"]), url];
    },
  },
};

const USAGE = "使い方: node browser-tests/run.ts [--browsers=chrome,firefox] [--headed] [--manual] [--host=…] [--timeout=秒] [--port=番号]";
/** 値を取る引数と、取らない引数 */
const VALUED = new Set(["browsers", "timeout", "port", "host"]), FLAGS = new Set(["manual", "headed"]);

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(2);
}

const args = new Map<string, string>();
for (const arg of process.argv.slice(2).filter(arg => arg !== "--")) {
  const match = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
  if (!match) fail(`読めない引数です: ${arg}`);
  const [, key, value] = match as unknown as [string, string, string | undefined];
  if (FLAGS.has(key)) { if (value !== undefined) fail(`--${key} は値を取りません`); args.set(key, ""); continue; }
  if (!VALUED.has(key)) fail(`知らない引数です: --${key}`);
  if (!value) fail(`--${key}= に値を書きます`);
  args.set(key, value);
}

function positive(key: string, fallback: number): number {
  const value = Number(args.get(key) ?? fallback);
  if (!Number.isInteger(value) || value <= 0) fail(`--${key} は正の整数です: ${args.get(key)}`);
  return value;
}

const manual = args.has("manual");
const headed = args.has("headed");
const timeout = positive("timeout", 60) * 1000;
const port = positive("port", 4330);
const run = randomUUID();

const reports = new Map<string, Report>();
const waiters = new Set<() => void>();

/** ページが送る結果を受ける */
const collector: Plugin = {
  name: "poetic-browser-tests",
  configureServer(server) {
    server.middlewares.use("/__browser-tests/result", (req, res) => {
      if (req.method !== "POST") { res.statusCode = 405; res.end(); return; }
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        try {
          const report = JSON.parse(body) as Report;
          if (report.run === run) {
            reports.set(report.browser, report);
            for (const wake of waiters) wake();
          }
          res.statusCode = 204;
        } catch {
          res.statusCode = 400;
        }
        res.end();
      });
    });
  },
};

/** 実行ファイルを探す。環境変数、決まった場所、PATH の順 */
function locate(browser: Browser): string | undefined {
  const fromEnv = process.env[browser.env];
  if (fromEnv) return fromEnv;
  const found = browser.paths.find(path => existsSync(path));
  if (found) return found;
  for (const command of browser.commands) {
    const which = spawnSync("which", [command], { encoding: "utf8" });
    if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
  }
  return undefined;
}

/** 結果を待つ。来ないまま timeout を過ぎるか、ブラウザが起動できないか止まったら、理由を返す */
function waitForReport(browser: string, child?: ChildProcess): Promise<Report | string> {
  return new Promise(resolve => {
    const done = (outcome: Report | string) => {
      waiters.delete(check); clearTimeout(timer);
      child?.off("error", onError); child?.off("exit", onExit);
      resolve(outcome);
    };
    const check = () => { const report = reports.get(browser); if (report) done(report); };
    const onError = (error: Error) => done(`起動できませんでした(${error.message})`);
    // 止まった直後に届いた結果を取りこぼさないよう、少し待ってから決める
    const onExit = (code: number | null, sig: NodeJS.Signals | null) =>
      setTimeout(() => { check(); done(`結果を送る前に止まりました(${sig ?? `終了コード ${code}`})`); }, 500);
    const timer = setTimeout(() => done(`${timeout / 1000} 秒以内に結果が届きませんでした`), timeout);
    waiters.add(check);
    child?.on("error", onError); child?.on("exit", onExit);
    check();
  });
}

function version(userAgent: string): string {
  return /Firefox\/[\d.]+/.exec(userAgent)?.[0] ?? /Chrome\/[\d.]+/.exec(userAgent)?.[0] ?? /Version\/[\d.]+ Safari/.exec(userAgent)?.[0] ?? userAgent;
}

function print(browser: string, report: Report | string): boolean {
  if (typeof report === "string") { console.log(`✖ ${browser}: ${report}`); return false; }
  const failed = report.results.filter(r => !r.ok);
  console.log(`${failed.length ? "✖" : "✔"} ${browser}(${version(report.userAgent)}): ${report.results.length - failed.length}/${report.results.length} 通過`);
  for (const r of report.results) console.log(`    ${r.ok ? "ok" : "NG"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
  return failed.length === 0;
}

/** 起動したブラウザ。止めるときはプロセスのグループごと止め、一時のプロファイルを消す */
interface Launched { name: string; child?: ChildProcess; profile: string }
const launched: Launched[] = [];
/** 起動の途中のもの。止めるときは、これが済むのを待ってから片付ける(途中で消すと、起動がプロファイルを作り直す) */
const launching = new Set<Promise<unknown>>();
let stopping = false;

function launch(name: string, executable: string, url: string): Promise<Launched> {
  const started = (async () => {
    const profile = await mkdtemp(join(tmpdir(), `poetic-${name}-`));
    const entry: Launched = { name, profile };
    launched.push(entry);   // プロファイルを作ったらすぐ片付けの対象にする
    const browser = BROWSERS[name]!;
    const args = await browser.args(profile, url, headed);
    if (stopping) return entry;
    entry.child = spawn(executable, args, {
      stdio: "ignore", detached: true, env: { ...process.env, ...browser.environment?.(profile) },
    });
    entry.child.on("error", () => { /* waitForReport が理由として出す */ });
    return entry;
  })();
  launching.add(started);
  void started.finally(() => launching.delete(started)).catch(() => {});
  return started;
}

/** プロセスのグループに送る。グループにもう誰もいなければ false */
function signal(pid: number, sig: NodeJS.Signals | 0): boolean {
  try { process.kill(-pid, sig); return true; } catch { return false; }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function stop({ child, profile }: Launched) {
  // 本体が止まっても、同じグループの helper は終わる途中で、プロファイルを書き直すことがある。グループが空になるまで待つ
  const pid = child?.pid;
  if (pid !== undefined && signal(pid, "SIGTERM")) {
    const deadline = performance.now() + 5000;
    while (signal(pid, 0)) {
      if (performance.now() > deadline) { signal(pid, "SIGKILL"); await sleep(200); break; }
      await sleep(50);
    }
  }
  for (let attempt = 0; attempt < 5 && existsSync(profile); attempt++) {
    if (attempt) await sleep(200);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (existsSync(profile)) console.log(`- 一時のプロファイルを消せませんでした: ${profile}`);
}

async function stopAll() {
  stopping = true;
  await Promise.allSettled([...launching]);
  await Promise.all(launched.splice(0).map(stop));
}

// Vite は middleware として使い、HTTP サーバーは自分で立てる。Vite が自分で listen すると SIGTERM を受けて
// 先に process.exit するので、ブラウザと一時フォルダの片付けが済まない
const vite = await createServer({
  configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  root: fileURLToPath(new URL("..", import.meta.url)),
  appType: "mpa",
  // ページの console は転送しない(テストがわざと起こす違反の console.error が出るため)。結果は表で見る
  server: { middlewareMode: true, hmr: false, ws: false, forwardConsole: false },
  plugins: [collector],
  logLevel: "error",
});
const host = args.get("host") ?? "127.0.0.1";

/** 使われていれば次の番号を試す */
async function listen(first: number): Promise<{ http: Server; port: number }> {
  for (let candidate = first; candidate < first + 20; candidate++) {
    const http = createHttpServer(vite.middlewares);
    const error = await new Promise<NodeJS.ErrnoException | undefined>(resolve => {
      http.once("error", resolve);
      http.listen(candidate, host, () => resolve(undefined));
    });
    if (!error) return { http, port: candidate };
    if (error.code !== "EADDRINUSE") throw error;
  }
  throw new Error(`${first}〜${first + 19} 番のポートがすべて使われています`);
}

let http: Server | undefined;
async function closeServers() {
  const server = http;
  if (server?.listening) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await vite.close();
}

// Ctrl-C や SIGTERM で止めても、ブラウザと一時フォルダを残さない
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.once(sig, () => { void stopAll().then(closeServers).finally(() => process.exit(code)); });
}

const listening = await listen(port);
http = listening.http;
const actualPort = listening.port;
const url = (address: string) => `http://${address.includes(":") ? `[${address}]` : address}:${actualPort}`;
const base = `${url(host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host)}/browser-tests/index.html`;
/** ほかの端末から開く URL(全体に開いたとき) */
const networkBase = host === "0.0.0.0" || host === "::"
  ? Object.values(networkInterfaces()).flat().find(i => i && i.family === "IPv4" && !i.internal)?.address
  : undefined;

let passed = true;
try {
  if (manual) {
    const query = `?run=${run}&browser=名前`;
    console.log(`次の URL をブラウザで開きます(名前は自由に変えてよい。タブは前に出しておく)。${timeout / 1000} 秒待ちます:\n  ${base}${query}`);
    if (networkBase) console.log(`  ${url(networkBase)}/browser-tests/index.html${query}(ほかの端末から)`);
    await new Promise(resolve => setTimeout(resolve, timeout));
    if (!reports.size) { console.log("✖ 結果が 1 つも届きませんでした"); passed = false; }
    for (const [browser, report] of reports) passed = print(browser, report) && passed;
  } else {
    const wanted = (args.get("browsers") ?? Object.keys(BROWSERS).join(",")).split(",").map(s => s.trim()).filter(Boolean);
    const unknown = wanted.filter(name => !BROWSERS[name]);
    if (unknown.length) throw new Error(`知らないブラウザです: ${unknown.join(", ")}(${Object.keys(BROWSERS).join("、")} から選びます。ほかは --manual)`);
    const targets: [string, string][] = [];
    for (const name of wanted) {
      const executable = locate(BROWSERS[name]!);
      if (executable) targets.push([name, executable]);
      else console.log(`- ${name}: 見つからないので飛ばします(${BROWSERS[name]!.env} で場所を指定できます)`);
    }
    if (!targets.length) throw new Error("開けるブラウザがありません");
    const started = await Promise.all(targets.map(([name, executable]) => launch(name, executable, `${base}?run=${run}&browser=${name}`)));
    const results = await Promise.all(started.map(({ name, child }) => waitForReport(name, child)));
    started.forEach(({ name }, i) => { passed = print(name, results[i]!) && passed; });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  passed = false;
} finally {
  await stopAll();
  await closeServers();
}
process.exit(passed ? 0 : 1);
