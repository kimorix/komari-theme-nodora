export const ROOT: string;
export function readManifest(root?: string): { name: string; version: string };
export function assertReleaseNotes(version: string, root?: string): void;
export function listFiles(dir: string): string[];
export function collectPackageFiles(root?: string): Array<{ path: string; data: Buffer }>;
