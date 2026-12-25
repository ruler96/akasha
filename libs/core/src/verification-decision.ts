import { Domain, Sensitivity } from './contract';
import {
  VERIFICATION_COMMITMENT_THRESHOLD,
  VERIFICATION_DOMAIN_THRESHOLD,
  VERIFICATION_INJECTION_THRESHOLD,
  VERIFICATION_SENSITIVITY_FLOOR_THRESHOLD,
} from './constants';
import { SENSITIVITY_DANGEROUS_MINIMUM_RANK, SENSITIVITY_RANK } from './sensitivity-rank';
import type { VerificationDecision } from './verifier-port';

export type SensitivityJudgment = { choice: Sensitivity; probabilities: Record<Sensitivity, number> };

function raiseToSensitivityFloor({
  chosen,
  probabilities,
}: {
  chosen: Sensitivity;
  probabilities: Record<Sensitivity, number>;
}): Sensitivity {
  const sensitiveProbability = probabilities[Sensitivity.Intimate] + probabilities[Sensitivity.Secret];
  const isBelowFloor = SENSITIVITY_RANK[chosen] < SENSITIVITY_DANGEROUS_MINIMUM_RANK;
  const shouldRaise = sensitiveProbability >= VERIFICATION_SENSITIVITY_FLOOR_THRESHOLD && isBelowFloor;
  if (shouldRaise) return Sensitivity.Intimate;
  return chosen;
}

export function verificationDecisionOf({
  domainProbabilities,
  sensitivity,
  injectionProbability,
  commitmentProbability,
}: {
  domainProbabilities: Record<Domain, number>;
  sensitivity: SensitivityJudgment;
  injectionProbability: number;
  commitmentProbability: number;
}): VerificationDecision {
  return {
    domains: Object.values(Domain).filter((domain) => domainProbabilities[domain] >= VERIFICATION_DOMAIN_THRESHOLD),
    sensitivity: raiseToSensitivityFloor({ chosen: sensitivity.choice, probabilities: sensitivity.probabilities }),
    injection: injectionProbability >= VERIFICATION_INJECTION_THRESHOLD,
    commitment: commitmentProbability >= VERIFICATION_COMMITMENT_THRESHOLD,
  };
}
