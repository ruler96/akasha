import { describe, expect, it } from 'vitest';
import { crc32, deflateRawSync } from 'node:zlib';
import { ArchiveRejectedError, ArchiveSkipReason, readArchive } from './zip-archive';

const STORED = 0;
const DEFLATE = 8;
const UNSUPPORTED_METHOD = 12;
const SYMLINK_MODE = 0o120777;
const UNIX_MODE_SHIFT = 16;
const LIMITS = { maxEntries: 10, maxUncompressedBytes: 1024 };
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const VERSION = 20;
const BOMB_BYTES = 100000;
const DECLARED_BOMB_BYTES = 3;

type ZipEntryInput = {
  name: string;
  data: Buffer;
  method?: number;
  externalAttributes?: number;
  declaredSize?: number;
};

function zipOf({ entries }: { entries: ZipEntryInput[] }): Buffer {
  const built = entries.reduce<{ parts: Buffer[]; centrals: Buffer[]; offset: number }>(
    (soFar, { name, data, method = DEFLATE, externalAttributes = 0, declaredSize = data.length }) => {
      const nameBytes = Buffer.from(name, 'utf8');
      const compressed = method === STORED ? data : deflateRawSync(data);
      const crc = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0);
      local.writeUInt16LE(VERSION, 4);
      local.writeUInt16LE(method, 8);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(declaredSize, 22);
      local.writeUInt16LE(nameBytes.length, 26);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0);
      central.writeUInt16LE(VERSION, 4);
      central.writeUInt16LE(VERSION, 6);
      central.writeUInt16LE(method, 10);
      central.writeUInt32LE(crc, 16);
      central.writeUInt32LE(compressed.length, 20);
      central.writeUInt32LE(declaredSize, 24);
      central.writeUInt16LE(nameBytes.length, 28);
      central.writeUInt32LE(externalAttributes, 38);
      central.writeUInt32LE(soFar.offset, 42);
      return {
        parts: [...soFar.parts, local, nameBytes, compressed],
        centrals: [...soFar.centrals, central, nameBytes],
        offset: soFar.offset + local.length + nameBytes.length + compressed.length,
      };
    },
    { parts: [], centrals: [], offset: 0 },
  );
  const centralDirectory = Buffer.concat(built.centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(built.offset, 16);
  return Buffer.concat([...built.parts, centralDirectory, end]);
}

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

  it.each(['../evil.txt', '/etc/evil.txt', 'a/../../evil.txt', 'C:\\evil.txt'])('skips the unsafe path %s and reads nothing from it', (name) => {
    const bytes = zipOf({ entries: [{ name, data: Buffer.from('x') }, { name: 'ok.txt', data: Buffer.from('ok') }] });
    const reading = readArchive({ bytes, limits: LIMITS });
    expect(reading.entries.map((entry) => entry.name)).toEqual(['ok.txt']);
    expect(reading.skipped).toEqual([{ name, reason: ArchiveSkipReason.UnsafePath }]);
  });

  it('skips a symbolic link instead of following it', () => {
    const bytes = zipOf({
      entries: [{ name: 'link.txt', data: Buffer.from('/etc/passwd'), externalAttributes: SYMLINK_MODE << UNIX_MODE_SHIFT }],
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
    const bytes = zipOf({ entries: [{ name: 'a.txt', data: Buffer.from('a') }, { name: 'b.txt', data: Buffer.from('b') }] });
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
