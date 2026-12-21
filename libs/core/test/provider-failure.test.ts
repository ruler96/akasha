import { describe, expect, it } from 'vitest';
import { FailureDisposition, ProviderFailureKind, dispositionOf } from '../src/provider-failure';

describe('ProviderFailureKind', () => {
  it('names every failure class the ports return', () => {
    expect(Object.values(ProviderFailureKind)).toEqual([
      'NotConfigured',
      'Unauthorized',
      'Rejected',
      'RateLimited',
      'ProviderDown',
      'Timeout',
      'Network',
      'Oversized',
      'Malformed',
      'Truncated',
      'QuotaExhausted',
      'BudgetExhausted',
    ]);
  });

  it('retries transient kinds and defers budget exhaustion', () => {
    expect(dispositionOf({ kind: ProviderFailureKind.RateLimited })).toBe(FailureDisposition.Retry);
    expect(dispositionOf({ kind: ProviderFailureKind.ProviderDown })).toBe(FailureDisposition.Retry);
    expect(dispositionOf({ kind: ProviderFailureKind.Timeout })).toBe(FailureDisposition.Retry);
    expect(dispositionOf({ kind: ProviderFailureKind.Network })).toBe(FailureDisposition.Retry);
    expect(dispositionOf({ kind: ProviderFailureKind.BudgetExhausted })).toBe(FailureDisposition.Defer);
  });

  it('makes every other kind permanent', () => {
    expect(dispositionOf({ kind: ProviderFailureKind.Unauthorized })).toBe(FailureDisposition.Permanent);
    expect(dispositionOf({ kind: ProviderFailureKind.NotConfigured })).toBe(FailureDisposition.Permanent);
    expect(dispositionOf({ kind: ProviderFailureKind.Oversized })).toBe(FailureDisposition.Permanent);
  });
});
