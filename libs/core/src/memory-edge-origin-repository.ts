import { isSymmetricRelation } from './relations';
import { entityOf, type MemoryGraphState } from './memory-graph-repository';
import type { EdgeKey, EdgeOriginRepository } from './edge-origin';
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

export function memoryEdgeOriginRepository({ state }: { state: MemoryGraphState }): EdgeOriginRepository {
  return {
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
