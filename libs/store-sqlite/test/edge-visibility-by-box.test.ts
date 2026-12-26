import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  ChunkKind,
  ChunkJudgmentStage,
  DEFAULT_IGNORED_CHUNK_KINDS,
  Domain,
  FactStatus,
  MediaType,
  RelationKind,
  Sensitivity,
  activeEdgeStatusesOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { insertChunkJudgmentStatement } from '../src/chunk-judgment-statements';
import { insertEdgeStatement, intakeStatements } from '../src/graph-statements';
import { sqlGraphReadModel } from '../src/sql-graph-read-model';
import { boxIdBySlug, type BoxSeed, CAREER_BOX, CLIENT_BOX, CUSTOM_BOXES, seedBoxEntity, seedBoxes } from './box-fixture';
import { scopeOf } from './graph-fixture';
import type { SqlStatement } from '../src/types/sql-database.types';
import { NodeSqliteDatabase } from './node-sqlite-database';

const AS_OF = '2026-12-01';
const LIMIT = 50;
const ANA = 'Ana';
const BRUNO = 'Bruno';
const RELATION_VALID_FROM = '2024-01-01';
const NOW = '2026-12-20T10:00:00.000Z';
const WINDOW_INDEX = 0;
const CAREER_SOURCE_ID = 'source-career';
const CLIENT_SOURCE_ID = 'source-client';
const OTHER_CLIENT_SOURCE_ID = 'source-client-other';
const CAREER_WINDOW_SHA256 = 'a'.repeat(64);
const CLIENT_WINDOW_SHA256 = 'b'.repeat(64);

let database: NodeSqliteDatabase;
let careerBoxId: number;
let clientBoxId: number;
let ana: number;
let bruno: number;

function sourceStatementsIn({ sourceId, box, boxId }: { sourceId: string; box: BoxSeed; boxId: number }): SqlStatement[] {
  return intakeStatements({
    sourceId,
    mediaType: MediaType.Note,
    contentHash: sourceId.padEnd(64, '0'),
    domain: box.domain,
    sensitivity: box.sensitivity,
    boxId,
    at: NOW,
    excerpts: [],
    title: sourceId,
    occurredAt: null,
    url: null,
    intakeModel: 'store-test',
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  });
}

async function originOf({ sourceId, windowSha256 }: { sourceId: string; windowSha256: string }): Promise<void> {
  const edge = await database.first<{ id: number }>({ sql: 'SELECT id FROM edges_unified WHERE from_entity_id = ?', params: [ana] });
  if (edge === null) throw new Error('Edge not seeded');
  await database.run({
    sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, ?, ?)',
    params: [edge.id, sourceId, WINDOW_INDEX, windowSha256],
  });
}

async function judge({ sourceId, windowSha256, kind }: { sourceId: string; windowSha256: string; kind: ChunkKind }): Promise<void> {
  await database.transaction([
    insertChunkJudgmentStatement({
      sourceId,
      windowIndex: WINDOW_INDEX,
      windowSha256,
      kind,
      injectionSignal: false,
      stage: ChunkJudgmentStage.Full,
      model: 'store-test',
      promptVersion: 'store-test',
      judgedAt: NOW,
    }),
  ]);
}

async function careerNeighborNames(): Promise<string[]> {
  const rows = await sqlGraphReadModel({ database }).neighborEdges({
    entityId: bruno,
    boxId: null,
    asOf: AS_OF,
    limit: LIMIT,
    boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }) }),
    visibility: visibleOriginPolicyOf({ ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS }),
    activeEdgeStatuses: activeEdgeStatusesOf(),
  });
  return rows.map((row) => row.fromName);
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: CUSTOM_BOXES });
  careerBoxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
  clientBoxId = await boxIdBySlug({ database, slug: CLIENT_BOX.slug });
  await seedBoxEntity({ database, box: CAREER_BOX, name: ANA, fact: 'leads the roadmap' });
  await seedBoxEntity({ database, box: CAREER_BOX, name: BRUNO, fact: 'joins the team' });
  const anaRow = await database.first<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [ANA] });
  const brunoRow = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?',
    params: [BRUNO],
  });
  if (anaRow === null || brunoRow === null) throw new Error('Entities not seeded');
  ana = anaRow.id;
  bruno = brunoRow.id;
  await database.transaction([
    ...sourceStatementsIn({ sourceId: CAREER_SOURCE_ID, box: CAREER_BOX, boxId: careerBoxId }),
    ...sourceStatementsIn({ sourceId: CLIENT_SOURCE_ID, box: CLIENT_BOX, boxId: clientBoxId }),
    ...sourceStatementsIn({ sourceId: OTHER_CLIENT_SOURCE_ID, box: CLIENT_BOX, boxId: clientBoxId }),
  ]);
  await database.transaction([
    insertEdgeStatement({
      from: { entityId: ana },
      to: { entityId: bruno },
      relationship: {
        relation: RelationKind.Friend,
        label: null,
        validFrom: RELATION_VALID_FROM,
        validTo: null,
        confidence: 0.9,
        evidence: 'stated',
      },
      status: FactStatus.Accepted,
      originModel: 'store-test',
      sourceId: CAREER_SOURCE_ID,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId: careerBoxId,
    }),
  ]);
});

afterEach(async () => {
  await database.run({
    sql: 'DELETE FROM edge_origins_unified WHERE source_id IN (?, ?)',
    params: [CLIENT_SOURCE_ID, OTHER_CLIENT_SOURCE_ID],
  });
});

describe('an origin of another box never decides whether an edge of box A is visible', () => {
  it('a source of another box judged as ignored does not hide a visible edge of box A', async () => {
    await originOf({ sourceId: CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256 });
    await judge({ sourceId: CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256, kind: ChunkKind.Code });
    expect(await careerNeighborNames()).toEqual([ANA]);
  });

  it('a source of another box judged as visible does not show an edge that box A hides', async () => {
    await originOf({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256 });
    await judge({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256, kind: ChunkKind.Code });
    await originOf({ sourceId: OTHER_CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256 });
    await judge({ sourceId: OTHER_CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256, kind: ChunkKind.PersonalNote });
    expect(await careerNeighborNames()).toEqual([]);
  });

  it('a source of another box judged as ignored does not show or hide an edge that box A hides', async () => {
    await originOf({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256 });
    await judge({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256, kind: ChunkKind.Code });
    await originOf({ sourceId: OTHER_CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256 });
    await judge({ sourceId: OTHER_CLIENT_SOURCE_ID, windowSha256: CLIENT_WINDOW_SHA256, kind: ChunkKind.Code });
    expect(await careerNeighborNames()).toEqual([]);
  });

  it('a source of box A judged as visible keeps the edge visible', async () => {
    await originOf({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256 });
    await judge({ sourceId: CAREER_SOURCE_ID, windowSha256: CAREER_WINDOW_SHA256, kind: ChunkKind.PersonalNote });
    expect(await careerNeighborNames()).toEqual([ANA]);
  });
});
