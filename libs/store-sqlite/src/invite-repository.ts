import type { InviteRepository } from '@akasha/core';
import type { SqlDatabase } from './sql-database-port';

export function sqlInviteRepository({ database }: { database: Pick<SqlDatabase, 'run'> }): InviteRepository {
  return {
    insertInvite: ({ invite }) =>
      database.run({
        sql: 'INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
        params: [invite.tokenHash, invite.label, invite.ownerId, invite.createdAt, invite.expiresAt],
      }),
  };
}
