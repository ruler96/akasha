import { callTool, type Fetcher } from '@akasha/client';
import { MOVE_SOURCES_MAX_COUNT, MoveOutcome, outputTemplateOf, OutputTextKey, Tool, outputTextOf } from '@akasha/core';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { Command, MOVE_PHASE } from './constants';
import { ProgressUnit, type ProgressReporter } from './progress';
import { redactedReasonOf, shortReferenceOf } from './reference-display';
import type { Session } from './session';
import { CommandFailure } from './command-failure';

export type MoveArguments = { toBox: string; sourceIds: string[]; externalReferences: string[] };

type MoveFailure = { requested: string; reason: string | null };

export type MoveReport = { moved: number; unchanged: number; failures: MoveFailure[] };

const movePageSchema = z.object({
  results: z.array(
    z.object({ requested: z.string(), outcome: z.enum(MoveOutcome), sourceId: z.string().nullable(), reason: z.string().nullable() }),
  ),
});

const EMPTY_REPORT: MoveReport = { moved: 0, unchanged: 0, failures: [] };

function chunksOf<Item>({ items, size }: { items: Item[]; size: number }): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

export function parseMoveCommandLine({ argv }: { argv: string[] }): MoveArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Move) throw new CommandFailure({ key: OutputTextKey.UsageMove, values: {} });
  const { values } = parseArgs({
    args: rest,
    options: { to: { type: 'string' }, 'source-id': { type: 'string', multiple: true }, reference: { type: 'string', multiple: true } },
    strict: true,
  });
  const sourceIds = values['source-id'] === undefined ? [] : values['source-id'];
  const externalReferences = values.reference === undefined ? [] : values.reference;
  const hasSelection = sourceIds.length + externalReferences.length > 0;
  if (values.to === undefined || !hasSelection) throw new CommandFailure({ key: OutputTextKey.UsageMove, values: {} });
  return { toBox: values.to, sourceIds, externalReferences };
}

export async function runMove({
  session,
  fetcher,
  toBox,
  sourceIds,
  externalReferences,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  toBox: string;
  sourceIds: string[];
  externalReferences: string[];
  progress: ProgressReporter;
}): Promise<MoveReport> {
  const requests = [
    ...sourceIds.map((requested) => ({ requested, isReference: false })),
    ...externalReferences.map((requested) => ({ requested, isReference: true })),
  ];
  return chunksOf({ items: requests, size: MOVE_SOURCES_MAX_COUNT }).reduce<Promise<MoveReport>>(async (previous, chunk) => {
    const report = await previous;
    const chunkSourceIds = chunk.filter((request) => !request.isReference).map((request) => request.requested);
    const chunkReferences = chunk.filter((request) => request.isReference).map((request) => request.requested);
    const toolArguments = {
      toBox,
      ...(chunkSourceIds.length === 0 ? {} : { sourceIds: chunkSourceIds }),
      ...(chunkReferences.length === 0 ? {} : { externalReferences: chunkReferences }),
    };
    const page = await callTool({ session, fetcher, name: Tool.MoveSources, toolArguments, answer: movePageSchema });
    const next: MoveReport = {
      moved: report.moved + page.results.filter((result) => result.outcome === MoveOutcome.Moved).length,
      unchanged: report.unchanged + page.results.filter((result) => result.outcome === MoveOutcome.Unchanged).length,
      failures: [
        ...report.failures,
        ...page.results.flatMap((result) =>
          result.outcome === MoveOutcome.Error ? [{ requested: result.requested, reason: result.reason }] : [],
        ),
      ],
    };
    progress.update({
      alreadyDone: 0,
      phase: MOVE_PHASE,
      unit: ProgressUnit.Items,
      done: next.moved + next.unchanged + next.failures.length,
      total: requests.length,
    });
    return next;
  }, Promise.resolve(EMPTY_REPORT));
}

function failureReasonOf({ failure, locale }: { failure: MoveFailure; locale: string }): string {
  if (failure.reason === null) return outputTextOf({ key: OutputTextKey.MoveNoReasonReported, locale }).text;
  return redactedReasonOf({ reason: failure.reason, reference: failure.requested });
}

export function moveReportLines({ report, locale }: { report: MoveReport; locale: string }): string[] {
  return [
    outputTemplateOf({
      key: OutputTextKey.MoveSummary,
      locale,
      values: { moved: report.moved, unchanged: report.unchanged, failed: report.failures.length },
    }).text,
    ...report.failures.map((failure) => `${shortReferenceOf({ reference: failure.requested })}: ${failureReasonOf({ failure, locale })}`),
  ];
}
