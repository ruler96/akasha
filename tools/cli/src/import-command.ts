import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BOX_EXISTS_MESSAGE, defaultBoxSlug, importBatchesOf, ImportOutcome, Tool, type ReplayBox } from '@akasha/core';
import { z } from 'zod';
import { Command, EXPORT_STATE_FILE, IMPORT_USAGE, STATE_FILE_SUFFIX } from './constants';
import { estimateVerifyUsd } from './import-cost';
import { readExportReplay, readPlan, type Preparation, type PreparedItem } from './import-plan';
import { completionKey, loadState, saveState, type ImportState } from './import-state';
import { uploadMedia, type MediaFile } from './media-client';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

export enum ImportSourceKind {
  Plan = 'plan',
  Export = 'export',
}

export type ImportArguments = { kind: ImportSourceKind; path: string; dryRun: boolean; maxVerifyUsd: number | null };

export type ImportFailure = { externalReference: string | null; reason: string };

export type ImportReport = {
  dryRun: boolean;
  planned: number;
  alreadyDone: number;
  batches: number;
  mediaToUpload: number;
  estimatedVerifyUsd: number;
  created: number;
  skipped: number;
  superseded: number;
  failures: ImportFailure[];
};

type Totals = Pick<ImportReport, 'created' | 'skipped' | 'superseded' | 'failures'>;

const importAnswerSchema = z.object({
  results: z.array(
    z.object({
      index: z.number(),
      externalReference: z.string().nullable(),
      outcome: z.enum(ImportOutcome),
      reason: z.string().nullable(),
    }),
  ),
});
const boxAnswerSchema = z.looseObject({ slug: z.string() });
const NO_TOTALS: Totals = { created: 0, skipped: 0, superseded: 0, failures: [] };

export function parseImportCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ImportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Import) throw new Error(IMPORT_USAGE);
  const { values } = parseArgs({
    args: rest,
    options: {
      plan: { type: 'string' },
      'from-export': { type: 'string' },
      'dry-run': { type: 'boolean' },
      'max-verify-usd': { type: 'string' },
    },
    strict: true,
  });
  const plan = values.plan;
  const fromExport = values['from-export'];
  const hasOneSource = (plan === undefined) !== (fromExport === undefined);
  if (!hasOneSource) throw new Error(IMPORT_USAGE);
  const cap = values['max-verify-usd'] === undefined ? null : Number(values['max-verify-usd']);
  if (cap !== null && !(Number.isFinite(cap) && cap >= 0)) throw new Error(IMPORT_USAGE);
  const dryRun = values['dry-run'] === true;
  if (plan !== undefined) return { command, arguments: { kind: ImportSourceKind.Plan, path: resolve(plan), dryRun, maxVerifyUsd: cap } };
  if (fromExport === undefined) throw new Error(IMPORT_USAGE);
  return { command, arguments: { kind: ImportSourceKind.Export, path: resolve(fromExport), dryRun, maxVerifyUsd: cap } };
}

export function statePathOf({ kind, path }: { kind: ImportSourceKind; path: string }): string {
  if (kind === ImportSourceKind.Plan) return `${path}${STATE_FILE_SUFFIX}`;
  return resolve(path, EXPORT_STATE_FILE);
}

export function prepareImport({ kind, path }: { kind: ImportSourceKind; path: string }): Promise<Preparation> {
  if (kind === ImportSourceKind.Plan) return readPlan({ path });
  return readExportReplay({ directory: path });
}

function isPending({ prepared, state }: { prepared: PreparedItem; state: ImportState }): boolean {
  return !state.completed.includes(completionKey(prepared));
}

function mediaToUpload({ items, state }: { items: PreparedItem[]; state: ImportState }): MediaFile[] {
  const files = items.flatMap((prepared) => prepared.mediaFiles).filter((file) => !state.uploadedMedia.includes(file.sha256));
  return [...new Map(files.map((file) => [file.sha256, file])).values()];
}

function isBoxToCreate({ box }: { box: ReplayBox }): boolean {
  return box.slug !== defaultBoxSlug({ domain: box.domain, sensitivity: box.sensitivity });
}

async function createMissingBoxes({ session, fetcher, boxes }: { session: Session; fetcher: Fetcher; boxes: ReplayBox[] }): Promise<void> {
  await boxes
    .filter((box) => isBoxToCreate({ box }))
    .reduce(async (previous, box) => {
      await previous;
      const toolArguments = {
        slug: box.slug,
        name: box.name,
        domain: box.domain,
        sensitivity: box.sensitivity,
        restricted: box.restricted === 1,
        ...(box.description === null ? {} : { description: box.description }),
      };
      await callTool({ session, fetcher, name: Tool.CreateBox, toolArguments, answer: boxAnswerSchema }).catch((error: unknown) => {
        const isExisting = error instanceof Error && error.message === BOX_EXISTS_MESSAGE;
        if (!isExisting) throw error;
      });
    }, Promise.resolve());
}

async function uploadAll({
  session,
  fetcher,
  files,
  state,
  statePath,
}: {
  session: Session;
  fetcher: Fetcher;
  files: MediaFile[];
  state: ImportState;
  statePath: string;
}): Promise<ImportState> {
  return files.reduce<Promise<ImportState>>(async (previous, file) => {
    const current = await previous;
    await uploadMedia({ session, fetcher, file });
    const next = { ...current, uploadedMedia: [...current.uploadedMedia, file.sha256] };
    await saveState({ path: statePath, state: next });
    return next;
  }, Promise.resolve(state));
}

async function sendBatch({
  session,
  fetcher,
  batch,
}: {
  session: Session;
  fetcher: Fetcher;
  batch: PreparedItem[];
}): Promise<{ completed: PreparedItem[]; totals: Totals }> {
  const { results } = await callTool({
    session,
    fetcher,
    name: Tool.ImportSources,
    toolArguments: { items: batch.map(({ item }) => item) },
    answer: importAnswerSchema,
  });
  const countOf = (outcome: ImportOutcome): number => results.filter((result) => result.outcome === outcome).length;
  const failed = results.filter((result) => result.outcome === ImportOutcome.Error);
  const failedIndexes = failed.map((result) => result.index);
  return {
    completed: batch.filter((_, index) => !failedIndexes.includes(index)),
    totals: {
      created: countOf(ImportOutcome.Created),
      skipped: countOf(ImportOutcome.Skipped),
      superseded: countOf(ImportOutcome.Superseded),
      failures: failed.map((result) => ({
        externalReference: result.externalReference,
        reason: result.reason === null ? ImportOutcome.Error : result.reason,
      })),
    },
  };
}

function batchesOf({ items }: { items: PreparedItem[] }): PreparedItem[][] {
  const sizes = importBatchesOf({ items: items.map(({ item }) => item) }).map((batch) => batch.length);
  return sizes.map((size, index) => {
    const start = sizes.slice(0, index).reduce((sum, previous) => sum + previous, 0);
    return items.slice(start, start + size);
  });
}

function addTotals({ first, second }: { first: Totals; second: Totals }): Totals {
  return {
    created: first.created + second.created,
    skipped: first.skipped + second.skipped,
    superseded: first.superseded + second.superseded,
    failures: [...first.failures, ...second.failures],
  };
}

export type ImportPlan = { state: ImportState; batches: PreparedItem[][]; files: MediaFile[]; report: ImportReport };

export async function planImport({
  preparation,
  statePath,
  dryRun,
  maxVerifyUsd,
}: {
  preparation: Preparation;
  statePath: string;
  dryRun: boolean;
  maxVerifyUsd: number | null;
}): Promise<ImportPlan> {
  const state = await loadState({ path: statePath });
  const pending = preparation.items.filter((prepared) => isPending({ prepared, state }));
  const estimatedVerifyUsd = estimateVerifyUsd({ items: pending });
  if (maxVerifyUsd !== null && estimatedVerifyUsd > maxVerifyUsd) {
    throw new Error(
      `Estimated verification cost US$${estimatedVerifyUsd.toFixed(4)} is above --max-verify-usd ${maxVerifyUsd}; nothing was sent`,
    );
  }
  const batches = batchesOf({ items: pending });
  const files = mediaToUpload({ items: pending, state });
  const report = {
    dryRun,
    planned: preparation.items.length,
    alreadyDone: preparation.items.length - pending.length,
    batches: batches.length,
    mediaToUpload: files.length,
    estimatedVerifyUsd,
    ...NO_TOTALS,
  };
  return { state, batches, files, report };
}

export async function runImport({
  session,
  fetcher,
  preparation,
  plan,
  statePath,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  preparation: Preparation;
  plan: ImportPlan;
  statePath: string;
  progress: (line: string) => void;
}): Promise<ImportReport> {
  const { state, batches, files, report } = plan;
  const boxes = batches.length === 0 ? [] : preparation.boxes;
  await createMissingBoxes({ session, fetcher, boxes });
  const uploaded = await uploadAll({ session, fetcher, files, state, statePath });
  const outcome = await batches.reduce<Promise<{ state: ImportState; totals: Totals }>>(
    async (previous, batch, index) => {
      const current = await previous;
      const { completed, totals } = await sendBatch({ session, fetcher, batch });
      const next = { ...current.state, completed: [...current.state.completed, ...completed.map((prepared) => completionKey(prepared))] };
      await saveState({ path: statePath, state: next });
      progress(`batch ${index + 1} of ${batches.length}: ${batch.length} items`);
      return { state: next, totals: addTotals({ first: current.totals, second: totals }) };
    },
    Promise.resolve({ state: uploaded, totals: NO_TOTALS }),
  );
  return { ...report, ...outcome.totals };
}
