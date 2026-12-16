// 実ブラウザのテストの実行器:Vite の開発サーバーを立て、手元のブラウザでテストのページを開き、ページが送ってきた結果を集める。
// ブラウザを操る道具(WebDriver や Playwright)は使わない。ページは開いた先で自分で走り、結果を開発サーバーへ送る。
//
//   pnpm run test:browsers                          手元の Chrome と Firefox を両方
//   pnpm run test:browsers -- --browsers=firefox    選んだものだけ
//   pnpm run test:browsers -- --headed              画面に出して走らせる(調べるとき)
//   pnpm run test:browsers -- --manual              URL を出して待つ(ほかのブラウザや端末で開くとき)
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

const args = new Map(process.argv.slice(2).filter(arg => arg !== "--").map(arg => {
  const [key, value] = arg.replace(/^--/, "").split("=");
  return [key!, value ?? "true"] as const;
}));
const manual = args.has("manual");
const headed = args.has("headed");
const timeout = Number(args.get("timeout") ?? 60) * 1000;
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

function waitForReport(browser: string): Promise<Report | undefined> {
  return new Promise(resolve => {
    const done = (report: Report | undefined) => { waiters.delete(check); clearTimeout(timer); resolve(report); };
    const check = () => { const report = reports.get(browser); if (report) done(report); };
    const timer = setTimeout(() => done(undefined), timeout);
    waiters.add(check);
    check();
  });
}

function version(userAgent: string): string {
  return /Firefox\/[\d.]+/.exec(userAgent)?.[0] ?? /Chrome\/[\d.]+/.exec(userAgent)?.[0] ?? /Version\/[\d.]+ Safari/.exec(userAgent)?.[0] ?? userAgent;
}

function print(browser: string, report: Report | undefined): boolean {
  if (!report) { console.log(`✖ ${browser}: ${timeout / 1000} 秒以内に結果が届きませんでした`); return false; }
  const failed = report.results.filter(r => !r.ok);
  console.log(`${failed.length ? "✖" : "✔"} ${browser}(${version(report.userAgent)}): ${report.results.length - failed.length}/${report.results.length} 通過`);
  for (const r of report.results) console.log(`    ${r.ok ? "ok" : "NG"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
  return failed.length === 0;
}

/** 起動したブラウザ。止めるときはプロセスのグループごと止め、一時のプロファイルを消す */
interface Launched { name: string; child: ChildProcess; profile: string }
const launched: Launched[] = [];

async function launch(name: string, executable: string, url: string): Promise<Launched> {
  const profile = await mkdtemp(join(tmpdir(), `poetic-${name}-`));
  const child = spawn(executable, await BROWSERS[name]!.args(profile, url, headed), { stdio: "ignore", detached: true });
  child.on("error", error => console.log(`✖ ${name}: 起動できませんでした(${error.message})`));
  const entry = { name, child, profile };
  launched.push(entry);
  return entry;
}

function signal(child: ChildProcess, sig: NodeJS.Signals) {
  try { process.kill(-child.pid!, sig); } catch { /* もう止まっている */ }
}

async function stop({ child, profile }: Launched) {
  if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
    signal(child, "SIGTERM");
    const timer = setTimeout(() => signal(child, "SIGKILL"), 5000);
    await exited;
    clearTimeout(timer);
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function stopAll() {
  await Promise.all(launched.splice(0).map(stop));
}

// Ctrl-C で止めても、ブラウザと一時フォルダを残さない
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => { void stopAll().finally(() => process.exit(130)); });
}

const server = await createServer({
  configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  root: fileURLToPath(new URL("..", import.meta.url)),
  // ページの console は転送しない(テストがわざと起こす違反の console.error が出るため)。結果は表で見る
  server: { host: "127.0.0.1", port: Number(args.get("port") ?? 4330), strictPort: false, forwardConsole: false },
  plugins: [collector],
  logLevel: "error",
});
await server.listen();
const base = `${server.resolvedUrls!.local[0]!.replace(/\/$/, "")}/browser-tests/index.html`;

let passed = true;
try {
  if (manual) {
    console.log(`次の URL をブラウザで開きます(名前は自由に変えてよい)。${timeout / 1000} 秒待ちます:\n  ${base}?run=${run}&browser=名前`);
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
    await Promise.all(targets.map(([name, executable]) => launch(name, executable, `${base}?run=${run}&browser=${name}`)));
    const results = await Promise.all(targets.map(([name]) => waitForReport(name)));
    targets.forEach(([name], i) => { passed = print(name, results[i]) && passed; });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  passed = false;
} finally {
  await stopAll();
  await server.close();
}
process.exit(passed ? 0 : 1);
