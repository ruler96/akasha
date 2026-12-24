import type { GrantScope } from './boxes';
import type { NewEdgeReview } from './owner-relationship-review';
import type { Domain, Sensitivity } from './contract';
import type { auditStatement } from './role-queries';

export enum MoveOutcome {
  Moved = 'moved',
  Unchanged = 'unchanged',
  Error = 'error',
}

export type ChainSource = {
  sourceId: string;
  boxId: number;
  contentHash: string;
  externalReference: string | null;
  supersededBy: string | null;
};

export type MovableSource = { sourceId: string; boxId: number };

export type MoveTarget = { boxId: number; domain: Domain; sensitivity: Sensitivity };

export type MoveSource = { sourceId: string; fromBoxId: number };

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
    audits: Parameters<typeof auditStatement>[0][];
    newEdgeReview: NewEdgeReview;
  }): Promise<void>;
};
