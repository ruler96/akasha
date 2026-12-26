import { isSymmetricRelation } from './relations';
import { entityOf } from './memory-graph-repository';
import type { MemoryGraphState } from './types/memory-graph-repository.types';
import type { EdgeOriginRepository } from './edge-origin-port';
import type { EdgeKey, EdgeOriginRetirementRequest } from './types/edge-origin.types';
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

function isOlderOriginOf({
  origin,
  retirement,
}: {
  origin: { sourceId: string; promptVersion: string | null };
  retirement: EdgeOriginRetirementRequest;
}): boolean {
  return origin.sourceId === retirement.sourceId && origin.promptVersion !== null && origin.promptVersion !== retirement.promptVersion;
}

export function memoryEdgeOriginRepository({ state }: { state: MemoryGraphState }): EdgeOriginRepository {
  return {
    retireOlderOriginsOperation: (retirement) => {
      let snapshot = state.edgeOrigins;
      let edgesSnapshot = state.edges;
      return memoryWriteOperationOf({
        apply: () => {
          snapshot = structuredClone(state.edgeOrigins);
          edgesSnapshot = structuredClone(state.edges);
          const isRetired = (origin: { sourceId: string; promptVersion: string | null }) => isOlderOriginOf({ origin, retirement });
          const removableEdgeIds = state.edgeOrigins
            .filter(isRetired)
            .map((origin) => origin.edgeId)
            .filter((edgeId) => !state.edgeOrigins.some((origin) => origin.edgeId === edgeId && !isRetired(origin)))
            .filter((edgeId) => {
              const edge = state.edges.find((candidate) => candidate.id === edgeId);
              return edge !== undefined && (edge.status === FactStatus.Proposed || edge.reviewOrigin === ReviewOrigin.Automatic);
            });
          state.edgeOrigins = state.edgeOrigins.filter((origin) => !isRetired(origin));
          state.edges = state.edges.filter((edge) => !removableEdgeIds.includes(edge.id));
        },
        revert: () => {
          state.edgeOrigins = snapshot;
          state.edges = edgesSnapshot;
        },
      });
    },
    originOperation: ({ edgeKey, sourceId, windowIndex, windowSha256, promptVersion }) => {
      let snapshot = state.edgeOrigins;
      return memoryWriteOperationOf({
        apply: () => {
          snapshot = structuredClone(state.edgeOrigins);
          const edgeId = edgeIdOf({ state, edgeKey });
          if (edgeId === undefined) return;
          const isDuplicate = state.edgeOrigins.some(
            (origin) =>
              origin.edgeId === edgeId &&
              origin.sourceId === sourceId &&
              origin.windowIndex === windowIndex &&
              origin.promptVersion === promptVersion,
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
            promptVersion,
          });
        },
        revert: () => {
          state.edgeOrigins = snapshot;
        },
      });
    },
  };
}
