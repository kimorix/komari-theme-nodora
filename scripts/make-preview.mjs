import { copyFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/project.mjs";

const outPath = resolve(ROOT, "preview.png");
copyFileSync(resolve(ROOT, "docs/images/theme-preview.png"), outPath);
console.log(`Wrote ${outPath}`);
