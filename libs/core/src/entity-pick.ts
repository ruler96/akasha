import type { Domain, Sensitivity } from './contract';
import type { ResolvedEntity } from './graph-writes';
import { SENSITIVITY_ORDER } from './policy';

export type EntityScope = { domain: Domain; sensitivity: Sensitivity };

export type EntityCandidate = ResolvedEntity & EntityScope;

function isInScope({ candidate, scope }: { candidate: EntityCandidate; scope: EntityScope | null }): boolean {
  return scope !== null && candidate.domain === scope.domain && candidate.sensitivity === scope.sensitivity;
}

function precedes({ left, right, scope }: { left: EntityCandidate; right: EntityCandidate; scope: EntityScope | null }): number {
  const scopeOrder = Number(isInScope({ candidate: right, scope })) - Number(isInScope({ candidate: left, scope }));
  const sensitivityOrder = SENSITIVITY_ORDER.indexOf(right.sensitivity) - SENSITIVITY_ORDER.indexOf(left.sensitivity);
  return scopeOrder || sensitivityOrder || left.entityId - right.entityId;
}

export function pickEntity({ candidates, scope }: { candidates: EntityCandidate[]; scope: EntityScope | null }): ResolvedEntity | null {
  const [best] = [...candidates].sort((left, right) => precedes({ left, right, scope }));
  if (best === undefined) return null;
  return { entityId: best.entityId, name: best.name, kind: best.kind };
}
