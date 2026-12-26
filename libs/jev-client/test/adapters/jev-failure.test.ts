import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { HTTP_TOO_MANY_REQUESTS_STATUS_CODE, VerificationFaultCause } from '@akasha/core';
import { faultOf } from '../../src/adapters/jev-failure';
import { JevResponseOversizedError, TypeSafeStatusError } from '../../src/adapters/typesafe';

describe('faultOf', () => {
  it('reports a response over the cap as oversized', () => {
    expect(faultOf({ error: new JevResponseOversizedError() })).toEqual({ cause: VerificationFaultCause.Oversized });
  });

  it('reports a status error with its raw status, detail and retry hint', () => {
    expect(
      faultOf({
        error: new TypeSafeStatusError({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, detail: 'slow', retryAfterMilliseconds: 1500 }),
      }),
    ).toMatchObject({
      cause: VerificationFaultCause.Status,
      status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
      detail: 'slow',
      retryAfterMilliseconds: 1500,
    });
  });

  it('reports an unreachable provider as network and a malformed answer as malformed', () => {
    expect(faultOf({ error: new TypeError('fetch failed') })).toEqual({ cause: VerificationFaultCause.Network });
    expect(faultOf({ error: new SyntaxError('Unexpected token') })).toEqual({ cause: VerificationFaultCause.Malformed });
    expect(faultOf({ error: new ZodError([]) })).toEqual({ cause: VerificationFaultCause.Malformed });
  });

  it('reports any other error as unknown', () => {
    expect(faultOf({ error: new Error('unknown') })).toEqual({ cause: VerificationFaultCause.Unknown });
  });
});
