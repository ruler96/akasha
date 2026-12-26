import type {
  EdgeRow,
  EdgeAccessRow,
  PathRow,
  IdentityLinkRow,
  PathQuery,
  NeighborEdgesQuery,
  EdgesBetweenQuery,
} from './types/graph-read-model.types';
import type { BoxScope } from './types/boxes.types';
import type { EdgeAutoAcceptRule } from './types/graph-state-rules.types';
import type { ChunkKind } from './chunk-kind';
import { type VisibleOriginPolicy } from './types/graph-state-rules.types';

export type GraphReadModel = {
  reachedPath: (query: PathQuery) => Promise<PathRow | null>;
  neighborEdges: (query: NeighborEdgesQuery) => Promise<EdgeRow[]>;
  edgesBetween: (query: EdgesBetweenQuery) => Promise<EdgeRow[]>;
  edgesByIds: (query: { edgeIds: number[]; boxScope: BoxScope; visibility: VisibleOriginPolicy }) => Promise<EdgeRow[]>;
  edgeAccess: (query: { edgeId: number; boxScope: BoxScope }) => Promise<EdgeAccessRow | null>;
  identityLinksOf: (query: { entityId: number; boxScope: BoxScope }) => Promise<IdentityLinkRow[]>;
  proposedEdgeIds: (query: { limit: number; boxScope: BoxScope; rule: EdgeAutoAcceptRule }) => Promise<number[]>;
};
