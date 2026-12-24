import {
  Divergence,
  normalizeText,
  targetOfEntity,
  type AuditLog,
  type CommitmentStatus,
  type Domain,
  type EntityRepository,
  type EntityTarget,
  type FactStatus,
  type GraphRepository,
  type EdgeOriginRepository,
  type GrantScope,
  type ProposedRelationship,
  type Sensitivity,
  type WriteOperation,
  EntityKind,
  type UnifiedEntityNames,
  type EntityRequest,
} from '@akasha/core';
import { unjudgedEdgeOperationsOf } from './edge-origin-operations';
import { attachEntityNameOperation, ensureEntities, nameDecisionOf, targetOfName, visibleNamesOf } from './entities';
import type { IntakeClassification } from './schemas';

export type ClassificationOutcome = { operations: WriteOperation[]; divergences: Divergence[] };

type Relationship = NonNullable<IntakeClassification['relationships']>[number] & { status?: FactStatus };

export type ReviewedClassification = Omit<IntakeClassification, 'facts' | 'commitments' | 'relationships'> & {
  facts: (IntakeClassification['facts'][number] & { validTo?: string; status?: FactStatus })[];
  commitments: (IntakeClassification['commitments'][number] & { status?: CommitmentStatus })[];
  relationships?: Relationship[];
};

export function proposedRelationshipOf({ relationship }: { relationship: Relationship }): ProposedRelationship {
  return {
    relation: relationship.relation,
    label: relationship.label === undefined ? null : relationship.label,
    validFrom: relationship.validFrom,
    validTo: relationship.validTo === undefined ? null : relationship.validTo,
    confidence: relationship.confidence,
    evidence: relationship.evidence,
  };
}

type EndpointOutcome = { target: EntityTarget; operations: WriteOperation[] };

async function endpointOf({
  unifiedEntities,
  grant,
  targets,
  name,
  boxId,
  domain,
  sensitivity,
  sourceId,
  at,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  targets: Map<string, EntityTarget>;
  name: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  sourceId: string;
  at: string;
}): Promise<EndpointOutcome | null> {
  const listed = targets.get(normalizeText({ text: name }));
  if (listed !== undefined) return { target: listed, operations: [] };
  const request: EntityRequest = { name, aliases: [], kind: EntityKind.Person };
  const names = await visibleNamesOf({ unifiedEntities, grant, request });
  const { entity } = nameDecisionOf({ request, boxId, names });
  if (entity === null) return null;
  const target = targetOfEntity({ entity });
  if (entity.boxId === boxId) return { target, operations: [] };
  return {
    target,
    operations: [
      attachEntityNameOperation({
        unifiedEntities,
        entityId: entity.entityId,
        name,
        kind: EntityKind.Person,
        boxId,
        domain,
        sensitivity,
        originSourceId: sourceId,
        at,
      }),
    ],
  };
}

async function unmatchedEndpointRequestsOf({
  unifiedEntities,
  grant,
  names,
  boxId,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  names: string[];
  boxId: number;
}): Promise<EntityRequest[]> {
  const decisions = await Promise.all(
    names.map(async (name) => {
      const request: EntityRequest = { name, aliases: [], kind: EntityKind.Person };
      const visible = await visibleNamesOf({ unifiedEntities, grant, request });
      return { request, decision: nameDecisionOf({ request, boxId, names: visible }) };
    }),
  );
  return decisions.filter(({ decision }) => decision.entity === null && decision.mergeCandidates.length > 0).map(({ request }) => request);
}

export async function classificationOperations({
  entities,
  unifiedEntities,
  auditLog,
  graphRepository,
  edgeOriginRepository,
  grant,
  classification,
  model,
  sourceId,
  domain,
  sensitivity,
  boxId,
  at,
}: {
  entities: EntityRepository;
  unifiedEntities: UnifiedEntityNames;
  auditLog: AuditLog;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  grant: GrantScope;
  classification: ReviewedClassification;
  model: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  at: string;
}): Promise<ClassificationOutcome> {
  const relationships: Relationship[] = classification.relationships === undefined ? [] : classification.relationships;
  const endpointNames = relationships.flatMap((relationship) => [relationship.from, relationship.to]);
  const unmatchedEndpoints = await unmatchedEndpointRequestsOf({ unifiedEntities, grant, names: endpointNames, boxId });
  const { operations, targets } = await ensureEntities({
    entities,
    unifiedEntities,
    auditLog,
    grant,
    requests: [
      ...classification.people.map((person) => ({ name: person.canonical, aliases: [person.mention], kind: EntityKind.Person })),
      ...classification.facts.map((fact) => ({ name: fact.subject, aliases: [], kind: EntityKind.Person })),
      ...classification.commitments.map((commitment) => ({ name: commitment.who, aliases: [], kind: EntityKind.Person })),
      ...unmatchedEndpoints,
    ],
    domain,
    sensitivity,
    boxId,
    model,
    sourceId,
    at,
  });
  const endpoints = await Promise.all(
    relationships.map(async (relationship) => ({
      relationship,
      from: await endpointOf({ unifiedEntities, grant, targets, name: relationship.from, boxId, domain, sensitivity, sourceId, at }),
      to: await endpointOf({ unifiedEntities, grant, targets, name: relationship.to, boxId, domain, sensitivity, sourceId, at }),
    })),
  );
  const resolved = endpoints.flatMap(({ relationship, from, to }) => {
    const isResolved = from !== null && to !== null && from.target.name !== to.target.name;
    return isResolved ? [{ relationship, from, to }] : [];
  });
  const dropped = relationships.length - resolved.length;
  return {
    operations: [
      ...operations,
      ...resolved.flatMap(({ from, to }) => [...from.operations, ...to.operations]),
      graphRepository.proposedFactsOperation({
        facts: classification.facts,
        entities: classification.facts.map((fact) => targetOfName({ targets, name: fact.subject })),
        model,
        sourceId,
        domain,
        sensitivity,
        boxId,
      }),
      ...resolved.flatMap(({ relationship, from, to }) =>
        unjudgedEdgeOperationsOf({
          graphRepository,
          edgeOriginRepository,
          request: {
            from: from.target.reference,
            to: to.target.reference,
            relationship: proposedRelationshipOf({ relationship }),
            status: relationship.status,
            originModel: model,
            sourceId,
            domain,
            sensitivity,
            boxId,
          },
        }),
      ),
      ...classification.dates.map((date) => graphRepository.informedDateOperation({ sourceId, date, domain, sensitivity, boxId })),
      ...classification.commitments.map((commitment) =>
        graphRepository.informedCommitmentOperation({
          sourceId,
          owner: targetOfName({ targets, name: commitment.who }).reference,
          commitment,
          status: commitment.status,
          domain,
          sensitivity,
          boxId,
        }),
      ),
      graphRepository.completeQueueOperation({ sourceId }),
    ],
    divergences: dropped > 0 ? [Divergence.UnresolvedEndpoint] : [],
  };
}
