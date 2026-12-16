// テストのページの入口。登録したテストを走らせて結果を出す
import "./cases.tsx";
import { report, runAll } from "./harness.ts";

await report(await runAll());
