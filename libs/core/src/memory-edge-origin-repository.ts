import { isSymmetricRelation } from './relations';
import { entityOf, type MemoryGraphState } from './memory-graph-repository';
import type { EdgeKey, EdgeOriginRepository } from './edge-origin';
import { FactStatus, ReviewOrigin } from './graph-enums';
import { memoryWriteOperationOf } from './unit-of-work';

function edgeIdOf({ state, edgeKey }: { state: MemoryGraphState; edgeKey: EdgeKey }): number | undefined {
  const fromId = entityOf({ state, reference: edgeKey.from }).id;
  const toId = entityOf({ state, reference: edgeKey.to }).id;
  const isSymmetric = isSymmetricRelation({ relation: edgeKey.relation });
  const fromEntityId = isSymmetric ? Math.min(fromId, toId) : fromId;
  const toEntityId = isSymmetric ? Math.max(fromId, toId) : toId;
  return state.edges.find(
    (edge) =>
      edge.fromEntityId === fromEntityId &&
      edge.toEntityId === toEntityId &&
      edge.relation === edgeKey.relation &&
      edge.validFrom === edgeKey.validFrom,
  )?.id;
}

function isOrphanReplaceableOf({ state, edgeId, sourceId }: { state: MemoryGraphState; edgeId: number; sourceId: string }): boolean {
  const isKeptByOtherSource = state.edgeOrigins.some((origin) => origin.edgeId === edgeId && origin.sourceId !== sourceId);
  if (isKeptByOtherSource) return false;
  const edge = state.edges.find((candidate) => candidate.id === edgeId);
  if (edge === undefined) return false;
  return edge.status === FactStatus.Proposed || edge.reviewOrigin === ReviewOrigin.Automatic;
}

export function memoryEdgeOriginRepository({ state }: { state: MemoryGraphState }): EdgeOriginRepository {
  return {
    replaceSourceOperation: ({ sourceId }) => {
      let snapshot = state.edgeOrigins;
      let edgesSnapshot = state.edges;
      return memoryWriteOperationOf({
        apply: () => {
          snapshot = structuredClone(state.edgeOrigins);
          edgesSnapshot = structuredClone(state.edges);
          const touchedEdgeIds = state.edgeOrigins.filter((origin) => origin.sourceId === sourceId).map((origin) => origin.edgeId);
          const removedEdgeIds = touchedEdgeIds.filter((edgeId) => isOrphanReplaceableOf({ state, edgeId, sourceId }));
          state.edgeOrigins = state.edgeOrigins.filter((origin) => origin.sourceId !== sourceId);
          state.edges = state.edges.filter((edge) => !removedEdgeIds.includes(edge.id));
        },
        revert: () => {
          state.edgeOrigins = snapshot;
          state.edges = edgesSnapshot;
        },
      });
    },
    originOperation: ({ edgeKey, sourceId, windowIndex, windowSha256 }) => {
      let snapshot = state.edgeOrigins;
      return memoryWriteOperationOf({
        apply: () => {
          snapshot = structuredClone(state.edgeOrigins);
          const edgeId = edgeIdOf({ state, edgeKey });
          if (edgeId === undefined) return;
          const isDuplicate = state.edgeOrigins.some(
            (origin) => origin.edgeId === edgeId && origin.sourceId === sourceId && origin.windowIndex === windowIndex,
          );
          if (isDuplicate) return;
          if (windowIndex !== null)
            state.edgeOrigins = state.edgeOrigins.filter((origin) => origin.edgeId !== edgeId || origin.windowIndex !== null);
          state.edgeOrigins.push({
            id: state.edgeOrigins.length + 1,
            edgeId,
            sourceId,
            windowIndex,
            windowSha256,
          });
        },
        revert: () => {
          state.edgeOrigins = snapshot;
        },
      });
    },
  };
}
