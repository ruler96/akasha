import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeFileSystemOf } from './node-file-system-adapter';

function temporaryPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'benchmark-fs-')), 'file.json');
}

describe('node file system', () => {
  it('reports whether a path exists', () => {
    const path = temporaryPath();
    expect(nodeFileSystemOf().exists({ path })).toBe(false);
    nodeFileSystemOf().writeText({ path, text: '{}' });
    expect(nodeFileSystemOf().exists({ path })).toBe(true);
  });

  it('makes a temporary directory under the system temporary folder with the given prefix', () => {
    const directory = nodeFileSystemOf().makeTemporaryDirectory({ prefix: 'benchmark-fs-dir-' });
    expect(directory.startsWith(tmpdir())).toBe(true);
    expect(basename(directory).startsWith('benchmark-fs-dir-')).toBe(true);
    expect(existsSync(directory)).toBe(true);
  });

  it('lists the names inside a directory', () => {
    const directory = nodeFileSystemOf().makeTemporaryDirectory({ prefix: 'benchmark-fs-list-' });
    nodeFileSystemOf().writeText({ path: join(directory, 'b.json'), text: '{}' });
    nodeFileSystemOf().writeText({ path: join(directory, 'a.json'), text: '{}' });
    expect(nodeFileSystemOf().listNames({ path: directory }).sort()).toEqual(['a.json', 'b.json']);
  });

  it('writes text and reads it back as utf8', () => {
    const path = temporaryPath();
    nodeFileSystemOf().writeText({ path, text: 'ação' });
    expect(nodeFileSystemOf().readText({ path })).toBe('ação');
    expect(readFileSync(path, 'utf8')).toBe('ação');
  });
});
