import type { RelationKind } from '../contract';
import type { EntityDecisionKind } from '../edge-resolution';

export type EntityCandidateName = { entityId: number; names: string[]; similarity: number };

export type EntityDecision =
  | { kind: EntityDecisionKind.Attach; entityId: number }
  | { kind: EntityDecisionKind.Propose; entityIds: number[] }
  | { kind: EntityDecisionKind.Create };

export type ExistingEdge = { id: number; fromEntityId: number; toEntityId: number; relation: RelationKind };
