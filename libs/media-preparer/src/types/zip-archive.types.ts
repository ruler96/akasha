export type ArchiveLimits = { maxEntries: number; maxUncompressedBytes: number };

export type ArchiveEntry = { name: string; bytes: Buffer };

export type ArchiveSkip = { name: string; reason: string };

export type ArchiveReading = { entries: ArchiveEntry[]; skipped: ArchiveSkip[] };

export type CentralRecord = {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  declaredSize: number;
  externalAttributes: number;
  localOffset: number;
};
