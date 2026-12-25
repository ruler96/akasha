import { basename, dirname, join, parse, sep } from 'node:path';
import { WriteDisposition, type FileSystem } from '../../src/file-system-port';

const ROOT_DIRECTORY = parse(process.cwd()).root;
const EXISTS_CODE = 'EEXIST';
const MISSING_CODE = 'ENOENT';

type FakeFile = { text: string; mode: number; modifiedMilliseconds: number };

function errorWithCodeOf({ code, message }: { code: string; message: string }): NodeJS.ErrnoException {
  return Object.assign(new Error(message), { code });
}

function isWithinOf({ child, parent }: { child: string; parent: string }): boolean {
  return child === parent || child.startsWith(`${parent}${sep}`);
}

function movedPathOf({ path, from, to }: { path: string; from: string; to: string }): string {
  return `${to}${path.slice(from.length)}`;
}

function requireDirectory({ directories, path }: { directories: Set<string>; path: string }): void {
  if (!directories.has(path)) throw errorWithCodeOf({ code: MISSING_CODE, message: `ENOENT: no such directory, '${path}'` });
}

function requireFile({ files, path }: { files: Map<string, FakeFile>; path: string }): FakeFile {
  const file = files.get(path);
  if (file === undefined) throw errorWithCodeOf({ code: MISSING_CODE, message: `ENOENT: no such file, '${path}'` });
  return file;
}

function addDirectoryWithParents({ directories, path }: { directories: Set<string>; path: string }): void {
  if (directories.has(path)) return;
  addDirectoryWithParents({ directories, path: dirname(path) });
  directories.add(path);
}

export function createFakeFileSystem(): FileSystem {
  const files = new Map<string, FakeFile>();
  const directories = new Set<string>([ROOT_DIRECTORY]);
  let temporaryCount = 0;

  return {
    readText: async ({ path }) => requireFile({ files, path }).text,
    statOf: async ({ path }) => {
      const file = files.get(path);
      if (file !== undefined) return { size: Buffer.byteLength(file.text), modifiedMilliseconds: file.modifiedMilliseconds };
      requireDirectory({ directories, path });
      return { size: 0, modifiedMilliseconds: Date.now() };
    },
    writeText: async ({ path, text, mode, disposition }) => {
      requireDirectory({ directories, path: dirname(path) });
      const existing = files.get(path);
      if (disposition === WriteDisposition.ExclusiveCreate && existing !== undefined)
        throw errorWithCodeOf({ code: EXISTS_CODE, message: `EEXIST: file already exists, '${path}'` });
      const nextText = existing !== undefined && disposition === WriteDisposition.Append ? `${existing.text}${text}` : text;
      files.set(path, {
        text: nextText,
        mode: existing === undefined ? mode : existing.mode,
        modifiedMilliseconds: Date.now(),
      });
    },
    setMode: async ({ path, mode }) => {
      files.set(path, { ...requireFile({ files, path }), mode });
    },
    setModifiedTime: async ({ path, at }) => {
      files.set(path, { ...requireFile({ files, path }), modifiedMilliseconds: at.getTime() });
    },
    makeDirectory: async ({ path }) => {
      addDirectoryWithParents({ directories, path });
    },
    makeTemporaryDirectory: async ({ parent, prefix }) => {
      requireDirectory({ directories, path: parent });
      temporaryCount += 1;
      const path = join(parent, `${prefix}${temporaryCount}`);
      directories.add(path);
      return path;
    },
    listNames: async ({ path }) => {
      requireDirectory({ directories, path });
      return [...files.keys(), ...directories].filter((entry) => entry !== path && dirname(entry) === path).map((entry) => basename(entry));
    },
    remove: async ({ path }) => {
      files.delete(path);
    },
    removeTree: async ({ path }) => {
      [...files.keys()].filter((file) => isWithinOf({ child: file, parent: path })).forEach((file) => files.delete(file));
      [...directories]
        .filter((directory) => isWithinOf({ child: directory, parent: path }))
        .forEach((directory) => directories.delete(directory));
    },
    rename: async ({ from, to }) => {
      requireDirectory({ directories, path: dirname(to) });
      [...files.entries()]
        .filter(([file]) => isWithinOf({ child: file, parent: from }))
        .forEach(([file, content]) => {
          files.delete(file);
          files.set(movedPathOf({ path: file, from, to }), content);
        });
      [...directories]
        .filter((directory) => isWithinOf({ child: directory, parent: from }))
        .forEach((directory) => {
          directories.delete(directory);
          directories.add(movedPathOf({ path: directory, from, to }));
        });
    },
  };
}
