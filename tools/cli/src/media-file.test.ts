import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DIGEST_ENCODING,
  HASH_ALGORITHM,
  MediaLocationKind,
  describeMediaFile,
  describeMemoryFile,
  filePathOf,
  readRange,
} from './media-file';

const CONTENT = 'abcdef';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'media-file-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('describeMediaFile', () => {
  it('hashes the file on disk and keeps its size, mime and path', async () => {
    const path = join(directory, 'clip.bin');
    await writeFile(path, CONTENT);
    const file = await describeMediaFile({ path, mime: 'application/octet-stream' });
    expect(file).toEqual({
      sha256: createHash(HASH_ALGORITHM).update(CONTENT).digest(DIGEST_ENCODING),
      mime: 'application/octet-stream',
      size: CONTENT.length,
      location: { kind: MediaLocationKind.File, path },
    });
  });
});

describe('filePathOf', () => {
  it('refuses media that is only held in memory', () => {
    const file = describeMemoryFile({ bytes: Buffer.from(CONTENT), mime: 'text/plain' });
    expect(() => filePathOf({ file })).toThrow(`media ${file.sha256} is not on disk`);
  });
});

describe('readRange', () => {
  it('reads the requested slice of a file on disk', async () => {
    const path = join(directory, 'clip.bin');
    await writeFile(path, CONTENT);
    const file = await describeMediaFile({ path, mime: 'application/octet-stream' });
    expect((await readRange({ file, start: 2, length: 3 })).toString()).toBe('cde');
  });
});
