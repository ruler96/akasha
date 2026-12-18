import { describe, expect, it } from 'vitest';
import { SERVER_DETAIL_MAX_CHARACTERS } from './constants';
import { assertAnswered, callToolText, type Fetcher } from './protocol-client';
import type { Session } from './session';

const SERVER_ERROR = 500;
const PREFIX = 'Server answered 500: ';
const OWNER_ID = 'b592fc06-ec88-4094-9b33-d1849f182912';
const ACCESS_TOKEN = `${OWNER_ID}:fAl-NmXIgFaYmdCs:Fzfwr8ZMswsHwj-tasKh4BFP5TV2cVoT`;
const SHORT_OWNER_TOKEN = 'owner-7:fAl-NmXIgFaYmdCs:Fzfwr8ZMswsHwj-tasKh4BFP5TV2cVoT';
const SESSION: Session = { serverUrl: 'http://localhost:8787/mcp', token: 'unused' };

async function failureOf({ body }: { body: string }): Promise<string> {
  try {
    await assertAnswered({ response: new Response(body, { status: SERVER_ERROR }) });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no error';
}

describe('assertAnswered', () => {
  it('passes an answered response through without reading it', async () => {
    await expect(assertAnswered({ response: new Response('{}', { status: 200 }) })).resolves.toBeUndefined();
  });

  it('names the status alone when the server sent no body', async () => {
    expect(await failureOf({ body: '' })).toBe('Server answered 500');
  });

  it('carries the server message on one line', async () => {
    expect(await failureOf({ body: 'media type\n   is not accepted' })).toBe(`${PREFIX}media type is not accepted`);
  });

  it('bounds a long server message', async () => {
    const message = await failureOf({ body: 'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS * 3) });
    expect(message).toBe(`${PREFIX}${'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS)}`);
  });

  it('never echoes a bearer token or an access token the server sent back', async () => {
    const message = await failureOf({ body: `refused Bearer ${ACCESS_TOKEN} and ${ACCESS_TOKEN}` });
    expect(message).toBe(`${PREFIX}refused [redacted] and [redacted]`);
    expect(message).not.toContain(ACCESS_TOKEN);
  });
});

describe('callToolText', () => {
  function toolErrorFetcher({ text }: { text: string }): Fetcher {
    return async () => Response.json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text }] } });
  }

  async function toolFailureOf({ text }: { text: string }): Promise<string> {
    try {
      await callToolText({ session: SESSION, fetcher: toolErrorFetcher({ text }), name: 'search', toolArguments: {} });
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return 'no error';
  }

  it('redacts a token of any owner id in a tool error, not only a UUID one', async () => {
    const message = await toolFailureOf({ text: `refused ${SHORT_OWNER_TOKEN}` });
    expect(message).toBe('refused [redacted]');
    expect(message).not.toContain(SHORT_OWNER_TOKEN);
  });

  it('redacts a bearer token in a tool error', async () => {
    expect(await toolFailureOf({ text: `refused Bearer ${ACCESS_TOKEN}` })).toBe('refused [redacted]');
  });

  it('bounds a long tool error the same way as a server error', async () => {
    const message = await toolFailureOf({ text: 'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS * 3) });
    expect(message).toBe('x'.repeat(SERVER_DETAIL_MAX_CHARACTERS));
  });
});
