import { describe, expect, it } from 'vitest';
import { failedOutcomeOf, isFailedOutcome, okOutcomeOf, PreparationOutcomeKind } from './media-preparation-port';
import { ProviderFailureKind } from './provider-failure';

describe('the media preparation outcome', () => {
  it('carries the value of a successful call', () => {
    const outcome = okOutcomeOf({ value: { receivedBytes: 3 } });
    expect(outcome).toEqual({ kind: PreparationOutcomeKind.Ok, value: { receivedBytes: 3 } });
    expect(isFailedOutcome({ outcome })).toBe(false);
  });

  it('carries the shared failure kind and a reason for a failed call, without throwing', () => {
    const outcome = failedOutcomeOf({ failure: ProviderFailureKind.Malformed, reason: 'status body is not in the contract' });
    expect(outcome).toEqual({
      kind: PreparationOutcomeKind.Failed,
      failure: ProviderFailureKind.Malformed,
      reason: 'status body is not in the contract',
    });
    expect(isFailedOutcome({ outcome })).toBe(true);
  });
});
