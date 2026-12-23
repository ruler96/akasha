import { nameReferencedSql } from './unified-name-sql';
import {
  CommitmentStatus,
  DATABASE_FALSE,
  DATABASE_TRUE,
  EDGE_MERGE_CANDIDATE_LABEL,
  EnrichmentStatus,
  EvidenceKind,
  factIndexText,
  CandidateReason,
  CandidateStatus,
  FactStatus,
  isSymmetricRelation,
  normalizeText,
  SearchKind,
  STORAGE_PREFIX,
  type Domain,
  type EntityAliasMatch,
  type EntityReference,
  type EntityRequest,
  type RelationKind,
  ReviewOrigin,
  type EntityTarget,
  queuedTextOf,
  type Excerpt,
  type IntakeInsert,
  type MediaType,
  type ProposedFact,
  type ProposedRelationship,
  type Sensitivity,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';

export function reviewFactStatement({ factId, status }: { factId: number; status: FactStatus }): SqlStatement {
  return { sql: 'UPDATE facts_unified SET status = ? WHERE id = ?', params: [status, factId] };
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
    {
      sql: 'DELETE FROM edge_origins WHERE edge_id IN (SELECT id FROM edges WHERE from_entity_id = ? OR to_entity_id = ? OR (from_entity_id = ? AND to_entity_id = ?))',
      params: [fromEntityId, fromEntityId, intoEntityId, intoEntityId],
    },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? OR to_entity_id = ?', params: [fromEntityId, fromEntityId] },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? AND to_entity_id = ?', params: [intoEntityId, intoEntityId] },
    {
      sql: `INSERT OR IGNORE INTO identity_links (entity_a_id, entity_b_id, confirmed_at)
        SELECT MIN(?, CASE WHEN entity_a_id = ? THEN entity_b_id ELSE entity_a_id END),
          MAX(?, CASE WHEN entity_a_id = ? THEN entity_b_id ELSE entity_a_id END), confirmed_at
        FROM identity_links WHERE (entity_a_id = ? OR entity_b_id = ?) AND entity_a_id <> ? AND entity_b_id <> ?`,
      params: [intoEntityId, fromEntityId, intoEntityId, fromEntityId, fromEntityId, fromEntityId, intoEntityId, intoEntityId],
    },
    { sql: 'DELETE FROM identity_links WHERE entity_a_id = ? OR entity_b_id = ?', params: [fromEntityId, fromEntityId] },
    { sql: 'DELETE FROM entities WHERE id = ?', params: [fromEntityId] },
  ];
}

export function reviewEdgeStatement({ edgeId, status }: { edgeId: number; status: FactStatus }): SqlStatement {
  return { sql: 'UPDATE edges_unified SET status = ?, review_origin = ? WHERE id = ?', params: [status, ReviewOrigin.Owner, edgeId] };
}

export function acceptAutomaticallyStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `UPDATE edges_unified SET status = ?, review_origin = ? WHERE id IN (SELECT id FROM edges_unified WHERE status = ? AND label IS NOT ? ORDER BY id LIMIT ?)`,
    params: [FactStatus.Accepted, ReviewOrigin.Automatic, FactStatus.Proposed, EDGE_MERGE_CANDIDATE_LABEL, limit],
  };
}

export function linkIdentityStatement({ entityAId, entityBId, at }: { entityAId: number; entityBId: number; at: string }): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (MIN(?, ?), MAX(?, ?), ?)',
    params: [entityAId, entityBId, entityAId, entityBId, at],
  };
}

const EVIDENCE_COLUMNS = 'source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id';
const INDEX_COLUMNS = 'text, kind, reference, source_id, domain, sensitivity, box_id';
const ENTITY_BY_LOCATOR_SQL = '(SELECT entity_id FROM entity_names WHERE normalized_name = ? AND box_id = ?)';

function unreferencedEntityCondition({ entityColumn }: { entityColumn: string }): string {
  return `NOT EXISTS (SELECT 1 FROM facts WHERE subject_entity_id = ${entityColumn} OR object_entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM commitments WHERE owner_entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM evidence WHERE entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM edges WHERE from_entity_id = ${entityColumn} OR to_entity_id = ${entityColumn})
          AND NOT EXISTS (SELECT 1 FROM identity_links WHERE entity_a_id = ${entityColumn} OR entity_b_id = ${entityColumn})`;
}

function entityOperand({ reference }: { reference: EntityReference }): { sql: string; params: SqlParameter[] } {
  if ('entityId' in reference) return { sql: '?', params: [reference.entityId] };
  return { sql: ENTITY_BY_LOCATOR_SQL, params: [normalizeText({ text: reference.name }), reference.boxId] };
}

export function intakeStatements({
  sourceId,
  mediaType,
  contentHash,
  domain,
  sensitivity,
  boxId,
  at,
  excerpts,
  title,
  occurredAt,
  url,
  intakeModel,
  injectionSuspected,
  divergences,
  originalDate,
  externalReference,
}: IntakeInsert): SqlStatement[] {
  const source: SqlStatement = {
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, box_id, injection_suspected, title, occurred_at, url, intake_model, divergences, original_date, external_reference)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      sourceId,
      mediaType,
      contentHash,
      `${STORAGE_PREFIX}/${sourceId}`,
      at,
      domain,
      sensitivity,
      boxId,
      injectionSuspected ? DATABASE_TRUE : DATABASE_FALSE,
      title,
      occurredAt,
      url,
      intakeModel,
      JSON.stringify(divergences),
      originalDate,
      externalReference,
    ],
  };
  const titleIndex: SqlStatement = {
    sql: `INSERT INTO search_index (${INDEX_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params: [title, SearchKind.Title, sourceId, sourceId, domain, sensitivity, boxId],
  };
  const queueItem: SqlStatement = {
    sql: 'INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [sourceId, queuedTextOf({ excerpts }), EnrichmentStatus.Pending, at, domain, sensitivity, boxId],
  };
  return [source, titleIndex, ...excerptStatements({ sourceId, excerpts, domain, sensitivity, boxId }), queueItem];
}

export function excerptStatements({
  sourceId,
  excerpts,
  domain,
  sensitivity,
  boxId,
}: {
  sourceId: string;
  excerpts: Excerpt[];
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement[] {
  return excerpts.flatMap(({ quote, spanStart, spanEnd }): SqlStatement[] => [
    {
      sql: `INSERT INTO evidence_unified (${EVIDENCE_COLUMNS}) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
      params: [sourceId, EvidenceKind.Excerpt, quote, spanStart, spanEnd, domain, sensitivity, boxId],
    },
    {
      sql: `INSERT INTO search_index (${INDEX_COLUMNS}) VALUES (?, ?, last_insert_rowid(), ?, ?, ?, ?)`,
      params: [quote, SearchKind.Excerpt, sourceId, domain, sensitivity, boxId],
    },
  ]);
}

function insertFactStatement({
  entity,
  predicate,
  object,
  validFrom,
  validTo = null,
  confidence,
  originModel,
  status,
  sourceId,
  domain,
  sensitivity,
  boxId,
}: {
  entity: EntityReference;
  predicate: string;
  object: string;
  validFrom: string;
  validTo?: string | null;
  confidence: number;
  originModel: string;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement {
  const subject = entityOperand({ reference: entity });
  return {
    sql: `INSERT INTO facts_unified (subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
      VALUES (${subject.sql}, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    params: [
      ...subject.params,
      predicate,
      object,
      validFrom,
      validTo,
      confidence,
      originModel,
      status,
      sourceId,
      domain,
      sensitivity,
      boxId,
    ],
  };
}

function indexFactStatement({
  indexText,
  sourceId,
  domain,
  sensitivity,
  boxId,
}: {
  indexText: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement {
  return {
    sql: `INSERT INTO search_index (${INDEX_COLUMNS}) VALUES (?, ?, last_insert_rowid(), ?, ?, ?, ?)`,
    params: [indexText, SearchKind.Fact, sourceId, domain, sensitivity, boxId],
  };
}

export function insertFactStatements(parameters: {
  entity: EntityReference;
  predicate: string;
  object: string;
  validFrom: string;
  validTo?: string | null;
  confidence: number;
  originModel: string;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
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
  boxId,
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
  boxId: number;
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
      boxId,
    }),
    { sql: 'UPDATE facts_unified SET valid_to = ?, superseded_by = last_insert_rowid() WHERE id = ?', params: [validFrom, oldFactId] },
    indexFactStatement({ indexText, sourceId, domain, sensitivity, boxId }),
  ];
}

export function completeQueueStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'UPDATE enrichment_queue SET status = ? WHERE source_id = ?', params: [EnrichmentStatus.Done, sourceId] };
}

export function staleChunksStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'DELETE FROM source_chunks WHERE source_id = ?', params: [sourceId] };
}

export function forgetSourceStatements({ sourceId }: { sourceId: string }): SqlStatement[] {
  return [
    { sql: 'DELETE FROM search_index WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM restore_buffer WHERE source_id = ?', params: [sourceId] },
    staleChunksStatement({ sourceId }),
    { sql: 'DELETE FROM edge_chunk_judgments WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM media_split_progress WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM media_jobs WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM source_media WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM source_verification WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM facts WHERE source_id = ?', params: [sourceId] },
    {
      sql: 'DELETE FROM edge_origins WHERE source_id = ? OR edge_id IN (SELECT id FROM edges WHERE source_id = ?)',
      params: [sourceId, sourceId],
    },
    { sql: 'DELETE FROM edges WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM commitments WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM evidence WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM enrichment_queue WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM merged_edge_archive WHERE source_id = ?', params: [sourceId] },
    {
      sql: 'DELETE FROM edge_origins_unified WHERE source_id = ? OR edge_id IN (SELECT id FROM edges_unified WHERE source_id = ?)',
      params: [sourceId, sourceId],
    },
    { sql: 'DELETE FROM edges_unified WHERE source_id = ?', params: [sourceId] },
    {
      sql: 'UPDATE facts_unified SET superseded_by = NULL WHERE superseded_by IN (SELECT id FROM facts_unified WHERE source_id = ?)',
      params: [sourceId],
    },
    { sql: 'DELETE FROM facts_unified WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM commitments_unified WHERE source_id = ?', params: [sourceId] },
    { sql: 'DELETE FROM evidence_unified WHERE source_id = ?', params: [sourceId] },
    {
      sql: `UPDATE OR IGNORE entity_names
        SET name = (SELECT alias.alias FROM entity_aliases_unified alias WHERE alias.entity_id = entity_names.entity_id AND alias.box_id = entity_names.box_id AND alias.origin_source_id <> ? ORDER BY alias.id LIMIT 1),
          normalized_name = (SELECT alias.normalized_alias FROM entity_aliases_unified alias WHERE alias.entity_id = entity_names.entity_id AND alias.box_id = entity_names.box_id AND alias.origin_source_id <> ? ORDER BY alias.id LIMIT 1),
          origin_source_id = (SELECT alias.origin_source_id FROM entity_aliases_unified alias WHERE alias.entity_id = entity_names.entity_id AND alias.box_id = entity_names.box_id AND alias.origin_source_id <> ? ORDER BY alias.id LIMIT 1)
        WHERE entity_names.origin_source_id = ?
          AND ${nameReferencedSql({ entityColumn: 'entity_names.entity_id', boxColumn: 'entity_names.box_id' })}
          AND EXISTS (SELECT 1 FROM entity_aliases_unified alias WHERE alias.entity_id = entity_names.entity_id AND alias.box_id = entity_names.box_id AND alias.origin_source_id <> ?)`,
      params: [sourceId, sourceId, sourceId, sourceId, sourceId],
    },
    { sql: 'DELETE FROM entity_aliases_unified WHERE origin_source_id = ?', params: [sourceId] },
    {
      sql: `DELETE FROM entity_names WHERE entity_names.origin_source_id = ? AND NOT ${nameReferencedSql({ entityColumn: 'entity_names.entity_id', boxColumn: 'entity_names.box_id' })}`,
      params: [sourceId],
    },
    {
      sql: 'DELETE FROM entity_aliases_unified WHERE entity_id NOT IN (SELECT entity_id FROM entity_names)',
      params: [],
    },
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
    {
      sql: 'DELETE FROM entities_unified WHERE NOT EXISTS (SELECT 1 FROM entity_names WHERE entity_names.entity_id = entities_unified.id)',
      params: [],
    },
    {
      sql: 'DELETE FROM entity_merge_candidates WHERE entity_a_id NOT IN (SELECT id FROM entities_unified) OR entity_b_id NOT IN (SELECT id FROM entities_unified)',
      params: [],
    },
    {
      sql: 'DELETE FROM entity_merge_moves WHERE from_entity_id IN (SELECT from_entity_id FROM entity_redirects WHERE to_entity_id NOT IN (SELECT id FROM entities_unified))',
      params: [],
    },
    { sql: 'DELETE FROM entity_redirects WHERE to_entity_id NOT IN (SELECT id FROM entities_unified)', params: [] },
    {
      sql: 'DELETE FROM identity_links WHERE entity_a_id NOT IN (SELECT id FROM entities) OR entity_b_id NOT IN (SELECT id FROM entities)',
      params: [],
    },
  ];
}

export function proposedFactsStatements({
  facts,
  entities,
  model,
  sourceId,
  domain,
  sensitivity,
  boxId,
}: {
  facts: ProposedFact[];
  entities: EntityTarget[];
  model: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement[] {
  return facts.flatMap((fact, index) => {
    const entity = entities[index];
    if (entity === undefined) throw new Error(`Fact without resolved entity at position ${index}`);
    return insertFactStatements({
      entity: entity.reference,
      predicate: fact.predicate,
      object: fact.object,
      validFrom: fact.validFrom,
      validTo: fact.validTo,
      confidence: fact.confidence,
      originModel: model,
      status: fact.status === undefined ? FactStatus.Proposed : fact.status,
      sourceId,
      domain,
      sensitivity,
      boxId,
      indexText: factIndexText({ subjectName: entity.name, predicate: fact.predicate, object: fact.object }),
    });
  });
}

export function informedDateStatement({
  sourceId,
  date,
  domain,
  sensitivity,
  boxId,
}: {
  sourceId: string;
  date: { iso: string; what: string };
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement {
  return {
    sql: `INSERT INTO evidence_unified (${EVIDENCE_COLUMNS}) VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)`,
    params: [sourceId, EvidenceKind.Date, date.what, date.iso, domain, sensitivity, boxId],
  };
}

export function informedCommitmentStatement({
  sourceId,
  owner,
  commitment,
  status = CommitmentStatus.Open,
  domain,
  sensitivity,
  boxId,
}: {
  sourceId: string;
  owner: EntityReference;
  commitment: { what: string; due: string };
  status?: CommitmentStatus;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement {
  const ownerOperand = entityOperand({ reference: owner });
  return {
    sql: `INSERT INTO commitments_unified (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id)
      VALUES (${ownerOperand.sql}, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    params: [...ownerOperand.params, commitment.what, commitment.due, status, sourceId, domain, sensitivity, boxId],
  };
}

export function createEntityStatements({
  request,
  domain,
  sensitivity,
  boxId,
  originSourceId,
  at,
  aliasMatches,
}: {
  request: EntityRequest;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
  at: string;
  aliasMatches: EntityAliasMatch[];
}): SqlStatement[] {
  const normalizedName = normalizeText({ text: request.name });
  const person: SqlStatement = {
    sql: 'INSERT INTO entities_unified (created_at) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM entity_names WHERE normalized_name = ? AND box_id = ?)',
    params: [at, normalizedName, boxId],
  };
  const name: SqlStatement = {
    sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
      VALUES (COALESCE((SELECT entity_id FROM entity_names WHERE normalized_name = ? AND box_id = ? ORDER BY entity_id LIMIT 1), last_insert_rowid()), ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [normalizedName, boxId, request.name, normalizedName, request.kind, originSourceId, at, domain, sensitivity, boxId],
  };
  const aliases = [request.name, ...request.aliases].map((alias): SqlStatement => ({
    sql: `INSERT OR IGNORE INTO entity_aliases_unified (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
      SELECT ?, ?, entity_id, ?, ?, ?, ? FROM entity_names WHERE normalized_name = ? AND box_id = ?`,
    params: [normalizeText({ text: alias }), alias, originSourceId, domain, sensitivity, boxId, normalizedName, boxId],
  }));
  const candidates = aliasMatches.map((match): SqlStatement => ({
    sql: `INSERT OR IGNORE INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
      VALUES (?, ?, (SELECT entity_id FROM entity_names WHERE normalized_name = ? AND box_id = ?), ?, ?, ?)`,
    params: [match.entityId, match.boxId, normalizedName, boxId, boxId, CandidateReason.AliasOnly, CandidateStatus.Pending],
  }));
  return [person, name, ...aliases, ...candidates];
}

export function edgeEndpointsOperand({ from, to, relation }: { from: EntityReference; to: EntityReference; relation: RelationKind }): {
  sql: string;
  params: SqlParameter[];
} {
  const fromOperand = entityOperand({ reference: from });
  const toOperand = entityOperand({ reference: to });
  if (!isSymmetricRelation({ relation }))
    return { sql: `${fromOperand.sql}, ${toOperand.sql}`, params: [...fromOperand.params, ...toOperand.params] };
  return {
    sql: `MIN(${fromOperand.sql}, ${toOperand.sql}), MAX(${fromOperand.sql}, ${toOperand.sql})`,
    params: [...fromOperand.params, ...toOperand.params, ...fromOperand.params, ...toOperand.params],
  };
}

export function insertEdgeStatement({
  from,
  to,
  relationship,
  originModel,
  sourceId,
  domain,
  sensitivity,
  boxId,
  status = FactStatus.Proposed,
  reviewOrigin = ReviewOrigin.Owner,
}: {
  from: EntityReference;
  to: EntityReference;
  relationship: ProposedRelationship;
  status?: FactStatus;
  reviewOrigin?: ReviewOrigin;
  originModel: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
}): SqlStatement {
  const endpoints = edgeEndpointsOperand({ from, to, relation: relationship.relation });
  return {
    sql: `INSERT OR IGNORE INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, review_origin, evidence, source_id, domain, sensitivity, box_id)
      VALUES (${endpoints.sql}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      ...endpoints.params,
      relationship.relation,
      relationship.label,
      relationship.validFrom,
      relationship.validTo,
      relationship.confidence,
      originModel,
      status,
      reviewOrigin,
      relationship.evidence,
      sourceId,
      domain,
      sensitivity,
      boxId,
    ],
  };
}
