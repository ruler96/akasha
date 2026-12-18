import { describe, expect, it } from 'vitest';
import { SERVER_DETAIL_MAX_CHARACTERS } from './constants';
import { assertAnswered } from './protocol-client';

const SERVER_ERROR = 500;
const PREFIX = 'Server answered 500: ';
const OWNER_ID = 'b592fc06-ec88-4094-9b33-d1849f182912';
const ACCESS_TOKEN = `${OWNER_ID}:fAl-NmXIgFaYmdCs:Fzfwr8ZMswsHwj-tasKh4BFP5TV2cVoT`;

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
