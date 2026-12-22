import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanFolderOf } from './watch-scan';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

describe('scanFolderOf', () => {
  it('lists the files at the top of the folder with their hash, size and declared mime, and skips subfolders', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'akasha-scan-'));
    const content = Buffer.from('hello receipt');
    await writeFile(join(folder, 'receipt.pdf'), content);
    await writeFile(join(folder, 'notes.unknownext'), Buffer.from('x'));
    await mkdir(join(folder, 'nested'));
    await writeFile(join(folder, 'nested', 'hidden.txt'), Buffer.from('y'));

    const files = await scanFolderOf({ folder });

    expect(files).toEqual([
      {
        path: join(folder, 'notes.unknownext'),
        sha256: createHash('sha256').update('x').digest('hex'),
        size: 1,
        mime: 'application/octet-stream',
        modifiedDate: expect.stringMatching(ISO_DATE_PATTERN),
      },
      {
        path: join(folder, 'receipt.pdf'),
        sha256: createHash('sha256').update(content).digest('hex'),
        size: content.length,
        mime: 'application/pdf',
        modifiedDate: expect.stringMatching(ISO_DATE_PATTERN),
      },
    ]);
  });
});
