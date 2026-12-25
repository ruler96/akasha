import { createTestExecutionContext, testEnvironment } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import worker from '../src';
import { AUTHORIZE_ROUTE, REGISTER_ROUTE, TOKEN_ROUTE } from '../src/constants';
import { HttpHeader, HttpMethod, HttpStatus } from '../src/enums';
import { ORIGIN_ADDRESS } from './client';

const ADDRESS = '203.0.113.9';

function envWithFailing({ name }: { name: 'AUTHORIZE_LIMITER' | 'REGISTER_LIMITER' | 'TOKEN_LIMITER' }): Cloudflare.Env {
  const failing = { limit: () => Promise.reject(new Error('limiter down')) };
  return { ...testEnvironment, [name]: failing };
}

function requestTo({ route, method }: { route: string; method: HttpMethod }): Request {
  return new Request(`${ORIGIN_ADDRESS}${route}`, { method, headers: { [HttpHeader.ClientAddress]: ADDRESS } });
}

describe('a rate limiter that fails', () => {
  it.each([
    ['authorize', AUTHORIZE_ROUTE, HttpMethod.Get, 'AUTHORIZE_LIMITER'],
    ['register', REGISTER_ROUTE, HttpMethod.Post, 'REGISTER_LIMITER'],
    ['token', TOKEN_ROUTE, HttpMethod.Post, 'TOKEN_LIMITER'],
  ] as const)('answers 503 on %s and does not fail the worker', async (_label, route, method, limiterName) => {
    const response = await worker.fetch(requestTo({ route, method }), envWithFailing({ name: limiterName }), createTestExecutionContext());
    expect(response.status).toBe(HttpStatus.ServiceUnavailable);
  });
});
