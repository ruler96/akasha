import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { noSqlInCoreViolationsOf, type Violation } from './rules';

const CORE_SOURCE = 'libs/core/src';
export const UNASSIGNED = 'unassigned';
const TEST_SUFFIX = '.test.ts';
const SCHEMA_PATTERN = /^schema-migrations\.ts$|-schema\.ts$/;
const SCHEMA_STORAGE_PR = 9;
const STORAGE_PR_FILES: { pr: number; files: string[] }[] = [
  { pr: 2, files: ['boxes.ts'] },
  { pr: 3, files: ['import-statements.ts', 'not-imported-statements.ts', 'source-page.ts', 'verification-statements.ts'] },
  { pr: 4, files: ['graph-queries.ts', 'graph-writes.ts'] },
  { pr: 5, files: ['move-statements.ts', 'restore-statements.ts', 'export-records.ts'] },
  { pr: 6, files: ['media-job-statements.ts', 'media-preparation-statements.ts', 'media-split-statements.ts', 'media-text-statements.ts'] },
  { pr: 7, files: ['search-sources.ts', 'search-passages.ts', 'hybrid-sources.ts', 'source-vectors.ts'] },
  { pr: 8, files: ['role-queries.ts'] },
  { pr: 10, files: ['sql-database.ts'] },
];
export const STORAGE_PR_NUMBERS: number[] = [...STORAGE_PR_FILES.map(({ pr }) => pr), SCHEMA_STORAGE_PR].sort((a, b) => a - b);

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

export function sitesPerStoragePrOf({ violations }: { violations: Violation[] }): Map<string, number> {
  return violations.reduce((counts, violation) => {
    const label = storagePrLabelOf({ file: violation.file });
    const current = counts.get(label);
    counts.set(label, current === undefined ? 1 : current + 1);
    return counts;
  }, new Map<string, number>());
}
