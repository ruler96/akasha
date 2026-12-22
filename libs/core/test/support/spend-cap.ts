import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '../../src/clock';
import { EmbedOutcomeKind, type Embedder } from '../../src/embedder';
import { FailureDisposition, ProviderConsumer, ProviderFailureKind, dispositionOf } from '../../src/provider-failure';
import { dayOf, withEmbeddingSpendCap, withSpendCap, type SpendCap, type SpendLedger } from '../../src/spend-ledger';
import { VerificationLanguage } from '../../src/verification-language';
import { VerificationVerdictStatus, type Verifier } from '../../src/verifier-port';

const CONTRACT_PROVIDER = 'contract-provider';
const CONTRACT_MILLISECONDS = Date.UTC(2026, 11, 22, 12);
const CAP_USD = 1;
const TEXT = 'texto';
const TEXTS = [TEXT];

export function describeSpendLedgerContract({ name, createLedger }: { name: string; createLedger: () => SpendLedger }): void {
  describe(`${name} honours the SpendLedger contract`, () => {
    const day = dayOf({ milliseconds: CONTRACT_MILLISECONDS });

    it('starts every provider and day at zero', async () => {
      expect(await createLedger().spentOn({ provider: CONTRACT_PROVIDER, day })).toBe(0);
    });

    it('accumulates what is recorded for one provider and day, and nothing elsewhere', async () => {
      const ledger = createLedger();
      await ledger.record({ provider: CONTRACT_PROVIDER, day, costUsd: 0.25 });
      await ledger.record({ provider: CONTRACT_PROVIDER, day, costUsd: 0.5 });
      expect(await ledger.spentOn({ provider: CONTRACT_PROVIDER, day })).toBeCloseTo(0.75, 10);
      expect(await ledger.spentOn({ provider: CONTRACT_PROVIDER, day: '2026-12-23' })).toBe(0);
    });
  });
}

async function cappedSpend(createLedger: () => SpendLedger): Promise<{ ledger: SpendLedger; spend: SpendCap }> {
  const ledger = createLedger();
  const clock: Clock = { now: () => CONTRACT_MILLISECONDS };
  await ledger.record({ provider: CONTRACT_PROVIDER, day: dayOf({ milliseconds: CONTRACT_MILLISECONDS }), costUsd: CAP_USD });
  return { ledger, spend: { ledger, provider: CONTRACT_PROVIDER, capUsd: CAP_USD, clock } };
}

export function describeSpendCapContract({ createLedger }: { createLedger: () => SpendLedger }): void {
  describe('spend cap contract', () => {
    it('the embedding cap answers a BudgetExhausted failure at the cap, without calling the provider or charging the ledger', async () => {
      const { ledger, spend } = await cappedSpend(createLedger);
      const record = vi.spyOn(ledger, 'record');
      const embed = vi.fn<Embedder['embed']>();
      const embedder: Embedder = { model: 'contract', dimension: 1, embed };
      const answer = await withEmbeddingSpendCap({ embedder, spend }).embed({ texts: TEXTS });
      expect(answer).toEqual({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.BudgetExhausted });
      expect(embed).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
      expect(dispositionOf({ consumer: ProviderConsumer.Embedding, kind: ProviderFailureKind.BudgetExhausted })).toBe(
        FailureDisposition.Defer,
      );
    });

    it('the verification cap answers a BudgetExhausted failure at the cap, without calling the provider or charging the ledger', async () => {
      const { ledger, spend } = await cappedSpend(createLedger);
      const record = vi.spyOn(ledger, 'record');
      const verify = vi.fn<Verifier['verify']>();
      const verifier: Verifier = { verify, estimateCostUsd: () => 0 };
      const verdict = await withSpendCap({ verifier, spend }).verify({ text: TEXT, language: VerificationLanguage.Portuguese });
      expect(verdict).toEqual({
        status: VerificationVerdictStatus.Failed,
        failureKind: ProviderFailureKind.BudgetExhausted,
        detail: null,
        retryAfterMilliseconds: null,
      });
      expect(verify).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
      expect(dispositionOf({ consumer: ProviderConsumer.Verification, kind: ProviderFailureKind.BudgetExhausted })).toBe(
        FailureDisposition.Defer,
      );
    });
  });
}
