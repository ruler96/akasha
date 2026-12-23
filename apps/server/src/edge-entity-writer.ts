import {
  AgentRole,
  EDGE_ENTITY_SIMILARITY_THRESHOLD,
  EDGE_EXTRACTED_CONFIDENCE,
  EDGE_MERGE_CANDIDATE_LABEL,
  EDGE_NAME_TOKEN_MIN_LENGTH,
  EDGE_OWNER_ALIAS,
  EmbedOutcomeKind,
  FactStatus,
  RelationKind,
  normalizeText,
  EntityDecisionKind,
  resolveEntityDecisionOf,
  type Clock,
  type Embedder,
  type EntityCandidate,
  type EntityRepository,
  type EntityReference,
  type GrantScope,
  type ProposedEdge,
  type AuditLog,
  type GraphRepository,
  type EdgeOriginRepository,
  type UnitOfWork,
  type WriteOperation,
  type EdgeSourceCatalog,
  type EdgeSourcePlacement,
} from '@akasha/core';
import { unjudgedEdgeOperationsOf } from './edge-origin-operations';
import type { EdgeWriter } from './edge-extraction-runner';
import { ensureEntities, resolveEntity, targetOfName } from './entities';

const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const EMBEDDING_FAILED_MESSAGE = 'the embedder failed while comparing entity names';
const SOURCE_PLACEMENT_MISSING_MESSAGE = 'the source of the edges is not in the brain';

type EndpointResolution = {
  reference: EntityReference;
  operations: WriteOperation[];
  mergeCandidates: { entityId: number; similarity: number }[];
};

function isOwnerAlias({ name }: { name: string }): boolean {
  return normalizeText({ text: name }) === EDGE_OWNER_ALIAS;
}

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
  embedder,
  name,
  placement,
  sourceId,
  originModel,
  at,
}: {
  auditLog: AuditLog;
  entities: EntityRepository;
  embedder: Embedder;
  name: string;
  placement: EdgeSourcePlacement;
  sourceId: string;
  originModel: string;
  at: string;
}): Promise<EndpointResolution> {
  const exact = await resolveEntity({ entities, grant: OWNER_GRANT, name, scope: { boxId: placement.boxId } });
  if (exact !== null) return { reference: { entityId: exact.entityId }, operations: [], mergeCandidates: [] };
  const visible = await entities.visibleEntities({ grant: OWNER_GRANT });
  const nearby = visible.filter((candidate) => candidate.boxId === placement.boxId && sharesTokenWith({ name, candidate }));
  const scores = await similarityScoresOf({ name, candidates: nearby, embedder });
  const decision = resolveEntityDecisionOf({
    name,
    ownerEntityId: null,
    candidates: scores.map(({ entityId, name: candidateName, similarity }) => ({ entityId, names: [candidateName], similarity })),
  });
  const ensured = await ensureEntities({
    entities,
    auditLog,
    grant: OWNER_GRANT,
    requests: [{ name, aliases: [] }],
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

function relationshipOf({ edge, at }: { edge: ProposedEdge; at: string }): {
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
    validFrom: at,
    validTo: null,
    confidence: EDGE_EXTRACTED_CONFIDENCE,
    evidence: edge.evidence,
  };
}

async function writeEdge({
  unitOfWork,
  auditLog,
  graphRepository,
  edgeOriginRepository,
  entities,
  embedder,
  edge,
  placement,
  sourceId,
  originModel,
  at,
}: {
  unitOfWork: UnitOfWork;
  auditLog: AuditLog;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  entities: EntityRepository;
  embedder: Embedder;
  edge: ProposedEdge;
  placement: EdgeSourcePlacement;
  sourceId: string;
  originModel: string;
  at: string;
}): Promise<void> {
  if (isOwnerAlias({ name: edge.from }) || isOwnerAlias({ name: edge.to })) return;
  const from = await resolveEndpoint({ auditLog, entities, embedder, name: edge.from, placement, sourceId, originModel, at });
  const to = await resolveEndpoint({ auditLog, entities, embedder, name: edge.to, placement, sourceId, originModel, at });
  const edgeOperations = unjudgedEdgeOperationsOf({
    graphRepository,
    edgeOriginRepository,
    request: {
      from: from.reference,
      to: to.reference,
      relationship: relationshipOf({ edge, at }),
      originModel,
      sourceId,
      domain: placement.domain,
      sensitivity: placement.sensitivity,
      boxId: placement.boxId,
      status: FactStatus.Proposed,
    },
  });
  const mergeOperations = from.mergeCandidates.flatMap(({ entityId, similarity }) =>
    unjudgedEdgeOperationsOf({
      graphRepository,
      edgeOriginRepository,
      request: {
        from: from.reference,
        to: { entityId },
        relationship: {
          relation: RelationKind.Other,
          label: EDGE_MERGE_CANDIDATE_LABEL,
          validFrom: at,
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
      },
    }),
  );
  await unitOfWork.commit({ operations: [...from.operations, ...to.operations, ...edgeOperations, ...mergeOperations] });
}

export function edgeWriterOf({
  unitOfWork,
  auditLog,
  graphRepository,
  edgeOriginRepository,
  sources,
  entities,
  embedder,
  clock,
  originModel,
}: {
  unitOfWork: UnitOfWork;
  auditLog: AuditLog;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  sources: EdgeSourceCatalog;
  entities: EntityRepository;
  embedder: Embedder;
  clock: Clock;
  originModel: string;
}): EdgeWriter {
  return {
    write: async ({ sourceId, edges }) => {
      const placement = await sources.placementOf({ sourceId });
      if (placement === null) throw new Error(SOURCE_PLACEMENT_MISSING_MESSAGE);
      const at = new Date(clock.now()).toISOString();
      await edges.reduce(
        (previous, edge) =>
          previous.then(() =>
            writeEdge({
              unitOfWork,
              auditLog,
              graphRepository,
              edgeOriginRepository,
              entities,
              embedder,
              edge,
              placement,
              sourceId,
              originModel,
              at,
            }),
          ),
        Promise.resolve(),
      );
    },
  };
}
