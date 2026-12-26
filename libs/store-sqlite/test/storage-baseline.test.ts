import { describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, Domain, ExportRecordKind, Sensitivity, type GrantScope, timelineFactStatusesOf } from '@akasha/core';
import { roleTimelineStatement } from '../src/role-statements';
import { sqlSpendLedger } from '../src';
import { exportRowsStatement } from '../src/export-repository';
import { dueMediaJobStatement } from '../src/media-job-repository';
import { createBoxStatement, visibleBoxBySlugStatement, visibleBoxesStatement } from '../src/boxes';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { NodeSqliteDatabase } from './node-sqlite-database';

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
  await recorder.all(visibleBoxesStatement({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }) }));
  await recorder.first(visibleBoxBySlugStatement({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), slug: 'career' }));
  await recorder.all(
    roleTimelineStatement({
      factStatuses: timelineFactStatusesOf(),
      boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
      entityId: SCENARIO_ENTITY_ID,
      limit: SCENARIO_LIMIT,
    }),
  );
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
