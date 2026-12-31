export function inspectDependencies(root: string, files: string[]): {
  cycles: string[][];
  violations: [string, string][];
};
export function findOversizedFiles(
  root: string,
  files: string[],
  maxLines: number,
): { file: string; lines: number }[];
