import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FileSystem } from '../file-system-port';

export function nodeFileSystemOf(): FileSystem {
  return {
    exists: ({ path }) => existsSync(path),
    readText: ({ path }) => readFileSync(path, 'utf8'),
    writeText: ({ path, text }) => writeFileSync(path, text),
    makeTemporaryDirectory: ({ prefix }) => mkdtempSync(join(tmpdir(), prefix)),
    listNames: ({ path }) => readdirSync(path),
  };
}
