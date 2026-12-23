import {
  FactStatus,
  HIDDEN_OWNER_NAME,
  ReviewOrigin,
  type BoxScope,
  type GraphReadModel,
  type PathRow,
  type EdgeRow,
  type EdgeAccessRow,
  type IdentityLinkRow,
} from '../src';
import type { GraphSeedBox, GraphStore } from './contract/graph-read-model-contract';

type MemoryBox = GraphSeedBox & { id: number };
type MemoryEntity = { id: number; name: string; boxId: number };
type MemoryEdge = {
  id: number;
  fromEntityId: number;
  toEntityId: number;
  relation: EdgeRow['relation'];
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  reviewOrigin: ReviewOrigin;
  boxId: number;
  domain: MemoryBox['domain'];
  sensitivity: MemoryBox['sensitivity'];
};

export function memoryGraphStore(): GraphStore {
  const boxes: MemoryBox[] = [];
  const entities: MemoryEntity[] = [];
  const edges: MemoryEdge[] = [];
  const links: { entityAId: number; entityBId: number }[] = [];
  let nextId = 1;

  function boxOf({ boxId }: { boxId: number }): MemoryBox {
    return boxes.find((box) => box.id === boxId) as MemoryBox;
  }

  function entityOf({ entityId }: { entityId: number }): MemoryEntity {
    return entities.find((entity) => entity.id === entityId) as MemoryEntity;
  }

  function visible({ boxScope, boxId }: { boxScope: BoxScope | undefined; boxId: number }): boolean {
    if (boxScope === undefined) return true;
    const box = boxOf({ boxId });
    return (
      boxScope.domains.includes(box.domain) &&
      boxScope.sensitivities.includes(box.sensitivity) &&
      (boxScope.allowedSlugs === null || boxScope.allowedSlugs.includes(box.slug)) &&
      !(boxScope.hidesRestricted && box.restricted) &&
      !(boxScope.hidesArchived && box.archived)
    );
  }

  function edgeVisible({ edge, boxScope }: { edge: MemoryEdge; boxScope: BoxScope | undefined }): boolean {
    return visible({ boxScope, boxId: edge.boxId });
  }

  function activeAt({ edge, asOf }: { edge: MemoryEdge; asOf: string }): boolean {
    return edge.status === FactStatus.Accepted && edge.validFrom <= asOf && (edge.validTo === null || edge.validTo > asOf);
  }

  function byStart(left: MemoryEdge, right: MemoryEdge): number {
    if (left.validFrom !== right.validFrom) return left.validFrom < right.validFrom ? -1 : 1;
    return left.id - right.id;
  }

  function nameOf({ entityId, boxScope }: { entityId: number; boxScope: BoxScope | undefined }): string {
    const entity = entityOf({ entityId });
    return visible({ boxScope, boxId: entity.boxId }) ? entity.name : HIDDEN_OWNER_NAME;
  }

  function edgeRowOf({ edge, boxScope }: { edge: MemoryEdge; boxScope: BoxScope | undefined }): EdgeRow {
    return {
      id: edge.id,
      fromEntityId: edge.fromEntityId,
      toEntityId: edge.toEntityId,
      fromName: nameOf({ entityId: edge.fromEntityId, boxScope }),
      toName: nameOf({ entityId: edge.toEntityId, boxScope }),
      relation: edge.relation,
      label: null,
      validFrom: edge.validFrom,
      validTo: edge.validTo,
      status: edge.status,
      reviewOrigin: edge.reviewOrigin,
      confidence: 1,
      evidence: '',
      sourceId: 'contract-source',
    };
  }

  function walkOf({
    entityId,
    depth,
    boxId,
    asOf,
    boxScope,
  }: {
    entityId: number;
    depth: number;
    boxId: number;
    asOf: string;
    boxScope: BoxScope | undefined;
  }): Map<number, { depth: number; edgeIds: number[] }> {
    const reached = new Map<number, { depth: number; edgeIds: number[] }>();
    const visit = ({
      current,
      depthSoFar,
      trail,
      edgeIds,
    }: {
      current: number;
      depthSoFar: number;
      trail: number[];
      edgeIds: number[];
    }): void => {
      if (depthSoFar >= depth) return;
      edges
        .filter((edge) => (edge.fromEntityId === current || edge.toEntityId === current) && edge.boxId === boxId)
        .filter((edge) => activeAt({ edge, asOf }) && edgeVisible({ edge, boxScope }))
        .forEach((edge) => {
          const next = edge.fromEntityId === current ? edge.toEntityId : edge.fromEntityId;
          if (trail.includes(next)) return;
          const nextDepth = depthSoFar + 1;
          const nextEdgeIds = [...edgeIds, edge.id];
          const known = reached.get(next);
          if (known === undefined || nextDepth < known.depth) reached.set(next, { depth: nextDepth, edgeIds: nextEdgeIds });
          visit({ current: next, depthSoFar: nextDepth, trail: [...trail, next], edgeIds: nextEdgeIds });
        });
    };
    visit({ current: entityId, depthSoFar: 0, trail: [entityId], edgeIds: [] });
    return reached;
  }

  const graphReadModel: GraphReadModel = {
    reachedPath: async ({ entityId, depth, limit, boxId, asOf, targetEntityId, boxScope }) => {
      const rows: PathRow[] = [...walkOf({ entityId, depth, boxId, asOf, boxScope }).entries()]
        .map(([reachedEntityId, { depth: reachedDepth, edgeIds }]) => ({
          entityId: reachedEntityId,
          depth: reachedDepth,
          edgeTrail: `,${edgeIds.join(',')},`,
        }))
        .filter((row) => targetEntityId === undefined || row.entityId === targetEntityId)
        .sort((left, right) => left.depth - right.depth || left.entityId - right.entityId)
        .slice(0, limit);
      const [first] = rows;
      return first === undefined ? null : first;
    },
    neighborEdges: async ({ entityId, boxId, asOf, relation, limit, boxScope }) =>
      edges
        .filter((edge) => (edge.fromEntityId === entityId || edge.toEntityId === entityId) && edge.boxId === boxId)
        .filter((edge) => activeAt({ edge, asOf }) && (relation === undefined || edge.relation === relation))
        .filter((edge) => edgeVisible({ edge, boxScope }))
        .sort(byStart)
        .slice(0, limit)
        .map((edge) => edgeRowOf({ edge, boxScope })),
    edgesBetween: async ({ entityId, otherEntityId, boxId, limit, boxScope }) =>
      edges
        .filter((edge) => edge.boxId === boxId && edge.status !== FactStatus.Rejected)
        .filter(
          (edge) =>
            (edge.fromEntityId === entityId && edge.toEntityId === otherEntityId) ||
            (edge.fromEntityId === otherEntityId && edge.toEntityId === entityId),
        )
        .filter((edge) => edgeVisible({ edge, boxScope }))
        .sort(byStart)
        .slice(0, limit)
        .map((edge) => edgeRowOf({ edge, boxScope })),
    edgesByIds: async ({ edgeIds, boxScope }) =>
      edges
        .filter((edge) => edgeIds.includes(edge.id) && edgeVisible({ edge, boxScope }))
        .sort((left, right) => left.id - right.id)
        .map((edge) => edgeRowOf({ edge, boxScope })),
    edgeAccess: async ({ edgeId, boxScope }) => {
      const edge = edges.find((candidate) => candidate.id === edgeId && edgeVisible({ edge: candidate, boxScope }));
      if (edge === undefined) return null;
      const access: EdgeAccessRow = {
        id: edge.id,
        status: edge.status,
        reviewOrigin: edge.reviewOrigin,
        domain: edge.domain,
        sensitivity: edge.sensitivity,
        boxId: edge.boxId,
      };
      return access;
    },
    proposedEdgeIds: async ({ limit, boxScope }) =>
      edges
        .filter((edge) => edge.status === FactStatus.Proposed && edgeVisible({ edge, boxScope }))
        .slice(0, limit)
        .map((edge) => edge.id),
    identityLinksOf: async ({ entityId, boxScope }) => {
      const self = entityOf({ entityId });
      if (!visible({ boxScope, boxId: self.boxId })) return [];
      return links
        .filter((link) => link.entityAId === entityId || link.entityBId === entityId)
        .map((link) => (link.entityAId === entityId ? link.entityBId : link.entityAId))
        .map((otherId) => entityOf({ entityId: otherId }))
        .filter((other) => visible({ boxScope, boxId: other.boxId }))
        .sort((left, right) => left.id - right.id)
        .map((other): IdentityLinkRow => ({ entityId: other.id, name: other.name, box: boxOf({ boxId: other.boxId }).slug }));
    },
  };

  return {
    seedBox: async (box) => {
      const id = nextId++;
      boxes.push({ id, ...box });
      return id;
    },
    seedEntity: async ({ name, boxId }) => {
      const id = nextId++;
      entities.push({ id, name, boxId });
      return id;
    },
    seedEdge: async (edge) => {
      const id = nextId++;
      const box = boxOf({ boxId: edge.boxId });
      edges.push({ id, reviewOrigin: ReviewOrigin.Owner, ...edge, domain: box.domain, sensitivity: box.sensitivity });
      return id;
    },
    seedIdentityLink: async ({ entityAId, entityBId }) => {
      links.push({ entityAId: Math.min(entityAId, entityBId), entityBId: Math.max(entityAId, entityBId) });
    },
    graphReadModel,
  };
}
