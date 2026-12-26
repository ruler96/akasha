import { describe, expect, it } from 'vitest';
import type { SqlStatement } from '../src/types/sql-database.types';
import { sqlInviteRepository } from '../src/invite-repository';

describe('sqlInviteRepository', () => {
  it('inserts the invite as one parameterized statement', async () => {
    const statements: SqlStatement[] = [];
    await sqlInviteRepository({ database: { run: async (statement) => void statements.push(statement) } }).insertInvite({
      invite: {
        tokenHash: 'abc123',
        label: "O'Brien",
        ownerId: null,
        createdAt: '2026-12-16T12:00:00.000Z',
        expiresAt: '2026-12-23T12:00:00.000Z',
      },
    });
    expect(statements).toEqual([
      {
        sql: 'INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
        params: ['abc123', "O'Brien", null, '2026-12-16T12:00:00.000Z', '2026-12-23T12:00:00.000Z'],
      },
    ]);
  });
});
