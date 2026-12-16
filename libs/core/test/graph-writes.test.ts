import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  auditStatement,
  completeQueueStatement,
  correctFactStatements,
  createEntityStatements,
  Divergence,
  Domain,
  EnrichmentStatus,
  FactStatus,
  forgetSourceStatements,
  informedCommitmentStatement,
  informedDateStatement,
  intakeStatements,
  MediaType,
  proposedFactsStatements,
  readAuditStatement,
  reviewFactStatement,
  segmentsOf,
  Sensitivity,
  Tool,
  AuditedTable,
  factIndexText,
} from '../src';
import { HEALTH_SOURCE, NOW, seedEntity, seedFact, seedSources, sourceStatements, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

let database: NodeSqliteDatabase;

async function count({ table, where = '1 = 1' }: { table: string; where?: string }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table} WHERE ${where}`, params: [] });
  return (row as { total: number }).total;
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedSources({ database, sources: [WORK_SOURCE] });
});

describe('intakeStatements', () => {
  it('stores the source with its details, the excerpts, the index entries and a pending queue item', async () => {
    const text = 'First line\nSecond line';
    await database.transaction(
      intakeStatements({
        sourceId: 'source-new',
        mediaType: MediaType.ChatScreenshot,
        contentHash: 'hash-new',
        domain: Domain.Home,
        sensitivity: Sensitivity.Intimate,
        at: NOW,
        excerpts: segmentsOf({ text }),
        title: 'A chat',
        occurredAt: '2026-12-15',
        url: 'https://example.com/chat',
        intakeModel: 'claude-app',
        injectionSuspected: true,
        divergences: [Divergence.DomainMismatch],
      }),
    );
    expect(
      await database.first({
        sql: "SELECT media_type AS mediaType, title, occurred_at AS occurredAt, url, intake_model AS intakeModel, injection_suspected AS injectionSuspected, divergences, sensitivity FROM sources WHERE id = 'source-new'",
        params: [],
      }),
    ).toEqual({
      mediaType: 'chat_screenshot',
      title: 'A chat',
      occurredAt: '2026-12-15',
      url: 'https://example.com/chat',
      intakeModel: 'claude-app',
      injectionSuspected: 1,
      divergences: '["domain_mismatch"]',
      sensitivity: 'intimate',
    });
    expect(await count({ table: 'evidence', where: "source_id = 'source-new' AND kind = 'excerpt'" })).toBe(2);
    expect(await count({ table: 'search_index', where: "source_id = 'source-new'" })).toBe(2);
    expect(await database.first({ sql: "SELECT text, status FROM enrichment_queue WHERE source_id = 'source-new'", params: [] })).toEqual({
      text,
      status: EnrichmentStatus.Pending,
    });
  });

  it('is atomic: a failing statement leaves nothing behind', async () => {
    const duplicated = [...sourceStatements({ source: HEALTH_SOURCE }), ...sourceStatements({ source: HEALTH_SOURCE })];
    await expect(database.transaction(duplicated)).rejects.toThrow();
    expect(await count({ table: 'sources', where: `id = '${HEALTH_SOURCE.id}'` })).toBe(0);
  });
});

describe('entities', () => {
  it('creates a person with the name and aliases normalized, once per scope', async () => {
    const id = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    const aliases = await database.all<Row>({
      sql: 'SELECT normalized_alias AS alias FROM entity_aliases WHERE entity_id = ? ORDER BY alias',
      params: [id],
    });
    expect(aliases).toEqual([{ alias: 'maria' }, { alias: 'maria souza' }]);
    await expect(
      database.transaction(
        createEntityStatements({ request: { name: 'Maria Souza', aliases: [] }, domain: Domain.Work, sensitivity: Sensitivity.Personal }),
      ),
    ).rejects.toThrow();
  });

  it('creates the same name in two scopes as two entities', async () => {
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: HEALTH_SOURCE });
    expect(await count({ table: 'entities', where: "canonical_name = 'Maria Souza'" })).toBe(2);
  });
});

describe('facts', () => {
  it('proposes facts with the model of origin and indexes them for search', async () => {
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await database.transaction(
      proposedFactsStatements({
        facts: [{ predicate: 'lives_in', object: 'Campinas', validFrom: '2026-12-16', confidence: 0.9 }],
        entities: [{ entityId, name: 'Rafael Lima', kind: 'person' }],
        model: 'claude-app',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
      }),
    );
    expect(
      await database.first({ sql: "SELECT status, origin_model AS model, confidence FROM facts WHERE predicate = 'lives_in'", params: [] }),
    ).toEqual({ status: 'proposed', model: 'claude-app', confidence: 0.9 });
    expect(await database.first({ sql: "SELECT text FROM search_index WHERE kind = 'fact'", params: [] })).toEqual({
      text: 'Rafael Lima lives in Campinas',
    });
  });

  it('refuses a proposed fact without a resolved entity', () => {
    expect(() =>
      proposedFactsStatements({
        facts: [{ predicate: 'lives_in', object: 'Campinas', validFrom: '2026-12-16', confidence: 0.9 }],
        entities: [],
        model: 'claude-app',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
      }),
    ).toThrow('without resolved entity');
  });

  it('corrects a fact by closing the old one and linking the new one', async () => {
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await seedFact({ database, entityId, predicate: 'owner_of', object: 'Acme', validFrom: '2025-01-01', source: WORK_SOURCE });
    const old = await database.first<{ id: number }>({ sql: 'SELECT id FROM facts', params: [] });
    await database.transaction(
      correctFactStatements({
        oldFactId: (old as { id: number }).id,
        entityId,
        predicate: 'owner_of',
        newObject: 'Acme Holdings',
        validFrom: '2026-03-01',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
        indexText: factIndexText({ subjectName: 'Rafael Lima', predicate: 'owner_of', object: 'Acme Holdings' }),
        originModel: 'owner_correction',
        status: FactStatus.Accepted,
      }),
    );
    const rows = await database.all<Row>({
      sql: 'SELECT object_text AS object, valid_to AS validTo, superseded_by AS supersededBy FROM facts ORDER BY id',
      params: [],
    });
    expect(rows[0]).toMatchObject({ object: 'Acme', validTo: '2026-03-01' });
    expect(rows[0]?.supersededBy).not.toBeNull();
    expect(rows[1]).toEqual({ object: 'Acme Holdings', validTo: null, supersededBy: null });
  });

  it('reviews a fact', async () => {
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await seedFact({
      database,
      entityId,
      predicate: 'owner_of',
      object: 'Acme',
      validFrom: '2025-01-01',
      source: WORK_SOURCE,
      status: FactStatus.Proposed,
    });
    await database.run(reviewFactStatement({ factId: 1, status: FactStatus.Rejected }));
    expect(await count({ table: 'facts', where: "status = 'rejected'" })).toBe(1);
  });
});

describe('informed dates and commitments', () => {
  it('stores a date as evidence and a commitment as open', async () => {
    const ownerId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await database.run(
      informedDateStatement({
        sourceId: WORK_SOURCE.id,
        date: { iso: '2026-12-19', what: 'Saturday' },
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
      }),
    );
    await database.run(
      informedCommitmentStatement({
        sourceId: WORK_SOURCE.id,
        ownerId,
        commitment: { what: 'Move the boxes', due: '2026-12-19' },
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
      }),
    );
    expect(await database.first({ sql: "SELECT iso_date AS isoDate FROM evidence WHERE kind = 'date'", params: [] })).toEqual({
      isoDate: '2026-12-19',
    });
    expect(await database.first({ sql: 'SELECT status, due_date AS dueDate FROM commitments', params: [] })).toEqual({
      status: 'open',
      dueDate: '2026-12-19',
    });
  });
});

describe('queue and forgetting', () => {
  it('completes a queue item', async () => {
    await database.run(completeQueueStatement({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'enrichment_queue', where: "status = 'done'" })).toBe(1);
  });

  it('forgets a source and everything derived from it, leaving other sources alone', async () => {
    await seedSources({ database, sources: [HEALTH_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await seedFact({ database, entityId, predicate: 'owner_of', object: 'Acme', validFrom: '2025-01-01', source: WORK_SOURCE });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'sources', where: `id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'facts' })).toBe(0);
    expect(await count({ table: 'evidence', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'search_index', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'enrichment_queue', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'sources', where: `id = '${HEALTH_SOURCE.id}'` })).toBe(1);
  });
});

describe('audit', () => {
  it('records writes and reads', async () => {
    await database.run(
      auditStatement({
        role: AgentRole.Mentor,
        action: Tool.Remember,
        table: AuditedTable.Sources,
        target: 'source-1',
        detail: 'note by test',
        domain: Domain.Home,
        sensitivity: Sensitivity.Personal,
        at: NOW,
      }),
    );
    await database.run(
      readAuditStatement({
        role: AgentRole.Mentor,
        clientId: 'client-1',
        tool: Tool.Search,
        argumentsJson: '{"terms":["a"]}',
        count: 3,
        at: NOW,
      }),
    );
    expect(await database.first({ sql: 'SELECT actor, action, target_table AS targetTable FROM audit', params: [] })).toEqual({
      actor: 'mentor',
      action: 'remember',
      targetTable: 'sources',
    });
    expect(await database.first({ sql: 'SELECT role, client_id AS clientId, tool, count FROM read_audit', params: [] })).toEqual({
      role: 'mentor',
      clientId: 'client-1',
      tool: 'search',
      count: 3,
    });
  });
});
