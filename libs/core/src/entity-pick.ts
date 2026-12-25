import type { EntityScope, EntityCandidate } from './types/entity-pick.types';

import type { ResolvedEntity } from './types/graph-writes.types';
import { SENSITIVITY_ORDER } from './policy';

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
