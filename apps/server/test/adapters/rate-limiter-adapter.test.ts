import { describe, expect, it } from 'vitest';
import { HttpHeader } from '../../src/enums';
import { RateLimiterUnavailableError } from '@akasha/core';
import { bindingLimiterOf } from '../../src/adapters/rate-limiter-adapter';
import { isOwnerRateLimited, isRateLimited } from '../../src/request-guards';

const ADDRESS = '203.0.113.7';

function bindingAnswering({ success }: { success: boolean }): RateLimit {
  return { limit: () => Promise.resolve({ success }) } as unknown as RateLimit;
}

function failingBinding(): RateLimit {
  return { limit: () => Promise.reject(new Error('limiter down')) } as unknown as RateLimit;
}

function requestFrom({ address }: { address: string }): Request {
  return new Request('http://localhost/token', { headers: { [HttpHeader.ClientAddress]: address } });
}

describe('bindingLimiterOf', () => {
  it('reports an address the binding refuses as limited', async () => {
    const limiter = bindingLimiterOf({ binding: bindingAnswering({ success: false }) });
    expect(await isRateLimited({ limiter, request: requestFrom({ address: ADDRESS }) })).toBe(true);
  });

  it('lets an address the binding admits through', async () => {
    const limiter = bindingLimiterOf({ binding: bindingAnswering({ success: true }) });
    expect(await isRateLimited({ limiter, request: requestFrom({ address: ADDRESS }) })).toBe(false);
  });

  it('refuses a request with no client address', async () => {
    const limiter = bindingLimiterOf({ binding: bindingAnswering({ success: true }) });
    expect(await isRateLimited({ limiter, request: new Request('http://localhost/token') })).toBe(true);
  });

  it('gives RateLimiterUnavailableError when the binding fails, for an address and for an owner', async () => {
    const limiter = bindingLimiterOf({ binding: failingBinding() });
    await expect(isRateLimited({ limiter, request: requestFrom({ address: ADDRESS }) })).rejects.toBeInstanceOf(
      RateLimiterUnavailableError,
    );
    await expect(isOwnerRateLimited({ limiter, ownerId: 'owner-1' })).rejects.toBeInstanceOf(RateLimiterUnavailableError);
  });
});

describe('a limiter binding that is not configured', () => {
  it('is unavailable, so the request fails closed', async () => {
    const limiter = bindingLimiterOf({ binding: undefined });
    await expect(limiter.limit({ key: ADDRESS })).rejects.toBeInstanceOf(RateLimiterUnavailableError);
  });
});
