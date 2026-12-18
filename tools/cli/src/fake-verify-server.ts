import type { Fetcher } from './protocol-client';

export type FakeVerifyRequest = { boxSlug: string; dryRun: boolean; includeUnrecorded: boolean; cursor: string | null; maxSources: number };

export type FakeVerifyServer = { fetcher: Fetcher; requests: FakeVerifyRequest[] };

type FakePage = { sources: number; nextCursor: string | null };

const TOO_MANY_REQUESTS = 429;
const COST_PER_SOURCE_USD = 0.001;
export const RATE_LIMIT_RETRY_SECONDS = 2;
export const RATE_LIMIT_TEXT_PREFIX = 'Verification rate limit reached; try again in ';
export const RATE_LIMIT_TEXT_SUFFIX = ' seconds';

export function createFakeVerifyServer({
  pages,
  rateLimitedCalls = 0,
  refusedCalls = [],
}: {
  pages: FakePage[];
  rateLimitedCalls?: number;
  refusedCalls?: number[];
}): FakeVerifyServer {
  let answered = 0;
  let calls = 0;
  let served = 0;
  const requests: FakeVerifyRequest[] = [];
  const fetcher: Fetcher = async (_input, init) => {
    answered += 1;
    if (answered <= rateLimitedCalls) return new Response('slow down', { status: TOO_MANY_REQUESTS, headers: { 'retry-after': '1' } });
    calls += 1;
    const { params } = JSON.parse(String(init?.body)) as { params: { arguments: Record<string, unknown> } };
    const { boxSlug, dryRun, includeUnrecorded, cursor, maxSources } = params.arguments;
    requests.push({
      boxSlug: String(boxSlug),
      dryRun: dryRun === true,
      includeUnrecorded: includeUnrecorded === true,
      cursor: typeof cursor === 'string' ? cursor : null,
      maxSources: Number(maxSources),
    });
    if (refusedCalls.includes(calls)) {
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          isError: true,
          content: [{ type: 'text', text: `${RATE_LIMIT_TEXT_PREFIX}${RATE_LIMIT_RETRY_SECONDS}${RATE_LIMIT_TEXT_SUFFIX}` }],
        },
      });
    }
    const page = pages[served];
    if (page === undefined) throw new Error('No page left in the fake server');
    served += 1;
    const isDryRun = dryRun === true;
    const payload = {
      dryRun: isDryRun,
      sources: page.sources,
      verified: isDryRun ? 0 : page.sources,
      unavailable: 0,
      estimatedUsd: isDryRun ? page.sources * COST_PER_SOURCE_USD : 0,
      nextCursor: page.nextCursor,
    };
    return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text: JSON.stringify(payload) }] } });
  };
  return { fetcher, requests };
}
