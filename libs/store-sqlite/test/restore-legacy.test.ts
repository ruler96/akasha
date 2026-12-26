import { describe, expect, it } from 'vitest';
import {
  ExportRecordKind,
  LegacyExportRecordKind,
  LEGACY_EXPORT_FORMAT_VERSION,
  restoreLegacyRecordSchema,
  type LegacyRestoreRecord,
} from '@akasha/core';
import {
  RESTORE_BUFFER_IDENTITY_SQL,
  RESTORE_BUFFER_RECORD_IDENTITY_SQL,
  RESTORE_BUFFER_SCHEMA_SQL,
  RESTORE_SESSION_REFUSED_SQL,
} from '../src/restore-schema';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { UNIFIED_ENTITIES_MIGRATION_SQL } from '../src/unified-entities-migration-schema';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlRestoreRepository } from '../src';
import type { SqlDatabase } from '../src/sql-database-port';
import { seedTwoBoxPeople } from './unified-entities-fixture';

const AT = '2026-12-21T00:00:00.000Z';
const LEGACY_TABLES_BY_DEPENDENCY = [
  'identity_links',
  'edge_origins',
  'edges',
  'commitments',
  'facts',
  'evidence',
  'entity_aliases',
  'entities',
];
const UNIFIED_TABLES = [
  'entities_unified',
  'entity_names',
  'entity_aliases_unified',
  'facts_unified',
  'edges_unified',
  'edge_origins_unified',
  'commitments_unified',
  'evidence_unified',
  'entity_redirects',
  'entity_merge_moves',
  'entity_merge_candidates',
  'merged_edge_archive',
];

function beforeMigration(): NodeSqliteDatabase {
  return new NodeSqliteDatabase({ migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)) });
}

async function seededDatabase(): Promise<NodeSqliteDatabase> {
  const database = beforeMigration();
  await seedTwoBoxPeople({ database });
  database.exec(RESTORE_BUFFER_SCHEMA_SQL);
  database.exec(RESTORE_BUFFER_IDENTITY_SQL);
  database.exec(RESTORE_BUFFER_RECORD_IDENTITY_SQL);
  database.exec(RESTORE_SESSION_REFUSED_SQL);
  return database;
}

async function rowsOf({ database, table }: { database: SqlDatabase; table: string }): Promise<Record<string, unknown>[]> {
  return database.all<Record<string, unknown>>({ sql: `SELECT * FROM ${table}`, params: [] });
}

async function snapshotOf({ database }: { database: SqlDatabase }): Promise<Record<string, string[]>> {
  const entries = await Promise.all(
    UNIFIED_TABLES.map(async (table) => [table, (await rowsOf({ database, table })).map((row) => JSON.stringify(row)).sort()] as const),
  );
  return Object.fromEntries(entries);
}

async function legacyRecordsOf({ database }: { database: SqlDatabase }): Promise<LegacyRestoreRecord[]> {
  const entities = await database.all<{
    id: number;
    canonical_name: string;
    kind: string;
    origin_source_id: string;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM entities ORDER BY id', params: [] });
  const aliases = await database.all<{
    normalized_alias: string;
    alias: string;
    entity_id: number;
    origin_source_id: string;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM entity_aliases ORDER BY rowid', params: [] });
  const evidence = await database.all<{
    id: number;
    source_id: string;
    kind: string;
    quote: string;
    span_start: number | null;
    span_end: number | null;
    entity_id: number | null;
    iso_date: string | null;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM evidence ORDER BY id', params: [] });
  const facts = await database.all<{
    id: number;
    subject_entity_id: number;
    predicate: string;
    object_text: string;
    object_entity_id: number | null;
    valid_from: string;
    valid_to: string | null;
    superseded_by: number | null;
    confidence: number;
    origin_model: string;
    status: string;
    source_id: string;
    evidence_id: number | null;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM facts ORDER BY id', params: [] });
  const commitments = await database.all<{
    id: number;
    owner_entity_id: number;
    description: string;
    due_date: string;
    status: string;
    source_id: string;
    evidence_id: number | null;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM commitments ORDER BY id', params: [] });
  const edges = await database.all<{
    id: number;
    from_entity_id: number;
    to_entity_id: number;
    relation: string;
    label: string | null;
    valid_from: string;
    valid_to: string | null;
    confidence: number;
    origin_model: string;
    status: string;
    evidence: string;
    source_id: string;
    domain: string;
    sensitivity: string;
    box_id: number;
  }>({ sql: 'SELECT * FROM edges ORDER BY id', params: [] });
  const links = await database.all<{ entity_a_id: number; entity_b_id: number; confirmed_at: string }>({
    sql: 'SELECT * FROM identity_links ORDER BY entity_a_id, entity_b_id',
    params: [],
  });
  const scopeOf = (row: { domain: string; sensitivity: string; box_id: number }) => ({
    domain: row.domain,
    sensitivity: row.sensitivity,
    boxId: row.box_id,
  });
  return [
    ...entities.map((row) => ({
      record: ExportRecordKind.Entity,
      id: row.id,
      canonicalName: row.canonical_name,
      entityKind: row.kind,
      originSourceId: row.origin_source_id,
      ...scopeOf(row),
    })),
    ...aliases.map((row) => ({
      record: ExportRecordKind.Alias,
      normalizedAlias: row.normalized_alias,
      alias: row.alias,
      entityId: row.entity_id,
      originSourceId: row.origin_source_id,
      ...scopeOf(row),
    })),
    ...evidence.map((row) => ({
      record: ExportRecordKind.Evidence,
      id: row.id,
      sourceId: row.source_id,
      evidenceKind: row.kind,
      quote: row.quote,
      spanStart: row.span_start,
      spanEnd: row.span_end,
      entityId: row.entity_id,
      isoDate: row.iso_date,
      ...scopeOf(row),
    })),
    ...facts.map((row) => ({
      record: ExportRecordKind.Fact,
      id: row.id,
      subjectEntityId: row.subject_entity_id,
      predicate: row.predicate,
      objectText: row.object_text,
      objectEntityId: row.object_entity_id,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      supersededBy: row.superseded_by,
      confidence: row.confidence,
      originModel: row.origin_model,
      status: row.status,
      sourceId: row.source_id,
      evidenceId: row.evidence_id,
      ...scopeOf(row),
    })),
    ...commitments.map((row) => ({
      record: ExportRecordKind.Commitment,
      id: row.id,
      ownerEntityId: row.owner_entity_id,
      description: row.description,
      dueDate: row.due_date,
      status: row.status,
      sourceId: row.source_id,
      evidenceId: row.evidence_id,
      ...scopeOf(row),
    })),
    ...edges.map((row) => ({
      record: ExportRecordKind.Edge,
      id: row.id,
      fromEntityId: row.from_entity_id,
      toEntityId: row.to_entity_id,
      relation: row.relation,
      label: row.label,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      confidence: row.confidence,
      originModel: row.origin_model,
      status: row.status,
      evidence: row.evidence,
      sourceId: row.source_id,
      ...scopeOf(row),
    })),
    ...links.map((row) => ({
      record: LegacyExportRecordKind.IdentityLink,
      entityAId: row.entity_a_id,
      entityBId: row.entity_b_id,
      confirmedAt: row.confirmed_at,
    })),
  ].map((record) => restoreLegacyRecordSchema.parse(record));
}

async function clearLegacyRows({ database }: { database: SqlDatabase }): Promise<void> {
  await database.transaction(
    [...LEGACY_TABLES_BY_DEPENDENCY, 'search_index'].map((table) => ({ sql: `DELETE FROM ${table}`, params: [] })),
  );
}

async function restoreAsLegacy({ database, records }: { database: SqlDatabase; records: LegacyRestoreRecord[] }): Promise<void> {
  await database.run({ sql: 'INSERT INTO restore_map (kind, old_id, new_id) SELECT ?, id, id FROM boxes', params: [ExportRecordKind.Box] });
  const repository = sqlRestoreRepository({ database });
  await repository.stageBatch({ records, at: AT, isSessionOpen: false, formatVersion: LEGACY_EXPORT_FORMAT_VERSION });
  await repository.commit({ at: AT });
}

describe('restoring a format 1 export', () => {
  it('gives the same unified rows as running the migration on the same legacy data', async () => {
    const migrated = await seededDatabase();
    const records = await legacyRecordsOf({ database: migrated });
    migrated.exec(UNIFIED_ENTITIES_MIGRATION_SQL);

    const restored = await seededDatabase();
    await clearLegacyRows({ database: restored });
    await restoreAsLegacy({ database: restored, records });

    expect(records.length).toBeGreaterThan(0);
    expect(await snapshotOf({ database: restored })).toEqual(await snapshotOf({ database: migrated }));
  });

  it('rebuilds one search row per excerpt and per fact, with the live fact text', async () => {
    const database = await seededDatabase();
    const records = await legacyRecordsOf({ database });
    await clearLegacyRows({ database });
    await restoreAsLegacy({ database, records });

    const facts = await rowsOf({ database, table: 'facts_unified' });
    const excerpts = await rowsOf({ database, table: 'evidence_unified' });
    const indexed = await rowsOf({ database, table: 'search_index' });
    expect(indexed).toHaveLength(facts.length + excerpts.length);
    expect(indexed.map((row) => row.text)).toContain('Ana Souza leads the design team');
  });

  it('leaves no legacy staging table behind', async () => {
    const database = await seededDatabase();
    const records = await legacyRecordsOf({ database });
    await clearLegacyRows({ database });
    await restoreAsLegacy({ database, records });

    expect(await rowsOf({ database, table: "sqlite_master WHERE name LIKE 'legacy\\_%' ESCAPE '\\'" })).toEqual([]);
  });

  it('writes nothing to the unified tables when a commit fails, and keeps the staged records', async () => {
    const database = await seededDatabase();
    const records = await legacyRecordsOf({ database });
    await clearLegacyRows({ database });
    const brokenEntity = restoreLegacyRecordSchema.parse({
      record: ExportRecordKind.Entity,
      id: 900,
      canonicalName: 'Nobody',
      entityKind: 'person',
      originSourceId: 'missing-source',
      domain: 'work',
      sensitivity: 'personal',
      boxId: 999,
    });
    const repository = sqlRestoreRepository({ database });
    await database.run({
      sql: 'INSERT INTO restore_map (kind, old_id, new_id) SELECT ?, id, id FROM boxes',
      params: [ExportRecordKind.Box],
    });
    await repository.stageBatch({
      records: [...records, brokenEntity],
      at: AT,
      isSessionOpen: false,
      formatVersion: LEGACY_EXPORT_FORMAT_VERSION,
    });

    await expect(repository.commit({ at: AT })).rejects.toThrow();
    expect(await rowsOf({ database, table: "sqlite_master WHERE name = 'entities_unified'" })).toEqual([]);
    expect(await rowsOf({ database, table: 'entities' })).toEqual([]);
    expect(await rowsOf({ database, table: "sqlite_master WHERE name LIKE 'legacy\\_%' ESCAPE '\\'" })).toEqual([]);
    expect((await repository.stagedRestore()).records).toHaveLength(records.length + 1);
  });
});
