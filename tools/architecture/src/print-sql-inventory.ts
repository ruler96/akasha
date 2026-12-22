import { fileURLToPath } from 'node:url';
import { coreSqlViolationsOf, sitesPerStoragePrOf, STORAGE_PR_NUMBERS, UNASSIGNED } from './sql-inventory';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const violations = coreSqlViolationsOf({ root: REPOSITORY_ROOT });
const counts = sitesPerStoragePrOf({ violations });
const labels = [...STORAGE_PR_NUMBERS.map((pr) => `PR ${pr}`), UNASSIGNED];
const rows = labels.map((label) => {
  const count = counts.get(label);
  return `${label.padEnd(12)}${String(count === undefined ? 0 : count).padStart(6)}`;
});
console.log(['storage PR     sites', ...rows, `${'total'.padEnd(12)}${String(violations.length).padStart(6)}`].join('\n'));
