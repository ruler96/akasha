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
  it('fails configuration permanently and stores the source unverified for every runtime failure', () => {
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.NotConfigured })).toBe(
      FailureDisposition.Permanent,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.Unauthorized })).toBe(
      FailureDisposition.Permanent,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.Rejected })).toBe(
      FailureDisposition.Degrade,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.Malformed })).toBe(
      FailureDisposition.Degrade,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.Oversized })).toBe(
      FailureDisposition.Degrade,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.RateLimited })).toBe(
      FailureDisposition.Degrade,
    );
    expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.BudgetExhausted })).toBe(
      FailureDisposition.Degrade,
    );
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
  it('degrades runtime failures so lexical search still answers, and fails configuration permanently', () => {
    const embedding = (kind: ProviderFailureKind) => dispositionOf({ consumer: ProviderConsumer.Embedding, kind });
    expect(embedding(ProviderFailureKind.Timeout)).toBe(FailureDisposition.Degrade);
    expect(embedding(ProviderFailureKind.BudgetExhausted)).toBe(FailureDisposition.Degrade);
    expect(embedding(ProviderFailureKind.NotConfigured)).toBe(FailureDisposition.Permanent);
  });
});
