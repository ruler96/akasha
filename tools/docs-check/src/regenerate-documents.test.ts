import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { regenerate } from './markers';
import { regeneratedDocumentsOf, regenerationReportOf } from './regenerate-documents';

const STALE_TEXT = '# Stale\n\n<!-- generated:tools -->\nold\n<!-- /generated:tools -->\n';
const PLAIN_TEXT = '# Plain\n\nno generated blocks here\n';

const fileSystem = nodeFileSystemOf();

describe('regenerated documents', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'docs-check-regenerate-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('rewrites a stale generated block, lists only that file, and reports nothing on the next run', async () => {
    writeFileSync(join(directory, 'stale.md'), STALE_TEXT);
    writeFileSync(join(directory, 'plain.md'), PLAIN_TEXT);

    expect(await regeneratedDocumentsOf({ fileSystem, directory })).toEqual(['stale.md']);
    expect(readFileSync(join(directory, 'stale.md'), 'utf8')).toBe(regenerate({ text: STALE_TEXT }));
    expect(readFileSync(join(directory, 'plain.md'), 'utf8')).toBe(PLAIN_TEXT);
    expect(await regeneratedDocumentsOf({ fileSystem, directory })).toEqual([]);
  });

  it('reports the generated blocks as current when nothing is stale', () => {
    expect(regenerationReportOf({ regeneratedFiles: [] })).toBe('generated blocks are current\n');
  });

  it('names every regenerated file', () => {
    expect(regenerationReportOf({ regeneratedFiles: ['a.md', 'docs/b.md'] })).toBe('regenerated a.md, docs/b.md\n');
  });
});
