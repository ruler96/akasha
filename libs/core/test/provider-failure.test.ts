import { describe, expect, it } from 'vitest';
import { FailureDisposition, ProviderConsumer, ProviderFailureKind, dispositionOf } from '../src/provider-failure';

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
});

describe('dispositionOf for verification', () => {
  const verification = (kind: ProviderFailureKind) => dispositionOf({ consumer: ProviderConsumer.Verification, kind });

  it('fails configuration permanently', () => {
    expect(verification(ProviderFailureKind.NotConfigured)).toBe(FailureDisposition.Permanent);
    expect(verification(ProviderFailureKind.Unauthorized)).toBe(FailureDisposition.Permanent);
  });

  it('retries transient kinds and malformed output until the attempts run out', () => {
    expect(verification(ProviderFailureKind.RateLimited)).toBe(FailureDisposition.Retry);
    expect(verification(ProviderFailureKind.ProviderDown)).toBe(FailureDisposition.Retry);
    expect(verification(ProviderFailureKind.Timeout)).toBe(FailureDisposition.Retry);
    expect(verification(ProviderFailureKind.Network)).toBe(FailureDisposition.Retry);
    expect(verification(ProviderFailureKind.Malformed)).toBe(FailureDisposition.Retry);
  });

  it('waits for the spend cap and the daily quota instead of skipping verification', () => {
    expect(verification(ProviderFailureKind.BudgetExhausted)).toBe(FailureDisposition.Defer);
    expect(verification(ProviderFailureKind.QuotaExhausted)).toBe(FailureDisposition.Defer);
  });

  it('stores the source unverified for a rejected, oversized or truncated answer', () => {
    expect(verification(ProviderFailureKind.Rejected)).toBe(FailureDisposition.Degrade);
    expect(verification(ProviderFailureKind.Oversized)).toBe(FailureDisposition.Degrade);
    expect(verification(ProviderFailureKind.Truncated)).toBe(FailureDisposition.Degrade);
  });
});

describe('dispositionOf for extraction', () => {
  it('retries transient kinds, defers quota and budget, and fails the rest', () => {
    const extraction = (kind: ProviderFailureKind) => dispositionOf({ consumer: ProviderConsumer.Extraction, kind });
    expect(extraction(ProviderFailureKind.RateLimited)).toBe(FailureDisposition.Retry);
    expect(extraction(ProviderFailureKind.ProviderDown)).toBe(FailureDisposition.Retry);
    expect(extraction(ProviderFailureKind.Timeout)).toBe(FailureDisposition.Retry);
    expect(extraction(ProviderFailureKind.Network)).toBe(FailureDisposition.Retry);
    expect(extraction(ProviderFailureKind.Malformed)).toBe(FailureDisposition.Retry);
    expect(extraction(ProviderFailureKind.QuotaExhausted)).toBe(FailureDisposition.Defer);
    expect(extraction(ProviderFailureKind.BudgetExhausted)).toBe(FailureDisposition.Defer);
    expect(extraction(ProviderFailureKind.Rejected)).toBe(FailureDisposition.Permanent);
    expect(extraction(ProviderFailureKind.Oversized)).toBe(FailureDisposition.Permanent);
    expect(extraction(ProviderFailureKind.NotConfigured)).toBe(FailureDisposition.Permanent);
  });
});

describe('dispositionOf for embedding', () => {
  it('degrades runtime failures so lexical search still answers, defers a spend cap, and fails configuration permanently', () => {
    const embedding = (kind: ProviderFailureKind) => dispositionOf({ consumer: ProviderConsumer.Embedding, kind });
    expect(embedding(ProviderFailureKind.Timeout)).toBe(FailureDisposition.Degrade);
    expect(embedding(ProviderFailureKind.BudgetExhausted)).toBe(FailureDisposition.Defer);
    expect(embedding(ProviderFailureKind.NotConfigured)).toBe(FailureDisposition.Permanent);
  });
});
