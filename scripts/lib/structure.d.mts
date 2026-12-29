export function findCycles(root: string, files: string[]): string[][];
export function findOversizedFiles(
  root: string,
  files: string[],
  maxLines: number,
): { file: string; lines: number }[];
