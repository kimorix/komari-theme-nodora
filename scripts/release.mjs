// 发版前的本地总检查：版本号与更新说明齐全后，依次跑完检查、测试、构建与打包。
// 测试只在维护者本地，远端不会再跑，发版前必须在本地过这一遍。不会打 tag，也不会推送。
import { spawnSync } from "node:child_process";
import { assertReleaseNotes, readManifest, ROOT } from "./lib/project.mjs";

const STEPS = [
  "typecheck",
  "typecheck:test",
  "lint",
  "check:structure",
  "test:coverage",
  "test:scripts",
  "package",
];

function run(script) {
  console.log(`\n> pnpm ${script}`);
  const result = spawnSync("pnpm", ["run", script], {
    cwd: ROOT,
    stdio: "inherit",
    // Windows 上 pnpm 是 .cmd，需要经过 shell 才能启动。
    shell: process.platform === "win32",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const { version } = readManifest();
assertReleaseNotes(version);
STEPS.forEach(run);
