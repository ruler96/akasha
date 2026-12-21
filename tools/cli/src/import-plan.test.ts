import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readUtf8File } from './import-plan';

const SMALL_CAP_BYTES = 8;

describe('readUtf8File', () => {
  it('refuses a file over the import read cap before reading it into memory', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'akasha-plan-')), 'plan.txt');
    await writeFile(path, 'x'.repeat(SMALL_CAP_BYTES + 1));
    await expect(readUtf8File({ path, maxBytes: SMALL_CAP_BYTES })).rejects.toThrow(`${path} is larger than ${SMALL_CAP_BYTES} bytes`);
  });
});
