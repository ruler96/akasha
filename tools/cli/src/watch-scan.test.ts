import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DIRECTORY_MODE, FILE_MODE, IdentifiedMime, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { scanFolderOf } from './watch-scan';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SQLITE_HEADER = Buffer.from('SQLite format 3\u0000');
const LARGE_FILE_BYTES = 5 * 1024 * 1024;
const CACHED_SHA256 = 'cached';

const fileSystem = nodeFileSystemOf();

describe('scanFolderOf', () => {
  it('lists the files of the folder and its subfolders with hash, size, declared mime and date', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    const content = Buffer.from('hello receipt');
    await fileSystem.writeBytes({
      path: join(folder, 'receipt.pdf'),
      bytes: content,
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.makeDirectory({ path: join(folder, 'nested'), mode: DIRECTORY_MODE });
    await fileSystem.writeBytes({
      path: join(folder, 'nested', 'hidden.txt'),
      bytes: Buffer.from('y'),
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    const files = await scanFolderOf({ fileSystem, folder, seen: {} });

    expect(files).toEqual([
      {
        path: join(folder, 'nested', 'hidden.txt'),
        sha256: createHash('sha256').update('y').digest('hex'),
        size: 1,
        mime: 'text/plain',
        modifiedDate: expect.stringMatching(ISO_DATE_PATTERN),
        modifiedAt: expect.any(Number),
      },
      {
        path: join(folder, 'receipt.pdf'),
        sha256: createHash('sha256').update(content).digest('hex'),
        size: content.length,
        mime: 'application/pdf',
        modifiedDate: expect.stringMatching(ISO_DATE_PATTERN),
        modifiedAt: expect.any(Number),
      },
    ]);
  });

  it('identifies a file without a known extension by its bytes, and leaves unknown bytes without a mime', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    await fileSystem.writeBytes({
      path: join(folder, 'database.bin'),
      bytes: SQLITE_HEADER,
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.writeBytes({
      path: join(folder, 'mystery.unknownext'),
      bytes: Buffer.from('x'),
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    const files = await scanFolderOf({ fileSystem, folder, seen: {} });

    expect(files.map(({ path, mime }) => ({ name: path.split('/').pop(), mime }))).toEqual([
      { name: 'database.bin', mime: IdentifiedMime.Sqlite },
      { name: 'mystery.unknownext', mime: null },
    ]);
  });

  it('skips the system files the operating system writes into folders', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    await fileSystem.writeText({
      path: join(folder, 'receipt.pdf'),
      text: 'receipt',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.writeText({
      path: join(folder, '.DS_Store'),
      text: 'finder',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.writeText({
      path: join(folder, '._receipt.pdf'),
      text: 'resource fork',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.writeText({
      path: join(folder, 'Icon\r'),
      text: 'icon',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    const files = await scanFolderOf({ fileSystem, folder, seen: {} });

    expect(files.map(({ path }) => path)).toEqual([join(folder, 'receipt.pdf')]);
  });

  it('skips hidden folders such as .git and .Trash, and their content', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    await fileSystem.writeText({
      path: join(folder, 'receipt.pdf'),
      text: 'receipt',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.makeDirectory({ path: join(folder, '.git', 'objects'), mode: DIRECTORY_MODE });
    await fileSystem.writeText({
      path: join(folder, '.git', 'objects', 'abc'),
      text: 'object',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    await fileSystem.makeDirectory({ path: join(folder, '.Trash'), mode: DIRECTORY_MODE });
    await fileSystem.writeText({
      path: join(folder, '.Trash', 'old.pdf'),
      text: 'old',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    const files = await scanFolderOf({ fileSystem, folder, seen: {} });

    expect(files.map(({ path }) => path)).toEqual([join(folder, 'receipt.pdf')]);
  });

  it('reuses the hash of a file whose size and modification time are unchanged, instead of reading it again', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    const path = join(folder, 'video.mp4');
    await fileSystem.writeText({
      path,
      text: 'video',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    const { size, modifiedMilliseconds } = await fileSystem.statOf({ path });

    const [file] = await scanFolderOf({
      fileSystem,
      folder,
      seen: { [path]: { sha256: CACHED_SHA256, size, modifiedAt: modifiedMilliseconds } },
    });

    expect(file?.sha256).toBe(CACHED_SHA256);
  });

  it('hashes again a file whose modification time changed', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    const path = join(folder, 'video.mp4');
    await fileSystem.writeText({
      path,
      text: 'video',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    const { size } = await fileSystem.statOf({ path });

    const [file] = await scanFolderOf({ fileSystem, folder, seen: { [path]: { sha256: CACHED_SHA256, size, modifiedAt: 0 } } });

    expect(file?.sha256).toBe(createHash('sha256').update('video').digest('hex'));
  });

  it('hashes a large file with the same digest as its content', async () => {
    const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-scan-' });
    const content = Buffer.alloc(LARGE_FILE_BYTES, 7);
    await fileSystem.writeBytes({
      path: join(folder, 'video.bin'),
      bytes: content,
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    const [file] = await scanFolderOf({ fileSystem, folder, seen: {} });

    expect(file?.sha256).toBe(createHash('sha256').update(content).digest('hex'));
    expect(file?.size).toBe(LARGE_FILE_BYTES);
  });
});
