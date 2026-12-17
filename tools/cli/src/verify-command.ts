import { Tool, VERIFY_SOURCES_MAX_COUNT } from '@akasha/core';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { Command, VERIFY_USAGE } from './constants';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

export type VerifyArguments = { boxSlug: string; dryRun: boolean; includeUnrecorded: boolean };

export type VerifyReport = { pages: number; sources: number; verified: number; unavailable: number; estimatedUsd: number };

const verifyPageSchema = z.object({
  sources: z.number(),
  verified: z.number(),
  unavailable: z.number(),
  estimatedUsd: z.number(),
  nextCursor: z.string().nullable(),
});

const EMPTY_REPORT: VerifyReport = { pages: 0, sources: 0, verified: 0, unavailable: 0, estimatedUsd: 0 };

export function parseVerifyCommandLine({ argv }: { argv: string[] }): VerifyArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Verify) throw new Error(VERIFY_USAGE);
  const { values } = parseArgs({
    args: rest,
    options: { box: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'include-unrecorded': { type: 'boolean' } },
    strict: true,
  });
  if (values.box === undefined) throw new Error(VERIFY_USAGE);
  return { boxSlug: values.box, dryRun: values['dry-run'] === true, includeUnrecorded: values['include-unrecorded'] === true };
}

export async function runVerify({
  session,
  fetcher,
  boxSlug,
  dryRun,
  includeUnrecorded,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  boxSlug: string;
  dryRun: boolean;
  includeUnrecorded: boolean;
  progress: (line: string) => void;
}): Promise<VerifyReport> {
  const step = async ({ cursor, report }: { cursor: string | null; report: VerifyReport }): Promise<VerifyReport> => {
    const toolArguments = {
      boxSlug,
      dryRun,
      includeUnrecorded,
      maxSources: VERIFY_SOURCES_MAX_COUNT,
      ...(cursor === null ? {} : { cursor }),
    };
    const page = await callTool({ session, fetcher, name: Tool.VerifySources, toolArguments, answer: verifyPageSchema });
    const next: VerifyReport = {
      pages: report.pages + 1,
      sources: report.sources + page.sources,
      verified: report.verified + page.verified,
      unavailable: report.unavailable + page.unavailable,
      estimatedUsd: report.estimatedUsd + page.estimatedUsd,
    };
    progress(`page ${next.pages}: ${next.sources} sources, ${next.verified} verified, ${next.unavailable} unavailable`);
    if (page.nextCursor === null) return next;
    return step({ cursor: page.nextCursor, report: next });
  };
  return step({ cursor: null, report: EMPTY_REPORT });
}

export function verifyReportLines({ report, dryRun }: { report: VerifyReport; dryRun: boolean }): string[] {
  if (dryRun) return [`Dry run: ${report.sources} sources to verify, estimated cost US$${report.estimatedUsd.toFixed(6)}`];
  return [`verified ${report.verified} of ${report.sources} sources, ${report.unavailable} unavailable and left for the next run`];
}
