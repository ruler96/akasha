import { RelationKind } from './contract';
import { EDGE_OWNER_ALIAS, EDGE_ENTITY_SIMILARITY_THRESHOLD } from './constants';
import { isSymmetricRelation } from './relations';
import { normalizeText } from './text';

export type EntityCandidateName = { entityId: number; names: string[]; similarity: number };

export function isOwnerAliasOf({ name }: { name: string }): boolean {
  return normalizeText({ text: name }) === EDGE_OWNER_ALIAS;
}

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
  const isOwnerAlias = normalizedName === EDGE_OWNER_ALIAS;
  if (isOwnerAlias && ownerEntityId === null) return { kind: EntityDecisionKind.Create };
  if (isOwnerAlias && ownerEntityId !== null) return { kind: EntityDecisionKind.Attach, entityId: ownerEntityId };
  const exactIds = candidates.filter((candidate) => isNamedAs({ candidate, normalizedName })).map((candidate) => candidate.entityId);
  if (exactIds.length > 1) return { kind: EntityDecisionKind.Propose, entityIds: exactIds };
  const [exactId] = exactIds;
  if (exactId !== undefined) return { kind: EntityDecisionKind.Attach, entityId: exactId };
  const similarIds = candidates
    .filter((candidate) => candidate.similarity >= EDGE_ENTITY_SIMILARITY_THRESHOLD)
    .map((candidate) => candidate.entityId);
  if (similarIds.length > 0) return { kind: EntityDecisionKind.Propose, entityIds: similarIds };
  return { kind: EntityDecisionKind.Create };
}

function isSameEndpoints({
  edge,
  proposed,
}: {
  edge: ExistingEdge;
  proposed: Pick<ExistingEdge, 'fromEntityId' | 'toEntityId' | 'relation'>;
}): boolean {
  const isSameDirection = edge.fromEntityId === proposed.fromEntityId && edge.toEntityId === proposed.toEntityId;
  const isReverseDirection = edge.fromEntityId === proposed.toEntityId && edge.toEntityId === proposed.fromEntityId;
  return isSameDirection || (isReverseDirection && isSymmetricRelation({ relation: proposed.relation }));
}

export function existingEdgeOf({
  edges,
  proposed,
}: {
  edges: ExistingEdge[];
  proposed: Pick<ExistingEdge, 'fromEntityId' | 'toEntityId' | 'relation'>;
}): number | null {
  const match = edges.find((edge) => edge.relation === proposed.relation && isSameEndpoints({ edge, proposed }));
  if (match === undefined) return null;
  return match.id;
}
