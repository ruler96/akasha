import { RelationKind } from './contract';

export enum RelationDirection {
  Mutual = 'mutual',
  Outgoing = 'outgoing',
  Incoming = 'incoming',
}

const SYMMETRIC_RELATIONS: RelationKind[] = [
  RelationKind.Spouse,
  RelationKind.PartnerInBusiness,
  RelationKind.Family,
  RelationKind.Friend,
  RelationKind.WorksWith,
  RelationKind.Knows,
];

export function isSymmetricRelation({ relation }: { relation: RelationKind }): boolean {
  return SYMMETRIC_RELATIONS.includes(relation);
}

export function directionOf({
  relation,
  fromEntityId,
  viewpointEntityId,
}: {
  relation: RelationKind;
  fromEntityId: number;
  viewpointEntityId: number;
}): RelationDirection {
  if (isSymmetricRelation({ relation })) return RelationDirection.Mutual;
  if (fromEntityId === viewpointEntityId) return RelationDirection.Outgoing;
  return RelationDirection.Incoming;
}
