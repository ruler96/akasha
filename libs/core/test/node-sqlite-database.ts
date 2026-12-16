import { DatabaseSync } from 'node:sqlite';
import { GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL, type SqlDatabase, type SqlStatement } from '../src';

export class NodeSqliteDatabase implements SqlDatabase {
  private readonly database = new DatabaseSync(':memory:');

  constructor() {
    this.database.exec(GRAPH_SCHEMA_SQL);
    this.database.exec(SERVER_SCHEMA_SQL);
  }

  async all<Row>(statement: SqlStatement): Promise<Row[]> {
    return this.database.prepare(statement.sql).all(...statement.params) as Row[];
  }

  async first<Row>(statement: SqlStatement): Promise<Row | null> {
    const rows = await this.all<Row>(statement);
    return rows.length === 0 ? null : (rows[0] as Row);
  }

  async run(statement: SqlStatement): Promise<void> {
    this.database.prepare(statement.sql).run(...statement.params);
  }

  async transaction(statements: SqlStatement[]): Promise<void> {
    this.database.exec('BEGIN');
    try {
      statements.forEach((statement) => this.database.prepare(statement.sql).run(...statement.params));
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
