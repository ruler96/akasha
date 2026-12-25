import { join } from 'node:path';
import {
  type AnyRestoreRecord,
  exportFormatSchema,
  ExportRecordKind,
  OutputTextKey,
  restoreBatchesOf,
  restoreLegacyRecordSchema,
  restoreRecordSchema,
  SymlinkPolicy,
  type FileSystem,
  type RecordDigestPort,
  Tool,
  ToolRefusedError,
  type BrainConnection,
  type ExportFormat,
  type Fetcher,
} from '@akasha/core';
import { z } from 'zod';
import { ExportFileName, JSON_LINES_SEPARATOR, MEDIA_DIRECTORY, RESTORE_BATCH_KEY_PREFIX, RESTORE_PHASE } from './constants';
import { CommandFailure } from './command-failure';
import { isMissingFile } from './file-errors';
import { loadState, saveState, type ImportState } from './import-state';
import { filePathOf, MediaLocationKind, type MediaFile } from './media-file';
import type { MediaLimits } from './media-client';
import { uploadFiles } from './media-upload';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import type { SessionLock } from './session-lock';

export type RestorePreparation = {
  format: ExportFormat | undefined;
  records: number;
  batches: AnyRestoreRecord[][];
  files: MediaFile[];
  missingMedia: string[];
};

export type RestoreReport = {
  dryRun: boolean;
  records: number;
  batches: number;
  alreadyDone: number;
  mediaToUpload: number;
  mediaMissing: number;
  restored: number;
};

const restoreAnswerSchema = z.object({ restored: z.number(), finished: z.boolean() });

async function isPresent({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<boolean> {
  try {
    await fileSystem.statOf({ path });
    return true;
  } catch (error) {
    if (isMissingFile({ error })) return false;
    throw error;
  }
}

function batchKeyOf({ index }: { index: number }): string {
  return `${RESTORE_BATCH_KEY_PREFIX}${index}`;
}

export async function readRestorePreparation({
  directory,
  digest,
  fileSystem,
}: {
  directory: string;
  digest: RecordDigestPort;
  fileSystem: FileSystem;
}): Promise<RestorePreparation> {
  const lines = (await fileSystem.readText({ path: join(directory, ExportFileName.Records), symlinkPolicy: SymlinkPolicy.Follow }))
    .split(JSON_LINES_SEPARATOR)
    .filter((line) => line !== '');
  const [firstLine, ...restLines] = lines;
  const header = exportFormatSchema.safeParse(JSON.parse(z.string().parse(firstLine)));
  const format = header.success ? header.data : undefined;
  const recordLines = header.success ? restLines : lines;
  const records: AnyRestoreRecord[] =
    format === undefined
      ? z.array(restoreLegacyRecordSchema).parse(recordLines.map((line) => JSON.parse(line)))
      : z.array(restoreRecordSchema).parse(recordLines.map((line) => JSON.parse(line)));
  const media = new Map(
    records.flatMap((record) => (record.record === ExportRecordKind.SourceMedia ? [[record.sha256, record] as const] : [])),
  );
  const candidates = [...media.values()].map((record): MediaFile => ({
    sha256: record.sha256,
    mime: record.mime,
    size: record.size,
    location: { kind: MediaLocationKind.File, path: join(directory, MEDIA_DIRECTORY, record.sha256) },
  }));
  const presence = await Promise.all(
    candidates.map(async (file) => ({ file, isPresent: await isPresent({ path: filePathOf({ file }), fileSystem }) })),
  );
  return {
    format,
    records: records.length,
    batches: await restoreBatchesOf({ records, digest }),
    files: presence.filter((entry) => entry.isPresent).map((entry) => entry.file),
    missingMedia: presence.filter((entry) => !entry.isPresent).map((entry) => entry.file.sha256),
  };
}

export async function planRestore({
  preparation,
  statePath,
  dryRun,
  fileSystem,
}: {
  preparation: RestorePreparation;
  statePath: string;
  dryRun: boolean;
  fileSystem: FileSystem;
}): Promise<{ state: ImportState; report: RestoreReport }> {
  const state = await loadState({ path: statePath, fileSystem });
  const alreadyDone = state.restoreRefused
    ? 0
    : preparation.batches.filter((_, index) => state.completed.includes(batchKeyOf({ index }))).length;
  const mediaToUpload = preparation.files.filter((file) => !state.uploadedMedia.includes(file.sha256)).length;
  const report = {
    dryRun,
    records: preparation.records,
    batches: preparation.batches.length,
    alreadyDone,
    mediaToUpload,
    mediaMissing: preparation.missingMedia.length,
    restored: 0,
  };
  return { state, report };
}

export async function runRestore({
  session,
  fetcher,
  brain,
  preparation,
  state,
  report,
  statePath,
  limits,
  progress,
  lock,
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  brain: BrainConnection;
  preparation: RestorePreparation;
  state: ImportState;
  report: RestoreReport;
  statePath: string;
  limits?: MediaLimits;
  progress: ProgressReporter;
  lock: SessionLock;
  fileSystem: FileSystem;
}): Promise<RestoreReport> {
  const pendingFiles = preparation.files.filter((file) => !state.uploadedMedia.includes(file.sha256));
  const uploaded = await uploadFiles({ session, fetcher, files: pendingFiles, state, statePath, limits, progress, lock, fileSystem });
  const isRestarting = uploaded.restoreRefused;
  const restarted: ImportState = isRestarting
    ? { ...uploaded, completed: uploaded.completed.filter((key) => !key.startsWith(RESTORE_BATCH_KEY_PREFIX)), restoreRefused: false }
    : uploaded;
  if (isRestarting) await saveState({ lock, path: statePath, state: restarted, fileSystem });
  const { restored } = await preparation.batches.reduce<Promise<{ state: ImportState; restored: number }>>(
    async (previous, batch, index) => {
      const current = await previous;
      const key = batchKeyOf({ index });
      if (current.state.completed.includes(key)) return current;
      const answer = await brain
        .callTool({
          name: Tool.RestoreRecords,
          toolArguments: {
            records: batch,
            format: preparation.format,
            isLastBatch: index === preparation.batches.length - 1,
            restart: index === 0 && isRestarting,
          },
          parse: (value) => restoreAnswerSchema.parse(value),
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof ToolRefusedError)) throw error;
          await saveState({ lock, path: statePath, state: { ...current.state, restoreRefused: true }, fileSystem });
          throw new CommandFailure({ key: OutputTextKey.RestoreRefused, values: { reason: error.message }, cause: error });
        });
      const next = { ...current.state, completed: [...current.state.completed, key] };
      await saveState({ lock, path: statePath, state: next, fileSystem });
      progress.update({
        phase: RESTORE_PHASE,
        unit: ProgressUnit.Batches,
        done: index + 1,
        total: preparation.batches.length,
        alreadyDone: 0,
      });
      return { state: next, restored: current.restored + answer.restored };
    },
    Promise.resolve({ state: restarted, restored: 0 }),
  );
  return { ...report, restored };
}
