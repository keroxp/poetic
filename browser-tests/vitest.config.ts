// 実ブラウザのテスト(pnpm run test:browsers)。Vitest のブラウザモードで、手元の Chrome と Firefox を webdriverio で操る。
// 単体テスト(node --test と happy-dom)とは別に走らせる。happy-dom で再現しない CSS・フォーカス・イベントの振る舞いを見る。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { webdriverio } from "@vitest/browser-webdriverio";
import { defineConfig } from "vitest/config";

// ブラウザは、ドライバー(chromedriver、geckodriver)が作る使い捨てのプロファイルで、別のインスタンスとして起動する。
// ただし Chrome のクラッシュレポートの置き場所(crashpad の database)は、プロファイルに従わず普段の Chrome のフォルダになる
// (フラグでは変わらない。Chrome 159、macOS)。環境変数で一時フォルダに移し、終わったら消す。chromedriver は環境を Chrome に引き継ぐ
const crashes = mkdtempSync(join(tmpdir(), "poetic-crashpad-"));
process.env.BREAKPAD_DUMP_LOCATION = crashes;
process.once("exit", () => rmSync(crashes, { recursive: true, force: true }));

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  test: {
    // node --test の既定の名前(*.test.*)と重ならないよう、*.browser.tsx にする
    include: ["browser-tests/**/*.browser.tsx"],
    browser: {
      enabled: true,
      headless: true,
      provider: webdriverio(),
      instances: [{ browser: "chrome" }, { browser: "firefox" }],
    },
  },
});
