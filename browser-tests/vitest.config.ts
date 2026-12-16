// 実ブラウザのテスト(pnpm run test:browsers)。Vitest のブラウザモードで、手元の Chrome と Firefox を webdriverio で操る。
// 単体テスト(node --test と happy-dom)とは別に走らせる。happy-dom で再現しない CSS・フォーカス・イベントの振る舞いを見る。
// 走らせるのは browser-tests/run.ts から。プロファイルの置き場所を渡し、終わったら片付ける。

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { webdriverio } from "@vitest/browser-webdriverio";
import { defineConfig } from "vitest/config";

const profiles = process.env.POETIC_BROWSER_PROFILES;
if (!profiles) throw new Error("実ブラウザのテストは pnpm run test:browsers で走らせます(browser-tests/run.ts がプロファイルを用意して片付ける)");
const chromeProfile = join(profiles, "chrome"), firefoxProfile = join(profiles, "firefox");
mkdirSync(firefoxProfile, { recursive: true });

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  test: {
    // node --test の既定の名前(*.test.*)と重ならないよう、*.browser.tsx にする
    include: ["browser-tests/**/*.browser.tsx"],
    browser: {
      enabled: true,
      headless: true,
      instances: [
        {
          browser: "chrome",
          provider: webdriverio({ capabilities: { "goog:chromeOptions": { args: [`--user-data-dir=${chromeProfile}`] } } }),
        },
        {
          browser: "firefox",
          provider: webdriverio({
            capabilities: {
              "moz:firefoxOptions": { args: ["-profile", firefoxProfile] },
              // geckodriver は既定で 0.0.0.0 に開き、同じネットワークから接続を受ける(IP で来た要求は --allow-hosts で弾けない)。
              // 手元だけに開く。chromedriver は --allowed-ips で手元以外を断るので要らない
              "wdio:geckodriverOptions": { host: "127.0.0.1" },
            },
          }),
        },
      ],
    },
  },
});
