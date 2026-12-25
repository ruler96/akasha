import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';

const LEGACY_TABLES = ['entities', 'entity_aliases', 'facts', 'edges', 'edge_origins', 'evidence', 'commitments', 'identity_links'];
const RUNTIME_SOURCE_DIRS = [join(__dirname, '../../src'), join(__dirname, '../../../../apps/server/src')];
const SCHEMA_FILE_PATTERN = /-schema\.ts$/;
const LEGACY_REFERENCE_PATTERN = new RegExp(`\\b(FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES)\\s+(${LEGACY_TABLES.join('|')})\\b`);

function sourceFilesOf({ directory }: { directory: string }): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFilesOf({ directory: path });
    return path.endsWith('.ts') ? [path] : [];
  });
}

describe('legacy tables after the cutover', () => {
  it('the migrated schema has none of the legacy tables', async () => {
    const database = new NodeSqliteDatabase();
    const remaining = await database.all<{ name: string }>({
      sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${LEGACY_TABLES.map(() => '?').join(', ')})`,
      params: LEGACY_TABLES,
    });
    expect(remaining).toEqual([]);
  });

  it('no runtime SQL names a legacy table', () => {
    const offending = RUNTIME_SOURCE_DIRS.flatMap((directory) =>
      sourceFilesOf({ directory })
        .filter((file) => !SCHEMA_FILE_PATTERN.test(file))
        .filter((file) => LEGACY_REFERENCE_PATTERN.test(readFileSync(file, 'utf8'))),
    );
    expect(offending).toEqual([]);
  });
});
