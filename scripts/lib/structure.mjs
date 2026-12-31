// 源码结构检查：依赖方向、静态循环与单文件行数。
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

// 底层模块不能从业务或界面取实现、类型和样式。import() 同样要遵守分层，
// 但不会在模块初始化时执行，所以只检查方向，不计入静态环。
const BASE_LAYERS = new Set(["services", "utils", "types"]);
const UI_LAYERS = new Set(["app", "pages", "features", "components", "hooks"]);

function importedPath(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return node.arguments[0];
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return node.argument.literal;
  }
}

export function inspectDependencies(root, files) {
  const graph = new Map();
  const violations = [];
  const layerOf = (file) => path.relative(path.join(root, "src"), file).split(path.sep)[0];
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    const baseLayer = BASE_LAYERS.has(layerOf(file));
    const imports = new Set();
    const visit = (node) => {
      const specifier = importedPath(node);
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const target = resolveModule(root, file, specifier.text);
        if (target && (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))) {
          imports.add(target);
        }
        if (target && baseLayer && UI_LAYERS.has(layerOf(target))) {
          violations.push([path.relative(root, file), path.relative(root, target)]);
        }
      }
      if (baseLayer) {
        ts.forEachChild(node, visit);
      }
    };
    source.statements.forEach(visit);
    graph.set(file, imports);
  }
  return { cycles: findCycles(root, graph), violations };
}

/** 返回所有静态依赖环，每个环是首尾相接的文件路径列表。 */
function findCycles(root, graph) {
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
  for (const file of graph.keys()) {
    visit(file);
  }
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
