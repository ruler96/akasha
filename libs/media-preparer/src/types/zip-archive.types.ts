export type ArchiveLimits = { maxEntries: number; maxUncompressedBytes: number };

type ArchiveEntry = { name: string; bytes: Buffer };

export type ArchiveSkip = { name: string; reason: string };

export type ArchiveReading = { entries: ArchiveEntry[]; skipped: ArchiveSkip[] };
