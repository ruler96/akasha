import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { fileURLToPath } from 'node:url';
import { coreSqlViolationsOf, sqlInventoryTableOf } from './sql-inventory';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const violations = await coreSqlViolationsOf({ root: REPOSITORY_ROOT, fileSystem: nodeFileSystemOf() });
console.log(sqlInventoryTableOf({ violations }));
