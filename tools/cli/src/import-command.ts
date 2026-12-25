import { callTool, type Fetcher } from '@akasha/client';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  IMPORT_DUPLICATE_REASON,
  importBatchesOf,
  ImportOutcome,
  outputTemplateOf,
  OutputTextKey,
  Tool,
  type FileSystem,
  type RecordDigestPort,
} from '@akasha/core';
import type { MediaPreparer } from '@akasha/media-preparer';
import { z } from 'zod';
import { dryRunPrefixOf } from './report-output';
import { Command, EXPORT_STATE_FILE, SEND_BATCHES_PHASE, STATE_FILE_SUFFIX } from './constants';
import { boxDifferenceTextOf, ensureBoxes, NO_BOXES_OUTCOME, type BoxDefinition, type BoxDifference } from './import-boxes';
import { runExtractionStatus } from './extraction-command';
import { FloorPolicy, itemAnswerSchema, reroutesOf, type BoxMove, type ItemAnswer } from './import-floor';
import { readPlan, type Preparation, type PreparedItem } from './import-plan';
import { completionKey, loadState, saveState, type ImportState } from './import-state';
import type { MediaFile } from './media-file';
import type { MediaLimits } from './media-client';
import { redactedReasonOf, shortReferenceOf } from './reference-display';
import { uploadFiles } from './media-upload';
import { ProgressUnit, SILENT_PROGRESS, type ProgressReporter } from './progress';
import { attachRenditions, type AttachFailure, type AttachWork, type RenditionFailure } from './rendition-attach';
import type { Session } from './session';
import type { SessionLock } from './session-lock';
import { CommandFailure } from './command-failure';

export enum ImportSourceKind {
  Plan = 'plan',
  Export = 'export',
}

export type ImportArguments = {
  kind: ImportSourceKind;
  path: string;
  dryRun: boolean;
  maxVerifyUsd: number | null;
  boxesPath: string | null;
  floorPolicy: FloorPolicy;
  prepareLocally: boolean;
};

export type ImportFailure = { externalReference: string | null; reason: string };

export type ImportRefusal = { externalReference: string | null; sha256: string; reason: string };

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
  withExceptions: number;
  failures: ImportFailure[];
  refusedMedia: ImportRefusal[];
  moved: BoxMove[];
  boxesCreated: string[];
  boxesDiffering: BoxDifference[];
  attachable: number;
  duplicatesNotAttached: string[];
  attached: number;
  renditionFailures: RenditionFailure[];
  attachFailures: AttachFailure[];
};

type Totals = Pick<ImportReport, 'created' | 'skipped' | 'superseded' | 'withExceptions' | 'failures' | 'refusedMedia' | 'moved'>;

const importAnswerSchema = z.object({ results: z.array(itemAnswerSchema) });
const NO_TOTALS: Totals = { created: 0, skipped: 0, superseded: 0, withExceptions: 0, failures: [], refusedMedia: [], moved: [] };
const NO_BOXES_REPORT = { boxesCreated: NO_BOXES_OUTCOME.created, boxesDiffering: NO_BOXES_OUTCOME.differing };
const NO_ATTACHMENTS = { attached: 0, renditionFailures: [], attachFailures: [] };
const FLOOR_OPTION = 'on-floor-above-box';
const COST_DIGITS = 4;
const SERVER_PREPARES_MEDIA: MediaPreparer = async () => [];

function floorPolicyOf({ value }: { value: string | undefined }): FloorPolicy {
  if (value === undefined) return FloorPolicy.Suggested;
  const policy = Object.values(FloorPolicy).find((candidate) => candidate === value);
  if (policy === undefined) throw new CommandFailure({ key: OutputTextKey.UsageImport, values: {} });
  return policy;
}

export function parseImportCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ImportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Import) throw new CommandFailure({ key: OutputTextKey.UsageImport, values: {} });
  const { values } = parseArgs({
    args: rest,
    options: {
      plan: { type: 'string' },
      'from-export': { type: 'string' },
      'dry-run': { type: 'boolean' },
      'max-verify-usd': { type: 'string' },
      boxes: { type: 'string' },
      [FLOOR_OPTION]: { type: 'string' },
      'prepare-locally': { type: 'boolean' },
    },
    strict: true,
  });
  const plan = values.plan;
  const fromExport = values['from-export'];
  const hasOneSource = (plan === undefined) !== (fromExport === undefined);
  if (!hasOneSource) throw new CommandFailure({ key: OutputTextKey.UsageImport, values: {} });
  const cap = values['max-verify-usd'] === undefined ? null : Number(values['max-verify-usd']);
  if (cap !== null && !(Number.isFinite(cap) && cap >= 0)) throw new CommandFailure({ key: OutputTextKey.UsageImport, values: {} });
  const dryRun = values['dry-run'] === true;
  const prepareLocally = values['prepare-locally'] === true;
  const floorPolicy = floorPolicyOf({ value: values[FLOOR_OPTION] });
  const boxesPath = values.boxes === undefined ? null : resolve(values.boxes);
  if (plan !== undefined) {
    return {
      command,
      arguments: { kind: ImportSourceKind.Plan, path: resolve(plan), dryRun, maxVerifyUsd: cap, boxesPath, floorPolicy, prepareLocally },
    };
  }
  if (fromExport === undefined || boxesPath !== null) throw new CommandFailure({ key: OutputTextKey.UsageImport, values: {} });
  return {
    command,
    arguments: {
      kind: ImportSourceKind.Export,
      path: resolve(fromExport),
      dryRun,
      maxVerifyUsd: cap,
      boxesPath,
      floorPolicy,
      prepareLocally,
    },
  };
}

export async function preparerOf({
  session,
  fetcher,
  prepareLocally,
  localPreparer,
}: {
  session: Session;
  fetcher: Fetcher;
  prepareLocally: boolean;
  localPreparer: MediaPreparer;
}): Promise<MediaPreparer> {
  if (prepareLocally) return localPreparer;
  const { preparesMedia } = await runExtractionStatus({ session, fetcher, progress: SILENT_PROGRESS });
  return preparesMedia === true ? SERVER_PREPARES_MEDIA : localPreparer;
}

export function statePathOf({ kind, path }: { kind: ImportSourceKind; path: string }): string {
  if (kind === ImportSourceKind.Plan) return `${path}${STATE_FILE_SUFFIX}`;
  return resolve(path, EXPORT_STATE_FILE);
}

export function importReportLines({ report, locale }: { report: ImportReport; locale: string }): string[] {
  const prefix = dryRunPrefixOf({ dryRun: report.dryRun, locale });
  const textOf = (key: OutputTextKey, values: Record<string, string | number>): string => outputTemplateOf({ key, locale, values }).text;
  return [
    textOf(OutputTextKey.ImportSummary, {
      prefix,
      planned: report.planned,
      alreadyDone: report.alreadyDone,
      batches: report.batches,
      mediaToUpload: report.mediaToUpload,
    }),
    textOf(OutputTextKey.ImportCost, { prefix, cost: report.estimatedVerifyUsd.toFixed(6) }),
    ...(report.dryRun
      ? []
      : [
          textOf(OutputTextKey.ImportCounts, {
            created: report.created,
            withExceptions: report.withExceptions,
            skipped: report.skipped,
            superseded: report.superseded,
            moved: report.moved.length,
            failed: report.failures.length,
          }),
          textOf(OutputTextKey.ImportBoxes, { boxesCreated: report.boxesCreated.length, boxesDiffering: report.boxesDiffering.length }),
          textOf(OutputTextKey.ImportAttachments, {
            attached: report.attached,
            attachable: report.attachable,
            renditionFailures: report.renditionFailures.length,
            attachFailures: report.attachFailures.length,
          }),
        ]),
    textOf(OutputTextKey.ImportAttachable, { prefix, attachable: report.attachable }),
    ...report.boxesDiffering.map((difference) =>
      textOf(OutputTextKey.ImportBoxDiffers, { difference: boxDifferenceTextOf({ difference, locale }) }),
    ),
    ...report.moved.map((move) =>
      textOf(OutputTextKey.ImportMoved, {
        reference: shortReferenceOf({ reference: move.externalReference }),
        from: move.from,
        to: move.to,
      }),
    ),
    ...report.failures.map((failure) => failureLineOf({ failure, locale })),
    ...report.refusedMedia.map((refusal) => refusedLineOf({ refusal, locale })),
    ...report.renditionFailures.map((failure) =>
      textOf(OutputTextKey.ImportRenditionFailed, { sha256: failure.sha256, reason: failure.reason }),
    ),
    ...report.attachFailures.map((failure) =>
      textOf(OutputTextKey.ImportAttachFailed, {
        reference: shortReferenceOf({ reference: failure.externalReference }),
        reason: redactedReasonOf({ reason: failure.reason, reference: failure.externalReference }),
      }),
    ),
    ...report.duplicatesNotAttached.map((externalReference) =>
      textOf(OutputTextKey.ImportNotAttached, { reference: shortReferenceOf({ reference: externalReference }) }),
    ),
  ];
}

function refusedLineOf({ refusal, locale }: { refusal: ImportRefusal; locale: string }): string {
  if (refusal.externalReference === null)
    return outputTemplateOf({ key: OutputTextKey.ImportRefusedOnItem, locale, values: { reason: refusal.reason } }).text;
  return outputTemplateOf({
    key: OutputTextKey.ImportRefusedFor,
    locale,
    values: { reference: shortReferenceOf({ reference: refusal.externalReference }), reason: refusal.reason },
  }).text;
}

function failureLineOf({ failure, locale }: { failure: ImportFailure; locale: string }): string {
  if (failure.externalReference === null)
    return outputTemplateOf({ key: OutputTextKey.ImportFailedItem, locale, values: { reason: failure.reason } }).text;
  const reference = failure.externalReference;
  return outputTemplateOf({
    key: OutputTextKey.ImportFailedFor,
    locale,
    values: { reference: shortReferenceOf({ reference }), reason: redactedReasonOf({ reason: failure.reason, reference }) },
  }).text;
}

export function prepareImport({
  path,
  fileSystem,
  digest,
}: {
  path: string;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<Preparation> {
  return readPlan({ path, fileSystem, digest });
}

function isPending({ prepared, state }: { prepared: PreparedItem; state: ImportState }): boolean {
  return !state.completed.includes(completionKey(prepared));
}

function attachWorksOf({ preparation, state }: { preparation: Preparation; state: ImportState }): AttachWork[] {
  return preparation.items
    .map((prepared) => ({
      completionKey: completionKey(prepared),
      externalReference: prepared.externalReference,
      mediaFiles: prepared.mediaFiles,
    }))
    .filter(
      ({ completionKey: key, mediaFiles }) =>
        state.completed.includes(key) && !state.attached.includes(key) && !state.duplicates.includes(key) && mediaFiles.length > 0,
    );
}

function duplicatesNotAttachedOf({ preparation, state }: { preparation: Preparation; state: ImportState }): string[] {
  return preparation.items
    .filter((prepared) => state.duplicates.includes(completionKey(prepared)))
    .map((prepared) => prepared.externalReference);
}

function mediaToUpload({ items, state }: { items: PreparedItem[]; state: ImportState }): MediaFile[] {
  const files = items.flatMap((prepared) => prepared.mediaFiles).filter((file) => !state.uploadedMedia.includes(file.sha256));
  return [...new Map(files.map((file) => [file.sha256, file])).values()];
}

async function answersOf({
  session,
  fetcher,
  items,
}: {
  session: Session;
  fetcher: Fetcher;
  items: PreparedItem[];
}): Promise<ItemAnswer[]> {
  const { results } = await callTool({
    session,
    fetcher,
    name: Tool.ImportSources,
    toolArguments: { items: items.map(({ item }) => item) },
    answer: importAnswerSchema,
  });
  return results;
}

async function sendBatch({
  session,
  fetcher,
  batch,
  floorPolicy,
}: {
  session: Session;
  fetcher: Fetcher;
  batch: PreparedItem[];
  floorPolicy: FloorPolicy;
}): Promise<{ completed: PreparedItem[]; duplicates: PreparedItem[]; totals: Totals }> {
  const sent = await answersOf({ session, fetcher, items: batch });
  const reroutes = floorPolicy === FloorPolicy.Suggested ? reroutesOf({ batch, answers: sent }) : [];
  const resent = reroutes.length === 0 ? [] : await answersOf({ session, fetcher, items: reroutes.map((reroute) => reroute.prepared) });
  const resentAnswers = new Map(reroutes.map((reroute, position) => [reroute.index, resent[position]]));
  const results = sent.map((answer) => {
    const replacement = resentAnswers.get(answer.index);
    return replacement === undefined ? answer : { ...replacement, index: answer.index };
  });
  const countOf = (outcome: ImportOutcome): number => results.filter((result) => result.outcome === outcome).length;
  const failed = results.filter((result) => result.outcome === ImportOutcome.Error);
  const failedIndexes = failed.map((result) => result.index);
  const duplicateIndexes = results
    .filter((result) => result.outcome === ImportOutcome.Skipped && result.reason === IMPORT_DUPLICATE_REASON)
    .map((result) => result.index);
  return {
    completed: batch.filter((_, index) => !failedIndexes.includes(index)),
    duplicates: batch.filter((_, index) => duplicateIndexes.includes(index)),
    totals: {
      created: countOf(ImportOutcome.Created),
      skipped: countOf(ImportOutcome.Skipped),
      superseded: countOf(ImportOutcome.Superseded),
      withExceptions: countOf(ImportOutcome.CreatedWithExceptions),
      refusedMedia: results.flatMap((result) =>
        result.refusedMedia.map(({ sha256, reason }) => ({ externalReference: result.externalReference, sha256, reason })),
      ),
      failures: failed.map((result) => ({
        externalReference: result.externalReference,
        reason: result.reason === null ? ImportOutcome.Error : result.reason,
      })),
      moved: reroutes.filter((reroute) => !failedIndexes.includes(reroute.index)).map((reroute) => reroute.move),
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
    withExceptions: first.withExceptions + second.withExceptions,
    refusedMedia: [...first.refusedMedia, ...second.refusedMedia],
    failures: [...first.failures, ...second.failures],
    moved: [...first.moved, ...second.moved],
  };
}

export type ImportPlan = { state: ImportState; batches: PreparedItem[][]; files: MediaFile[]; report: ImportReport };

export type VerifyCostEstimator = ({ items }: { items: PreparedItem[] }) => number;

export async function planImport({
  preparation,
  statePath,
  dryRun,
  maxVerifyUsd,
  estimateCostUsd,
  fileSystem,
}: {
  preparation: Preparation;
  statePath: string;
  dryRun: boolean;
  maxVerifyUsd: number | null;
  estimateCostUsd: VerifyCostEstimator;
  fileSystem: FileSystem;
}): Promise<ImportPlan> {
  const state = await loadState({ path: statePath, fileSystem });
  const pending = preparation.items.filter((prepared) => isPending({ prepared, state }));
  const estimatedVerifyUsd = estimateCostUsd({ items: pending });
  if (maxVerifyUsd !== null && estimatedVerifyUsd > maxVerifyUsd) {
    throw new CommandFailure({
      key: OutputTextKey.ImportCostAboveCap,
      values: { cost: estimatedVerifyUsd.toFixed(COST_DIGITS), cap: maxVerifyUsd },
    });
  }
  const batches = batchesOf({ items: pending });
  const unattached = preparation.items.filter((prepared) => !state.attached.includes(completionKey(prepared)));
  const files = mediaToUpload({ items: unattached, state });
  const report = {
    dryRun,
    planned: preparation.items.length,
    alreadyDone: preparation.items.length - pending.length,
    batches: batches.length,
    mediaToUpload: files.length,
    estimatedVerifyUsd,
    ...NO_TOTALS,
    ...NO_BOXES_REPORT,
    attachable: attachWorksOf({ preparation, state }).length,
    duplicatesNotAttached: duplicatesNotAttachedOf({ preparation, state }),
    ...NO_ATTACHMENTS,
  };
  return { state, batches, files, report };
}

export async function runImport({
  session,
  fetcher,
  preparation,
  plan,
  statePath,
  boxes,
  floorPolicy,
  limits,
  preparer,
  progress,
  lock,
  fileSystem,
  temporaryParent,
}: {
  session: Session;
  fetcher: Fetcher;
  preparation: Preparation;
  plan: ImportPlan;
  statePath: string;
  boxes: BoxDefinition[];
  floorPolicy: FloorPolicy;
  limits?: MediaLimits;
  preparer: MediaPreparer;
  progress: ProgressReporter;
  lock: SessionLock;
  fileSystem: FileSystem;
  temporaryParent: string;
}): Promise<ImportReport> {
  const { state, batches, files, report } = plan;
  const boxesOutcome = await ensureBoxes({ session, fetcher, definitions: boxes });
  const uploaded = await uploadFiles({ session, fetcher, files, state, statePath, limits, progress, lock, fileSystem });
  const outcome = await batches.reduce<Promise<{ state: ImportState; totals: Totals }>>(
    async (previous, batch, index) => {
      const current = await previous;
      const { completed, duplicates, totals } = await sendBatch({ session, fetcher, batch, floorPolicy });
      const next = {
        ...current.state,
        completed: [...current.state.completed, ...completed.map((prepared) => completionKey(prepared))],
        duplicates: [...current.state.duplicates, ...duplicates.map((prepared) => completionKey(prepared))],
        moves: [...current.state.moves, ...totals.moved],
      };
      await saveState({ lock, path: statePath, state: next, fileSystem });
      progress.update({ phase: SEND_BATCHES_PHASE, unit: ProgressUnit.Batches, done: index + 1, total: batches.length, alreadyDone: 0 });
      return { state: next, totals: addTotals({ first: current.totals, second: totals }) };
    },
    Promise.resolve({ state: uploaded, totals: NO_TOTALS }),
  );
  const works = attachWorksOf({ preparation, state: outcome.state });
  const attachment = await attachRenditions({
    session,
    fetcher,
    works,
    state: outcome.state,
    statePath,
    limits,
    preparer,
    progress,
    lock,
    fileSystem,
    temporaryParent,
  });
  return {
    ...report,
    ...outcome.totals,
    boxesCreated: boxesOutcome.created,
    boxesDiffering: boxesOutcome.differing,
    attachable: works.length,
    duplicatesNotAttached: duplicatesNotAttachedOf({ preparation, state: outcome.state }),
    attached: attachment.attached,
    renditionFailures: attachment.renditionFailures,
    attachFailures: attachment.attachFailures,
  };
}
