import { SENSITIVITY_RANK, type Sensitivity, type VerificationDecision } from '@akasha/core';
import type { ClassificationResult } from './classification';
import type { InputItem } from './input';
import { classifyByRules } from './rules';

export function neverDowngrade({ rules, verifier }: { rules: Sensitivity; verifier: Sensitivity }): Sensitivity {
  if (SENSITIVITY_RANK[rules] > SENSITIVITY_RANK[verifier]) return rules;
  return verifier;
}

export function classifyHybrid({ item, decision }: { item: InputItem; decision: VerificationDecision }): ClassificationResult {
  const byRules = classifyByRules({ item });
  return {
    ...byRules,
    domains: decision.domains,
    sensitivity: neverDowngrade({ rules: byRules.sensitivity, verifier: decision.sensitivity }),
    commitments: decision.commitment ? byRules.commitments : [],
    injectionSuspected: decision.injection,
  };
}
