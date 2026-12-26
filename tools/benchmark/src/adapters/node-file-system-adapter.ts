import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { FileSystem } from '../file-system-port';

export function nodeFileSystemOf(): FileSystem {
  return {
    exists: ({ path }) => existsSync(path),
    readText: ({ path }) => readFileSync(path, 'utf8'),
    writeText: ({ path, text }) => writeFileSync(path, text),
  };
}
