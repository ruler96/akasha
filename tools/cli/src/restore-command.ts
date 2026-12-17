import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ExportRecordKind, restoreBatchesOf, restoreRecordSchema, Tool, type RestoreRecord } from '@akasha/core';
import { z } from 'zod';
import { ExportFileName, JSON_LINES_SEPARATOR, MEDIA_DIRECTORY, RESTORE_BATCH_KEY_PREFIX } from './constants';
import { isMissingFile } from './file-errors';
import { loadState, saveState, type ImportState } from './import-state';
import { uploadMedia, type MediaFile } from './media-client';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

export type RestorePreparation = { records: number; batches: RestoreRecord[][]; files: MediaFile[]; missingMedia: string[] };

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

async function isPresent({ path }: { path: string }): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (isMissingFile({ error })) return false;
    throw error;
  }
}

function batchKeyOf({ index }: { index: number }): string {
  return `${RESTORE_BATCH_KEY_PREFIX}${index}`;
}

export async function readRestorePreparation({ directory }: { directory: string }): Promise<RestorePreparation> {
  const lines = (await readFile(join(directory, ExportFileName.Records), 'utf8')).split(JSON_LINES_SEPARATOR).filter((line) => line !== '');
  const records = z.array(restoreRecordSchema).parse(lines.map((line) => JSON.parse(line)));
  const media = new Map(
    records.flatMap((record) => (record.record === ExportRecordKind.SourceMedia ? [[record.sha256, record.mime] as const] : [])),
  );
  const candidates = [...media].map(([sha256, mime]): MediaFile => ({ sha256, mime, path: join(directory, MEDIA_DIRECTORY, sha256) }));
  const presence = await Promise.all(candidates.map(async (file) => ({ file, isPresent: await isPresent({ path: file.path }) })));
  return {
    records: records.length,
    batches: restoreBatchesOf({ records }),
    files: presence.filter((entry) => entry.isPresent).map((entry) => entry.file),
    missingMedia: presence.filter((entry) => !entry.isPresent).map((entry) => entry.file.sha256),
  };
}

export async function planRestore({
  preparation,
  statePath,
  dryRun,
}: {
  preparation: RestorePreparation;
  statePath: string;
  dryRun: boolean;
}): Promise<{ state: ImportState; report: RestoreReport }> {
  const state = await loadState({ path: statePath });
  const alreadyDone = preparation.batches.filter((_, index) => state.completed.includes(batchKeyOf({ index }))).length;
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
  preparation,
  state,
  report,
  statePath,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  preparation: RestorePreparation;
  state: ImportState;
  report: RestoreReport;
  statePath: string;
  progress: (line: string) => void;
}): Promise<RestoreReport> {
  const pendingFiles = preparation.files.filter((file) => !state.uploadedMedia.includes(file.sha256));
  const uploaded = await pendingFiles.reduce<Promise<ImportState>>(async (previous, file) => {
    const current = await previous;
    await uploadMedia({ session, fetcher, file });
    const next = { ...current, uploadedMedia: [...current.uploadedMedia, file.sha256] };
    await saveState({ path: statePath, state: next });
    return next;
  }, Promise.resolve(state));
  const { restored } = await preparation.batches.reduce<Promise<{ state: ImportState; restored: number }>>(
    async (previous, batch, index) => {
      const current = await previous;
      const key = batchKeyOf({ index });
      if (current.state.completed.includes(key)) return current;
      const answer = await callTool({
        session,
        fetcher,
        name: Tool.RestoreRecords,
        toolArguments: { records: batch, isLastBatch: index === preparation.batches.length - 1 },
        answer: restoreAnswerSchema,
      });
      const next = { ...current.state, completed: [...current.state.completed, key] };
      await saveState({ path: statePath, state: next });
      progress(`batch ${index + 1} of ${preparation.batches.length}: ${batch.length} records`);
      return { state: next, restored: current.restored + answer.restored };
    },
    Promise.resolve({ state: uploaded, restored: 0 }),
  );
  return { ...report, restored };
}
