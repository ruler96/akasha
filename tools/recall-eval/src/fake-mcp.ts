import { containsTerm, normalizeText, Tool } from '@akasha/core';
import { TAG_LINE_END, TOKEN_ROUTE, UNTRUSTED_CLOSING_TAG, UNTRUSTED_NOTICE, UNTRUSTED_OPENING_TAG } from '@akasha/cli/src/auth-constants';
import type { Fetcher } from '@akasha/cli/src/protocol-client';

export const FAKE_ORIGIN = 'https://akasha.example';
export const FAKE_CLIENT_IDENTIFIER = 'client-1';
export const FAKE_PAGE_CHARACTERS = 40;
const ACCESS_LIFETIME_SECONDS = 900;
const UNAUTHORIZED_STATUS = 401;
const BAD_REQUEST_STATUS = 400;
const STALE_ACCESS_TOKEN = 'stale';

export type FakeSource = { sourceId: string; title: string; text: string };

export type FakeMcpCall = { tool: string; args: Record<string, unknown>; authorization: string | null };

export type FakeMcp = {
  fetcher: Fetcher;
  calls: FakeMcpCall[];
  refreshes: { refreshToken: string }[];
  latestRefreshToken: () => string;
  invalidateAccessToken: () => void;
};

function wrapped({ tool, content }: { tool: string; content: string }): string {
  return [UNTRUSTED_NOTICE, `${UNTRUSTED_OPENING_TAG} tool="${tool}"${TAG_LINE_END}${content}\n${UNTRUSTED_CLOSING_TAG}`].join('\n');
}

function protocolResponse({ result }: { result: unknown }): Response {
  return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result })}\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

function textResult({ text, isError = false }: { text: string; isError?: boolean }): Response {
  return protocolResponse({ result: { isError, content: [{ type: 'text', text }] } });
}

function stringsOf({ value }: { value: unknown }): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function createFakeMcp({
  sources,
  isCompact = false,
  initialRefreshToken = 'refresh-0',
  blindTerms = [],
}: {
  sources: FakeSource[];
  isCompact?: boolean;
  initialRefreshToken?: string;
  blindTerms?: string[];
}): FakeMcp {
  const calls: FakeMcpCall[] = [];
  const refreshes: FakeMcp['refreshes'] = [];
  let generation = 0;
  let refreshToken = initialRefreshToken;
  let accessToken = STALE_ACCESS_TOKEN;

  function search({ terms, limit }: { terms: string[]; limit: number }): string {
    const matching = sources
      .filter((source) =>
        terms.every((term) => !blindTerms.includes(term) && containsTerm({ normalizedText: normalizeText({ text: source.text }), term })),
      )
      .slice(0, limit);
    if (isCompact) {
      const lines = matching.flatMap((source) => [`${source.sourceId} · box · 2026-01-01 · ${source.title}`, `  excerpt: hit`]);
      return wrapped({
        tool: Tool.Search,
        content: [...lines, `-- ${matching.length} hits in ${matching.length} sources (all_terms, relevance).`].join('\n'),
      });
    }
    return wrapped({
      tool: Tool.Search,
      content: JSON.stringify({
        strategy: 'all_terms',
        sources: matching.map((source) => ({ sourceId: source.sourceId, title: source.title, hits: [] })),
      }),
    });
  }

  function readSource({ sourceId, offset, limit }: { sourceId: string; offset: number; limit: number }): Response {
    const source = sources.find((candidate) => candidate.sourceId === sourceId);
    if (source === undefined) return textResult({ text: 'Source not found', isError: true });
    const pageSize = Math.min(limit, FAKE_PAGE_CHARACTERS);
    const end = Math.min(offset + pageSize, source.text.length);
    const page = {
      sourceId,
      text: source.text.slice(offset, end),
      offset,
      length: source.text.length,
      nextOffset: end < source.text.length ? end : null,
    };
    return textResult({ text: wrapped({ tool: Tool.ReadSource, content: JSON.stringify(page) }) });
  }

  function token({ form }: { form: URLSearchParams }): Response {
    const presented = form.get('refresh_token');
    if (presented !== refreshToken || form.get('client_id') !== FAKE_CLIENT_IDENTIFIER)
      return Response.json({ error: 'invalid_grant' }, { status: BAD_REQUEST_STATUS });
    refreshes.push({ refreshToken: presented });
    generation += 1;
    refreshToken = `refresh-${generation}`;
    accessToken = `access-${generation}`;
    return Response.json({ access_token: accessToken, refresh_token: refreshToken, expires_in: ACCESS_LIFETIME_SECONDS });
  }

  const fetcher: Fetcher = async (input, init) => {
    if (String(input).endsWith(TOKEN_ROUTE)) return token({ form: new URLSearchParams(String(init?.body)) });
    const authorization = new Headers(init?.headers).get('authorization');
    if (authorization !== `Bearer ${accessToken}`) return new Response('unauthorized', { status: UNAUTHORIZED_STATUS });
    const request = JSON.parse(String(init?.body)) as { method: string; params: { name?: string; arguments?: Record<string, unknown> } };
    if (request.method === 'tools/list') return protocolResponse({ result: { tools: [{ name: Tool.Search }, { name: Tool.ReadSource }] } });
    const args = request.params.arguments;
    if (request.params.name === undefined || args === undefined) throw new Error('Fake server got a malformed call');
    calls.push({ tool: request.params.name, args, authorization });
    if (request.params.name === Tool.Search) {
      return textResult({ text: search({ terms: stringsOf({ value: args.terms }), limit: Number(args.limit) }) });
    }
    return readSource({ sourceId: String(args.sourceId), offset: Number(args.offset), limit: Number(args.limit) });
  };

  return {
    fetcher,
    calls,
    refreshes,
    latestRefreshToken: () => refreshToken,
    invalidateAccessToken: () => {
      accessToken = STALE_ACCESS_TOKEN;
    },
  };
}
