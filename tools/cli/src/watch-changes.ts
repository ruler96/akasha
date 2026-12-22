export type WatchedFile = {
  path: string;
  sha256: string;
  size: number;
  mime: string | null;
  modifiedDate: string;
  modifiedAt: number;
};

export type SeenFile = { sha256: string; size: number; modifiedAt: number };

export type IdentifiedFile = WatchedFile & { mime: string };

export function isIdentifiedFile(file: WatchedFile): file is IdentifiedFile {
  return file.mime !== null;
}

export function seenFileOf({ file }: { file: WatchedFile }): SeenFile {
  return { sha256: file.sha256, size: file.size, modifiedAt: file.modifiedAt };
}

export function changedFilesOf({ seen, current }: { seen: Record<string, SeenFile>; current: WatchedFile[] }): WatchedFile[] {
  return current.filter((file) => {
    const previous = seen[file.path];
    return previous === undefined || previous.sha256 !== file.sha256;
  });
}

export function removedPathsOf({ seen, current }: { seen: Record<string, SeenFile>; current: WatchedFile[] }): string[] {
  const presentPaths = new Set(current.map(({ path }) => path));
  return Object.keys(seen).filter((path) => !presentPaths.has(path));
}
