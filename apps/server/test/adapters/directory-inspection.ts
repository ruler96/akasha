import type { RelationshipReview } from '@akasha/core';
import type { DirectoryInspectionPort, PasskeyState } from '../directory-inspection-port';

export function directoryInspectionOf({ database }: { database: D1Database }): DirectoryInspectionPort {
  async function total({ sql, value }: { sql: string; value: string }): Promise<number> {
    const row = await database.prepare(sql).bind(value).first<{ total: number }>();
    if (row === null) throw new Error('Count unavailable');
    return row.total;
  }
  return {
    approvalExpiry: async ({ grantId }) => {
      const row = await database
        .prepare('SELECT expires_at AS expiresAt FROM box_approvals WHERE grant_id = ?')
        .bind(grantId)
        .first<{ expiresAt: string }>();
      return row === null ? null : row.expiresAt;
    },
    expireApproval: async ({ approvalId, expiresAt }) => {
      await database.prepare('UPDATE box_approvals SET expires_at = ? WHERE id = ?').bind(expiresAt, approvalId).run();
    },
    selectionCountOfGrant: ({ grantId }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM connection_boxes WHERE grant_id = ?', value: grantId }),
    approvalCountOfGrant: ({ grantId }) => total({ sql: 'SELECT COUNT(*) AS total FROM box_approvals WHERE grant_id = ?', value: grantId }),
    selectionCountOfOwner: ({ ownerId }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM connection_boxes WHERE owner_id = ?', value: ownerId }),
    challengeExpiry: async ({ challenge }) => {
      const row = await database
        .prepare('SELECT expires_at AS expiresAt FROM challenges WHERE challenge = ?')
        .bind(challenge)
        .first<{ expiresAt: string }>();
      return row === null ? null : row.expiresAt;
    },
    challengeOwnerOfBinding: async ({ binding }) => {
      const row = await database
        .prepare('SELECT owner_id AS ownerId FROM challenges WHERE binding = ?')
        .bind(binding)
        .first<{ ownerId: string }>();
      return row === null ? null : row.ownerId;
    },
    challengeValues: async () => {
      const rows = await database.prepare('SELECT challenge FROM challenges').all<{ challenge: string }>();
      return rows.results.map((row) => row.challenge);
    },
    ownerExists: async ({ ownerId }) => (await database.prepare('SELECT id FROM owners WHERE id = ?').bind(ownerId).first()) !== null,
    ownerDisplayName: async ({ ownerId }) => {
      const row = await database
        .prepare('SELECT display_name AS displayName FROM owners WHERE id = ?')
        .bind(ownerId)
        .first<{ displayName: string }>();
      return row === null ? null : row.displayName;
    },
    renameOwner: async ({ ownerId, displayName }) => {
      await database.prepare('UPDATE owners SET display_name = ? WHERE id = ?').bind(displayName, ownerId).run();
    },
    passkeyCountOfOwner: ({ ownerId }) => total({ sql: 'SELECT COUNT(*) AS total FROM passkeys WHERE owner_id = ?', value: ownerId }),
    passkeyState: ({ ownerId }) =>
      database.prepare('SELECT counter, last_used_at AS lastUsedAt FROM passkeys WHERE owner_id = ?').bind(ownerId).first<PasskeyState>(),
    removePasskeysOfOwner: async ({ ownerId }) => {
      await database.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(ownerId).run();
    },
    inviteUsedAt: async ({ tokenHash }) => {
      const row = await database
        .prepare('SELECT used_at FROM invites WHERE token_hash = ?')
        .bind(tokenHash)
        .first<{ used_at: string | null }>();
      if (row === null) throw new Error('Invite not found');
      return row.used_at;
    },
    relationshipReviewOf: async ({ ownerId }) => {
      const row = await database
        .prepare('SELECT relationship_review FROM owners WHERE id = ?')
        .bind(ownerId)
        .first<{ relationship_review: RelationshipReview }>();
      if (row === null) throw new Error('Owner not found');
      return row.relationship_review;
    },
    reinstateOwner: async ({ ownerId }) => {
      await database.prepare('UPDATE owners SET suspended_at = NULL WHERE id = ?').bind(ownerId).run();
    },
  };
}
