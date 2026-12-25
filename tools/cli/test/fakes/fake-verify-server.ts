import { type Fetcher } from '@akasha/client';
import { ToolRefusedError } from '@akasha/core';
import { createFakeBrainConnection } from '@akasha/core/test-support';
import { answeredResponseOf, toolRequestOf, type ToolRequest } from './tool-envelope';

export type FakeVerifyServer = { fetcher: Fetcher; brain: ReturnType<typeof createFakeBrainConnection> };

type FakePage = { sources: number; nextCursor: string | null };

const COST_PER_SOURCE_USD = 0.001;
export const RATE_LIMIT_RETRY_SECONDS = 2;
const RATE_LIMIT_TEXT_PREFIX = 'Verification rate limit reached; try again in ';
const RATE_LIMIT_TEXT_SUFFIX = ' seconds';

export function createFakeVerifyServer({ pages, refusedCalls = [] }: { pages: FakePage[]; refusedCalls?: number[] }): FakeVerifyServer {
  let calls = 0;
  let served = 0;
  async function answerTextOf({ toolArguments }: ToolRequest): Promise<string> {
    calls += 1;
    const isDryRun = toolArguments.dryRun === true;
    if (refusedCalls.includes(calls)) {
      throw new ToolRefusedError(`${RATE_LIMIT_TEXT_PREFIX}${RATE_LIMIT_RETRY_SECONDS}${RATE_LIMIT_TEXT_SUFFIX}`);
    }
    const page = pages[served];
    if (page === undefined) throw new Error('No page left in the fake server');
    served += 1;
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
  return { fetcher, brain: createFakeBrainConnection({ answerTextOf }) };
}
