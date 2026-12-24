import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  decodeExportCursor,
  exportPage,
  CandidateReason,
  CandidateStatus,
  ChunkJudgmentStage,
  ChunkKind,
  MergeOrigin,
  MoveAction,
  MovedTable,
  ReservationReason,
  ReviewOrigin,
  ReviewState,
  ExportRecordKind,
  FactStatus,
  registerMediaStatement,
  RelationKind,
  sourceMediaStatements,
  type ExportRecord,
} from '@akasha/core';
import { insertEdgeStatement } from '../src/graph-statements';
import { sqlExportRepository } from '../src/export-repository';
import { boxIdBySlug, CAREER_BOX, CLIENT_BOX, OLD_BOX, seedBoxEntity, seedBoxes } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const OWNER = scopeOf({ role: AgentRole.Owner });
const LARGE_BUDGET = 10_000_000;
const SMALL_PAGE = 3;
const WHOLE_EXPORT = 1000;
const MEDIA_SHA = 'a'.repeat(64);
const RENDITION_SHA = 'c'.repeat(64);

let database: NodeSqliteDatabase;

async function pageOf({ cursor, limit, byteBudget = LARGE_BUDGET }: { cursor: string | null; limit: number; byteBudget?: number }) {
  return exportPage({ repository: sqlExportRepository({ database }), scope: OWNER, cursor, limit, byteBudget });
}

async function everyRecord({ limit, byteBudget }: { limit: number; byteBudget?: number }): Promise<ExportRecord[]> {
  const first = await pageOf({ cursor: null, limit, byteBudget });
  return [...first.records, ...(await recordsAfter({ cursor: first.nextCursor, limit, byteBudget }))];
}

async function recordsAfter({
  cursor,
  limit,
  byteBudget,
}: {
  cursor: string | null;
  limit: number;
  byteBudget?: number;
}): Promise<ExportRecord[]> {
  const collect = async ({ cursor, records }: { cursor: string | null; records: ExportRecord[] }): Promise<ExportRecord[]> => {
    if (cursor === null) return records;
    const page = await pageOf({ cursor, limit, byteBudget });
    return collect({ cursor: page.nextCursor, records: [...records, ...page.records] });
  };
  return collect({ cursor, records: [] });
}

const WINDOW_SHA256 = 'a'.repeat(64);
const DEAD_ENTITY_ID = 999;
const ARCHIVED_EDGE_ID = 1000;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX] });
  const marta = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Marta Dias', fact: 'leads the product team' });
  const paulo = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Paulo Reis', fact: 'reports to Marta' });
  await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Lais Prado', fact: 'owns the client account' });
  await database.transaction([
    insertEdgeStatement({
      from: { entityId: paulo },
      to: { entityId: marta },
      relationship: {
        relation: RelationKind.WorksWith,
        label: null,
        validFrom: '2026-01-01',
        validTo: null,
        confidence: 0.9,
        evidence: 'quote',
      },
      originModel: 'test',
      sourceId: 'source-career-Marta Dias',
      domain: CAREER_BOX.domain,
      sensitivity: CAREER_BOX.sensitivity,
      boxId: await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
    }),
  ]);
  await database.transaction([
    registerMediaStatement({ sha256: MEDIA_SHA, mime: 'image/png', size: 12, at: NOW }),
    ...sourceMediaStatements({ sourceId: 'source-career-Marta Dias', sha256s: [MEDIA_SHA] }),
    {
      sql: 'INSERT INTO media_jobs (source_id, sha256, status, attempts, last_error, extracted_characters, next_attempt_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      params: ['source-career-Marta Dias', MEDIA_SHA, 'done', 1, null, 42, NOW, NOW],
    },
    registerMediaStatement({ sha256: RENDITION_SHA, mime: 'image/jpeg', size: 6, at: NOW }),
    ...sourceMediaStatements({ sourceId: 'source-career-Marta Dias', sha256s: [RENDITION_SHA] }),
    { sql: 'INSERT OR IGNORE INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)', params: [MEDIA_SHA, RENDITION_SHA] },
    {
      sql: "INSERT INTO media_preparations (original_sha256, status, attempts, uploaded_bytes, next_attempt_at, last_error, rendered_by, updated_at) VALUES (?, 'done', 0, 12, ?, NULL, 'server', ?)",
      params: [MEDIA_SHA, NOW, NOW],
    },
  ]);
  const careerBoxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
  await database.transaction([
    {
      sql: 'INSERT INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at) VALUES (?, ?, ?, ?, 0, ?)',
      params: [DEAD_ENTITY_ID, marta, MergeOrigin.OwnerApproved, ReviewState.ReviewedByOwner, NOW],
    },
    {
      sql: 'INSERT INTO entity_id_reservations (entity_id, reason, created_at) VALUES (?, ?, ?)',
      params: [DEAD_ENTITY_ID, ReservationReason.Merged, NOW],
    },
    {
      sql: `INSERT INTO merged_edge_archive (id, merge_id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
        VALUES (?, ?, ?, ?, ?, NULL, '2026-01-01', NULL, 0.9, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
      params: [
        ARCHIVED_EDGE_ID,
        DEAD_ENTITY_ID,
        marta,
        paulo,
        RelationKind.Friend,
        FactStatus.Accepted,
        'source-career-Marta Dias',
        ReviewOrigin.Owner,
        CAREER_BOX.domain,
        CAREER_BOX.sensitivity,
        careerBoxId,
      ],
    },
    {
      sql: `INSERT INTO entity_merge_moves (from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id)
        VALUES (?, ?, ?, 'id', ?, ?, ?)`,
      params: [
        DEAD_ENTITY_ID,
        MovedTable.Entities,
        DEAD_ENTITY_ID,
        MoveAction.Removed,
        JSON.stringify({ id: DEAD_ENTITY_ID, created_at: NOW }),
        careerBoxId,
      ],
    },
    {
      sql: 'INSERT INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status) VALUES (?, ?, ?, ?, ?, ?)',
      params: [
        Math.min(marta, paulo),
        careerBoxId,
        Math.max(marta, paulo),
        careerBoxId,
        CandidateReason.AliasOnly,
        CandidateStatus.Pending,
      ],
    },
  ]);
  await database.transaction([
    {
      sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
        VALUES (?, 0, ?, ?, 0, ?, 'test', 'v1', ?)`,
      params: ['source-career-Marta Dias', WINDOW_SHA256, ChunkKind.PersonalNote, ChunkJudgmentStage.Full, NOW],
    },
    {
      sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES ((SELECT MAX(id) FROM edges_unified), ?, 0, ?)',
      params: ['source-career-Marta Dias', WINDOW_SHA256],
    },
  ]);
  await database.run({
    sql: 'INSERT INTO commitments_unified (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)',
    params: [
      marta,
      'Send the roadmap',
      '2026-12-31',
      'open',
      'source-career-Marta Dias',
      CAREER_BOX.domain,
      CAREER_BOX.sensitivity,
      await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
    ],
  });
  await database.run({
    sql: 'INSERT INTO handoffs (id, title, goal, current_state, decisions, next_steps, open_questions, source_ids, model, target_hint, domain, sensitivity, box_id, injection_suspected, created_at, closed_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, ?, NULL)',
    params: [
      'Send the roadmap',
      'Finish the roadmap',
      'Draft ready',
      '[]',
      '["Send it"]',
      '[]',
      '["source-career-Marta Dias"]',
      'claude-code',
      CAREER_BOX.domain,
      CAREER_BOX.sensitivity,
      await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
      '2026-12-01T00:00:00.000Z',
    ],
  });
  await database.run({
    sql: 'INSERT INTO handoff_pickups (id, handoff_id, model, picked_up_at) VALUES (1, 1, ?, ?)',
    params: ['grok-routine', '2026-12-02T00:00:00.000Z'],
  });
  await database.run({
    sql: 'INSERT INTO handoff_attachments (id, handoff_id, source_id) VALUES (1, 1, ?)',
    params: ['source-career-Marta Dias'],
  });
});

describe('export pages', () => {
  it('cover every record kind of the owner, with the totals on the first page only', async () => {
    const first = await pageOf({ cursor: null, limit: WHOLE_EXPORT });
    const kindsExported = new Set(first.records.map((record) => record.record));
    expect(kindsExported).toEqual(new Set(Object.values(ExportRecordKind)));
    expect(first.nextCursor).toBeNull();
    const { counts } = first;
    if (counts === null) throw new Error('First page without totals');
    expect(Object.values(counts).reduce((sum, total) => sum + total, 0)).toBe(first.records.length);
    expect(counts[ExportRecordKind.Box]).toBe(first.records.filter((record) => record.record === ExportRecordKind.Box).length);
    const small = await pageOf({ cursor: null, limit: SMALL_PAGE });
    expect((await pageOf({ cursor: small.nextCursor, limit: SMALL_PAGE })).counts).toBeNull();
  });

  it('carry the source text, hash and box, the restricted and archived boxes, and facts of every status', async () => {
    const records = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const source = records.find((record) => record.id === 'source-client-alpha-Lais Prado');
    expect(source).toMatchObject({ text: 'Lais Prado owns the client account', title: 'source-client-alpha-Lais Prado' });
    expect(source?.contentHash).toHaveLength(64);
    const boxes = records.filter((record) => record.record === ExportRecordKind.Box);
    expect(boxes.map((box) => box.slug)).toEqual(expect.arrayContaining([CLIENT_BOX.slug, OLD_BOX.slug]));
    expect(boxes.find((box) => box.slug === CLIENT_BOX.slug)?.restricted).toBe(1);
    expect(records.filter((record) => record.record === ExportRecordKind.Fact).map((fact) => fact.status)).toContain('accepted');
  });

  it('carry the provenance of a source and the pointers to its media', async () => {
    const records = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const source = records.find((record) => record.id === 'source-career-Marta Dias');
    expect(source).toMatchObject({ originalDate: null, externalReference: null, supersededBy: null });
    expect(records.filter((record) => record.record === ExportRecordKind.SourceMedia)).toEqual([
      { record: ExportRecordKind.SourceMedia, sourceId: 'source-career-Marta Dias', sha256: MEDIA_SHA, mime: 'image/png', size: 12 },
      { record: ExportRecordKind.SourceMedia, sourceId: 'source-career-Marta Dias', sha256: RENDITION_SHA, mime: 'image/jpeg', size: 6 },
    ]);
    expect(records.filter((record) => record.record === ExportRecordKind.MediaJob)).toEqual([
      {
        record: ExportRecordKind.MediaJob,
        sourceId: 'source-career-Marta Dias',
        sha256: MEDIA_SHA,
        status: 'done',
        attempts: 1,
        lastError: null,
        extractedCharacters: 42,
        heldText: null,
        heldDecision: null,
        nextAttemptAt: NOW,
        updatedAt: NOW,
      },
    ]);
  });

  it('resume from the cursor without duplicates or gaps', async () => {
    const whole = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const paged = await everyRecord({ limit: SMALL_PAGE });
    expect(paged).toEqual(whole);
  });

  it('keep out the records written after the first page, so the counts still hold', async () => {
    const whole = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const first = await pageOf({ cursor: null, limit: SMALL_PAGE });
    await seedBoxEntity({ database, box: CAREER_BOX, name: 'Ana Lima', fact: 'joined after the export started' });
    const rest = await recordsAfter({ cursor: first.nextCursor, limit: SMALL_PAGE });
    expect([...first.records, ...rest]).toEqual(whole);
    const { counts } = first;
    if (counts === null) throw new Error('First page without totals');
    Object.values(ExportRecordKind).forEach((kind) => expect(counts[kind]).toBe(whole.filter((record) => record.record === kind).length));
  });

  it('keep out the records of a kind that joins another table written after the first page', async () => {
    const whole = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const first = await pageOf({ cursor: null, limit: SMALL_PAGE });
    await database.transaction([
      registerMediaStatement({ sha256: 'b'.repeat(64), mime: 'image/png', size: 9, at: NOW }),
      ...sourceMediaStatements({ sourceId: 'source-career-Marta Dias', sha256s: ['b'.repeat(64)] }),
    ]);
    const rest = await recordsAfter({ cursor: first.nextCursor, limit: SMALL_PAGE });
    expect([...first.records, ...rest]).toEqual(whole);
  });

  it('refuse a cursor that carries no marks', async () => {
    expect(() => decodeExportCursor({ cursor: btoa('{"record":"box","position":0}') })).toThrow('Invalid export cursor');
  });

  it('end a page at the byte budget and still deliver every record', async () => {
    const whole = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const largest = Math.max(...whole.map((record) => new TextEncoder().encode(JSON.stringify(JSON.stringify(record))).length));
    const first = await pageOf({ cursor: null, limit: WHOLE_EXPORT, byteBudget: largest });
    expect(first.records.length).toBeLessThan(whole.length);
    expect(first.nextCursor).not.toBeNull();
    expect(await everyRecord({ limit: WHOLE_EXPORT, byteBudget: largest })).toEqual(whole);
  });

  it('keep going from a cursor after a record was forgotten in between', async () => {
    const whole = (await pageOf({ cursor: null, limit: WHOLE_EXPORT })).records;
    const first = await pageOf({ cursor: null, limit: SMALL_PAGE });
    await database.run({ sql: 'DELETE FROM commitments_unified', params: [] });
    const rest = await recordsAfter({ cursor: first.nextCursor, limit: SMALL_PAGE });
    expect([...first.records, ...rest]).toEqual(whole.filter((record) => record.record !== ExportRecordKind.Commitment));
  });

  it('resume a legacy cursor without a text part at the start of its record', async () => {
    const first = await pageOf({ cursor: null, limit: SMALL_PAGE });
    if (first.nextCursor === null) throw new Error('The fixture must span more than one page');
    const current = decodeExportCursor({ cursor: first.nextCursor });
    const legacy = btoa(JSON.stringify({ record: current.record, position: current.position, marks: current.marks }));
    expect(decodeExportCursor({ cursor: legacy })).toEqual({ ...current, textOffset: 0 });
    expect(await recordsAfter({ cursor: legacy, limit: WHOLE_EXPORT })).toEqual(
      await recordsAfter({ cursor: first.nextCursor, limit: WHOLE_EXPORT }),
    );
  });

  it('refuse a cursor that is not one of ours', async () => {
    await expect(pageOf({ cursor: 'not-a-cursor', limit: SMALL_PAGE })).rejects.toThrow('Invalid export cursor');
    expect(() => decodeExportCursor({ cursor: btoa('{"record":"secrets","position":0}') })).toThrow('Invalid export cursor');
  });

  it('refuse every role but the owner', async () => {
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      await expect(
        exportPage({
          repository: sqlExportRepository({ database }),
          scope: scopeOf({ role }),
          cursor: null,
          limit: SMALL_PAGE,
          byteBudget: LARGE_BUDGET,
        }),
      ).rejects.toThrow('Export is owner only');
    }
  });
});
