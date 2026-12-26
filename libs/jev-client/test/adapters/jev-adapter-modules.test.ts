import { describe, expect, it } from 'vitest';
import { Domain, ProviderFailureKind, Sensitivity, failureKindOfFault, verificationDecisionOf, verifyCostEstimatorOf } from '@akasha/core';
import { JEV_INPUT_PRICE_PER_MILLION_USD } from '../../src/adapters/constants';
import { answerFactsOf, domainQuestionId } from '../../src/adapters/jev';
import { faultOf } from '../../src/adapters/jev-failure';
import { TypeSafeStatusError } from '../../src/adapters/typesafe';

describe('Jev adapter modules', () => {
  it('decides the domains above the threshold', () => {
    const answers = {
      ...Object.fromEntries(
        Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: domain === Domain.Health ? 0.9 : 0.1 }]),
      ),
      sensitivity: { type: 'choice', choice: Sensitivity.Personal, probabilities: { public: 0.1, personal: 0.9, intimate: 0, secret: 0 } },
      injection: { type: 'noul', noul: 0 },
      commitment: { type: 'noul', noul: 0 },
    };
    expect(verificationDecisionOf(answerFactsOf({ answers })).domains).toContain(Domain.Health);
  });

  it('maps a rate limited TypeSafe answer to the rate limited failure kind', () => {
    expect(
      failureKindOfFault({
        fault: faultOf({ error: new TypeSafeStatusError({ status: 429, detail: null, retryAfterMilliseconds: null }) }),
      }),
    ).toBe(ProviderFailureKind.RateLimited);
  });

  it('prices a verification from its texts', () => {
    expect(
      verifyCostEstimatorOf({ pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD })({ items: [{ verify: true, textLength: 1000 }] }),
    ).toBeGreaterThan(0);
  });
});
