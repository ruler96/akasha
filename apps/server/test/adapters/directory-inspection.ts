import type { RelationshipReview } from '@akasha/core';
import type { DirectoryInspectionPort } from '../directory-inspection-port';

export function directoryInspectionOf({ database }: { database: D1Database }): DirectoryInspectionPort {
  return {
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
