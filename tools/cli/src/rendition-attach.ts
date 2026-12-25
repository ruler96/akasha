import { callTool, type Fetcher } from '@akasha/client';
import { AttachmentOutcome, Tool, type FileSystem } from '@akasha/core';
import { z } from 'zod';
import { ATTACH_ATTACHMENTS_MAX_COUNT, ATTACHMENT_SHA256_MAX_COUNT, RENDITION_DIRECTORY_PREFIX } from './constants';
import { MediaToolFailedError, PDF_FIRST_PAGE, type MediaPreparer } from '@akasha/media-preparer';
import { MediaLocationKind, describeMediaFile, filePathOf, type MediaFile } from './media-file';
import type { MediaLimits } from './media-client';
import { renditionsOf, saveState, withAttached, withRenditions, type ImportState, type RenditionRecord } from './import-state';
import { ATTACH_PHASE, RENDITION_PHASE } from './constants';
import { uploadFiles } from './media-upload';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import type { SessionLock } from './session-lock';

export type AttachWork = { completionKey: string; externalReference: string; mediaFiles: MediaFile[] };

type Attachment = { externalReference: string; sha256s: string[]; renditionOf?: string };

export type RenditionFailure = { sha256: string; reason: string };

export type AttachFailure = { externalReference: string; reason: string };

export type RenditionOutcome = {
  state: ImportState;
  attached: number;
  renditionFailures: RenditionFailure[];
  attachFailures: AttachFailure[];
};

const attachResultSchema = z.object({
  externalReference: z.string(),
  outcome: z.enum(AttachmentOutcome),
  sourceId: z.string().nullable(),
  reason: z.string().nullable(),
});
export const attachAnswerSchema = z.object({ results: z.array(attachResultSchema) });
type AttachResult = z.infer<typeof attachResultSchema>;

function chunksOf<Item>({ items, size }: { items: Item[]; size: number }): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

function uniqueOf<Item>({ items }: { items: Item[] }): Item[] {
  return [...new Set(items)];
}

function isOnDisk({ file }: { file: MediaFile }): boolean {
  return file.location.kind === MediaLocationKind.File;
}

function renditionHashesOf({ state, file }: { state: ImportState; file: MediaFile }): string[] {
  const renditions = renditionsOf({ state, sha256: file.sha256 });
  if (renditions === null) return [];
  return renditions.map((record) => record.sha256);
}

function isRendered({ state, work }: { state: ImportState; work: AttachWork }): boolean {
  return work.mediaFiles.filter((file) => isOnDisk({ file })).every((file) => renditionsOf({ state, sha256: file.sha256 }) !== null);
}

function uniqueOriginalsOf({ works, state }: { works: AttachWork[]; state: ImportState }): MediaFile[] {
  const files = works
    .flatMap((work) => work.mediaFiles)
    .filter((file) => isOnDisk({ file }) && renditionsOf({ state, sha256: file.sha256 }) === null);
  return [...new Map(files.map((file) => [file.sha256, file])).values()];
}

async function renditionsOfOriginal({
  session,
  fetcher,
  file,
  state,
  statePath,
  limits,
  preparer,
  progress,
  lock,
  fileSystem,
  temporaryParent,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  state: ImportState;
  statePath: string;
  lock: SessionLock;
  limits?: MediaLimits;
  preparer: MediaPreparer;
  progress: ProgressReporter;
  fileSystem: FileSystem;
  temporaryParent: string;
}): Promise<{ state: ImportState; failure: RenditionFailure | null }> {
  const directory = await fileSystem.makeTemporaryDirectory({ parent: temporaryParent, prefix: RENDITION_DIRECTORY_PREFIX });
  try {
    const produced = await preparer({
      inputPath: filePathOf({ file }),
      mime: file.mime,
      size: file.size,
      label: file.sha256,
      directory,
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    });
    const described = await Promise.all(produced.map(({ path, mime }) => describeMediaFile({ fileSystem, path, mime })));
    const uploaded = await uploadFiles({ session, fetcher, files: described, state, statePath, limits, progress, lock, fileSystem });
    const records: RenditionRecord[] = described.map(({ sha256, mime }) => ({ sha256, mime }));
    const next = withRenditions({ state: uploaded, sha256: file.sha256, renditions: records });
    await saveState({ lock, path: statePath, state: next, fileSystem });
    return { state: next, failure: null };
  } catch (error) {
    if (error instanceof MediaToolFailedError) return { state, failure: { sha256: file.sha256, reason: error.message } };
    throw error;
  } finally {
    await fileSystem.removeTree({ path: directory });
  }
}

function attachmentsOf({ works, state }: { works: AttachWork[]; state: ImportState }): Attachment[] {
  return works.flatMap((work) => {
    const hasRenditions = (file: MediaFile): boolean => renditionHashesOf({ state, file }).length > 0;
    const plain = work.mediaFiles.filter((file) => !hasRenditions(file)).map((file) => file.sha256);
    const plainAttachments = chunksOf({ items: uniqueOf({ items: plain }), size: ATTACHMENT_SHA256_MAX_COUNT }).map((sha256s) => ({
      externalReference: work.externalReference,
      sha256s,
    }));
    const renditionAttachments = work.mediaFiles.filter(hasRenditions).flatMap((file) =>
      chunksOf({ items: uniqueOf({ items: renditionHashesOf({ state, file }) }), size: ATTACHMENT_SHA256_MAX_COUNT }).map((sha256s) => ({
        externalReference: work.externalReference,
        sha256s,
        renditionOf: file.sha256,
      })),
    );
    return [...plainAttachments, ...renditionAttachments];
  });
}

async function attachResultsOf({
  session,
  fetcher,
  attachments,
}: {
  session: Session;
  fetcher: Fetcher;
  attachments: Attachment[];
}): Promise<AttachResult[]> {
  const { results } = await callTool({
    session,
    fetcher,
    name: Tool.AttachMedia,
    toolArguments: { attachments },
    answer: attachAnswerSchema,
  });
  return results;
}

export async function attachRenditions({
  session,
  fetcher,
  works,
  state,
  statePath,
  limits,
  preparer,
  progress,
  lock,
  fileSystem,
  temporaryParent,
}: {
  session: Session;
  fetcher: Fetcher;
  works: AttachWork[];
  state: ImportState;
  statePath: string;
  lock: SessionLock;
  limits?: MediaLimits;
  preparer: MediaPreparer;
  progress: ProgressReporter;
  fileSystem: FileSystem;
  temporaryParent: string;
}): Promise<RenditionOutcome> {
  const originals = uniqueOriginalsOf({ works, state });
  const prepared = await originals.reduce<Promise<{ state: ImportState; failures: RenditionFailure[] }>>(
    async (previous, file, index) => {
      const current = await previous;
      const { state: next, failure } = await renditionsOfOriginal({
        session,
        fetcher,
        file,
        state: current.state,
        statePath,
        limits,
        preparer,
        progress,
        lock,
        fileSystem,
        temporaryParent,
      });
      progress.update({ phase: RENDITION_PHASE, unit: ProgressUnit.Files, done: index + 1, total: originals.length, alreadyDone: 0 });
      return { state: next, failures: failure === null ? current.failures : [...current.failures, failure] };
    },
    Promise.resolve({ state, failures: [] }),
  );
  const attachments = attachmentsOf({ works, state: prepared.state });
  const calls = chunksOf({ items: attachments, size: ATTACH_ATTACHMENTS_MAX_COUNT });
  const results = await calls.reduce<Promise<AttachResult[]>>(async (previous, batch, index) => {
    const current = await previous;
    const batchResults = await attachResultsOf({ session, fetcher, attachments: batch });
    progress.update({ phase: ATTACH_PHASE, unit: ProgressUnit.Batches, done: index + 1, total: calls.length, alreadyDone: 0 });
    return [...current, ...batchResults];
  }, Promise.resolve([]));
  const failedReferences = uniqueOf({
    items: results.filter((result) => result.outcome === AttachmentOutcome.Error).map((result) => result.externalReference),
  });
  const finished = works.filter(
    (work) => isRendered({ state: prepared.state, work }) && !failedReferences.includes(work.externalReference),
  );
  const next = withAttached({ state: prepared.state, completionKeys: finished.map((work) => work.completionKey) });
  await saveState({ lock, path: statePath, state: next, fileSystem });
  return {
    state: next,
    attached: finished.length,
    renditionFailures: prepared.failures,
    attachFailures: results
      .filter((result) => result.outcome === AttachmentOutcome.Error)
      .map((result) => ({
        externalReference: result.externalReference,
        reason: result.reason === null ? AttachmentOutcome.Error : result.reason,
      })),
  };
}
