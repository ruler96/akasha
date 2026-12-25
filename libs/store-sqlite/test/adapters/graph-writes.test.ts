import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  Divergence,
  Domain,
  EnrichmentStatus,
  FactStatus,
  MediaType,
  RelationKind,
  segmentsOf,
  Sensitivity,
  Tool,
  AuditedTable,
  factIndexText,
  EntityKind,
  EntityRole,
} from '@akasha/core';
import { auditStatement } from '../../src/adapters/audit-statements';
import {
  completeQueueStatement,
  correctFactStatements,
  createEntityStatements,
  forgetSourceStatements,
  informedCommitmentStatement,
  informedDateStatement,
  insertEdgeStatement,
  intakeStatements,
  proposedFactsStatements,
} from '../../src/adapters/graph-statements';
import { reviewFactStatement } from '../../src/adapters/graph-statements';
import { ownerMergeStatements } from '../../src/adapters/entity-merge-statements';

import {
  HEALTH_SOURCE,
  LEGAL_SOURCE,
  boxIdOf,
  NOW,
  type SeedSource,
  seedCommitment,
  seedEntity,
  seedFact,
  seedSources,
  sourceStatements,
  WORK_SOURCE,
} from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

const WORK_SIBLING_SOURCE: SeedSource = {
  id: 'source-work-sibling',
  text: 'Rafael reviews the Acme roadmap.',
  domain: WORK_SOURCE.domain,
  sensitivity: WORK_SOURCE.sensitivity,
};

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
        boxId: boxIdOf({ source: { domain: Domain.Home, sensitivity: Sensitivity.Intimate } }),
        at: NOW,
        excerpts: segmentsOf({ text }),
        title: 'A chat',
        occurredAt: '2026-12-15',
        url: 'https://example.com/chat',
        intakeModel: 'claude-app',
        injectionSuspected: true,
        divergences: [Divergence.DomainMismatch],
        originalDate: null,
        externalReference: null,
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
    expect(await count({ table: 'evidence_unified', where: "source_id = 'source-new' AND kind = 'excerpt'" })).toBe(2);
    expect(await count({ table: 'search_index', where: "source_id = 'source-new' AND kind = 'excerpt'" })).toBe(2);
    expect(
      await database.all({ sql: "SELECT text, reference FROM search_index WHERE source_id = 'source-new' AND kind = 'title'", params: [] }),
    ).toEqual([{ text: 'A chat', reference: 'source-new' }]);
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
  it('creates a person with the name and aliases normalized', async () => {
    const id = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    const aliases = await database.all<Row>({
      sql: 'SELECT normalized_alias AS alias FROM entity_aliases_unified WHERE entity_id = ? ORDER BY alias',
      params: [id],
    });
    expect(aliases).toEqual([{ alias: 'maria' }, { alias: 'maria souza' }]);
  });

  it('creates the same name in two scopes as two entities', async () => {
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: HEALTH_SOURCE });
    expect(await count({ table: 'entity_names', where: "name = 'Maria Souza'" })).toBe(2);
  });
});

describe('entities created inside the intake transaction', () => {
  it('records the originating source on the entity and on every alias', async () => {
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    expect(await database.all({ sql: 'SELECT origin_source_id AS origin FROM entity_names', params: [] })).toEqual([
      { origin: WORK_SOURCE.id },
    ]);
    expect(await database.all({ sql: 'SELECT DISTINCT origin_source_id AS origin FROM entity_aliases_unified', params: [] })).toEqual([
      { origin: WORK_SOURCE.id },
    ]);
  });

  it('points facts and commitments at an entity created in the same transaction', async () => {
    const { domain, sensitivity } = WORK_SOURCE;
    const boxId = boxIdOf({ source: WORK_SOURCE });
    const reference = { name: 'Maria Souza', boxId };
    await database.transaction([
      ...createEntityStatements({
        request: { name: 'Maria Souza', aliases: [], kind: EntityKind.Person },
        domain,
        sensitivity,
        boxId,
        originSourceId: WORK_SOURCE.id,
        at: NOW,
        mergeCandidates: [],
        role: EntityRole.None,
      }),
      ...proposedFactsStatements({
        facts: [{ predicate: 'lives_in', object: 'Campinas', validFrom: '2026-12-16', confidence: 0.9 }],
        entities: [{ name: 'Maria Souza', reference }],
        model: 'claude-app',
        sourceId: WORK_SOURCE.id,
        domain,
        sensitivity,
        boxId,
      }),
      informedCommitmentStatement({
        sourceId: WORK_SOURCE.id,
        owner: reference,
        commitment: { what: 'Move the boxes', due: '2026-12-19' },
        domain,
        sensitivity,
        boxId,
      }),
    ]);
    expect(await database.first({ sql: 'SELECT subject_entity_id AS entityId FROM facts_unified', params: [] })).toEqual({ entityId: 1 });
    expect(await database.first({ sql: 'SELECT owner_entity_id AS entityId FROM commitments_unified', params: [] })).toEqual({
      entityId: 1,
    });
  });

  it('rolls the entity back when a statement after it fails', async () => {
    const { domain, sensitivity } = WORK_SOURCE;
    const boxId = boxIdOf({ source: WORK_SOURCE });
    const failing = database.transaction([
      ...createEntityStatements({
        request: { name: 'Maria Souza', aliases: [], kind: EntityKind.Person },
        domain,
        sensitivity,
        boxId,
        originSourceId: WORK_SOURCE.id,
        at: NOW,
        mergeCandidates: [],
        role: EntityRole.None,
      }),
      informedCommitmentStatement({
        sourceId: WORK_SOURCE.id,
        owner: { name: 'Nobody', boxId },
        commitment: { what: 'Move the boxes', due: '2026-12-19' },
        domain,
        sensitivity,
        boxId,
      }),
    ]);
    await expect(failing).rejects.toThrow();
    expect(await count({ table: 'entities_unified' })).toBe(0);
  });
});

describe('facts', () => {
  it('proposes facts with the model of origin and indexes them for search', async () => {
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await database.transaction(
      proposedFactsStatements({
        facts: [{ predicate: 'lives_in', object: 'Campinas', validFrom: '2026-12-16', confidence: 0.9 }],
        entities: [{ name: 'Rafael Lima', reference: { entityId } }],
        model: 'claude-app',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
        boxId: boxIdOf({ source: WORK_SOURCE }),
      }),
    );
    expect(
      await database.first({
        sql: "SELECT status, origin_model AS model, confidence FROM facts_unified WHERE predicate = 'lives_in'",
        params: [],
      }),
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
        boxId: boxIdOf({ source: WORK_SOURCE }),
      }),
    ).toThrow('without resolved entity');
  });

  it('corrects a fact by closing the old one and linking the new one', async () => {
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    await seedFact({ database, entityId, predicate: 'owner_of', object: 'Acme', validFrom: '2025-01-01', source: WORK_SOURCE });
    const old = await database.first<{ id: number }>({ sql: 'SELECT id FROM facts_unified', params: [] });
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
        boxId: boxIdOf({ source: WORK_SOURCE }),
        indexText: factIndexText({ subjectName: 'Rafael Lima', predicate: 'owner_of', object: 'Acme Holdings' }),
        originModel: 'owner_correction',
        status: FactStatus.Accepted,
      }),
    );
    const rows = await database.all<Row>({
      sql: 'SELECT object_text AS object, valid_to AS validTo, superseded_by AS supersededBy FROM facts_unified ORDER BY id',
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
    expect(await count({ table: 'facts_unified', where: "status = 'rejected'" })).toBe(1);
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
        boxId: boxIdOf({ source: WORK_SOURCE }),
      }),
    );
    await database.run(
      informedCommitmentStatement({
        sourceId: WORK_SOURCE.id,
        owner: { entityId: ownerId },
        commitment: { what: 'Move the boxes', due: '2026-12-19' },
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
        boxId: boxIdOf({ source: WORK_SOURCE }),
      }),
    );
    expect(await database.first({ sql: "SELECT iso_date AS isoDate FROM evidence_unified WHERE kind = 'date'", params: [] })).toEqual({
      isoDate: '2026-12-19',
    });
    expect(await database.first({ sql: 'SELECT status, due_date AS dueDate FROM commitments_unified', params: [] })).toEqual({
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
    await seedCommitment({ database, ownerId: entityId, description: 'Send the proposal', dueDate: '2025-02-01', source: WORK_SOURCE });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'sources', where: `id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'facts_unified' })).toBe(0);
    expect(await count({ table: 'commitments_unified', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'evidence_unified', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'search_index', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'enrichment_queue', where: `source_id = '${WORK_SOURCE.id}'` })).toBe(0);
    expect(await count({ table: 'sources', where: `id = '${HEALTH_SOURCE.id}'` })).toBe(1);
  });
});

describe('erasure of entities', () => {
  it('forgetting a source deletes the aliases and entities that only it originated and nothing references', async () => {
    await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'entities_unified' })).toBe(0);
    expect(await count({ table: 'entity_aliases_unified' })).toBe(0);
  });

  async function seedReferencedEntity(): Promise<number> {
    await seedSources({ database, sources: [HEALTH_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    await seedFact({ database, entityId, predicate: 'sees', object: 'Dr. Henrique', validFrom: '2026-01-01', source: HEALTH_SOURCE });
    return entityId;
  }

  async function seedAliasInBox({ entityId, alias, source }: { entityId: number; alias: string; source: SeedSource }): Promise<void> {
    await database.run({
      sql: 'INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        alias.toLowerCase(),
        alias,
        entityId,
        source.id,
        WORK_SOURCE.domain,
        WORK_SOURCE.sensitivity,
        boxIdOf({ source: WORK_SOURCE }),
      ],
    });
  }

  async function seedAliasOfOtherSource({ entityId, alias }: { entityId: number; alias: string }): Promise<void> {
    await database.run({
      sql: "INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id) VALUES (?, ?, ?, 'health', 'intimate', ?, ?)",
      params: [alias.toLowerCase(), alias, entityId, boxIdOf({ source: HEALTH_SOURCE }), HEALTH_SOURCE.id],
    });
  }

  it('keeps an entity another source still references but erases the aliases of the forgotten source', async () => {
    await seedReferencedEntity();
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'entities_unified' })).toBe(1);
    expect(await count({ table: 'entity_aliases_unified' })).toBe(0);
    await database.transaction(forgetSourceStatements({ sourceId: HEALTH_SOURCE.id }));
    expect(await count({ table: 'entities_unified' })).toBe(0);
  });

  it('renames a still referenced entity to the oldest alias of another source in its own box', async () => {
    await seedSources({ database, sources: [WORK_SIBLING_SOURCE] });
    const entityId = await seedReferencedEntity();
    await seedAliasInBox({ entityId, alias: 'Mari Beta', source: WORK_SIBLING_SOURCE });
    await seedAliasInBox({ entityId, alias: 'Mari Gama', source: WORK_SIBLING_SOURCE });
    await seedAliasOfOtherSource({ entityId, alias: 'Mari Delta' });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await database.all({ sql: 'SELECT name FROM entity_names', params: [] })).toEqual([{ name: 'Mari Beta' }]);
  });

  it('keeps the canonical name when no alias of another source survives', async () => {
    await seedReferencedEntity();
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await database.all({ sql: 'SELECT name FROM entity_names', params: [] })).toEqual([{ name: 'Maria Souza' }]);
  });

  it('deletes an unreferenced entity together with the aliases other sources gave it', async () => {
    await seedSources({ database, sources: [HEALTH_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    await seedAliasOfOtherSource({ entityId, alias: 'Mari Beta' });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'entities_unified' })).toBe(0);
    expect(await count({ table: 'entity_aliases_unified' })).toBe(0);
  });

  it('keeps an entity another source originated', async () => {
    await seedSources({ database, sources: [HEALTH_SOURCE] });
    await seedEntity({ database, name: 'Maria Souza', aliases: [], source: HEALTH_SOURCE });
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await count({ table: 'entities_unified' })).toBe(1);
  });
});

describe('merging entities', () => {
  it('moves aliases, facts, commitments, evidence and edges into the target and removes the source entity', async () => {
    const fromEntityId = await seedEntity({ database, name: 'Mari', aliases: ['Mari', 'Maria'], source: WORK_SOURCE });
    const intoEntityId = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
    const otherId = await seedEntity({ database, name: 'Carla Mendes', aliases: [], source: WORK_SOURCE });
    await seedFact({
      database,
      entityId: fromEntityId,
      predicate: 'lives_in',
      object: 'Campinas',
      validFrom: '2026-01-01',
      source: WORK_SOURCE,
    });
    await seedCommitment({ database, ownerId: fromEntityId, description: 'Call', dueDate: '2026-12-20', source: WORK_SOURCE });
    await database.run({
      sql: "INSERT INTO evidence_unified (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id) VALUES (?, 'mention', 'Mari', 0, 4, ?, NULL, 'work', 'personal', ?)",
      params: [WORK_SOURCE.id, fromEntityId, boxIdOf({ source: WORK_SOURCE })],
    });
    const edge = ({ from, to }: { from: number; to: number }) =>
      insertEdgeStatement({
        from: { entityId: from },
        to: { entityId: to },
        relationship: {
          relation: RelationKind.Knows,
          label: null,
          validFrom: '2026-01-01',
          validTo: null,
          confidence: 1,
          evidence: 'quote',
        },
        originModel: 'test',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
        boxId: boxIdOf({ source: WORK_SOURCE }),
      });
    await database.transaction([
      edge({ from: fromEntityId, to: otherId }),
      edge({ from: intoEntityId, to: otherId }),
      edge({ from: fromEntityId, to: intoEntityId }),
    ]);
    await database.transaction(ownerMergeStatements({ fromEntityId, intoEntityId, at: NOW }));
    expect(await count({ table: 'entities_unified', where: `id = ${fromEntityId}` })).toBe(0);
    expect(await count({ table: 'entity_aliases_unified', where: `entity_id = ${fromEntityId}` })).toBe(0);
    expect(
      await database.all({
        sql: 'SELECT normalized_alias AS alias FROM entity_aliases_unified WHERE entity_id = ? ORDER BY alias',
        params: [intoEntityId],
      }),
    ).toEqual([{ alias: 'mari' }, { alias: 'maria' }, { alias: 'maria souza' }]);
    expect(await count({ table: 'facts_unified', where: `subject_entity_id = ${intoEntityId}` })).toBe(1);
    expect(await count({ table: 'commitments_unified', where: `owner_entity_id = ${intoEntityId}` })).toBe(1);
    expect(await count({ table: 'evidence_unified', where: `entity_id = ${intoEntityId}` })).toBe(1);
    expect(await database.all({ sql: 'SELECT from_entity_id AS fromId, to_entity_id AS toId FROM edges_unified', params: [] })).toEqual([
      { fromId: intoEntityId, toId: otherId },
    ]);
  });
});

describe('audit', () => {
  it('records writes', async () => {
    await database.run(
      auditStatement({
        role: AgentRole.Mentor,
        action: Tool.Remember,
        table: AuditedTable.Sources,
        target: 'source-1',
        detail: 'note by test',
        domain: Domain.Home,
        sensitivity: Sensitivity.Personal,
        boxId: boxIdOf({ source: { domain: Domain.Home, sensitivity: Sensitivity.Personal } }),
        at: NOW,
      }),
    );
    expect(await database.first({ sql: 'SELECT actor, action, target_table AS targetTable FROM audit', params: [] })).toEqual({
      actor: 'mentor',
      action: 'remember',
      targetTable: 'sources',
    });
  });
});
