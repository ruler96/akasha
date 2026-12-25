import { describe, expect, it } from 'vitest';
import { createGateway } from './gateway';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';

import { staticTokenSource } from './token-source';
import type { Fetcher } from '@akasha/client';

const FAKE_ORIGIN = 'https://akasha.example';
const SERVER_ERROR = 500;

function failingFetcher(): Fetcher {
  return async () =>
    new Response(JSON.stringify({ error: 'boom' }), { status: SERVER_ERROR, headers: { 'content-type': 'application/json' } });
}

describe('createGateway', () => {
  it('refuses a server answer that is not ok instead of returning its body', async () => {
    const gateway = createGateway({
      origin: FAKE_ORIGIN,
      tokenSource: staticTokenSource({ token: 'token' }),
      fetcher: failingFetcher(),
      readAnswer: fakeAnswerReader,
    });
    await expect(gateway.listTools()).rejects.toThrow('Server answered 500');
  });
});
