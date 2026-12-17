import type { Domain, Sensitivity } from './contract';
import type { ResolvedEntity } from './graph-writes';
import { SENSITIVITY_ORDER } from './policy';

export type EntityScope = { boxId: number };

export type EntityPlacement = { domain: Domain; sensitivity: Sensitivity };

export type EntityCandidate = ResolvedEntity & EntityPlacement;

function isInScope({ candidate, scope }: { candidate: EntityCandidate; scope: EntityScope }): boolean {
  return candidate.boxId === scope.boxId;
}

function precedes({ left, right }: { left: EntityCandidate; right: EntityCandidate }): number {
  const sensitivityOrder = SENSITIVITY_ORDER.indexOf(right.sensitivity) - SENSITIVITY_ORDER.indexOf(left.sensitivity);
  return sensitivityOrder || left.entityId - right.entityId;
}

// NB ADR 0008: a write with a scope may only attach to an entity in exactly that box; otherwise a new entity is created in the box.
export function pickEntity({ candidates, scope }: { candidates: EntityCandidate[]; scope: EntityScope | null }): ResolvedEntity | null {
  const eligible = scope === null ? candidates : candidates.filter((candidate) => isInScope({ candidate, scope }));
  const [best] = [...eligible].sort((left, right) => precedes({ left, right }));
  if (best === undefined) return null;
  return { entityId: best.entityId, name: best.name, kind: best.kind, boxId: best.boxId };
}
