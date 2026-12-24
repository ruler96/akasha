import { afterEach } from 'vitest';
import { openedNodeSqliteDatabases } from '../../core/test/node-sqlite-database';
import { expectNoOriginAcrossBoxes } from './edge-box-invariant';

afterEach(async () => {
  const databases = openedNodeSqliteDatabases.splice(0);
  await Promise.all(databases.map((database) => expectNoOriginAcrossBoxes({ database })));
});
