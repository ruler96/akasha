import { describe, expect, it } from 'vitest';
import { ProviderFailureKind, Sensitivity, Domain } from '@akasha/core';
import { decideByJev, domainQuestionId } from '../src/jev';
import { failureKindOfError } from '../src/jev-failure';
import { verificationCostUsd } from '../src/verification-cost';
import { TypeSafeStatusError } from '../src/typesafe';

describe('Jev adapter modules', () => {
  it('decides the domains above the threshold', () => {
    const answers = {
      [domainQuestionId({ domain: Domain.Finance })]: { type: 'noul', noul: 0.9 },
      sensitivity: { type: 'choice', choice: Sensitivity.Internal, probabilities: { [Sensitivity.Internal]: 1 } },
      injection: { type: 'noul', noul: 0 },
      commitment: { type: 'noul', noul: 0 },
    };
    expect(decideByJev({ answers }).domains).toContain(Domain.Finance);
  });

  it('maps a rate limited TypeSafe answer to the rate limited failure kind', () => {
    expect(failureKindOfError({ error: new TypeSafeStatusError({ status: 429, detail: null, retryAfterMilliseconds: null }) })).toBe(
      ProviderFailureKind.RateLimited,
    );
  });

  it('prices a verification from its texts', () => {
    expect(verificationCostUsd({ textLengths: [1000] })).toBeGreaterThan(0);
  });
});
