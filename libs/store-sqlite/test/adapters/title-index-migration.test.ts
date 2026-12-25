import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SearchKind } from '@akasha/core';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { TITLE_INDEX_SCHEMA_SQL } from '../../src/adapters/title-index-schema';
import { CAREER_BOX } from './box-fixture';
import { legacySourceStatements } from '../frozen/legacy-seed';

type Row = Record<string, unknown>;

const SOURCE = { id: 'source-legacy', text: 'Legacy body line', domain: CAREER_BOX.domain, sensitivity: CAREER_BOX.sensitivity };

describe('title index migration', () => {
  it('is a migration', () => {
    expect(SCHEMA_MIGRATIONS).toContain(TITLE_INDEX_SCHEMA_SQL);
  });

  it('indexes the title of every source that existed before it, in the scope of the source', () => {
    const database = new DatabaseSync(':memory:');
    SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(TITLE_INDEX_SCHEMA_SQL)).forEach((migration) => database.exec(migration));
    legacySourceStatements({ source: SOURCE }).forEach((statement) => database.prepare(statement.sql).run(...statement.params));
    database.prepare("DELETE FROM search_index WHERE kind = 'title'").run();
    const before = database.prepare("SELECT COUNT(*) AS total FROM search_index WHERE kind = 'title'").get() as Row;
    database.exec(TITLE_INDEX_SCHEMA_SQL);
    const rows = database
      .prepare(
        `SELECT i.text AS text, i.reference AS reference, i.source_id AS sourceId, i.domain AS domain, i.sensitivity AS sensitivity, i.box_id AS boxId,
          s.box_id AS sourceBoxId, s.title AS title
        FROM search_index i JOIN sources s ON s.id = i.source_id WHERE i.kind = ?`,
      )
      .all(SearchKind.Title) as Row[];
    expect(before).toEqual({ total: 0 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      text: SOURCE.id,
      reference: SOURCE.id,
      sourceId: SOURCE.id,
      domain: SOURCE.domain,
      sensitivity: SOURCE.sensitivity,
    });
    expect(rows[0]?.boxId).toBe(rows[0]?.sourceBoxId);
    expect(rows[0]?.text).toBe(rows[0]?.title);
  });
});
