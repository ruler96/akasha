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
} from '@akasha/core';
import { unjudgedEdgeOperationsOf } from './edge-origin-operations';
import { ensureEntities, resolveEntity, targetOfName } from './entities';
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

async function endpointOf({
  unifiedEntities,
  grant,
  targets,
  name,
  boxId,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  targets: Map<string, EntityTarget>;
  name: string;
  boxId: number;
}): Promise<EntityTarget | null> {
  const listed = targets.get(normalizeText({ text: name }));
  if (listed !== undefined) return listed;
  const existing = await resolveEntity({ unifiedEntities, grant, name, scope: { boxId } });
  if (existing === null) return null;
  return targetOfEntity({ entity: existing });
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
  const { operations, targets } = await ensureEntities({
    entities,
    unifiedEntities,
    auditLog,
    grant,
    requests: [
      ...classification.people.map((person) => ({ name: person.canonical, aliases: [person.mention], kind: EntityKind.Person })),
      ...classification.facts.map((fact) => ({ name: fact.subject, aliases: [], kind: EntityKind.Person })),
      ...classification.commitments.map((commitment) => ({ name: commitment.who, aliases: [], kind: EntityKind.Person })),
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
      from: await endpointOf({ unifiedEntities, grant, targets, name: relationship.from, boxId }),
      to: await endpointOf({ unifiedEntities, grant, targets, name: relationship.to, boxId }),
    })),
  );
  const resolved = endpoints.flatMap(({ relationship, from, to }) => {
    const isResolved = from !== null && to !== null && from.name !== to.name;
    return isResolved ? [{ relationship, from, to }] : [];
  });
  const dropped = relationships.length - resolved.length;
  return {
    operations: [
      ...operations,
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
            from: from.reference,
            to: to.reference,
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
