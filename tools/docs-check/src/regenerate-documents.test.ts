import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { regenerate } from './markers';
import { regeneratedDocumentsOf, regenerationReportOf } from './regenerate-documents';

const STALE_TEXT = '# Stale\n\n<!-- generated:tools -->\nold\n<!-- /generated:tools -->\n';
const PLAIN_TEXT = '# Plain\n\nno generated blocks here\n';

const fileSystem = nodeFileSystemOf();

describe('regenerated documents', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'docs-check-regenerate-' });
  });

  afterEach(async () => {
    await fileSystem.removeTree({ path: directory });
  });

  it('rewrites a stale generated block, lists only that file, and reports nothing on the next run', async () => {
    await fileSystem.writeText({
      path: join(directory, 'stale.md'),
      text: STALE_TEXT,
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Follow,
    });
    await fileSystem.writeText({
      path: join(directory, 'plain.md'),
      text: PLAIN_TEXT,
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Follow,
    });

    expect(await regeneratedDocumentsOf({ fileSystem, directory })).toEqual(['stale.md']);
    expect(await fileSystem.readText({ path: join(directory, 'stale.md'), symlinkPolicy: SymlinkPolicy.Follow })).toBe(
      regenerate({ text: STALE_TEXT }),
    );
    expect(await fileSystem.readText({ path: join(directory, 'plain.md'), symlinkPolicy: SymlinkPolicy.Follow })).toBe(PLAIN_TEXT);
    expect(await regeneratedDocumentsOf({ fileSystem, directory })).toEqual([]);
  });

  it('reports the generated blocks as current when nothing is stale', () => {
    expect(regenerationReportOf({ regeneratedFiles: [] })).toBe('generated blocks are current\n');
  });

  it('names every regenerated file', () => {
    expect(regenerationReportOf({ regeneratedFiles: ['a.md', 'docs/b.md'] })).toBe('regenerated a.md, docs/b.md\n');
  });
});
