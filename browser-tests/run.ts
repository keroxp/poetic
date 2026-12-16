// 実ブラウザのテストの実行器:Vite の開発サーバーを立て、手元のブラウザでテストのページを開き、ページが送ってきた結果を集める。
// ブラウザを操る道具(WebDriver や Playwright)は使わない。ページは開いた先で自分で走り、結果を開発サーバーへ送る。
//
//   pnpm run test:browsers                         手元にある Chrome・Safari・Firefox をすべて(macOS)
//   pnpm run test:browsers -- --browsers=safari    選んだものだけ
//   pnpm run test:browsers -- --manual             URL を出して待つ(ほかの OS や端末で開くとき)
//
// 開いたタブは閉じない(ページからは閉じられない)。結果が来ないブラウザは --timeout 秒(既定 60)で失敗にする。

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createServer, type Plugin } from "vite";

interface Result { name: string; ok: boolean; detail: string; ms: number }
interface Report { run: string; browser: string; userAgent: string; results: Result[] }

/** macOS のアプリ名(open -a に渡す名前) */
const APPS: Record<string, string> = { chrome: "Google Chrome", safari: "Safari", firefox: "Firefox" };

const args = new Map(process.argv.slice(2).map(arg => {
  const [key, value] = arg.replace(/^--/, "").split("=");
  return [key!, value ?? "true"] as const;
}));
const manual = args.has("manual");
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

function installed(app: string): boolean {
  return process.platform === "darwin" && spawnSync("open", ["-Ra", app], { stdio: "ignore" }).status === 0;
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
  if (!report) {
    console.log(`✖ ${browser}: ${timeout / 1000} 秒以内に結果が届きませんでした`);
    if (browser === "safari") console.log("    Safari の「安全でない接続について警告」が有効だと、http の localhost に警告が出て止まります。警告で「続ける」を押すか、その設定を外します");
    return false;
  }
  const failed = report.results.filter(r => !r.ok);
  console.log(`${failed.length ? "✖" : "✔"} ${browser}(${version(report.userAgent)}): ${report.results.length - failed.length}/${report.results.length} 通過`);
  for (const r of report.results) console.log(`    ${r.ok ? "ok" : "NG"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
  return failed.length === 0;
}

const server = await createServer({
  configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  root: fileURLToPath(new URL("..", import.meta.url)),
  // localhost で開く:Safari の HTTPS-Only は http://127.0.0.1 を開かないが、localhost は除く
  server: { host: "localhost", port: Number(args.get("port") ?? 4330), strictPort: false },
  plugins: [collector],
  logLevel: "warn",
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
    const wanted = (args.get("browsers") ?? Object.keys(APPS).join(",")).split(",").map(s => s.trim()).filter(Boolean);
    const unknown = wanted.filter(name => !APPS[name]);
    if (unknown.length) throw new Error(`知らないブラウザです: ${unknown.join(", ")}(${Object.keys(APPS).join("、")} から選びます)`);
    const targets = wanted.filter(name => installed(APPS[name]!));
    for (const name of wanted.filter(name => !targets.includes(name))) console.log(`- ${name}: 見つからないので飛ばします`);
    if (!targets.length) throw new Error("開けるブラウザがありません(macOS 以外では --manual を使います)");
    for (const name of targets) spawnSync("open", ["-g", "-a", APPS[name]!, `${base}?run=${run}&browser=${name}`], { stdio: "ignore" });
    for (const name of targets) passed = print(name, await waitForReport(name)) && passed;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  passed = false;
} finally {
  await server.close();
}
process.exit(passed ? 0 : 1);
