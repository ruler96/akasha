import { env, runInDurableObject } from 'cloudflare:test';
import type { NotImportedRepository, SqlDatabase, SqlParameter } from '@akasha/core';
import { sqlNotImportedRepository } from '@akasha/store-sqlite';
import { createDurableDatabase } from '../src/durable-sql-database';
import type { TestOwner } from './owners';

type Row = Record<string, unknown>;

function brainOf({ owner }: { owner: TestOwner }) {
  return env.BRAIN.get(env.BRAIN.idFromName(owner.ownerId));
}

export function withBrain<Result>({
  owner,
  work,
}: {
  owner: TestOwner;
  work: (database: SqlDatabase, storage: DurableObjectStorage, notImportedRepository: NotImportedRepository) => Promise<Result>;
}): Promise<Result> {
  return runInDurableObject(brainOf({ owner }), (_instance, state) => {
    const database = createDurableDatabase({ storage: state.storage });
    return work(database, state.storage, sqlNotImportedRepository({ database }));
  });
}

export function queryBrain({ owner, sql, params }: { owner: TestOwner; sql: string; params: SqlParameter[] }): Promise<Row[]> {
  return withBrain({ owner, work: (database) => database.all<Row>({ sql, params }) });
}
