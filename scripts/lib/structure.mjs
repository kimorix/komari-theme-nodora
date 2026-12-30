// 源码结构检查：循环依赖与单文件行数。
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const RESOLVE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx", ""];

function resolveModule(root, file, specifier) {
  let base;
  if (specifier.startsWith("@/")) {
    base = path.join(root, "src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.join(path.dirname(file), specifier);
  } else {
    return null;
  }
  const found = RESOLVE_SUFFIXES.map((suffix) => base + suffix).find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
  return found ?? null;
}

/**
 * 一个文件静态引用的模块，类型引用也算（类型成环同样说明职责没分开）。
 * import() 是按需加载，不参与初始化顺序，不计入。
 */
function staticImports(root, file) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  return source.statements
    .filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    .filter((node) => node.moduleSpecifier)
    .map((node) => resolveModule(root, file, node.moduleSpecifier.text))
    .filter((target) => target !== null);
}

/** 返回所有依赖环，每个环是首尾相接的文件路径列表。 */
export function findCycles(root, files) {
  const graph = new Map(files.map((file) => [file, staticImports(root, file)]));
  const done = new Set();
  const stack = [];
  const cycles = [];
  const visit = (file) => {
    const at = stack.indexOf(file);
    if (at >= 0) {
      cycles.push([...stack.slice(at), file].map((item) => path.relative(root, item)));
      return;
    }
    if (done.has(file)) {
      return;
    }
    stack.push(file);
    (graph.get(file) ?? []).forEach(visit);
    stack.pop();
    done.add(file);
  };
  files.forEach(visit);
  return cycles;
}

/** 超过行数上限的文件。 */
export function findOversizedFiles(root, files, maxLines) {
  return files
    .map((file) => ({
      file: path.relative(root, file),
      lines: readFileSync(file, "utf8").split("\n").length - 1,
    }))
    .filter(({ lines }) => lines > maxLines);
}
