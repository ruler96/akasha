import { sqliteBrainSchemaOf } from '@akasha/store-sqlite';
import type { BrainSchema } from '@akasha/core';

export function storageSchemaOf({ storage, migrations }: { storage: DurableObjectStorage; migrations?: string[] }): BrainSchema {
  return sqliteBrainSchemaOf({
    execute: (statement) => storage.sql.exec(statement).toArray(),
    transaction: (closure) => storage.transactionSync(closure),
    migrations,
  });
}
