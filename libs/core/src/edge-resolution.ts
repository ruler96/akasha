import { RelationKind } from './contract';
import { EDGE_OWNER_ALIAS, EDGE_SIMILARITY_PROPOSAL_THRESHOLD } from './constants';
import { normalizeText } from './text';

export type EntityCandidateName = { entityId: number; names: string[]; similarity: number };

export enum EntityDecisionKind {
  Attach = 'Attach',
  Propose = 'Propose',
  Create = 'Create',
}

export type EntityDecision =
  | { kind: EntityDecisionKind.Attach; entityId: number }
  | { kind: EntityDecisionKind.Propose; entityIds: number[] }
  | { kind: EntityDecisionKind.Create };

export type ExistingEdge = { id: number; fromEntityId: number; toEntityId: number; relation: RelationKind };

function isNamedAs({ candidate, normalizedName }: { candidate: EntityCandidateName; normalizedName: string }): boolean {
  return candidate.names.some((name) => normalizeText({ text: name }) === normalizedName);
}

export function resolveEntityDecisionOf({
  name,
  ownerEntityId,
  candidates,
}: {
  name: string;
  ownerEntityId: number | null;
  candidates: EntityCandidateName[];
}): EntityDecision {
  const normalizedName = normalizeText({ text: name });
  if (normalizedName === EDGE_OWNER_ALIAS) {
    if (ownerEntityId === null) return { kind: EntityDecisionKind.Create };
    return { kind: EntityDecisionKind.Attach, entityId: ownerEntityId };
  }
  const exactIds = candidates.filter((candidate) => isNamedAs({ candidate, normalizedName })).map((candidate) => candidate.entityId);
  if (exactIds.length > 1) return { kind: EntityDecisionKind.Propose, entityIds: exactIds };
  const [exactId] = exactIds;
  if (exactId !== undefined) return { kind: EntityDecisionKind.Attach, entityId: exactId };
  const similarIds = candidates
    .filter((candidate) => candidate.similarity >= EDGE_SIMILARITY_PROPOSAL_THRESHOLD)
    .map((candidate) => candidate.entityId);
  if (similarIds.length > 0) return { kind: EntityDecisionKind.Propose, entityIds: similarIds };
  return { kind: EntityDecisionKind.Create };
}

export function existingEdgeOf({
  edges,
  proposed,
}: {
  edges: ExistingEdge[];
  proposed: Pick<ExistingEdge, 'fromEntityId' | 'toEntityId' | 'relation'>;
}): number | null {
  const match = edges.find(
    (edge) => edge.fromEntityId === proposed.fromEntityId && edge.toEntityId === proposed.toEntityId && edge.relation === proposed.relation,
  );
  if (match === undefined) return null;
  return match.id;
}
