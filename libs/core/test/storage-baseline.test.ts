import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  createBoxStatement,
  dueMediaJobStatement,
  Domain,
  ExportRecordKind,
  exportRowsStatement,
  roleTimelineStatement,
  SCHEMA_MIGRATIONS,
  Sensitivity,
  sqlSpendLedger,
  visibleBoxBySlugStatement,
  visibleBoxesStatement,
  type GrantScope,
  type SqlDatabase,
  type SqlStatement,
} from '../src';
import { NodeSqliteDatabase } from './node-sqlite-database';

const MIGRATION_SHA256 = [
  'ce95bd94185415e3bc1ae4f2e589d6f28e95c0474d046065a2419be63effc045',
  'a0d7834a1fd21d40358644675c1f9cf0fe18fd77cfdd986db01777bf30f16a8f',
  'f1b453ede76ec1989d990b1ce48a7f3c27ae11a3b1067dacec5916fb1f98e2c1',
  '19a799125d7a9894c957f7678b250d53cdd22154e762ce9e061eb68364b209bc',
  'dc71856fbb48494567f7effc50fd5c2177765f00804035092c14334fa7ad8976',
  'fe106271a0414e9c8c15902c90fbbcc5f470f3d1b0d8533d996f1c2822b3e324',
  'f2df8c8e6232d090f8de4fb4fa94e1aa4d3529d78842bacb8526d96fdda62424',
  'f09aa49a6a66aa84205dc55b211fcc744ab00224b17a62a8edef895aeb52dc43',
  'b43df456154c247e951a45a786ac052982ff99d868791613de7ba82c7a422cea',
  '89170263ddd227435d60dcf910772627653517e8614624c7ce058a264fbb0e1f',
  'c13c63e15ac121e0a88535cc71961857d044e672053a8f0267391e637b0cbe1a',
  '94602bba26bb32b538098a9c16ed4c2640165e4c999fae3e8e9f105bd0995763',
  '677b751cd713a2cccb2b9af56b186a9ab3072a39b99e34ab74dfb3b297872970',
  '73539561f28cc5830a5f637e4c7f1a282f8ea90d0ac604acf2181988cf806232',
  '9ffada074adabc95d8ea98107cea40baa7a26d1e97ec8803713e7309e6d7292a',
  'dc0ecaf6fd454290b7d0edb42321b5376a993a6fbde17806cb8ce52224d16440',
  'ebf3b800416cfa7ab460d456d5643dda412e789d98639fba761aa5a0d753a01b',
  '2ec203ddb7dbaa2711255104e2b070f4bbff0d7e6f7eb3495ec56d287484d448',
  '5c0b6232749281ec2f23f79b441751229054fc28efded73924aec765874f2580',
  '4919c7add74ba2f165cb03ead6be82ce3498df0775aa8e0f9045cb25a4cf24da',
];
const MIGRATION_COUNT = 20;
const SCENARIO_AT = '2026-01-01T00:00:00.000Z';
const SCENARIO_PROVIDER = 'Jev';
const SCENARIO_DAY = '2026-01-01';
const SCENARIO_LIMIT = 50;
const SCENARIO_THROUGH_POSITION = 1000;
const SCENARIO_ENTITY_ID = 1;
const SCENARIO_SPEND_USD = 0.5;
const SELECT_PREFIX = 'SELECT';
const EXPLAIN_PREFIX = 'EXPLAIN QUERY PLAN';
const SQL_SEPARATOR = '\n---\n';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

type Call = { method: 'all' | 'first' | 'run' | 'transaction'; statements: SqlStatement[] };

class RecordingDatabase implements SqlDatabase {
  readonly calls: Call[] = [];

  constructor(private readonly inner: NodeSqliteDatabase) {}

  async all<Row>(statement: SqlStatement): Promise<Row[]> {
    this.calls.push({ method: 'all', statements: [statement] });
    return this.inner.all<Row>(statement);
  }

  async first<Row>(statement: SqlStatement): Promise<Row | null> {
    this.calls.push({ method: 'first', statements: [statement] });
    return this.inner.first<Row>(statement);
  }

  async run(statement: SqlStatement): Promise<void> {
    this.calls.push({ method: 'run', statements: [statement] });
    return this.inner.run(statement);
  }

  async transaction(statements: SqlStatement[]): Promise<void> {
    this.calls.push({ method: 'transaction', statements });
    return this.inner.transaction(statements);
  }
}

async function runScenarios(): Promise<{ recorder: RecordingDatabase; inner: NodeSqliteDatabase }> {
  const inner = new NodeSqliteDatabase();
  const recorder = new RecordingDatabase(inner);
  await recorder.run(
    createBoxStatement({
      slug: 'career',
      name: 'Career',
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: SCENARIO_AT,
    }),
  );
  await recorder.all(visibleBoxesStatement({ scope: OWNER_SCOPE }));
  await recorder.first(visibleBoxBySlugStatement({ scope: OWNER_SCOPE, slug: 'career' }));
  await recorder.all(roleTimelineStatement({ scope: OWNER_SCOPE, entityId: SCENARIO_ENTITY_ID, limit: SCENARIO_LIMIT }));
  await recorder.all(
    exportRowsStatement({
      scope: OWNER_SCOPE,
      record: ExportRecordKind.Box,
      afterPosition: 0,
      throughPosition: SCENARIO_THROUGH_POSITION,
      limit: SCENARIO_LIMIT,
    }),
  );
  await recorder.all(dueMediaJobStatement({ at: SCENARIO_AT, limit: SCENARIO_LIMIT }));
  const ledger = sqlSpendLedger({ database: recorder });
  await ledger.record({ provider: SCENARIO_PROVIDER, day: SCENARIO_DAY, costUsd: SCENARIO_SPEND_USD });
  await ledger.spentOn({ provider: SCENARIO_PROVIDER, day: SCENARIO_DAY });
  return { recorder, inner };
}

async function goldenTextOf({ recorder, inner }: { recorder: RecordingDatabase; inner: NodeSqliteDatabase }): Promise<string> {
  const sections = await Promise.all(
    recorder.calls.flatMap((call) =>
      call.statements.map(async (statement, index) => {
        const header = `${call.method} #${index + 1}`;
        const body = JSON.stringify({ sql: statement.sql, params: statement.params }, null, 2);
        if (!statement.sql.trimStart().startsWith(SELECT_PREFIX)) return `${header}\n${body}`;
        const plan = await inner.all<{ detail: string }>({ sql: `${EXPLAIN_PREFIX} ${statement.sql}`, params: statement.params });
        return `${header}\n${body}\nplan: ${plan.map((step) => step.detail).join(' | ')}`;
      }),
    ),
  );
  return sections.join(SQL_SEPARATOR);
}

describe('migration pin', () => {
  it('keeps the same number of entries in the same order with the same text', () => {
    expect(SCHEMA_MIGRATIONS).toHaveLength(MIGRATION_COUNT);
    expect(SCHEMA_MIGRATIONS.map((migration) => createHash('sha256').update(migration).digest('hex'))).toEqual(MIGRATION_SHA256);
  });
});

describe('golden SQL for the scripted scenarios', () => {
  it('emits the statements, parameters and query plans recorded on main', async () => {
    const { recorder, inner } = await runScenarios();
    const golden = await goldenTextOf({ recorder, inner });
    await expect(golden).toMatchFileSnapshot('./__golden__/storage-baseline.txt');
  });

  it('records one statement per database call', async () => {
    const { recorder } = await runScenarios();
    expect(recorder.calls.map((call) => call.statements.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });
});
