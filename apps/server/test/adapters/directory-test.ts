import type { DirectoryTestPort } from '../directory-test-port';

export function directoryTestOf({ database }: { database: D1Database }): DirectoryTestPort {
  return {
    insertOwner: async ({ owner }) => {
      await database.batch([
        database
          .prepare(
            'INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source, edge_ceiling) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            owner.ownerId,
            owner.displayName,
            owner.createdAt,
            owner.userLocale.locale,
            owner.userLocale.localeSource,
            owner.userLocale.timeZone,
            owner.userLocale.timeZoneSource,
            owner.edgeCeiling,
          ),
        database
          .prepare('INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(owner.credentialId, owner.ownerId, owner.publicKey, owner.counter, JSON.stringify(owner.transports), owner.createdAt),
      ]);
    },
    suspendOwner: async ({ ownerId, suspendedAt }) => {
      await database.prepare('UPDATE owners SET suspended_at = ? WHERE id = ?').bind(suspendedAt, ownerId).run();
    },
    removeOwner: async ({ ownerId }) => {
      await database.batch([
        database.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(ownerId),
        database.prepare('DELETE FROM owners WHERE id = ?').bind(ownerId),
      ]);
    },
    insertInvite: async ({ invite }) => {
      await database
        .prepare('INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .bind(invite.tokenHash, invite.label, invite.ownerId, invite.createdAt, invite.expiresAt)
        .run();
    },
    countRows: async ({ table }) => {
      const row = await database.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first<{ total: number }>();
      if (row === null) throw new Error('Count unavailable');
      return row.total;
    },
  };
}
