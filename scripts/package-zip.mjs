import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { collectPackageFiles, readManifest, ROOT } from "./lib/project.mjs";
import { createZip } from "./lib/zip.mjs";

const { name, version } = readManifest();
const outPath = resolve(ROOT, `${name}-v${version}.zip`);
writeFileSync(outPath, createZip(collectPackageFiles()));
console.log(`Wrote ${outPath}`);
