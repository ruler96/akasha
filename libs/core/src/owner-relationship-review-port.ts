import type { RelationshipReview } from './owner-relationship-review';

export type OwnerRelationshipReview = { current: () => Promise<RelationshipReview> };
