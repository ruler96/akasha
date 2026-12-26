import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { noSqlInCoreViolationsOf } from './rules';
import type { Violation } from './types/rules.types';

const CORE_SOURCE = 'libs/core/src';
const UNASSIGNED = 'unassigned';
const TEST_SUFFIX = '.test.ts';
const SCHEMA_PATTERN = /^schema-migrations\.ts$|-schema\.ts$/;
const SCHEMA_STORAGE_PR = 9;
const STORAGE_PR_FILES: { pr: number; files: string[] }[] = [
  { pr: 2, files: ['boxes.ts'] },
  { pr: 3, files: ['not-imported-statements.ts', 'source-page.ts'] },
  { pr: 4, files: ['graph-writes.ts'] },
  { pr: 5, files: ['move-statements.ts', 'restore-statements.ts', 'export-records.ts'] },
  { pr: 6, files: ['media-job-statements.ts', 'media-preparation-statements.ts', 'media-text-statements.ts'] },
  { pr: 7, files: ['search-sources.ts', 'search-passages.ts', 'hybrid-sources.ts', 'source-vectors.ts'] },
  { pr: 8, files: ['role-queries.ts'] },
  { pr: 10, files: ['sql-database.ts'] },
];
const STORAGE_PR_NUMBERS: number[] = [...STORAGE_PR_FILES.map(({ pr }) => pr), SCHEMA_STORAGE_PR].sort((a, b) => a - b);
const SQL_INVENTORY_LABELS: string[] = [...STORAGE_PR_NUMBERS.map((pr) => `PR ${pr}`), UNASSIGNED];
const TABLE_HEADER = 'storage PR     sites';
const LABEL_WIDTH = 12;
const COUNT_WIDTH = 6;

export function storagePrLabelOf({ file }: { file: string }): string {
  const name = basename(file);
  if (SCHEMA_PATTERN.test(name)) return `PR ${SCHEMA_STORAGE_PR}`;
  const entry = STORAGE_PR_FILES.find(({ files }) => files.includes(name));
  return entry === undefined ? UNASSIGNED : `PR ${entry.pr}`;
}

export function coreSqlViolationsOf({ root }: { root: string }): Violation[] {
  return readdirSync(join(root, CORE_SOURCE))
    .filter((name) => name.endsWith('.ts') && !name.endsWith(TEST_SUFFIX))
    .flatMap((name) => {
      const file = `${CORE_SOURCE}/${name}`;
      return noSqlInCoreViolationsOf({ file, text: readFileSync(join(root, file), 'utf8') });
    });
}

function sitesPerStoragePrOf({ violations }: { violations: Violation[] }): Record<string, number> {
  return Object.fromEntries(
    SQL_INVENTORY_LABELS.map((label) => [
      label,
      violations.filter((violation) => storagePrLabelOf({ file: violation.file }) === label).length,
    ]),
  );
}

export function sqlInventoryTableOf({ violations }: { violations: Violation[] }): string {
  const counts = sitesPerStoragePrOf({ violations });
  const rows = SQL_INVENTORY_LABELS.map((label) => `${label.padEnd(LABEL_WIDTH)}${String(counts[label]).padStart(COUNT_WIDTH)}`);
  const total = `${'total'.padEnd(LABEL_WIDTH)}${String(violations.length).padStart(COUNT_WIDTH)}`;
  return [TABLE_HEADER, ...rows, total].join('\n');
}
