import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  DATABASE_MAX_BOUND_PARAMETERS,
  ExportRecordKind,
  SearchKind,
  TermMatch,
  unverifiedSourceEligibilityOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { registeredMediaStatement } from '../src/import-statements';
import {
  sqlBoxRepository,
  sqlGraphReadModel,
  sqlImportRepository,
  sqlLexicalIndex,
  sqlMediaJobRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlVerificationRepository,
} from '../src';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { CAREER_BOX, CLIENT_BOX, scopeOf, seedBoxes, seedSource } from './search-fixtures';

const OVER_LIMIT_COUNT = DATABASE_MAX_BOUND_PARAMETERS + 1;
const REAL_SOURCE_ID = 'source-rafael';
const LIMIT = 50;

let database: NodeSqliteDatabase;

function idsWithRealOf({ prefix, real }: { prefix: string; real: string }): string[] {
  return [...Array.from({ length: OVER_LIMIT_COUNT - 1 }, (_, index) => `${prefix}-${index}`), real];
}

function numbersOverLimit(): number[] {
  return Array.from({ length: OVER_LIMIT_COUNT }, (_, index) => index + 1);
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX] });
  await seedSource({ database, sourceId: REAL_SOURCE_ID, box: CAREER_BOX, title: 'Rafael intro', text: 'Rafael works at Acme' });
});

describe('statements with a variable-size list bind no more than DATABASE_MAX_BOUND_PARAMETERS parameters', () => {
  it('search filters by source ids beyond the limit', async () => {
    const rows = await sqlLexicalIndex({ database }).searchRows({
      terms: ['Acme'],
      match: TermMatch.All,
      kind: SearchKind.Excerpt,
      sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      limit: LIMIT,
    });
    expect([...new Set(rows.map((row) => row.sourceId))]).toEqual([REAL_SOURCE_ID]);
  });

  it('search scopes by allowed boxes beyond the limit', async () => {
    const rows = await sqlLexicalIndex({ database }).searchRows({
      terms: ['Acme'],
      match: TermMatch.All,
      boxScope: boxScopeOf({
        scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: idsWithRealOf({ prefix: 'missing-box', real: CAREER_BOX.slug }) }),
      }),
      limit: LIMIT,
    });
    expect([...new Set(rows.map((row) => row.sourceId))]).toEqual([REAL_SOURCE_ID]);
  });

  it('visible boxes are filtered by allowed slugs beyond the limit', async () => {
    const boxes = await sqlBoxRepository({ database }).visibleBoxes({
      boxScope: boxScopeOf({
        scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: idsWithRealOf({ prefix: 'missing-box', real: CAREER_BOX.slug }) }),
      }),
    });
    expect(boxes.map((box) => box.slug)).toEqual([CAREER_BOX.slug]);
  });

  it('proposed sources are selected by source ids beyond the limit', async () => {
    const sources = await sqlImportRepository({ database }).proposedBySource({
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      selection: { sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }), externalReferencePrefix: null },
    });
    expect(sources.map((source) => source.sourceId)).toEqual([REAL_SOURCE_ID]);
  });

  it('accepting proposed sources selects by source ids beyond the limit', async () => {
    await expect(
      sqlImportRepository({ database }).acceptProposed({
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        selection: { sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }), externalReferencePrefix: null },
        audits: [],
      }),
    ).resolves.toBeUndefined();
  });

  it('registered media is looked up by sha256 beyond the limit', async () => {
    const sha256s = Array.from({ length: OVER_LIMIT_COUNT }, (_, index) => index.toString(16).padStart(64, '0'));
    expect(await sqlMediaJobRepository({ database }).registeredMedia({ sha256s })).toEqual([]);
  });

  it('registered media statement binds sha256s beyond the limit', async () => {
    const sha256s = Array.from({ length: OVER_LIMIT_COUNT }, (_, index) => index.toString(16).padStart(64, '0'));
    expect(await database.all(registeredMediaStatement({ sha256s }))).toEqual([]);
  });

  it('linked media is looked up by sha256 beyond the limit', async () => {
    const sha256s = Array.from({ length: OVER_LIMIT_COUNT }, (_, index) => index.toString(16).padStart(64, '0'));
    expect(await sqlMediaJobRepository({ database }).linkedSha256s({ sourceId: REAL_SOURCE_ID, sha256s })).toEqual([]);
  });

  it('held media jobs are selected by source ids beyond the limit', async () => {
    expect(
      await sqlMediaJobRepository({ database }).heldMediaJobs({
        sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }),
      }),
    ).toEqual([]);
  });

  it('mapped restore ids are selected beyond the limit', async () => {
    expect(await sqlRestoreRepository({ database }).mappedOldIds({ kind: ExportRecordKind.Source, oldIds: numbersOverLimit() })).toEqual(
      [],
    );
  });

  it('source chains are selected by source ids beyond the limit', async () => {
    const chain = await sqlSourceMoveRepository({ database }).sourceChain({
      sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }),
    });
    expect(chain.map((source) => source.sourceId)).toEqual([REAL_SOURCE_ID]);
  });

  it('unverified sources are selected by source ids beyond the limit', async () => {
    const sources = await sqlVerificationRepository({ database }).unverifiedSources({
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      boxSlug: null,
      sourceIds: idsWithRealOf({ prefix: 'missing-source', real: REAL_SOURCE_ID }),
      afterSourceId: null,
      includeUnrecorded: true,
      sourceEligibility: unverifiedSourceEligibilityOf(),
      limit: LIMIT,
    });
    expect(sources.map((source) => source.sourceId)).toEqual([REAL_SOURCE_ID]);
  });

  it('edges are read by edge ids beyond the limit', async () => {
    expect(
      await sqlGraphReadModel({ database }).edgesByIds({
        edgeIds: numbersOverLimit(),
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      }),
    ).toEqual([]);
  });
});
