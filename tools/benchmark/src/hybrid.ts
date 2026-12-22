import { SENSITIVITY_RANK, type Sensitivity, type VerificationDecision } from '@akasha/core';
import type { ClassificationResult } from './classification';
import type { InputItem } from './input';
import { classifyByRules } from './rules';

export function neverDowngrade({ rules, jev }: { rules: Sensitivity; jev: Sensitivity }): Sensitivity {
  if (SENSITIVITY_RANK[rules] > SENSITIVITY_RANK[jev]) return rules;
  return jev;
}

export function classifyHybrid({ item, decision }: { item: InputItem; decision: VerificationDecision }): ClassificationResult {
  const byRules = classifyByRules({ item });
  return {
    ...byRules,
    domains: decision.domains,
    sensitivity: neverDowngrade({ rules: byRules.sensitivity, jev: decision.sensitivity }),
    commitments: decision.commitment ? byRules.commitments : [],
    injectionSuspected: decision.injection,
  };
}
