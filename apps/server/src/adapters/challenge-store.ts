import { type ChallengeConsume, type ChallengeInsert } from '../types/challenges.types';
import { type ChallengeStore } from '../challenge-port';
import { d1SqlDatabaseOf } from './d1-sql-database';

export function challengeStoreOf({ directory }: { directory: D1Database }): ChallengeStore {
  const database = d1SqlDatabaseOf({ directory });
  return {
    async insert({ challenge, details, now, expiresAt }: ChallengeInsert): Promise<void> {
      await database.transaction([
        { sql: 'DELETE FROM challenges WHERE expires_at <= ?', params: [now] },
        {
          sql: 'INSERT INTO challenges (challenge, kind, binding, owner_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
          params: [challenge, details.kind, details.binding, details.ownerId, details.displayName, expiresAt],
        },
      ]);
    },
    async consume({ challenge, now }: ChallengeConsume): Promise<unknown> {
      return database.first<unknown>({
        sql: 'DELETE FROM challenges WHERE challenge = ? AND expires_at > ? RETURNING kind, binding, owner_id, display_name',
        params: [challenge, now],
      });
    },
  };
}
