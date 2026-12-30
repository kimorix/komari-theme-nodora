import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

function readJson(root, name) {
  return JSON.parse(readFileSync(resolve(root, name), "utf8"));
}

/** 主题清单；package.json 与它的版本号必须一致（ZIP 按清单命名，面板也按它显示版本）。 */
export function readManifest(root = ROOT) {
  const pkg = readJson(root, "package.json");
  const manifest = readJson(root, "komari-theme.json");
  if (pkg.version !== manifest.version) {
    throw new Error(
      `版本号不一致：package.json 是 ${pkg.version}，komari-theme.json 是 ${manifest.version}`,
    );
  }
  return manifest;
}

/** 该版本的更新说明；发布流程用它作为 Release 正文，缺了会在打 tag 之后才失败。 */
export function assertReleaseNotes(version, root = ROOT) {
  const path = `.github/release-notes/v${version}.md`;
  if (!existsSync(resolve(root, path))) {
    throw new Error(`缺少更新说明：${path}`);
  }
}

/** 目录下的全部文件，按名称排序，保证打包顺序稳定。 */
export function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        return listFiles(full);
      }
      return entry.isFile() ? [full] : [];
    });
}

/** 主题包内容：清单、预览图与 dist/，路径相对项目根目录。 */
export function collectPackageFiles(root = ROOT) {
  const dist = resolve(root, "dist");
  const preview = resolve(root, "preview.png");
  for (const path of [preview, resolve(dist, "index.html")]) {
    if (!existsSync(path)) {
      throw new Error(`缺少 ${relative(root, path)}，请运行 pnpm package`);
    }
  }
  return [resolve(root, "komari-theme.json"), preview, ...listFiles(dist)].map((full) => ({
    path: relative(root, full),
    data: readFileSync(full),
  }));
}
