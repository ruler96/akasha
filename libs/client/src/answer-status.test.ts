import { AuthenticationExpiredError, HTTP_UNAUTHORIZED_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { PROVIDER_OVERSIZED_MESSAGE } from './constants';
import { assertAnswered, bodyTextOf, jsonOf, protocolAnswerOf } from './answer-status';

const OVERSIZED_CAP_BYTES = 4;

describe('assertAnswered', () => {
  it('lets an ok answer through', async () => {
    await expect(assertAnswered({ response: new Response('fine') })).resolves.toBeUndefined();
  });

  it('reports the status with the server detail', async () => {
    await expect(assertAnswered({ response: new Response('no such box', { status: 404 }) })).rejects.toThrow(
      'Server answered 404: no such box',
    );
  });

  it('reports only the status when the answer has no detail', async () => {
    await expect(assertAnswered({ response: new Response(null, { status: 500 }) })).rejects.toThrow('Server answered 500');
  });

  it('reports an expired authentication on unauthorized', async () => {
    await expect(assertAnswered({ response: new Response('', { status: HTTP_UNAUTHORIZED_STATUS_CODE }) })).rejects.toThrow(
      AuthenticationExpiredError,
    );
  });
});

describe('bodyTextOf', () => {
  it('reads the body text', async () => {
    expect(await bodyTextOf({ response: new Response('hello') })).toBe('hello');
  });

  it('reads an empty text when there is no body', async () => {
    expect(await bodyTextOf({ response: new Response(null) })).toBe('');
  });

  it('refuses a body over the cap', async () => {
    await expect(
      bodyTextOf({ response: new Response('x'.repeat(OVERSIZED_CAP_BYTES + 1)), maxBytes: OVERSIZED_CAP_BYTES }),
    ).rejects.toThrow(PROVIDER_OVERSIZED_MESSAGE);
  });
});

describe('jsonOf', () => {
  it('parses the body as JSON', async () => {
    expect(await jsonOf({ response: Response.json({ ok: true }) })).toEqual({ ok: true });
  });
});

describe('protocolAnswerOf', () => {
  it('parses a JSON body', async () => {
    expect(await protocolAnswerOf({ response: Response.json({ result: 1 }) })).toEqual({ result: 1 });
  });

  it('refuses an unanswered request before parsing', async () => {
    await expect(protocolAnswerOf({ response: new Response('boom', { status: 500 }) })).rejects.toThrow('Server answered 500: boom');
  });
});
