import type { AuthenticatorTransport } from '@simplewebauthn/server';

export type OwnerRecord = { id: string; displayName: string; suspendedAt: string | null; sessionsValidAfter: string | null };

export type PasskeyRecord = {
  credentialId: string;
  ownerId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: AuthenticatorTransport[];
  ownerSuspendedAt: string | null;
};

export type PasskeySummary = { credentialId: string; createdAt: string; lastUsedAt: string | null };

export type InviteRecord = { tokenHash: string; label: string; ownerId: string | null };

type OwnerRow = { id: string; display_name: string; suspended_at: string | null; sessions_valid_after: string | null };

type PasskeyRow = {
  credential_id: string;
  owner_id: string;
  public_key: ArrayBuffer | number[];
  counter: number;
  transports: string;
  suspended_at: string | null;
};

type PasskeySummaryRow = { credential_id: string; created_at: string; last_used_at: string | null };

type InviteRow = { token_hash: string; label: string; owner_id: string | null };

export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: AuthenticatorTransport[];
};

const OWNER_COLUMNS = 'id, display_name, suspended_at, sessions_valid_after';
const DATABASE_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const SINGLE_CHANGE = 1;

export class DirectoryUnavailableError extends Error {}

export async function findOwner({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<OwnerRecord | null> {
  const row = await directory.prepare(`SELECT ${OWNER_COLUMNS} FROM owners WHERE id = ?`).bind(ownerId).first<OwnerRow>();
  if (row === null) return null;
  return { id: row.id, displayName: row.display_name, suspendedAt: row.suspended_at, sessionsValidAfter: row.sessions_valid_after };
}

export async function findPasskey({
  directory,
  credentialId,
}: {
  directory: D1Database;
  credentialId: string;
}): Promise<PasskeyRecord | null> {
  const row = await directory
    .prepare(
      `SELECT passkeys.credential_id, passkeys.owner_id, passkeys.public_key, passkeys.counter, passkeys.transports, owners.suspended_at
       FROM passkeys JOIN owners ON owners.id = passkeys.owner_id WHERE passkeys.credential_id = ?`,
    )
    .bind(credentialId)
    .first<PasskeyRow>();
  if (row === null) return null;
  return {
    credentialId: row.credential_id,
    ownerId: row.owner_id,
    publicKey: Uint8Array.from(row.public_key as number[]),
    counter: row.counter,
    transports: JSON.parse(row.transports) as AuthenticatorTransport[],
    ownerSuspendedAt: row.suspended_at,
  };
}

export async function listPasskeys({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<PasskeySummary[]> {
  const { results } = await directory
    .prepare('SELECT credential_id, created_at, last_used_at FROM passkeys WHERE owner_id = ? ORDER BY created_at, credential_id')
    .bind(ownerId)
    .all<PasskeySummaryRow>();
  return results.map((row) => ({ credentialId: row.credential_id, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
}

export async function deletePasskey({
  directory,
  ownerId,
  credentialId,
}: {
  directory: D1Database;
  ownerId: string;
  credentialId: string;
}): Promise<boolean> {
  const results = await directory.batch([
    directory
      .prepare('DELETE FROM passkeys WHERE credential_id = ? AND owner_id = ? AND (SELECT COUNT(*) FROM passkeys WHERE owner_id = ?) > 1')
      .bind(credentialId, ownerId, ownerId),
    directory
      .prepare(
        `UPDATE owners SET sessions_valid_after = ${DATABASE_NOW} WHERE id = ? AND NOT EXISTS (SELECT 1 FROM passkeys WHERE credential_id = ?)`,
      )
      .bind(ownerId, credentialId),
  ]);
  const deletion = results[0];
  return deletion !== undefined && deletion.meta.changes === SINGLE_CHANGE;
}

export async function recordPasskeyUse({
  directory,
  credentialId,
  previousCounter,
  counter,
}: {
  directory: D1Database;
  credentialId: string;
  previousCounter: number;
  counter: number;
}): Promise<string | null> {
  const row = await directory
    .prepare(
      `UPDATE passkeys SET counter = ?, last_used_at = ${DATABASE_NOW} WHERE credential_id = ? AND counter = ? RETURNING last_used_at`,
    )
    .bind(counter, credentialId, previousCounter)
    .first<{ last_used_at: string }>();
  if (row === null) return null;
  return row.last_used_at;
}

export async function findOpenInvite({
  directory,
  tokenHash,
  at,
}: {
  directory: D1Database;
  tokenHash: string;
  at: string;
}): Promise<InviteRecord | null> {
  const row = await directory
    .prepare('SELECT token_hash, label, owner_id FROM invites WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(tokenHash, at)
    .first<InviteRow>();
  if (row === null) return null;
  return { tokenHash: row.token_hash, label: row.label, ownerId: row.owner_id };
}

const OPEN_INVITE_CONDITION = 'EXISTS (SELECT 1 FROM invites WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?)';

export async function redeemInvite({
  directory,
  invite,
  ownerId,
  displayName,
  passkey,
  at,
}: {
  directory: D1Database;
  invite: InviteRecord;
  ownerId: string;
  displayName: string;
  passkey: NewPasskey;
  at: string;
}): Promise<boolean> {
  const { tokenHash } = invite;
  const insertOwner = directory
    .prepare(`INSERT INTO owners (id, display_name, created_at) SELECT ?, ?, ? WHERE ${OPEN_INVITE_CONDITION}`)
    .bind(ownerId, displayName, at, tokenHash, at);
  const insertPasskey = directory
    .prepare(
      `INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE ${OPEN_INVITE_CONDITION}`,
    )
    .bind(passkey.credentialId, ownerId, passkey.publicKey, passkey.counter, JSON.stringify(passkey.transports), at, tokenHash, at);
  const consumeInvite = directory
    .prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(at, tokenHash, at);
  const statements = invite.ownerId === null ? [insertOwner, insertPasskey, consumeInvite] : [insertPasskey, consumeInvite];
  const results = await directory.batch(statements);
  const consumed = results[statements.length - 1];
  return consumed !== undefined && consumed.meta.changes === SINGLE_CHANGE;
}

export async function claimRefreshToken({
  directory,
  tokenHash,
  grantId,
  ownerId,
  at,
  spentBefore,
}: {
  directory: D1Database;
  tokenHash: string;
  grantId: string;
  ownerId: string;
  at: string;
  spentBefore: string;
}): Promise<boolean> {
  const results = await directory.batch([
    directory.prepare('DELETE FROM spent_refresh_tokens WHERE spent_at <= ?').bind(spentBefore),
    directory
      .prepare('INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(tokenHash, grantId, ownerId, at),
  ]);
  const insertion = results[1];
  return insertion !== undefined && insertion.meta.changes === SINGLE_CHANGE;
}

export async function releaseRefreshToken({ directory, tokenHash }: { directory: D1Database; tokenHash: string }): Promise<void> {
  await directory.prepare('DELETE FROM spent_refresh_tokens WHERE token_hash = ?').bind(tokenHash).run();
}
