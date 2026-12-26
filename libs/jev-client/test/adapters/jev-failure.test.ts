import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  ProviderFailureKind,
} from '@akasha/core';
import { failureKindOfError, failureKindOfStatus } from '../../src/adapters/jev-failure';
import { JevResponseOversizedError, TypeSafeStatusError } from '../../src/adapters/typesafe';

describe('failureKindOfStatus', () => {
  it.each([301, 302, 307])('maps a redirect answer %i to ProviderDown, never to a decision', (status) => {
    expect(failureKindOfStatus({ status })).toBe(ProviderFailureKind.ProviderDown);
  });

  it('maps each status to its failure kind', () => {
    expect(failureKindOfStatus({ status: HTTP_UNAUTHORIZED_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_FORBIDDEN_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_BAD_REQUEST_STATUS_CODE })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfStatus({ status: HTTP_REQUEST_TIMEOUT_STATUS_CODE })).toBe(ProviderFailureKind.Timeout);
    expect(failureKindOfStatus({ status: HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfStatus({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE })).toBe(ProviderFailureKind.RateLimited);
    expect(failureKindOfStatus({ status: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE })).toBe(ProviderFailureKind.ProviderDown);
  });
});

describe('failureKindOfError', () => {
  it('maps a response over the cap to Oversized', () => {
    expect(failureKindOfError({ error: new JevResponseOversizedError() })).toBe(ProviderFailureKind.Oversized);
  });

  it('maps a status error through its status', () => {
    expect(
      failureKindOfError({
        error: new TypeSafeStatusError({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, detail: null, retryAfterMilliseconds: null }),
      }),
    ).toBe(ProviderFailureKind.RateLimited);
  });

  it('maps an unreachable provider to Network and a malformed answer to Malformed', () => {
    expect(failureKindOfError({ error: new TypeError('fetch failed') })).toBe(ProviderFailureKind.Network);
    expect(failureKindOfError({ error: new SyntaxError('Unexpected token') })).toBe(ProviderFailureKind.Malformed);
  });

  it('maps any other error to Rejected', () => {
    expect(failureKindOfError({ error: new Error('unknown') })).toBe(ProviderFailureKind.Rejected);
  });
});
