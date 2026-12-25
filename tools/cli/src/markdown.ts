import { type ExportedRecordOf } from '@akasha/client';
import { DATABASE_TRUE, type ExportRecordKind, LINE_SEPARATOR } from '@akasha/core';
import { NO_END_DATE_LABEL } from './constants';

type Box = ExportedRecordOf<ExportRecordKind.Box>;
type Source = ExportedRecordOf<ExportRecordKind.Source>;
type Entity = ExportedRecordOf<ExportRecordKind.EntityName>;
type Alias = ExportedRecordOf<ExportRecordKind.Alias>;
type Fact = ExportedRecordOf<ExportRecordKind.Fact>;
type Edge = ExportedRecordOf<ExportRecordKind.Edge>;
type Commitment = ExportedRecordOf<ExportRecordKind.Commitment>;
type FrontmatterValue = string | number | boolean | null | string[];
type EntityNames = Map<number, string>;

const FRONTMATTER_FENCE = '---';

export class EntityNotInExportError extends Error {
  readonly entityId: number;

  constructor({ entityId }: { entityId: number }) {
    super('EntityNotInExport');
    this.entityId = entityId;
  }
}

function frontmatter({ fields }: { fields: Record<string, FrontmatterValue> }): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return [FRONTMATTER_FENCE, ...lines, FRONTMATTER_FENCE].join(LINE_SEPARATOR);
}

function nameOf({ entityId, entityNames }: { entityId: number; entityNames: EntityNames }): string {
  const name = entityNames.get(entityId);
  if (name === undefined) throw new EntityNotInExportError({ entityId });
  return name;
}

function validityOf({ validFrom, validTo }: { validFrom: string; validTo: string | null }): string {
  return `${validFrom} to ${validTo === null ? NO_END_DATE_LABEL : validTo}`;
}

function factLine({ fact, entityNames }: { fact: Fact; entityNames: EntityNames }): string {
  const subject = nameOf({ entityId: fact.subjectEntityId, entityNames });
  const validity = validityOf({ validFrom: fact.validFrom, validTo: fact.validTo });
  return `- ${subject}: ${fact.predicate} = ${fact.objectText} (${validity}; ${fact.status}; confidence ${fact.confidence})`;
}

function edgeLine({ edge, entityNames }: { edge: Edge; entityNames: EntityNames }): string {
  const from = nameOf({ entityId: edge.fromEntityId, entityNames });
  const to = nameOf({ entityId: edge.toEntityId, entityNames });
  const label = edge.label === null ? '' : ` "${edge.label}"`;
  const validity = validityOf({ validFrom: edge.validFrom, validTo: edge.validTo });
  return `- ${from} ${edge.relation}${label} ${to} (${validity}; ${edge.status}; confidence ${edge.confidence})`;
}

function commitmentLine({ commitment }: { commitment: Commitment }): string {
  return `- ${commitment.description} (due ${commitment.dueDate}; ${commitment.status})`;
}

function section({ heading, lines }: { heading: string; lines: string[] }): string {
  return [`## ${heading}`, '', ...lines].join(LINE_SEPARATOR);
}

function document({ parts }: { parts: string[] }): string {
  return `${parts.join(`${LINE_SEPARATOR}${LINE_SEPARATOR}`)}${LINE_SEPARATOR}`;
}

export function renderSourceDocument({
  source,
  box,
  facts,
  edges,
  entityNames,
}: {
  source: Source;
  box: Box;
  facts: Fact[];
  edges: Edge[];
  entityNames: EntityNames;
}): string {
  const header = frontmatter({
    fields: {
      source_id: source.id,
      content_hash: source.contentHash,
      ingested_at: source.ingestedAt,
      occurred_at: source.occurredAt,
      original_date: source.originalDate,
      external_reference: source.externalReference,
      media_type: source.mediaType,
      url: source.url,
      domain: source.domain,
      sensitivity: source.sensitivity,
      box: box.slug,
      restricted: box.restricted === DATABASE_TRUE,
      injection_suspected: source.injectionSuspected === DATABASE_TRUE,
    },
  });
  const text = source.text === null ? [] : [source.text];
  return document({
    parts: [
      header,
      `# ${source.title}`,
      ...text,
      section({ heading: 'Facts', lines: facts.map((fact) => factLine({ fact, entityNames })) }),
      section({ heading: 'Relationships', lines: edges.map((edge) => edgeLine({ edge, entityNames })) }),
    ],
  });
}

export function renderEntityDocument({
  entity,
  box,
  aliases,
  facts,
  edges,
  commitments,
  entityNames,
}: {
  entity: Entity;
  box: Box;
  aliases: Alias[];
  facts: Fact[];
  edges: Edge[];
  commitments: Commitment[];
  entityNames: EntityNames;
}): string {
  const header = frontmatter({
    fields: {
      entity_id: entity.entityId,
      kind: entity.kind,
      domain: entity.domain,
      sensitivity: entity.sensitivity,
      box: box.slug,
      restricted: box.restricted === DATABASE_TRUE,
      aliases: aliases.map((alias) => alias.alias),
    },
  });
  return document({
    parts: [
      header,
      `# ${entity.name}`,
      section({ heading: 'Facts', lines: facts.map((fact) => factLine({ fact, entityNames })) }),
      section({ heading: 'Relationships', lines: edges.map((edge) => edgeLine({ edge, entityNames })) }),
      section({ heading: 'Commitments', lines: commitments.map((commitment) => commitmentLine({ commitment })) }),
    ],
  });
}
