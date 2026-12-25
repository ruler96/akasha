import { fileURLToPath } from 'node:url';
import { coreSqlViolationsOf, sqlInventoryTableOf } from './sql-inventory';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
console.log(sqlInventoryTableOf({ violations: coreSqlViolationsOf({ root: REPOSITORY_ROOT }) }));
