import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  it('writes text and reads it back as utf8', () => {
    const path = temporaryPath();
    nodeFileSystemOf().writeText({ path, text: 'ação' });
    expect(nodeFileSystemOf().readText({ path })).toBe('ação');
    expect(readFileSync(path, 'utf8')).toBe('ação');
  });
});
