export enum ArchiveSkipReason {
  UnsafePath = 'unsafe_path',
  Symlink = 'symlink',
  UnsupportedMethod = 'unsupported_method',
  CorruptEntry = 'corrupt_entry',
  UnsupportedType = 'unsupported_type',
}

export class ArchiveRejectedError extends Error {}

export type ArchiveLimits = { maxEntries: number; maxUncompressedBytes: number };

export type ArchiveEntry = { name: string; bytes: Buffer };

export type ArchiveSkip = { name: string; reason: string };

export type ArchiveReading = { entries: ArchiveEntry[]; skipped: ArchiveSkip[] };

export type ArchiveReader = (invocation: { bytes: Buffer; limits: ArchiveLimits }) => ArchiveReading;
