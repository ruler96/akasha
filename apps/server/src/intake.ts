import {
  completeQueueStatement,
  informedCommitmentStatement,
  informedDateStatement,
  proposedFactsStatements,
  type AgentRole,
  type Domain,
  type Sensitivity,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';
import { ensureEntities, targetOfName } from './entities';
import type { IntakeClassification } from './schemas';

export async function classificationStatements({
  database,
  role,
  classification,
  model,
  sourceId,
  domain,
  sensitivity,
  at,
}: {
  database: SqlDatabase;
  role: AgentRole;
  classification: IntakeClassification;
  model: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  at: string;
}): Promise<SqlStatement[]> {
  const { statements, targets } = await ensureEntities({
    database,
    role,
    requests: [
      ...classification.people.map((person) => ({ name: person.canonical, aliases: [person.mention] })),
      ...classification.facts.map((fact) => ({ name: fact.subject, aliases: [] })),
      ...classification.commitments.map((commitment) => ({ name: commitment.who, aliases: [] })),
    ],
    domain,
    sensitivity,
    model,
    sourceId,
    at,
  });
  return [
    ...statements,
    ...proposedFactsStatements({
      facts: classification.facts,
      entities: classification.facts.map((fact) => targetOfName({ targets, name: fact.subject })),
      model,
      sourceId,
      domain,
      sensitivity,
    }),
    ...classification.dates.map((date) => informedDateStatement({ sourceId, date, domain, sensitivity })),
    ...classification.commitments.map((commitment) =>
      informedCommitmentStatement({
        sourceId,
        owner: targetOfName({ targets, name: commitment.who }).reference,
        commitment,
        domain,
        sensitivity,
      }),
    ),
    completeQueueStatement({ sourceId }),
  ];
}
