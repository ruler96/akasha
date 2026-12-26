import { describe, expect, it } from 'vitest';
import { EDGE_RESPONSE_JSON_SCHEMA, EdgeCompletionReplyKind } from '@akasha/core';
import { openRouterEdgeCompletionOf } from './openrouter-edge-extractor-adapter';
import { OPENROUTER_CHAT_COMPLETIONS_PATH, OPENROUTER_EDGE_MODEL } from './constants';
import { fakeFetchOf, OPENROUTER_TEST_API_KEY, OPENROUTER_TEST_BASE_URL } from '../../test/adapters/openrouter-test-responses';

const REQUEST = { instructions: 'instrucoes', text: 'texto', responseSchema: EDGE_RESPONSE_JSON_SCHEMA, maxTokens: 64 };

function completionOver({ fetcher }: { fetcher: typeof fetch }) {
  return openRouterEdgeCompletionOf({ apiKey: OPENROUTER_TEST_API_KEY, baseUrl: OPENROUTER_TEST_BASE_URL, fetcher });
}

describe('the OpenRouter edge completion', () => {
  it('names the pinned model', () => {
    expect(completionOver({ fetcher: fetch }).model).toBe(OPENROUTER_EDGE_MODEL);
  });

  it('returns the status and the raw body without reading them', async () => {
    const { fetcher, requests } = fakeFetchOf({ respond: () => new Response('not json', { status: 503 }) });
    const reply = await completionOver({ fetcher }).complete(REQUEST);
    expect(reply).toEqual({ kind: EdgeCompletionReplyKind.Answered, status: 503, text: 'not json' });
    expect(requests.map((request) => request.url)).toEqual([`${OPENROUTER_TEST_BASE_URL}${OPENROUTER_CHAT_COMPLETIONS_PATH}`]);
  });

  it('sends the token limit the caller asks for, with the instructions and the text as messages', async () => {
    const { fetcher, requests } = fakeFetchOf({ respond: () => new Response('{}') });
    await completionOver({ fetcher }).complete(REQUEST);
    const body = JSON.parse(String(requests[0]?.init.body));
    expect(body.max_tokens).toBe(REQUEST.maxTokens);
    expect(body.messages).toEqual([
      { role: 'system', content: REQUEST.instructions },
      { role: 'user', content: REQUEST.text },
    ]);
  });

  it('reports a timeout and any other network failure as unreachable', async () => {
    const timeout = (async () => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    }) as typeof fetch;
    const network = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    expect(await completionOver({ fetcher: timeout }).complete(REQUEST)).toEqual({
      kind: EdgeCompletionReplyKind.Unreachable,
      timedOut: true,
    });
    expect(await completionOver({ fetcher: network }).complete(REQUEST)).toEqual({
      kind: EdgeCompletionReplyKind.Unreachable,
      timedOut: false,
    });
  });
});
