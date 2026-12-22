export type WatchedFile = { path: string; sha256: string; size: number; mime: string; modifiedDate: string };

export function changedFilesOf({ seen, current }: { seen: Record<string, string>; current: WatchedFile[] }): WatchedFile[] {
  return current.filter((file) => seen[file.path] !== file.sha256);
}

export function removedPathsOf({ seen, current }: { seen: Record<string, string>; current: WatchedFile[] }): string[] {
  const presentPaths = new Set(current.map(({ path }) => path));
  return Object.keys(seen).filter((path) => !presentPaths.has(path));
}
