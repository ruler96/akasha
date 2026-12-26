import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { nodeFileSystemOf } from './file-system-adapter';
import { DIGEST_CHUNK_BYTES, DIRECTORY_MODE, DigestAlgorithm, FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';

const readSizes = vi.hoisted((): number[] => []);

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    createReadStream: (...args: Parameters<typeof actual.createReadStream>) =>
      actual.createReadStream(...args).pipe(
        new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            readSizes.push(chunk.length);
            callback(null, chunk);
          },
        }),
      ),
  };
});

const PERMISSION_MASK = 0o777;
const EXISTING_CODE = 'EEXIST';
const SYMLINK_LOOP_CODE = 'ELOOP';

function temporaryDirectory(): string {
  return mkdtempSync(join(tmpdir(), 'file-system-'));
}

describe('node file system adapter', () => {
  it('creates a new file with the requested mode for an exclusive write', async () => {
    const path = join(temporaryDirectory(), 'lock');
    await nodeFileSystemOf().writeText({
      path,
      text: 'token',
      mode: FILE_MODE,
      disposition: WriteDisposition.ExclusiveCreate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    expect(readFileSync(path, 'utf8')).toBe('token');
    expect(statSync(path).mode & PERMISSION_MASK).toBe(FILE_MODE);
  });

  it('fails the exclusive write without touching a file that already exists', async () => {
    const path = join(temporaryDirectory(), 'lock');
    writeFileSync(path, 'holder');
    await expect(
      nodeFileSystemOf().writeText({
        path,
        text: 'intruder',
        mode: FILE_MODE,
        disposition: WriteDisposition.ExclusiveCreate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      }),
    ).rejects.toMatchObject({ code: EXISTING_CODE });
    expect(readFileSync(path, 'utf8')).toBe('holder');
  });

  it('resolves a symlink to the file it points at', async () => {
    const directory = temporaryDirectory();
    const target = join(directory, 'target.txt');
    const link = join(directory, 'link.txt');
    writeFileSync(target, 'content');
    symlinkSync(target, link);
    expect(await nodeFileSystemOf().realPathOf({ path: link })).toBe(realpathSync(target));
  });

  it('refuses to append through a symlink and leaves its target untouched', async () => {
    const directory = temporaryDirectory();
    const target = join(directory, 'target');
    const path = join(directory, 'partial');
    writeFileSync(target, 'keep');
    symlinkSync(target, path);
    await expect(
      nodeFileSystemOf().writeText({
        path,
        text: 'intruder',
        mode: FILE_MODE,
        disposition: WriteDisposition.Append,
        symlinkPolicy: SymlinkPolicy.Refuse,
      }),
    ).rejects.toMatchObject({ code: SYMLINK_LOOP_CODE });
    expect(readFileSync(target, 'utf8')).toBe('keep');
  });

  it('refuses to read through a symlink when refusing symlinks', async () => {
    const directory = temporaryDirectory();
    const target = join(directory, 'target');
    const path = join(directory, 'partial');
    writeFileSync(target, 'secret');
    symlinkSync(target, path);
    await expect(nodeFileSystemOf().readText({ path, symlinkPolicy: SymlinkPolicy.Refuse })).rejects.toMatchObject({
      code: SYMLINK_LOOP_CODE,
    });
  });

  it('follows a symlink when the policy allows it', async () => {
    const directory = temporaryDirectory();
    const target = join(directory, 'target');
    const path = join(directory, 'link');
    writeFileSync(target, 'readable');
    symlinkSync(target, path);
    expect(await nodeFileSystemOf().readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe('readable');
  });

  it('creates a directory without a mode when the mode is null', async () => {
    const path = join(temporaryDirectory(), 'nested', 'deeper');
    await nodeFileSystemOf().makeDirectory({ path, mode: null });
    expect(statSync(path).isDirectory()).toBe(true);
  });

  it('creates a directory with the requested mode', async () => {
    const path = join(temporaryDirectory(), 'private');
    await nodeFileSystemOf().makeDirectory({ path, mode: DIRECTORY_MODE });
    expect(statSync(path).mode & PERMISSION_MASK).toBe(DIRECTORY_MODE);
  });
});

const LARGE_FILE_CHUNKS = 3;
const LARGE_FILE_BYTES = LARGE_FILE_CHUNKS * DIGEST_CHUNK_BYTES;

describe('node file system adapter digest', () => {
  it('reads a file three chunks long in chunks no larger than the digest chunk, with the hash of the whole file', async () => {
    const path = join(temporaryDirectory(), 'large');
    writeFileSync(path, Buffer.alloc(LARGE_FILE_BYTES, 'a'));
    const fileSystem = nodeFileSystemOf();
    readSizes.length = 0;
    const digest = await fileSystem.digestOf({ path, algorithm: DigestAlgorithm.Sha256 });
    expect(readSizes).toHaveLength(LARGE_FILE_CHUNKS);
    expect(Math.max(...readSizes)).toBeLessThanOrEqual(DIGEST_CHUNK_BYTES);
    const wholeFile = await fileSystem.readBytes({ path, symlinkPolicy: SymlinkPolicy.Follow });
    expect(digest).toBe(createHash(DigestAlgorithm.Sha256).update(wholeFile).digest('hex'));
  });
});
