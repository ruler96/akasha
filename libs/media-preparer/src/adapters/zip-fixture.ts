import { crc32, deflateRawSync } from 'node:zlib';

export const STORED = 0;
const DEFLATE = 8;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const VERSION = 20;

export type ZipEntryInput = {
  name: string;
  data: Buffer;
  method?: number;
  externalAttributes?: number;
  declaredSize?: number;
};

export function zipOf({ entries }: { entries: ZipEntryInput[] }): Buffer {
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
