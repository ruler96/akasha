import { createHash } from 'node:crypto';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { beforeEach, describe, expect, it } from 'vitest';
import { MediaLocationKind, describeMediaFile, describeMemoryFile, filePathOf, readRange } from './media-file';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const CONTENT = 'abcdef';
const DIRECTORY = '/media-file';
const FILE_MODE_FOR_TEST = 0o600;
const PATH = `${DIRECTORY}/clip.bin`;

let fileSystem: FileSystem;

beforeEach(async () => {
  fileSystem = createFakeFileSystem({ clock: systemClock.now });
  await fileSystem.makeDirectory({ path: DIRECTORY, mode: null });
  await fileSystem.writeText({
    path: PATH,
    text: CONTENT,
    mode: FILE_MODE_FOR_TEST,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
});

describe('describeMediaFile', () => {
  it('hashes the file on disk and keeps its size, mime and path', async () => {
    const path = PATH;
    const file = await describeMediaFile({ fileSystem, path, mime: 'application/octet-stream' });
    expect(file).toEqual({
      sha256: createHash('sha256').update(CONTENT).digest('hex'),
      mime: 'application/octet-stream',
      size: CONTENT.length,
      location: { kind: MediaLocationKind.File, path },
    });
  });
});

describe('filePathOf', () => {
  it('refuses media that is only held in memory', async () => {
    const file = await describeMemoryFile({ bytes: Buffer.from(CONTENT), mime: 'text/plain', digest: SHA256_RECORD_DIGEST });
    expect(() => filePathOf({ file })).toThrow(`media ${file.sha256} is not on disk`);
  });
});

describe('readRange', () => {
  it('reads the requested slice of a file on disk', async () => {
    const file = await describeMediaFile({ fileSystem, path: PATH, mime: 'application/octet-stream' });
    expect((await readRange({ fileSystem, file, start: 2, length: 3 })).toString()).toBe('cde');
  });
});
