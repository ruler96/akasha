import { basename } from 'node:path';
import { callTool, type Fetcher } from '@akasha/client';
import {
  MEDIA_NOTHING_SUPPORTED_REASON,
  MEDIA_NOT_SUPPORTED_YET_REASON,
  MEDIA_NO_READABLE_TEXT_REASON,
  NotImportedReason,
  outputTextOf,
  OutputTextKey,
  Tool,
} from '@akasha/core';
import { z } from 'zod';
import { NOT_IMPORTED_DETAIL_MAX_LENGTH, NOT_IMPORTED_RECORD_BATCH_SIZE, WATCH_UNIDENTIFIED_BINARY_MIME } from './constants';
import type { ImportFailure, ImportRefusal } from './import-command';
import { chunksOf } from './watch-batches';
import type { RenditionFailure } from './rendition-attach';
import type { Session } from './session';
import { isIdentifiedFile, type IdentifiedFile, type WatchedFile } from './watch-changes';
import { WATCH_REFERENCE_PREFIX } from './watch-plan';
import { CommandFailure } from './command-failure';

export type NotImportedItem = {
  box: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  reason: NotImportedReason;
  detail: string | null;
};

export type WatchImportOutcome = {
  refusedMedia: ImportRefusal[];
  renditionFailures: RenditionFailure[];
  failures: ImportFailure[];
};

const recordAnswerSchema = z.object({ recorded: z.number().int().min(0) });

function fileOfSha({ files, sha256 }: { files: WatchedFile[]; sha256: string }): IdentifiedFile {
  const file = files.filter(isIdentifiedFile).find((candidate) => candidate.sha256 === sha256);
  if (file === undefined) throw new CommandFailure({ key: OutputTextKey.WatchFileNotIdentified, values: { sha256 } });
  return file;
}

function detailOf({ text }: { text: string }): string {
  return text.slice(0, NOT_IMPORTED_DETAIL_MAX_LENGTH);
}

function itemOf({
  box,
  file,
  reason,
  detail,
}: {
  box: string;
  file: IdentifiedFile;
  reason: NotImportedReason;
  detail: string | null;
}): NotImportedItem {
  return { box, name: basename(file.path), mime: file.mime, size: file.size, sha256: file.sha256, reason, detail };
}

function refusalItemOf({ box, files, refusal }: { box: string; files: WatchedFile[]; refusal: ImportRefusal }): NotImportedItem {
  const file = fileOfSha({ files, sha256: refusal.sha256 });
  if (refusal.reason.startsWith(MEDIA_NOT_SUPPORTED_YET_REASON)) {
    return itemOf({ box, file, reason: NotImportedReason.NotSupportedYet, detail: file.mime });
  }
  if (refusal.reason === MEDIA_NOTHING_SUPPORTED_REASON)
    return itemOf({ box, file, reason: NotImportedReason.NothingSupported, detail: null });
  if (refusal.reason === MEDIA_NO_READABLE_TEXT_REASON)
    return itemOf({ box, file, reason: NotImportedReason.NoReadableText, detail: null });
  return itemOf({ box, file, reason: NotImportedReason.RenditionFailed, detail: detailOf({ text: refusal.reason }) });
}

function renditionItemOf({ box, files, failure }: { box: string; files: WatchedFile[]; failure: RenditionFailure }): NotImportedItem {
  const file = fileOfSha({ files, sha256: failure.sha256 });
  return itemOf({ box, file, reason: NotImportedReason.RenditionFailed, detail: detailOf({ text: failure.reason }) });
}

function failureItemOf({ box, files, failure }: { box: string; files: WatchedFile[]; failure: ImportFailure }): NotImportedItem[] {
  const reference = failure.externalReference;
  if (reference === null || !reference.startsWith(WATCH_REFERENCE_PREFIX)) return [];
  const file = fileOfSha({ files, sha256: reference.slice(WATCH_REFERENCE_PREFIX.length) });
  return [itemOf({ box, file, reason: NotImportedReason.RenditionFailed, detail: detailOf({ text: failure.reason }) })];
}

export function notImportedItemsOf({
  box,
  files,
  outcome,
}: {
  box: string;
  files: WatchedFile[];
  outcome: WatchImportOutcome;
}): NotImportedItem[] {
  return [
    ...outcome.refusedMedia.map((refusal) => refusalItemOf({ box, files, refusal })),
    ...outcome.renditionFailures.map((failure) => renditionItemOf({ box, files, failure })),
    ...outcome.failures.flatMap((failure) => failureItemOf({ box, files, failure })),
  ];
}

export function unknownBinaryItemsOf({ box, files, locale }: { box: string; files: WatchedFile[]; locale: string }): NotImportedItem[] {
  return files
    .filter((file) => file.mime === null)
    .map((file) => ({
      box,
      name: basename(file.path),
      mime: WATCH_UNIDENTIFIED_BINARY_MIME,
      size: file.size,
      sha256: file.sha256,
      reason: NotImportedReason.NotSupportedYet,
      detail: outputTextOf({ key: OutputTextKey.WatchUnknownBinary, locale }).text,
    }));
}

export async function recordNotImportedOf({
  session,
  fetcher,
  items,
}: {
  session: Session;
  fetcher: Fetcher;
  items: NotImportedItem[];
}): Promise<void> {
  await chunksOf({ items, size: NOT_IMPORTED_RECORD_BATCH_SIZE }).reduce(async (previous, batch) => {
    await previous;
    await callTool({ session, fetcher, name: Tool.RecordNotImported, toolArguments: { items: batch }, answer: recordAnswerSchema });
  }, Promise.resolve());
}
