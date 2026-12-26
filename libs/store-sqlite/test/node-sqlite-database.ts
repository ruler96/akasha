import { DatabaseSync } from 'node:sqlite';
import { DATABASE_MAX_BOUND_PARAMETERS, type Clock } from '@akasha/core';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { resolveSchemaSql } from '../src/schema-clock';

const FIXED_CLOCK_MILLISECONDS = Date.UTC(2026, 11, 21, 12);
const fixedClock: Clock = { now: () => FIXED_CLOCK_MILLISECONDS };

function assertBoundParameterLimit(statement: SqlStatement): void {
  if (statement.params.length <= DATABASE_MAX_BOUND_PARAMETERS) return;
  throw new Error(`statement binds ${statement.params.length} parameters, the limit is ${DATABASE_MAX_BOUND_PARAMETERS}`);
}

export const openedNodeSqliteDatabases: NodeSqliteDatabase[] = [];

export class NodeSqliteDatabase implements SqlDatabase {
  private readonly database = new DatabaseSync(':memory:');

  constructor({ migrations = SCHEMA_MIGRATIONS }: { migrations?: string[] } = {}) {
    this.database.exec('PRAGMA foreign_keys = ON');
    migrations.forEach((migration) => this.database.exec(resolveSchemaSql({ statements: migration, clock: fixedClock })));
    openedNodeSqliteDatabases.push(this);
  }

  exec(sql: string): void {
    this.database.exec(resolveSchemaSql({ statements: sql, clock: fixedClock }));
  }

  async all<Row>(statement: SqlStatement): Promise<Row[]> {
    assertBoundParameterLimit(statement);
    return this.database.prepare(statement.sql).all(...statement.params) as Row[];
  }

  async first<Row>(statement: SqlStatement): Promise<Row | null> {
    const rows = await this.all<Row>(statement);
    return rows.length === 0 ? null : (rows[0] as Row);
  }

  async run(statement: SqlStatement): Promise<void> {
    assertBoundParameterLimit(statement);
    this.database.prepare(statement.sql).run(...statement.params);
  }

  async transaction(statements: SqlStatement[]): Promise<void> {
    this.database.exec('BEGIN');
    try {
      statements.forEach((statement) => {
        assertBoundParameterLimit(statement);
        this.database.prepare(statement.sql).run(...statement.params);
      });
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
