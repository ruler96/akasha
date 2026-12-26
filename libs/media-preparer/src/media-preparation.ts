import { extname } from 'node:path';
import { MEDIA_IMAGE_MAX_BYTES, MediaMime, PreparationKind, mediaMimeOf, preparationKindOf, tileBandsOf } from '@akasha/core';
import {
  ARCHIVE_MAX_ENTRIES,
  ARCHIVE_MAX_UNCOMPRESSED_BYTES,
  ARCHIVE_NOT_INDEXED_NOTE_PREFIX,
  ArchiveSkipReason,
  IMAGE_STEPS,
  NO_IMAGE_SIZE_FITS_REASON,
  RefusalKind,
} from './constants';
import type { MediaPreparation, MediaPreparer, MediaTiler } from './media-preparer-port';
import { RenditionRefusedError, mediaRenditionsOf } from './rendition-plan';
import type { CroppedBands, PreparationInput, PreparedMedia, PreparedRendition } from './types/media-preparer.types';
import type { JpegFile, MediaToolboxOf } from './types/rendition-plan.types';
import type { MediaToolbox } from './media-toolbox-port';
import type { ArchiveSkip } from './types/zip-archive.types';

const RENDITION_KINDS = [PreparationKind.Video, PreparationKind.Gif, PreparationKind.SpeechSource, PreparationKind.Pdf];

const NO_RENDITIONS: PreparedMedia = { renditions: [], note: null, pageBatch: null };

async function jpegMediaOf({ toolbox }: { toolbox: MediaToolbox }): Promise<PreparedMedia> {
  const fitting = await IMAGE_STEPS.reduce<Promise<JpegFile | null>>(async (previous, step) => {
    const found = await previous;
    if (found !== null) return found;
    const file = await toolbox.toJpeg({ step });
    return file.size <= MEDIA_IMAGE_MAX_BYTES ? file : null;
  }, Promise.resolve(null));
  if (fitting === null) throw new RenditionRefusedError({ kind: RefusalKind.NoImageSizeFits, reason: NO_IMAGE_SIZE_FITS_REASON });
  return { renditions: [{ path: fitting.path, mime: MediaMime.Jpeg }], note: null, pageBatch: null };
}

function archiveNoteOf({ skipped }: { skipped: ArchiveSkip[] }): string | null {
  if (skipped.length === 0) return null;
  return `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ${skipped.map(({ name, reason }) => `${name} (${reason})`).join('; ')}`;
}

async function archiveMediaOf({ toolbox }: { toolbox: MediaToolbox }): Promise<PreparedMedia> {
  const reading = await toolbox.archive({
    limits: { maxEntries: ARCHIVE_MAX_ENTRIES, maxUncompressedBytes: ARCHIVE_MAX_UNCOMPRESSED_BYTES },
  });
  const planned = reading.entries.map((entry, index) => ({ entry, index, mime: mediaMimeOf({ extension: extname(entry.name) }) }));
  const unsupported = planned
    .filter(({ mime }) => mime === null)
    .map(({ entry }): ArchiveSkip => ({ name: entry.name, reason: ArchiveSkipReason.UnsupportedType }));
  const renditions = await Promise.all(
    planned.flatMap(({ entry, index, mime }) => {
      if (mime === null) return [];
      return [toolbox.writeArchiveEntry({ entry, index, mime })];
    }),
  );
  return { renditions, note: archiveNoteOf({ skipped: [...reading.skipped, ...unsupported] }), pageBatch: null };
}

async function refusedAsFailureOf<Result>({
  toolbox,
  attempt,
}: {
  toolbox: MediaToolbox;
  attempt: () => Promise<Result>;
}): Promise<Result> {
  return attempt().catch((error: Error) => {
    throw toolbox.failureOf({ error });
  });
}

function preparedMediaOf({
  toolbox,
  input,
  kind,
  textCeilingBytes,
}: {
  toolbox: MediaToolbox;
  input: PreparationInput;
  kind: PreparationKind;
  textCeilingBytes: number;
}): Promise<PreparedMedia> {
  if (RENDITION_KINDS.includes(kind)) return mediaRenditionsOf({ kind, toolbox, input, ceilingBytes: textCeilingBytes });
  if (kind === PreparationKind.Archive) return archiveMediaOf({ toolbox });
  if (kind === PreparationKind.Image) return jpegMediaOf({ toolbox });
  return Promise.resolve(NO_RENDITIONS);
}

export function mediaPreparationOf({
  toolboxOf,
  textCeilingBytes,
}: {
  toolboxOf: MediaToolboxOf;
  textCeilingBytes: number;
}): MediaPreparation {
  return async (input) => {
    const toolbox = toolboxOf({ input });
    await toolbox.assertDeclared();
    const kind = preparationKindOf({ mime: input.mime, size: input.size });
    return refusedAsFailureOf({ toolbox, attempt: () => preparedMediaOf({ toolbox, input, kind, textCeilingBytes }) });
  };
}

export function mediaPreparerOf({ toolboxOf, textCeilingBytes }: { toolboxOf: MediaToolboxOf; textCeilingBytes: number }): MediaPreparer {
  const preparation = mediaPreparationOf({ toolboxOf, textCeilingBytes });
  return async (input) => (await preparation(input)).renditions;
}

export function mediaTilerOf({ toolboxOf }: { toolboxOf: MediaToolboxOf }): MediaTiler {
  return async (input) => {
    const toolbox = toolboxOf({ input });
    const { width, height } = await toolbox.imageSize();
    const bands = tileBandsOf({ height, bandCount: input.bandCount });
    const cropped = await bands.reduce<Promise<CroppedBands>>(
      async (previous, band, index) => {
        const soFar = await previous;
        if (soFar.failure !== null) return soFar;
        input.signal?.throwIfAborted();
        const failure = await toolbox.cropBand({ band, width, index }).then(
          (rendition): PreparedRendition | Error => rendition,
          (error: Error) => error,
        );
        if (failure instanceof Error) return { renditions: soFar.renditions, failure };
        return { renditions: [...soFar.renditions, failure], failure: null };
      },
      Promise.resolve({ renditions: [], failure: null }),
    );
    if (cropped.renditions.length === 0) throw cropped.failure;
    return cropped.renditions;
  };
}
