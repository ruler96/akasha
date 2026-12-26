import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity } from '@akasha/core';
import { decideByJev, domainQuestionId } from '../../src/adapters/jev';
import { verificationCostUsd } from '../../src/adapters/verification-cost';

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
    expect(decideByJev({ answers }).domains).toContain(Domain.Health);
  });

  it('prices a verification from its texts', () => {
    expect(verificationCostUsd({ textLengths: [1000] })).toBeGreaterThan(0);
  });
});
