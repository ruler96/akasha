import type { EdgeJobState, RelationKind } from '@akasha/core';

export type EdgeRow = { sourceId: string; fromEntityId: number; toEntityId: number; relation: RelationKind; validFrom: string };

export type BrainEdgePort = {
  edgeIds(): Promise<number[]>;
  edgeIdsByRelation({ relation }: { relation: string }): Promise<number[]>;
  edgeOf({ edgeId }: { edgeId: number }): Promise<EdgeRow | null>;
  edgesWithoutOrigin(): Promise<number>;
  failEdgeJob({
    sourceId,
    state,
    lastError,
    updatedAt,
  }: {
    sourceId: string;
    state: EdgeJobState;
    lastError: string;
    updatedAt: string;
  }): Promise<void>;
};
