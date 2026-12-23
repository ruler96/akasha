import { MILLISECONDS_PER_SECOND, callTool, type Fetcher, type Pause } from '@akasha/client';
import { outputTemplateOf, OutputTextKey, Tool, VERIFY_SOURCES_MAX_COUNT, VERIFY_SOURCES_RETRY_PATTERN } from '@akasha/core';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { Command, RATE_LIMIT_PHASE, VERIFY_PHASE, VERIFY_RATE_LIMIT_MAX_WAITS } from './constants';
import { ProgressUnit, type ProgressReporter } from './progress';
import { pauseFor } from './node-adapters';
import type { Session } from './session';
import { dryRunPrefixOf } from './report-output';
import { CommandFailure } from './command-failure';

export type VerifyArguments = { boxSlug: string; dryRun: boolean; includeUnrecorded: boolean };

export type VerifyReport = { pages: number; sources: number; verified: number; unavailable: number; estimatedUsd: number };

const verifyPageSchema = z.object({
  sources: z.number(),
  verified: z.number(),
  unavailable: z.number(),
  estimatedUsd: z.number(),
  nextCursor: z.string().nullable(),
});

type VerifyPage = z.infer<typeof verifyPageSchema>;

const EMPTY_REPORT: VerifyReport = { pages: 0, sources: 0, verified: 0, unavailable: 0, estimatedUsd: 0 };

export function parseVerifyCommandLine({ argv }: { argv: string[] }): VerifyArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Verify) throw new CommandFailure({ key: OutputTextKey.UsageVerify, values: {} });
  const { values } = parseArgs({
    args: rest,
    options: { box: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'include-unrecorded': { type: 'boolean' } },
    strict: true,
  });
  if (values.box === undefined) throw new CommandFailure({ key: OutputTextKey.UsageVerify, values: {} });
  return { boxSlug: values.box, dryRun: values['dry-run'] === true, includeUnrecorded: values['include-unrecorded'] === true };
}

function retryAfterMillisecondsOf({ error }: { error: unknown }): number | null {
  if (!(error instanceof Error)) return null;
  const match = VERIFY_SOURCES_RETRY_PATTERN.exec(error.message);
  if (match === null) return null;
  return Number(match[1]) * MILLISECONDS_PER_SECOND;
}

async function pageOf({
  session,
  fetcher,
  toolArguments,
  progress,
  pause,
  waits,
  pagesSoFar,
}: {
  session: Session;
  fetcher: Fetcher;
  toolArguments: Record<string, unknown>;
  progress: ProgressReporter;
  pause: Pause;
  waits: number;
  pagesSoFar: number;
}): Promise<VerifyPage> {
  try {
    return await callTool({ session, fetcher, name: Tool.VerifySources, toolArguments, answer: verifyPageSchema });
  } catch (error) {
    const retryAfterMilliseconds = retryAfterMillisecondsOf({ error });
    if (retryAfterMilliseconds === null || waits >= VERIFY_RATE_LIMIT_MAX_WAITS) throw error;
    progress.update({
      alreadyDone: 0,
      phase: RATE_LIMIT_PHASE,
      phaseValues: { seconds: retryAfterMilliseconds / MILLISECONDS_PER_SECOND },
      unit: ProgressUnit.Pages,
      done: pagesSoFar,
      total: null,
    });
    await pause({ milliseconds: retryAfterMilliseconds });
    return pageOf({ session, fetcher, toolArguments, progress, pause, waits: waits + 1, pagesSoFar });
  }
}

export async function runVerify({
  session,
  fetcher,
  boxSlug,
  dryRun,
  includeUnrecorded,
  progress,
  pause = pauseFor,
}: {
  session: Session;
  fetcher: Fetcher;
  boxSlug: string;
  dryRun: boolean;
  includeUnrecorded: boolean;
  progress: ProgressReporter;
  pause?: Pause;
}): Promise<VerifyReport> {
  const step = async ({ cursor, report }: { cursor: string | null; report: VerifyReport }): Promise<VerifyReport> => {
    const toolArguments = {
      boxSlug,
      dryRun,
      includeUnrecorded,
      maxSources: VERIFY_SOURCES_MAX_COUNT,
      ...(cursor === null ? {} : { cursor }),
    };
    const page = await pageOf({ session, fetcher, toolArguments, progress, pause, waits: 0, pagesSoFar: report.pages });
    const next: VerifyReport = {
      pages: report.pages + 1,
      sources: report.sources + page.sources,
      verified: report.verified + page.verified,
      unavailable: report.unavailable + page.unavailable,
      estimatedUsd: report.estimatedUsd + page.estimatedUsd,
    };
    progress.update({ phase: VERIFY_PHASE, unit: ProgressUnit.Pages, done: next.pages, total: null, alreadyDone: 0 });
    if (page.nextCursor === null) return next;
    return step({ cursor: page.nextCursor, report: next });
  };
  return step({ cursor: null, report: EMPTY_REPORT });
}

export function verifyReportLines({ report, dryRun, locale }: { report: VerifyReport; dryRun: boolean; locale: string }): string[] {
  if (dryRun)
    return [
      outputTemplateOf({
        key: OutputTextKey.VerifyDry,
        locale,
        values: { prefix: dryRunPrefixOf({ dryRun, locale }), sources: report.sources, cost: report.estimatedUsd.toFixed(6) },
      }).text,
    ];
  return [
    outputTemplateOf({
      key: OutputTextKey.VerifyDone,
      locale,
      values: { verified: report.verified, sources: report.sources, unavailable: report.unavailable },
    }).text,
  ];
}
