import { describe, expect, it } from 'vitest';
import { Domain, ProviderFailureKind, Sensitivity } from '@akasha/core';
import { decideByJev, domainQuestionId } from '../../src/adapters/jev';
import { failureKindOfError } from '../../src/adapters/jev-failure';
import { verificationCostUsd } from '../../src/adapters/verification-cost';
import { TypeSafeStatusError } from '../../src/adapters/typesafe';
import { verifierPolicy } from '../../src/verifier-policy';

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
    expect(decideByJev({ answers, policy: verifierPolicy }).domains).toContain(Domain.Health);
  });

  it('maps a rate limited TypeSafe answer to the rate limited failure kind', () => {
    expect(failureKindOfError({ error: new TypeSafeStatusError({ status: 429, detail: null, retryAfterMilliseconds: null }) })).toBe(
      ProviderFailureKind.RateLimited,
    );
  });

  it('prices a verification from its texts', () => {
    expect(verificationCostUsd({ textLengths: [1000], policy: verifierPolicy })).toBeGreaterThan(0);
  });
});
