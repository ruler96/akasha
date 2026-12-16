import { DATABASE_FALSE, DATABASE_TRUE, PREDICATE_SEPARATOR, STORAGE_PREFIX } from './constants';
import type { Domain, MediaType, Sensitivity } from './contract';
import { CommitmentStatus, Divergence, EnrichmentStatus, EntityKind, EvidenceKind, FactStatus, SearchKind } from './graph-enums';
import type { Excerpt } from './segments';
import type { SqlParameter, SqlStatement } from './sql-database';
import { normalizeText } from './text';

export type EntityRequest = { name: string; aliases: string[] };

export type EntityLocator = { name: string; domain: Domain; sensitivity: Sensitivity };

export type EntityReference = { entityId: number } | EntityLocator;

export type EntityTarget = { name: string; reference: EntityReference };

export type ResolvedEntity = { entityId: number; name: string; kind: string };

export type ProposedFact = { predicate: string; object: string; validFrom: string; confidence: number };

const EVIDENCE_COLUMNS = 'source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity';
const INDEX_COLUMNS = 'text, kind, reference, source_id, domain, sensitivity';
const ENTITY_BY_LOCATOR_SQL = '(SELECT id FROM entities WHERE canonical_name = ? AND domain = ? AND sensitivity = ?)';

function unreferencedEntityCondition({ entityColumn }: { entityColumn: string }): string {
  return `NOT EXISTS (SELECT 1 FROM facts WHERE subject_entity_id = ${entityColumn} OR object_entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM commitments WHERE owner_entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM evidence WHERE entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM edges WHERE from_entity_id = ${entityColumn} OR to_entity_id = ${entityColumn})`;
}

function entityOperand({ reference }: { reference: EntityReference }): { sql: string; params: SqlParameter[] } {
  if ('entityId' in reference) return { sql: '?', params: [reference.entityId] };
  return { sql: ENTITY_BY_LOCATOR_SQL, params: [reference.name, reference.domain, reference.sensitivity] };
}

export function targetOfEntity({ entity }: { entity: ResolvedEntity }): EntityTarget {
  return { name: entity.name, reference: { entityId: entity.entityId } };
}

export function factIndexText({ subjectName, predicate, object }: { subjectName: string; predicate: string; object: string }): string {
  return `${subjectName} ${predicate.replace(PREDICATE_SEPARATOR, ' ')} ${object}`;
}

export function intakeStatements({
  sourceId,
  mediaType,
  contentHash,
  domain,
  sensitivity,
  at,
  excerpts,
  title,
  occurredAt,
  url,
  intakeModel,
  injectionSuspected,
  divergences,
}: {
  sourceId: string;
  mediaType: MediaType;
  contentHash: string;
  domain: Domain;
  sensitivity: Sensitivity;
  at: string;
  excerpts: Excerpt[];
  title: string;
  occurredAt: string | null;
  url: string | null;
  intakeModel: string;
  injectionSuspected: boolean;
  divergences: Divergence[];
}): SqlStatement[] {
  const source: SqlStatement = {
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      sourceId,
      mediaType,
      contentHash,
      `${STORAGE_PREFIX}/${sourceId}`,
      at,
      domain,
      sensitivity,
      injectionSuspected ? DATABASE_TRUE : DATABASE_FALSE,
      title,
      occurredAt,
      url,
      intakeModel,
      JSON.stringify(divergences),
    ],
  };
  const queueItem: SqlStatement = {
    sql: 'INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
    params: [sourceId, excerpts.map((excerpt) => excerpt.quote).join('\n'), EnrichmentStatus.Pending, at, domain, sensitivity],
  };
  const excerptStatements = excerpts.flatMap(({ quote, spanStart, spanEnd }): SqlStatement[] => [
    {
      sql: `INSERT INTO evidence (${EVIDENCE_COLUMNS}) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      params: [sourceId, EvidenceKind.Excerpt, quote, spanStart, spanEnd, domain, sensitivity],
    },
    {
      sql: `INSERT INTO search_index (${INDEX_COLUMNS}) VALUES (?, ?, last_insert_rowid(), ?, ?, ?)`,
      params: [quote, SearchKind.Excerpt, sourceId, domain, sensitivity],
    },
  ]);
  return [source, ...excerptStatements, queueItem];
}

function insertFactStatement({
  entity,
  predicate,
  object,
  validFrom,
  confidence,
  originModel,
  status,
  sourceId,
  domain,
  sensitivity,
}: {
  entity: EntityReference;
  predicate: string;
  object: string;
  validFrom: string;
  confidence: number;
  originModel: string;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement {
  const subject = entityOperand({ reference: entity });
  return {
    sql: `INSERT INTO facts (subject_entity_id, predicate, object_text, object_entity_id, valid_from, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity)
      VALUES (${subject.sql}, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    params: [...subject.params, predicate, object, validFrom, confidence, originModel, status, sourceId, domain, sensitivity],
  };
}

function indexFactStatement({
  indexText,
  sourceId,
  domain,
  sensitivity,
}: {
  indexText: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement {
  return {
    sql: `INSERT INTO search_index (${INDEX_COLUMNS}) VALUES (?, ?, last_insert_rowid(), ?, ?, ?)`,
    params: [indexText, SearchKind.Fact, sourceId, domain, sensitivity],
  };
}

export function insertFactStatements(parameters: {
  entity: EntityReference;
  predicate: string;
  object: string;
  validFrom: string;
  confidence: number;
  originModel: string;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  indexText: string;
}): SqlStatement[] {
  return [insertFactStatement(parameters), indexFactStatement(parameters)];
}

export function correctFactStatements({
  oldFactId,
  entityId,
  predicate,
  newObject,
  validFrom,
  sourceId,
  domain,
  sensitivity,
  indexText,
  originModel,
  status,
}: {
  oldFactId: number;
  entityId: number;
  predicate: string;
  newObject: string;
  validFrom: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  indexText: string;
  originModel: string;
  status: FactStatus;
}): SqlStatement[] {
  return [
    insertFactStatement({
      entity: { entityId },
      predicate,
      object: newObject,
      validFrom,
      confidence: 1,
      originModel,
      status,
      sourceId,
      domain,
      sensitivity,
    }),
    { sql: 'UPDATE facts SET valid_to = ?, superseded_by = last_insert_rowid() WHERE id = ?', params: [validFrom, oldFactId] },
    indexFactStatement({ indexText, sourceId, domain, sensitivity }),
  ];
}

export function reviewFactStatement({ factId, status }: { factId: number; status: FactStatus }): SqlStatement {
  return { sql: 'UPDATE facts SET status = ? WHERE id = ?', params: [status, factId] };
}

export function completeQueueStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'UPDATE enrichment_queue SET status = ? WHERE source_id = ?', params: [EnrichmentStatus.Done, sourceId] };
}

export function forgetSourceStatements({ sourceId }: { sourceId: string }): SqlStatement[] {
  return [
    { sql: 'DELETE FROM search_index WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM facts WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM commitments WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM evidence WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM enrichment_queue WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM sources WHERE id = ?', params: [sourceId] },
    {
      sql: `UPDATE OR IGNORE entities
        SET canonical_name = (
          SELECT alias FROM entity_aliases WHERE entity_aliases.entity_id = entities.id AND entity_aliases.origin_source_id <> ? ORDER BY rowid LIMIT 1
        )
        WHERE entities.origin_source_id = ?
          AND NOT (${unreferencedEntityCondition({ entityColumn: 'entities.id' })})
          AND EXISTS (SELECT 1 FROM entity_aliases WHERE entity_aliases.entity_id = entities.id AND entity_aliases.origin_source_id <> ?)`,
      params: [sourceId, sourceId, sourceId],
    },
    { sql: 'DELETE FROM entity_aliases WHERE origin_source_id = ?', params: [sourceId] },
    {
      sql: `DELETE FROM entity_aliases
        WHERE entity_id IN (
          SELECT id FROM entities
          WHERE NOT EXISTS (SELECT 1 FROM sources WHERE sources.id = entities.origin_source_id)
            AND ${unreferencedEntityCondition({ entityColumn: 'entities.id' })}
        )`,
      params: [],
    },
    {
      sql: `DELETE FROM entities
        WHERE NOT EXISTS (SELECT 1 FROM sources WHERE sources.id = entities.origin_source_id)
          AND ${unreferencedEntityCondition({ entityColumn: 'entities.id' })}`,
      params: [],
    },
  ];
}

export function mergeEntitiesStatements({ fromEntityId, intoEntityId }: { fromEntityId: number; intoEntityId: number }): SqlStatement[] {
  const move: SqlParameter[] = [intoEntityId, fromEntityId];
  return [
    { sql: 'UPDATE OR IGNORE entity_aliases SET entity_id = ? WHERE entity_id = ?', params: move },
    { sql: 'DELETE FROM entity_aliases WHERE entity_id = ?', params: [fromEntityId] },
    { sql: 'UPDATE facts SET subject_entity_id = ? WHERE subject_entity_id = ?', params: move },
    { sql: 'UPDATE facts SET object_entity_id = ? WHERE object_entity_id = ?', params: move },
    { sql: 'UPDATE commitments SET owner_entity_id = ? WHERE owner_entity_id = ?', params: move },
    { sql: 'UPDATE evidence SET entity_id = ? WHERE entity_id = ?', params: move },
    { sql: 'UPDATE OR IGNORE edges SET from_entity_id = ? WHERE from_entity_id = ?', params: move },
    { sql: 'UPDATE OR IGNORE edges SET to_entity_id = ? WHERE to_entity_id = ?', params: move },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? OR to_entity_id = ?', params: [fromEntityId, fromEntityId] },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? AND to_entity_id = ?', params: [intoEntityId, intoEntityId] },
    { sql: 'DELETE FROM entities WHERE id = ?', params: [fromEntityId] },
  ];
}

export function proposedFactsStatements({
  facts,
  entities,
  model,
  sourceId,
  domain,
  sensitivity,
}: {
  facts: ProposedFact[];
  entities: EntityTarget[];
  model: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement[] {
  return facts.flatMap((fact, index) => {
    const entity = entities[index];
    if (entity === undefined) throw new Error(`Fact without resolved entity at position ${index}`);
    return insertFactStatements({
      entity: entity.reference,
      predicate: fact.predicate,
      object: fact.object,
      validFrom: fact.validFrom,
      confidence: fact.confidence,
      originModel: model,
      status: FactStatus.Proposed,
      sourceId,
      domain,
      sensitivity,
      indexText: factIndexText({ subjectName: entity.name, predicate: fact.predicate, object: fact.object }),
    });
  });
}

export function informedDateStatement({
  sourceId,
  date,
  domain,
  sensitivity,
}: {
  sourceId: string;
  date: { iso: string; what: string };
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement {
  return {
    sql: `INSERT INTO evidence (${EVIDENCE_COLUMNS}) VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
    params: [sourceId, EvidenceKind.Date, date.what, date.iso, domain, sensitivity],
  };
}

export function informedCommitmentStatement({
  sourceId,
  owner,
  commitment,
  domain,
  sensitivity,
}: {
  sourceId: string;
  owner: EntityReference;
  commitment: { what: string; due: string };
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement {
  const ownerOperand = entityOperand({ reference: owner });
  return {
    sql: `INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity)
      VALUES (${ownerOperand.sql}, ?, ?, ?, ?, NULL, ?, ?)`,
    params: [...ownerOperand.params, commitment.what, commitment.due, CommitmentStatus.Open, sourceId, domain, sensitivity],
  };
}

export function createEntityStatements({
  request,
  domain,
  sensitivity,
  originSourceId,
}: {
  request: EntityRequest;
  domain: Domain;
  sensitivity: Sensitivity;
  originSourceId: string;
}): SqlStatement[] {
  const entity: SqlStatement = {
    sql: 'INSERT OR IGNORE INTO entities (canonical_name, kind, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?)',
    params: [request.name, EntityKind.Person, domain, sensitivity, originSourceId],
  };
  const aliases = [request.name, ...request.aliases].map((alias): SqlStatement => ({
    sql: `INSERT OR IGNORE INTO entity_aliases (normalized_alias, alias, entity_id, domain, sensitivity, origin_source_id)
      SELECT ?, ?, id, ?, ?, ? FROM entities WHERE canonical_name = ? AND domain = ? AND sensitivity = ?`,
    params: [normalizeText({ text: alias }), alias, domain, sensitivity, originSourceId, request.name, domain, sensitivity],
  }));
  return [entity, ...aliases];
}
