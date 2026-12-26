import {
  AgentRole,
  EDGE_ENTITY_SIMILARITY_THRESHOLD,
  EDGE_CONFIDENCE_BY_KIND,
  EntityRole,
  ValidFromOrigin,
  EDGE_MERGE_CANDIDATE_LABEL,
  EDGE_NAME_TOKEN_MIN_LENGTH,
  EDGE_OWNER_ALIAS,
  EmbedOutcomeKind,
  FactStatus,
  RelationKind,
  ReviewOrigin,
  normalizeText,
  EntityDecisionKind,
  isOwnerAliasOf,
  resolveEntityDecisionOf,
  type Clock,
  type OwnerTimeZone,
  type OwnerRelationshipReview,
  newEdgeReviewOf,
  type NewEdgeReview,
  type Embedder,
  type EntityCandidate,
  type EntityRepository,
  type EntityReference,
  type GrantScope,
  type ProposedEdge,
  type AuditLog,
  type GraphRepository,
  type EdgeOriginRepository,
  type WriteOperation,
  type EdgeSourceCatalog,
  type EdgeSourcePlacement,
  EntityKind,
  type UnifiedEntityNames,
  type EntityRequest,
  boxScopeOf,
} from '@akasha/core';
import { type EdgeWriter, type EdgeChunk } from './types/chunk-edge-runner.types';
import { chunkEdgeOperationsOf } from './edge-origin-operations';
import { attachEntityNameOperation, ensureEntities, nameDecisionOf, targetOfName, visibleNamesOf } from './entities';
import { todayIsoDate } from './time';

const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const EMBEDDING_FAILED_MESSAGE = 'the embedder failed while comparing entity names';
const SOURCE_PLACEMENT_MISSING_MESSAGE = 'the source of the edges is not in the brain';

type EndpointResolution = {
  reference: EntityReference;
  operations: WriteOperation[];
  mergeCandidates: { entityId: number; similarity: number }[];
};

function tokensOf({ name }: { name: string }): string[] {
  return normalizeText({ text: name })
    .split(' ')
    .filter((token) => token.length >= EDGE_NAME_TOKEN_MIN_LENGTH);
}

function sharesTokenWith({ name, candidate }: { name: string; candidate: EntityCandidate }): boolean {
  const candidateTokens = tokensOf({ name: candidate.name });
  return tokensOf({ name }).some((token) => candidateTokens.includes(token));
}

function componentOf({ vector, index }: { vector: number[]; index: number }): number {
  const component = vector[index];
  if (component === undefined) throw new Error('the embedding vectors have different dimensions');
  return component;
}

function cosineOf({ left, right }: { left: number[]; right: number[] }): number {
  const indexes = left.map((_, index) => index);
  const dot = indexes.reduce((total, index) => total + componentOf({ vector: left, index }) * componentOf({ vector: right, index }), 0);
  const leftNorm = Math.sqrt(indexes.reduce((total, index) => total + componentOf({ vector: left, index }) ** 2, 0));
  const rightNorm = Math.sqrt(indexes.reduce((total, index) => total + componentOf({ vector: right, index }) ** 2, 0));
  return dot / (leftNorm * rightNorm);
}

async function similarityScoresOf({
  name,
  candidates,
  embedder,
}: {
  name: string;
  candidates: EntityCandidate[];
  embedder: Embedder;
}): Promise<{ entityId: number; name: string; similarity: number }[]> {
  if (candidates.length === 0) return [];
  const outcome = await embedder.embed({ texts: [name, ...candidates.map((candidate) => candidate.name)] });
  if (outcome.outcome === EmbedOutcomeKind.Failed) throw new Error(EMBEDDING_FAILED_MESSAGE);
  const [nameVector, ...candidateVectors] = outcome.vectors;
  if (nameVector === undefined) throw new Error(EMBEDDING_FAILED_MESSAGE);
  return candidates.map((candidate, index) => {
    const candidateVector = candidateVectors[index];
    if (candidateVector === undefined) throw new Error(EMBEDDING_FAILED_MESSAGE);
    return { entityId: candidate.entityId, name: candidate.name, similarity: cosineOf({ left: nameVector, right: candidateVector }) };
  });
}

async function resolveEndpoint({
  auditLog,
  entities,
  unifiedEntities,
  embedder,
  name,
  placement,
  sourceId,
  originModel,
  at,
}: {
  auditLog: AuditLog;
  entities: EntityRepository;
  unifiedEntities: UnifiedEntityNames;
  embedder: Embedder;
  name: string;
  placement: EdgeSourcePlacement;
  sourceId: string;
  originModel: string;
  at: string;
}): Promise<EndpointResolution> {
  if (isOwnerAliasOf({ name })) return ownerEndpointOf({ entities, placement, sourceId, at });
  const request: EntityRequest = { name, aliases: [], kind: EntityKind.Person };
  const names = await visibleNamesOf({ unifiedEntities, grant: OWNER_GRANT, request });
  const { entity } = nameDecisionOf({ request, boxId: placement.boxId, names });
  if (entity !== null && entity.boxId === placement.boxId)
    return { reference: { entityId: entity.entityId }, operations: [], mergeCandidates: [] };
  if (entity !== null) {
    return {
      reference: { entityId: entity.entityId },
      operations: [
        attachEntityNameOperation({
          unifiedEntities,
          entityId: entity.entityId,
          name,
          kind: EntityKind.Person,
          boxId: placement.boxId,
          domain: placement.domain,
          sensitivity: placement.sensitivity,
          originSourceId: sourceId,
          at,
        }),
      ],
      mergeCandidates: [],
    };
  }
  const visible = await entities.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });
  const nearby = visible.filter((candidate) => candidate.boxId === placement.boxId && sharesTokenWith({ name, candidate }));
  const scores = await similarityScoresOf({ name, candidates: nearby, embedder });
  const decision = resolveEntityDecisionOf({
    name,
    ownerEntityId: null,
    candidates: scores.map(({ entityId, name: candidateName, similarity }) => ({ entityId, names: [candidateName], similarity })),
  });
  const ensured = await ensureEntities({
    entities,
    unifiedEntities,
    auditLog,
    grant: OWNER_GRANT,
    requests: [{ name, aliases: [], kind: EntityKind.Person }],
    domain: placement.domain,
    sensitivity: placement.sensitivity,
    boxId: placement.boxId,
    model: originModel,
    sourceId,
    at,
  });
  const target = targetOfName({ targets: ensured.targets, name });
  const mergeCandidates =
    decision.kind === EntityDecisionKind.Propose
      ? scores.filter(({ entityId }) => decision.entityIds.includes(entityId)).map(({ entityId, similarity }) => ({ entityId, similarity }))
      : [];
  return { reference: target.reference, operations: ensured.operations, mergeCandidates };
}

type EdgeValidity = { validFrom: string; origin: ValidFromOrigin };

function validityOf({ edge, sourceDate, today }: { edge: ProposedEdge; sourceDate: string | null; today: string }): EdgeValidity {
  if (edge.validFrom !== null) return { validFrom: edge.validFrom, origin: ValidFromOrigin.Stated };
  if (sourceDate !== null) return { validFrom: sourceDate, origin: ValidFromOrigin.SourceDate };
  return { validFrom: today, origin: ValidFromOrigin.Ingestion };
}

function relationshipOf({ edge, validity }: { edge: ProposedEdge; validity: EdgeValidity }): {
  relation: RelationKind;
  label: string;
  validFrom: string;
  validTo: null;
  confidence: number;
  evidence: string;
} {
  return {
    relation: edge.relation,
    label: edge.label,
    validFrom: validity.validFrom,
    validTo: null,
    confidence: EDGE_CONFIDENCE_BY_KIND[edge.confidence],
    evidence: edge.evidence,
  };
}

async function ownerEndpointOf({
  entities,
  placement,
  sourceId,
  at,
}: {
  entities: EntityRepository;
  placement: EdgeSourcePlacement;
  sourceId: string;
  at: string;
}): Promise<EndpointResolution> {
  const owner = await entities.ownerEntity({ boxId: placement.boxId });
  if (owner !== null) return { reference: { entityId: owner.entityId }, operations: [], mergeCandidates: [] };
  return {
    reference: { name: EDGE_OWNER_ALIAS, boxId: placement.boxId },
    operations: [
      entities.createEntityOperation({
        request: { name: EDGE_OWNER_ALIAS, aliases: [], kind: EntityKind.Person },
        domain: placement.domain,
        sensitivity: placement.sensitivity,
        boxId: placement.boxId,
        originSourceId: sourceId,
        at,
        mergeCandidates: [],
        role: EntityRole.Owner,
      }),
    ],
    mergeCandidates: [],
  };
}

function endpointResolverOf({
  resolve,
}: {
  resolve: (name: string) => Promise<EndpointResolution>;
}): (name: string) => Promise<EndpointResolution> {
  const resolutions = new Map<string, EndpointResolution>();
  return async (name) => {
    const known = resolutions.get(name);
    if (known !== undefined) return { reference: known.reference, operations: [], mergeCandidates: [] };
    const resolution = await resolve(name);
    resolutions.set(name, resolution);
    return resolution;
  };
}

async function edgeOperationsOfEdge({
  graphRepository,
  edgeOriginRepository,
  endpointOf,
  edge,
  placement,
  sourceId,
  originModel,
  promptVersion,
  at,
  today,
  windowIndex,
  windowSha256,
  review,
}: {
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  endpointOf: (name: string) => Promise<EndpointResolution>;
  edge: ProposedEdge;
  review: NewEdgeReview;
  placement: EdgeSourcePlacement;
  sourceId: string;
  originModel: string;
  promptVersion: string;
  at: string;
  today: string;
  windowIndex: number;
  windowSha256: string;
}): Promise<WriteOperation[]> {
  const validity = validityOf({ edge, sourceDate: placement.sourceDate, today });
  const from = await endpointOf(edge.from);
  const to = await endpointOf(edge.to);
  const edgeOperations = chunkEdgeOperationsOf({
    graphRepository,
    edgeOriginRepository,
    windowIndex,
    windowSha256,
    promptVersion,
    request: {
      from: from.reference,
      to: to.reference,
      relationship: relationshipOf({ edge, validity }),
      originModel,
      sourceId,
      domain: placement.domain,
      sensitivity: placement.sensitivity,
      boxId: placement.boxId,
      status: review.status,
      reviewOrigin: review.reviewOrigin,
      validFromOrigin: validity.origin,
    },
  });
  const mergeOperations = from.mergeCandidates.flatMap(({ entityId, similarity }) =>
    chunkEdgeOperationsOf({
      graphRepository,
      edgeOriginRepository,
      windowIndex,
      windowSha256,
      promptVersion,
      request: {
        from: from.reference,
        to: { entityId },
        relationship: {
          relation: RelationKind.Other,
          label: EDGE_MERGE_CANDIDATE_LABEL,
          validFrom: validity.validFrom,
          validTo: null,
          confidence: similarity,
          evidence: edge.evidence,
        },
        originModel,
        sourceId,
        domain: placement.domain,
        sensitivity: placement.sensitivity,
        boxId: placement.boxId,
        status: FactStatus.Proposed,
        reviewOrigin: ReviewOrigin.Owner,
        validFromOrigin: validity.origin,
      },
    }),
  );
  return [...from.operations, ...to.operations, ...edgeOperations, ...mergeOperations];
}

export function edgeWriterOf({
  auditLog,
  graphRepository,
  edgeOriginRepository,
  sources,
  entities,
  unifiedEntities,
  embedder,
  clock,
  ownerTimeZone,
  originModel,
  promptVersion,
  relationshipReview,
}: {
  auditLog: AuditLog;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  sources: EdgeSourceCatalog;
  entities: EntityRepository;
  unifiedEntities: UnifiedEntityNames;
  embedder: Embedder;
  clock: Clock;
  ownerTimeZone: OwnerTimeZone;
  originModel: string;
  promptVersion: string;
  relationshipReview: OwnerRelationshipReview;
}): EdgeWriter {
  return {
    operationsOf: async ({ sourceId, chunks, isComplete }) => {
      const placement = await sources.placementOf({ sourceId });
      if (placement === null) throw new Error(SOURCE_PLACEMENT_MISSING_MESSAGE);
      const review = newEdgeReviewOf({ mode: await relationshipReview.current() });
      const at = new Date(clock.now()).toISOString();
      const today = todayIsoDate({ clock, timeZone: await ownerTimeZone.current() });
      const endpointOf = endpointResolverOf({
        resolve: (name) => resolveEndpoint({ auditLog, entities, unifiedEntities, embedder, name, placement, sourceId, originModel, at }),
      });
      const placedEdges = chunks.flatMap(({ windowIndex, windowSha256, edges }) =>
        edges.map((edge) => ({ edge, windowIndex, windowSha256 })),
      );
      const edgeOperations = placedEdges.reduce<Promise<WriteOperation[]>>(
        async (previous, { edge, windowIndex, windowSha256 }) => [
          ...(await previous),
          ...(await edgeOperationsOfEdge({
            graphRepository,
            edgeOriginRepository,
            endpointOf,
            edge,
            placement,
            sourceId,
            originModel,
            promptVersion,
            at,
            today,
            windowIndex,
            windowSha256,
            review,
          })),
        ],
        Promise.resolve([]),
      );
      const retirements = isComplete ? [edgeOriginRepository.retireOlderOriginsOperation({ sourceId, promptVersion })] : [];
      return [...(await edgeOperations), ...retirements];
    },
  };
}
