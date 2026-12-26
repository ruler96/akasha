import type { DirectoryOwnerRowsPort } from '../directory-owner-rows-port';

const OWNER_SCOPED_TABLES = ['passkeys', 'invites', 'connection_boxes', 'box_approvals', 'spent_refresh_tokens', 'challenges'];
const ALL_BOXES_MODE = 'all';
const NO_BOXES = '[]';
const REGISTRATION_KIND = 'registration';
const CHALLENGE_BINDING = 'binding';
const INVITE_LABEL = 'Family';
const COUNT_ROW_MISSING_MESSAGE = 'COUNT query returned no row';

type OwnerDeletionRow = { started_at: string; finished_at: string | null; removed: string };

async function countOf({ database, sql, params }: { database: D1Database; sql: string; params: (string | number)[] }): Promise<number> {
  const row = await database
    .prepare(sql)
    .bind(...params)
    .first<{ count: number }>();
  if (row === null) throw new Error(COUNT_ROW_MISSING_MESSAGE);
  return row.count;
}

export function directoryOwnerRowsOf({ database }: { database: D1Database }): DirectoryOwnerRowsPort {
  return {
    insertOwnerScopedRows: async ({ rows }) => {
      await database.batch([
        database
          .prepare('INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .bind(`invite-${rows.ownerId}`, INVITE_LABEL, rows.ownerId, rows.seenAt, rows.expiresAt),
        database
          .prepare('INSERT INTO connection_boxes (grant_id, owner_id, mode, boxes, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(rows.grantId, rows.ownerId, ALL_BOXES_MODE, NO_BOXES, rows.seenAt, rows.seenAt),
        database
          .prepare(
            'INSERT INTO box_approvals (id, grant_id, owner_id, mode, boxes, created_at, expires_at, consumed) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
          )
          .bind(`approval-${rows.ownerId}`, rows.grantId, rows.ownerId, ALL_BOXES_MODE, NO_BOXES, rows.seenAt, rows.expiresAt),
        database
          .prepare('INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?)')
          .bind(`spent-${rows.ownerId}`, rows.grantId, rows.ownerId, rows.seenAt),
        database
          .prepare('INSERT INTO challenges (challenge, kind, binding, owner_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(`challenge-${rows.ownerId}`, REGISTRATION_KIND, CHALLENGE_BINDING, rows.ownerId, rows.displayName, rows.expiresAt),
      ]);
    },
    ownerScopedRowCounts: async ({ ownerId }) => {
      const entries = await Promise.all(
        OWNER_SCOPED_TABLES.map(
          async (table) =>
            [
              table,
              await countOf({ database, sql: `SELECT COUNT(*) AS count FROM ${table} WHERE owner_id = ?`, params: [ownerId] }),
            ] as const,
        ),
      );
      return Object.fromEntries(entries);
    },
    ownerRowCount: ({ ownerId }) => countOf({ database, sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [ownerId] }),
    brainRecoveryEventCount: ({ ownerId }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS count FROM brain_recovery_events WHERE owner_id = ?', params: [ownerId] }),
    deletionAudits: async ({ ownerId }) => {
      const rows = await database
        .prepare('SELECT started_at, finished_at, removed FROM owner_deletions WHERE owner_id = ? ORDER BY id')
        .bind(ownerId)
        .all<OwnerDeletionRow>();
      return rows.results.map((row) => ({ startedAt: row.started_at, finishedAt: row.finished_at, removed: row.removed }));
    },
    insertSpentRefreshToken: async ({ token }) => {
      await database
        .prepare('INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?)')
        .bind(token.tokenHash, token.grantId, token.ownerId, token.spentAt)
        .run();
    },
    spentRefreshTokenCount: ({ tokenHash }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS count FROM spent_refresh_tokens WHERE token_hash = ?', params: [tokenHash] }),
  };
}
