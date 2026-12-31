// 用法：pnpm check:structure。有反向依赖、静态环或超长文件时列出并以非零退出。
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findOversizedFiles, inspectDependencies } from "./lib/structure.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** 与 eslint 的 max-lines 一致；这里补上 eslint 管不到的样式与服务器脚本。 */
const MAX_LINES = 1000;
// test/ 只留在维护者本地，干净检出里没有。
const CHECKED_DIRS = ["src", "mock", "scripts", "test"].filter((dir) =>
  existsSync(path.join(ROOT, dir)),
);

function listFiles(dir, pattern) {
  return readdirSync(path.join(ROOT, dir), { recursive: true })
    .filter((name) => pattern.test(name))
    .map((name) => path.join(ROOT, dir, name));
}

const { cycles, violations } = inspectDependencies(ROOT, listFiles("src", /(?<!\.d)\.tsx?$/));
const oversized = findOversizedFiles(
  ROOT,
  CHECKED_DIRS.flatMap((dir) => listFiles(dir, /\.(tsx?|mjs|css|py|sh)$/)),
  MAX_LINES,
);

violations.forEach(([from, to]) => console.error(`底层模块反向依赖：${from} → ${to}`));
cycles.forEach((cycle) => console.error(`循环依赖：${cycle.join(" → ")}`));
oversized.forEach(({ file, lines }) => console.error(`超过 ${MAX_LINES} 行：${file}（${lines} 行）`));
if (violations.length > 0 || cycles.length > 0 || oversized.length > 0) {
  process.exitCode = 1;
} else {
  console.log("结构检查通过：未发现反向依赖、循环依赖或超长文件。");
}
