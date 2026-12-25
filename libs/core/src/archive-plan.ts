import { ArchiveSkipReason, type ArchiveEntry, type ArchiveReading, type ArchiveSkip } from './archive-port';
import { ARCHIVE_NOT_INDEXED_NOTE_PREFIX } from './constants';
import type { MediaMime } from './media-mime';

type PlannedArchiveEntry = { entry: ArchiveEntry; index: number; mime: MediaMime };

export type ArchivePlan = { planned: PlannedArchiveEntry[]; note: string | null };

export function archivePlanOf({
  reading,
  mimeOf,
}: {
  reading: ArchiveReading;
  mimeOf: ({ name }: { name: string }) => MediaMime | null;
}): ArchivePlan {
  const classified = reading.entries.map((entry, index) => ({ entry, index, mime: mimeOf({ name: entry.name }) }));
  const unsupported = classified
    .filter(({ mime }) => mime === null)
    .map(({ entry }): ArchiveSkip => ({ name: entry.name, reason: ArchiveSkipReason.UnsupportedType }));
  const planned = classified.flatMap(({ entry, index, mime }) => (mime === null ? [] : [{ entry, index, mime }]));
  return { planned, note: archiveNoteOf({ skipped: [...reading.skipped, ...unsupported] }) };
}

function archiveNoteOf({ skipped }: { skipped: ArchiveSkip[] }): string | null {
  if (skipped.length === 0) return null;
  return `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ${skipped.map(({ name, reason }) => `${name} (${reason})`).join('; ')}`;
}
