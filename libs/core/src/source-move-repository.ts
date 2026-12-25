import type { ChainSource, MovableSource, MoveTarget, MoveSource } from './types/source-move-repository.types';
import type { GrantScope } from './types/boxes.types';
import type { NewEdgeReview } from './types/owner-relationship-review.types';

import type { AuditEntry } from './types/audit-log.types';

export enum MoveOutcome {
  Moved = 'moved',
  Unchanged = 'unchanged',
  Error = 'error',
}

export type SourceMoveRepository = {
  movableSources({
    scope,
    sourceId,
    externalReference,
  }: {
    scope: GrantScope;
    sourceId: string | null;
    externalReference: string | null;
  }): Promise<MovableSource[]>;
  sourceChain({ sourceIds }: { sourceIds: string[] }): Promise<ChainSource[]>;
  collidingSource({
    boxId,
    contentHash,
    externalReference,
  }: {
    boxId: number;
    contentHash: string;
    externalReference: string | null;
  }): Promise<{ id: string } | null>;
  moveSources({
    sources,
    target,
    audits,
    newEdgeReview,
  }: {
    sources: MoveSource[];
    target: MoveTarget;
    audits: AuditEntry[];
    newEdgeReview: NewEdgeReview;
  }): Promise<void>;
};
