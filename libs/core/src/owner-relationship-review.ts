import { FactStatus, ReviewOrigin } from './graph-enums';

export enum RelationshipReview {
  OwnerReviews = 'owner_reviews',
  AcceptAutomatically = 'accept_automatically',
}

export const DEFAULT_RELATIONSHIP_REVIEW = RelationshipReview.OwnerReviews;

export type OwnerRelationshipReview = { current: () => Promise<RelationshipReview> };

export function constantOwnerRelationshipReviewOf({ mode }: { mode: RelationshipReview }): OwnerRelationshipReview {
  return { current: async () => mode };
}

export type NewEdgeReview = { status: FactStatus; reviewOrigin: ReviewOrigin };

export function newEdgeReviewOf({ mode }: { mode: RelationshipReview }): NewEdgeReview {
  if (mode === RelationshipReview.AcceptAutomatically) return { status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic };
  return { status: FactStatus.Proposed, reviewOrigin: ReviewOrigin.Owner };
}
