import { describe, expect, it } from 'vitest';
import { ArchiveRejectedError, ArchiveSkipReason } from '@akasha/core';
import { zipArchiveReaderOf } from './adapters/media-adapters';
import { STORED, zipOf } from './zip-fixture';

const readArchive = zipArchiveReaderOf();

const UNSUPPORTED_METHOD = 12;
const SYMLINK_MODE = 0o120777;
const UNIX_MODE_SHIFT = 16;
const LIMITS = { maxEntries: 10, maxUncompressedBytes: 1024 };
const BOMB_BYTES = 100000;
const DECLARED_BOMB_BYTES = 3;

describe('readArchive', () => {
  it('reads every regular entry with its bytes', () => {
    const bytes = zipOf({
      entries: [
        { name: 'conversa.txt', data: Buffer.from('oi') },
        { name: 'fotos/foto.jpg', data: Buffer.from('jpeg bytes'), method: STORED },
      ],
    });
    const reading = readArchive({ bytes, limits: LIMITS });
    expect(reading.entries.map(({ name, bytes: entryBytes }) => [name, entryBytes.toString()])).toEqual([
      ['conversa.txt', 'oi'],
      ['fotos/foto.jpg', 'jpeg bytes'],
    ]);
    expect(reading.skipped).toEqual([]);
  });

  it.each(['../evil.txt', '/etc/evil.txt', 'a/../../evil.txt', 'C:\\evil.txt'])(
    'skips the unsafe path %s and reads nothing from it',
    (name) => {
      const bytes = zipOf({
        entries: [
          { name, data: Buffer.from('x') },
          { name: 'ok.txt', data: Buffer.from('ok') },
        ],
      });
      const reading = readArchive({ bytes, limits: LIMITS });
      expect(reading.entries.map((entry) => entry.name)).toEqual(['ok.txt']);
      expect(reading.skipped).toEqual([{ name, reason: ArchiveSkipReason.UnsafePath }]);
    },
  );

  it('skips a symbolic link instead of following it', () => {
    const bytes = zipOf({
      entries: [{ name: 'link.txt', data: Buffer.from('/etc/passwd'), externalAttributes: SYMLINK_MODE * 2 ** UNIX_MODE_SHIFT }],
    });
    const reading = readArchive({ bytes, limits: LIMITS });
    expect(reading.entries).toEqual([]);
    expect(reading.skipped).toEqual([{ name: 'link.txt', reason: ArchiveSkipReason.Symlink }]);
  });

  it('skips an entry with a compression method it cannot read', () => {
    const bytes = zipOf({ entries: [{ name: 'old.txt', data: Buffer.from('x'), method: UNSUPPORTED_METHOD }] });
    const reading = readArchive({ bytes, limits: LIMITS });
    expect(reading.skipped).toEqual([{ name: 'old.txt', reason: ArchiveSkipReason.UnsupportedMethod }]);
  });

  it('skips an entry whose bytes do not match its checksum', () => {
    const bytes = zipOf({ entries: [{ name: 'corrupt.txt', data: Buffer.from('abc'), method: STORED }] });
    bytes.write('abd', bytes.indexOf('abc'));
    const reading = readArchive({ bytes, limits: LIMITS });
    expect(reading.entries).toEqual([]);
    expect(reading.skipped).toEqual([{ name: 'corrupt.txt', reason: ArchiveSkipReason.CorruptEntry }]);
  });

  it('rejects an archive with more entries than the limit', () => {
    const bytes = zipOf({
      entries: [
        { name: 'a.txt', data: Buffer.from('a') },
        { name: 'b.txt', data: Buffer.from('b') },
      ],
    });
    expect(() => readArchive({ bytes, limits: { ...LIMITS, maxEntries: 1 } })).toThrow(ArchiveRejectedError);
  });

  it('rejects an archive whose entries declare more bytes than the limit', () => {
    const bytes = zipOf({ entries: [{ name: 'big.txt', data: Buffer.alloc(11, 'a') }] });
    expect(() => readArchive({ bytes, limits: { ...LIMITS, maxUncompressedBytes: 10 } })).toThrow(ArchiveRejectedError);
  });

  it('rejects an entry that inflates past the size it declares', () => {
    const bytes = zipOf({ entries: [{ name: 'bomb.txt', data: Buffer.alloc(BOMB_BYTES, 'a'), declaredSize: DECLARED_BOMB_BYTES }] });
    expect(() => readArchive({ bytes, limits: LIMITS })).toThrow(ArchiveRejectedError);
  });

  it('rejects bytes that are not a zip archive', () => {
    expect(() => readArchive({ bytes: Buffer.from('not a zip'), limits: LIMITS })).toThrow(ArchiveRejectedError);
  });
});
