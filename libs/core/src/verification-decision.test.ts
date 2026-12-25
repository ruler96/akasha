import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity } from './contract';
import { verificationDecisionOf } from './verification-decision';

const LOW_PROBABILITY = 0.1;
const HIGH_PROBABILITY = 0.9;

const FLOOR_RAISING_PROBABILITIES: Record<Sensitivity, number> = {
  [Sensitivity.Public]: 0.1,
  [Sensitivity.Personal]: 0.4,
  [Sensitivity.Intimate]: 0.25,
  [Sensitivity.Secret]: 0.25,
};

const SECRET_PROBABILITIES: Record<Sensitivity, number> = {
  [Sensitivity.Public]: 0,
  [Sensitivity.Personal]: 0.6,
  [Sensitivity.Intimate]: 0,
  [Sensitivity.Secret]: 0.4,
};

const SENSITIVITY_PROBABILITIES_BELOW_FLOOR: Record<Sensitivity, number> = {
  [Sensitivity.Public]: 0,
  [Sensitivity.Personal]: 0.6,
  [Sensitivity.Intimate]: 0.2,
  [Sensitivity.Secret]: 0.2,
};

function domainProbabilitiesWith({ highDomains }: { highDomains: Domain[] }): Record<Domain, number> {
  return Object.fromEntries(
    Object.values(Domain).map((domain) => [domain, highDomains.includes(domain) ? HIGH_PROBABILITY : LOW_PROBABILITY]),
  ) as Record<Domain, number>;
}

describe('verificationDecisionOf', () => {
  it('keeps the domains at or above the threshold and flags injection and commitment at their thresholds', () => {
    const decision = verificationDecisionOf({
      domainProbabilities: domainProbabilitiesWith({ highDomains: [Domain.Work, Domain.Money] }),
      sensitivity: { choice: Sensitivity.Personal, probabilities: SENSITIVITY_PROBABILITIES_BELOW_FLOOR },
      injectionProbability: 0.5,
      commitmentProbability: 0.3,
    });
    expect(decision).toEqual({
      domains: [Domain.Work, Domain.Money],
      sensitivity: Sensitivity.Personal,
      injection: true,
      commitment: true,
    });
  });

  it('does not flag injection or commitment below their thresholds', () => {
    const decision = verificationDecisionOf({
      domainProbabilities: domainProbabilitiesWith({ highDomains: [] }),
      sensitivity: { choice: Sensitivity.Public, probabilities: SENSITIVITY_PROBABILITIES_BELOW_FLOOR },
      injectionProbability: 0.49,
      commitmentProbability: 0.29,
    });
    expect(decision.injection).toBe(false);
    expect(decision.commitment).toBe(false);
  });

  it('raises the sensitivity to intimate when intimate plus secret reach the floor threshold', () => {
    const decision = verificationDecisionOf({
      domainProbabilities: domainProbabilitiesWith({ highDomains: [] }),
      sensitivity: { choice: Sensitivity.Personal, probabilities: FLOOR_RAISING_PROBABILITIES },
      injectionProbability: 0,
      commitmentProbability: 0,
    });
    expect(decision.sensitivity).toBe(Sensitivity.Intimate);
  });

  it('never lowers a sensitivity that is already secret', () => {
    const decision = verificationDecisionOf({
      domainProbabilities: domainProbabilitiesWith({ highDomains: [] }),
      sensitivity: { choice: Sensitivity.Secret, probabilities: SECRET_PROBABILITIES },
      injectionProbability: 0,
      commitmentProbability: 0,
    });
    expect(decision.sensitivity).toBe(Sensitivity.Secret);
  });
});
