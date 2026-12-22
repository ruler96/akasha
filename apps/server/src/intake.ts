import {
  completeQueueStatement,
  Divergence,
  informedCommitmentStatement,
  informedDateStatement,
  insertEdgeStatement,
  normalizeText,
  proposedFactsStatements,
  targetOfEntity,
  type CommitmentStatus,
  type Domain,
  type EntityRepository,
  type EntityTarget,
  type FactStatus,
  type GrantScope,
  type ProposedRelationship,
  type Sensitivity,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';
import { ensureEntities, resolveEntity, targetOfName } from './entities';
import type { IntakeClassification } from './schemas';

export type ClassificationOutcome = { statements: SqlStatement[]; divergences: Divergence[] };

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
  entities,
  grant,
  targets,
  name,
  boxId,
}: {
  entities: EntityRepository;
  grant: GrantScope;
  targets: Map<string, EntityTarget>;
  name: string;
  boxId: number;
}): Promise<EntityTarget | null> {
  const listed = targets.get(normalizeText({ text: name }));
  if (listed !== undefined) return listed;
  const existing = await resolveEntity({ entities, grant, name, scope: { boxId } });
  if (existing === null) return null;
  return targetOfEntity({ entity: existing });
}

export async function classificationStatements({
  database,
  entities,
  grant,
  classification,
  model,
  sourceId,
  domain,
  sensitivity,
  boxId,
  at,
}: {
  database: SqlDatabase;
  entities: EntityRepository;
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
  const { statements, targets } = await ensureEntities({
    entities,
    grant,
    requests: [
      ...classification.people.map((person) => ({ name: person.canonical, aliases: [person.mention] })),
      ...classification.facts.map((fact) => ({ name: fact.subject, aliases: [] })),
      ...classification.commitments.map((commitment) => ({ name: commitment.who, aliases: [] })),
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
      from: await endpointOf({ entities, grant, targets, name: relationship.from, boxId }),
      to: await endpointOf({ entities, grant, targets, name: relationship.to, boxId }),
    })),
  );
  const resolved = endpoints.flatMap(({ relationship, from, to }) => {
    const isResolved = from !== null && to !== null && from.name !== to.name;
    return isResolved ? [{ relationship, from, to }] : [];
  });
  const dropped = relationships.length - resolved.length;
  return {
    statements: [
      ...statements,
      ...proposedFactsStatements({
        facts: classification.facts,
        entities: classification.facts.map((fact) => targetOfName({ targets, name: fact.subject })),
        model,
        sourceId,
        domain,
        sensitivity,
        boxId,
      }),
      ...resolved.map(({ relationship, from, to }) =>
        insertEdgeStatement({
          from: from.reference,
          to: to.reference,
          relationship: proposedRelationshipOf({ relationship }),
          status: relationship.status,
          originModel: model,
          sourceId,
          domain,
          sensitivity,
          boxId,
        }),
      ),
      ...classification.dates.map((date) => informedDateStatement({ sourceId, date, domain, sensitivity, boxId })),
      ...classification.commitments.map((commitment) =>
        informedCommitmentStatement({
          sourceId,
          owner: targetOfName({ targets, name: commitment.who }).reference,
          commitment,
          status: commitment.status,
          domain,
          sensitivity,
          boxId,
        }),
      ),
      completeQueueStatement({ sourceId }),
    ],
    divergences: dropped > 0 ? [Divergence.UnresolvedEndpoint] : [],
  };
}
