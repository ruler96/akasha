import { type Fetcher } from '@akasha/client';
import { ToolRefusedError, type BrainConnection } from '@akasha/core';
import { createFakeBrainConnection } from '../../../../libs/core/test/fake-brain-connection';
import { answeredResponseOf, toolRequestOf, type ToolRequest } from './tool-envelope';

type FakeVerifyRequest = { boxSlug: string; dryRun: boolean; includeUnrecorded: boolean; cursor: string | null; maxSources: number };

export type FakeVerifyServer = { fetcher: Fetcher; brain: BrainConnection; requests: FakeVerifyRequest[] };

type FakePage = { sources: number; nextCursor: string | null };

const COST_PER_SOURCE_USD = 0.001;
export const RATE_LIMIT_RETRY_SECONDS = 2;
const RATE_LIMIT_TEXT_PREFIX = 'Verification rate limit reached; try again in ';
const RATE_LIMIT_TEXT_SUFFIX = ' seconds';

export function createFakeVerifyServer({ pages, refusedCalls = [] }: { pages: FakePage[]; refusedCalls?: number[] }): FakeVerifyServer {
  let calls = 0;
  let served = 0;
  const requests: FakeVerifyRequest[] = [];
  async function answerTextOf({ toolArguments }: ToolRequest): Promise<string> {
    calls += 1;
    const { boxSlug, dryRun, includeUnrecorded, cursor, maxSources } = toolArguments;
    requests.push({
      boxSlug: String(boxSlug),
      dryRun: dryRun === true,
      includeUnrecorded: includeUnrecorded === true,
      cursor: typeof cursor === 'string' ? cursor : null,
      maxSources: Number(maxSources),
    });
    if (refusedCalls.includes(calls)) {
      throw new ToolRefusedError(`${RATE_LIMIT_TEXT_PREFIX}${RATE_LIMIT_RETRY_SECONDS}${RATE_LIMIT_TEXT_SUFFIX}`);
    }
    const page = pages[served];
    if (page === undefined) throw new Error('No page left in the fake server');
    served += 1;
    const isDryRun = dryRun === true;
    return JSON.stringify({
      dryRun: isDryRun,
      sources: page.sources,
      verified: isDryRun ? 0 : page.sources,
      unavailable: 0,
      estimatedUsd: isDryRun ? page.sources * COST_PER_SOURCE_USD : 0,
      nextCursor: page.nextCursor,
    });
  }
  const fetcher: Fetcher = async (_input, init) => answeredResponseOf({ answerTextOf, request: toolRequestOf({ init }) });
  return { fetcher, brain: createFakeBrainConnection({ answerTextOf }), requests };
}
