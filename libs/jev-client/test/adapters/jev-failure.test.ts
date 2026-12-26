import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { HTTP_TOO_MANY_REQUESTS_STATUS_CODE, ProviderFailureKind, failureKindOfFault } from '@akasha/core';
import { faultOf } from '../../src/adapters/jev-failure';
import { JevResponseOversizedError, TypeSafeStatusError } from '../../src/adapters/typesafe';

describe('the failure kind of a TypeSafe fault', () => {
  it('maps a response over the cap to Oversized', () => {
    expect(failureKindOfFault({ fault: faultOf({ error: new JevResponseOversizedError() }) })).toBe(ProviderFailureKind.Oversized);
  });

  it('maps a status error through its status', () => {
    expect(
      failureKindOfFault({
        fault: faultOf({
          error: new TypeSafeStatusError({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, detail: null, retryAfterMilliseconds: null }),
        }),
      }),
    ).toBe(ProviderFailureKind.RateLimited);
  });

  it('maps an unreachable provider to Network and a malformed answer to Malformed', () => {
    expect(failureKindOfFault({ fault: faultOf({ error: new TypeError('fetch failed') }) })).toBe(ProviderFailureKind.Network);
    expect(failureKindOfFault({ fault: faultOf({ error: new SyntaxError('Unexpected token') }) })).toBe(ProviderFailureKind.Malformed);
  });

  it('maps any other error to Rejected', () => {
    expect(failureKindOfFault({ fault: faultOf({ error: new Error('unknown') }) })).toBe(ProviderFailureKind.Rejected);
  });
});
