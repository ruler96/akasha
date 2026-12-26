import { type OwnerDeletionStore, type OwnerDirectoryCounts } from '../types/owner-deletion.types';

type OwnerDirectoryCountRow = {
  passkeys: number;
  invites: number;
  connection_boxes: number;
  box_approvals: number;
  spent_refresh_tokens: number;
  challenges: number;
};

const SINGLE_CHANGE = 1;
const COUNT_ROW_MISSING_MESSAGE = 'Owner directory count returned no row';
const OWNER_DIRECTORY_TABLES = [
  'box_approvals',
  'connection_boxes',
  'invites',
  'passkeys',
  'challenges',
  'spent_refresh_tokens',
  'brain_recovery_events',
];
const COUNT_OWNER_DIRECTORY_SQL = `WITH target (owner_id) AS (SELECT ?)
SELECT
  (SELECT COUNT(*) FROM passkeys WHERE owner_id = (SELECT owner_id FROM target)) AS passkeys,
  (SELECT COUNT(*) FROM invites WHERE owner_id = (SELECT owner_id FROM target)) AS invites,
  (SELECT COUNT(*) FROM connection_boxes WHERE owner_id = (SELECT owner_id FROM target)) AS connection_boxes,
  (SELECT COUNT(*) FROM box_approvals WHERE owner_id = (SELECT owner_id FROM target)) AS box_approvals,
  (SELECT COUNT(*) FROM spent_refresh_tokens WHERE owner_id = (SELECT owner_id FROM target)) AS spent_refresh_tokens,
  (SELECT COUNT(*) FROM challenges WHERE owner_id = (SELECT owner_id FROM target)) AS challenges`;

async function countOwnerDirectoryRows({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<OwnerDirectoryCounts> {
  const row = await directory.prepare(COUNT_OWNER_DIRECTORY_SQL).bind(ownerId).first<OwnerDirectoryCountRow>();
  if (row === null) throw new Error(COUNT_ROW_MISSING_MESSAGE);
  return {
    passkeys: row.passkeys,
    invites: row.invites,
    connectionBoxes: row.connection_boxes,
    boxApprovals: row.box_approvals,
    spentRefreshTokens: row.spent_refresh_tokens,
    challenges: row.challenges,
  };
}

async function deleteDirectoryRows({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<void> {
  await directory.batch(OWNER_DIRECTORY_TABLES.map((table) => directory.prepare(`DELETE FROM ${table} WHERE owner_id = ?`).bind(ownerId)));
}

// NB ADR 0023: the owner row goes last and only while the owner is suspended, so an interrupted deletion can always be resumed.
async function deleteOwnerRow({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<boolean> {
  const result = await directory.prepare('DELETE FROM owners WHERE id = ? AND suspended_at IS NOT NULL').bind(ownerId).run();
  return result.meta.changes === SINGLE_CHANGE;
}

async function startOwnerDeletionAudit({
  directory,
  ownerId,
  removed,
  at,
}: {
  directory: D1Database;
  ownerId: string;
  removed: string;
  at: string;
}): Promise<number> {
  const row = await directory
    .prepare('INSERT INTO owner_deletions (owner_id, started_at, removed) VALUES (?, ?, ?) RETURNING id')
    .bind(ownerId, at, removed)
    .first<{ id: number }>();
  if (row === null) throw new Error('Owner deletion audit was not written');
  return row.id;
}

async function finishOwnerDeletionAudit({ directory, auditId, at }: { directory: D1Database; auditId: number; at: string }): Promise<void> {
  await directory.prepare('UPDATE owner_deletions SET finished_at = ? WHERE id = ?').bind(at, auditId).run();
}

export function ownerDeletionStoreOf({ directory }: { directory: D1Database }): OwnerDeletionStore {
  return {
    countOwnerDirectoryRows: ({ ownerId }) => countOwnerDirectoryRows({ directory, ownerId }),
    deleteDirectoryRows: ({ ownerId }) => deleteDirectoryRows({ directory, ownerId }),
    deleteOwnerRow: ({ ownerId }) => deleteOwnerRow({ directory, ownerId }),
    startOwnerDeletionAudit: ({ ownerId, removed, at }) => startOwnerDeletionAudit({ directory, ownerId, removed, at }),
    finishOwnerDeletionAudit: ({ auditId, at }) => finishOwnerDeletionAudit({ directory, auditId, at }),
  };
}
