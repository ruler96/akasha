import type { PasskeyTransport } from '../passkey-port';
import { RelationshipReview, LocaleSource, type ChunkKind, type NewOwnerSettings, type Sensitivity, type UserLocale } from '@akasha/core';
import { type InviteRecord, type NewPasskey, type OwnerRecord, type PasskeyRecord, type PasskeySummary } from '../types/directory.types';
import { type DirectoryStore } from '../directory-port';
import type { OwnerRow, PasskeyRow, PasskeySummaryRow, InviteRow } from './types/d1-directory-store.types';

const OWNER_COLUMNS =
  'id, display_name, suspended_at, sessions_valid_after, locale, locale_source, time_zone, time_zone_source, edge_ceiling, relationship_review, ignored_chunk_kinds';
const SINGLE_CHANGE = 1;

async function findOwner({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<OwnerRecord | null> {
  const row = await directory.prepare(`SELECT ${OWNER_COLUMNS} FROM owners WHERE id = ?`).bind(ownerId).first<OwnerRow>();
  if (row === null) return null;
  return {
    id: row.id,
    displayName: row.display_name,
    suspendedAt: row.suspended_at,
    sessionsValidAfter: row.sessions_valid_after,
    userLocale: {
      locale: row.locale,
      timeZone: row.time_zone,
      localeSource: row.locale_source,
      timeZoneSource: row.time_zone_source,
    },
    edgeCeiling: row.edge_ceiling,
    relationshipReview: row.relationship_review,
    ignoredChunkKinds: JSON.parse(row.ignored_chunk_kinds) as ChunkKind[],
  };
}

const OVERWRITABLE_LOCALE_SOURCE = 'locale_source IN (SELECT value FROM json_each(?))';
const OVERWRITABLE_TIME_ZONE_SOURCE = 'time_zone_source IN (SELECT value FROM json_each(?))';
const REFRESH_LOCALE_ASSIGNMENTS = `locale = CASE WHEN ${OVERWRITABLE_LOCALE_SOURCE} THEN ? ELSE locale END,
  locale_source = CASE WHEN ${OVERWRITABLE_LOCALE_SOURCE} THEN ? ELSE locale_source END,
  time_zone = CASE WHEN ${OVERWRITABLE_TIME_ZONE_SOURCE} THEN ? ELSE time_zone END,
  time_zone_source = CASE WHEN ${OVERWRITABLE_TIME_ZONE_SOURCE} THEN ? ELSE time_zone_source END`;

function userLocaleBindings({ userLocale }: { userLocale: UserLocale }): string[] {
  return [userLocale.locale, userLocale.localeSource, userLocale.timeZone, userLocale.timeZoneSource];
}

function refreshLocaleBindings({
  userLocale,
  overwritableSources,
}: {
  userLocale: UserLocale;
  overwritableSources: LocaleSource[];
}): string[] {
  const sources = JSON.stringify(overwritableSources);
  return [sources, userLocale.locale, sources, userLocale.localeSource, sources, userLocale.timeZone, sources, userLocale.timeZoneSource];
}

async function refreshUserLocale({
  directory,
  ownerId,
  userLocale,
  overwritableSources,
}: {
  directory: D1Database;
  ownerId: string;
  userLocale: UserLocale;
  overwritableSources: LocaleSource[];
}): Promise<void> {
  await directory
    .prepare(`UPDATE owners SET ${REFRESH_LOCALE_ASSIGNMENTS} WHERE id = ?`)
    .bind(...refreshLocaleBindings({ userLocale, overwritableSources }), ownerId)
    .run();
}

async function setOwnerLocale({
  directory,
  ownerId,
  locale,
  timeZone,
}: {
  directory: D1Database;
  ownerId: string;
  locale: string;
  timeZone: string;
}): Promise<void> {
  await directory
    .prepare('UPDATE owners SET locale = ?, locale_source = ?, time_zone = ?, time_zone_source = ? WHERE id = ?')
    .bind(locale, LocaleSource.OwnerSet, timeZone, LocaleSource.OwnerSet, ownerId)
    .run();
}

async function setOwnerEdgeCeiling({
  directory,
  ownerId,
  ceiling,
}: {
  directory: D1Database;
  ownerId: string;
  ceiling: Sensitivity;
}): Promise<void> {
  await directory.prepare('UPDATE owners SET edge_ceiling = ? WHERE id = ?').bind(ceiling, ownerId).run();
}

async function setOwnerRelationshipReview({
  directory,
  ownerId,
  mode,
}: {
  directory: D1Database;
  ownerId: string;
  mode: RelationshipReview;
}): Promise<void> {
  await directory.prepare('UPDATE owners SET relationship_review = ? WHERE id = ?').bind(mode, ownerId).run();
}

async function setOwnerIgnoredChunkKinds({
  directory,
  ownerId,
  ignoredKinds,
}: {
  directory: D1Database;
  ownerId: string;
  ignoredKinds: ChunkKind[];
}): Promise<void> {
  await directory.prepare('UPDATE owners SET ignored_chunk_kinds = ? WHERE id = ?').bind(JSON.stringify(ignoredKinds), ownerId).run();
}

async function findPasskey({ directory, credentialId }: { directory: D1Database; credentialId: string }): Promise<PasskeyRecord | null> {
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
    transports: JSON.parse(row.transports) as PasskeyTransport[],
    ownerSuspendedAt: row.suspended_at,
  };
}

async function listPasskeys({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<PasskeySummary[]> {
  const { results } = await directory
    .prepare('SELECT credential_id, created_at, last_used_at FROM passkeys WHERE owner_id = ? ORDER BY created_at, credential_id')
    .bind(ownerId)
    .all<PasskeySummaryRow>();
  return results.map((row) => ({ credentialId: row.credential_id, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
}

async function deletePasskey({
  directory,
  ownerId,
  credentialId,
  passkeyCount,
  at,
}: {
  directory: D1Database;
  ownerId: string;
  credentialId: string;
  passkeyCount: number;
  at: string;
}): Promise<boolean> {
  const results = await directory.batch([
    directory
      .prepare('DELETE FROM passkeys WHERE credential_id = ? AND owner_id = ? AND (SELECT COUNT(*) FROM passkeys WHERE owner_id = ?) = ?')
      .bind(credentialId, ownerId, ownerId, passkeyCount),
    directory
      .prepare('UPDATE owners SET sessions_valid_after = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM passkeys WHERE credential_id = ?)')
      .bind(at, ownerId, credentialId),
  ]);
  const deletion = results[0];
  return deletion !== undefined && deletion.meta.changes === SINGLE_CHANGE;
}

async function recordPasskeyUse({
  directory,
  credentialId,
  previousCounter,
  counter,
  at,
}: {
  directory: D1Database;
  credentialId: string;
  previousCounter: number;
  counter: number;
  at: string;
}): Promise<string | null> {
  const row = await directory
    .prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ? AND counter = ? RETURNING last_used_at')
    .bind(counter, at, credentialId, previousCounter)
    .first<{ last_used_at: string }>();
  if (row === null) return null;
  return row.last_used_at;
}

async function findOpenInvite({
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

function insertPasskeyStatement({
  directory,
  invite,
  ownerId,
  passkey,
  at,
}: {
  directory: D1Database;
  invite: InviteRecord;
  ownerId: string;
  passkey: NewPasskey;
  at: string;
}): D1PreparedStatement {
  return directory
    .prepare(
      `INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE ${OPEN_INVITE_CONDITION}`,
    )
    .bind(passkey.credentialId, ownerId, passkey.publicKey, passkey.counter, JSON.stringify(passkey.transports), at, invite.tokenHash, at);
}

async function consumingInvite({
  directory,
  invite,
  statements,
  at,
}: {
  directory: D1Database;
  invite: InviteRecord;
  statements: D1PreparedStatement[];
  at: string;
}): Promise<boolean> {
  const consumeInvite = directory
    .prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(at, invite.tokenHash, at);
  const results = await directory.batch([...statements, consumeInvite]);
  const consumed = results[statements.length];
  return consumed !== undefined && consumed.meta.changes === SINGLE_CHANGE;
}

async function createOwnerFromInvite({
  directory,
  invite,
  ownerId,
  displayName,
  passkey,
  userLocale,
  newOwnerSettings,
  at,
}: {
  directory: D1Database;
  invite: InviteRecord;
  ownerId: string;
  displayName: string;
  passkey: NewPasskey;
  userLocale: UserLocale;
  newOwnerSettings: NewOwnerSettings;
  at: string;
}): Promise<boolean> {
  const insertOwner = directory
    .prepare(
      `INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source, edge_ceiling, relationship_review, ignored_chunk_kinds)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${OPEN_INVITE_CONDITION}`,
    )
    .bind(
      ownerId,
      displayName,
      at,
      ...userLocaleBindings({ userLocale }),
      newOwnerSettings.edgeCeiling,
      newOwnerSettings.relationshipReview,
      JSON.stringify(newOwnerSettings.ignoredChunkKinds),
      invite.tokenHash,
      at,
    );
  const insertPasskey = insertPasskeyStatement({ directory, invite, ownerId, passkey, at });
  return consumingInvite({ directory, invite, statements: [insertOwner, insertPasskey], at });
}

async function addPasskeyFromInvite({
  directory,
  invite,
  ownerId,
  passkey,
  userLocale,
  overwritableSources,
  at,
}: {
  directory: D1Database;
  invite: InviteRecord;
  ownerId: string;
  passkey: NewPasskey;
  userLocale: UserLocale;
  overwritableSources: LocaleSource[];
  at: string;
}): Promise<boolean> {
  const insertPasskey = insertPasskeyStatement({ directory, invite, ownerId, passkey, at });
  const refreshLocale = directory
    .prepare(`UPDATE owners SET ${REFRESH_LOCALE_ASSIGNMENTS} WHERE id = ? AND ${OPEN_INVITE_CONDITION}`)
    .bind(...refreshLocaleBindings({ userLocale, overwritableSources }), ownerId, invite.tokenHash, at);
  return consumingInvite({ directory, invite, statements: [insertPasskey, refreshLocale], at });
}

async function claimRefreshToken({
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

async function releaseRefreshToken({ directory, tokenHash }: { directory: D1Database; tokenHash: string }): Promise<void> {
  await directory.prepare('DELETE FROM spent_refresh_tokens WHERE token_hash = ?').bind(tokenHash).run();
}

export function directoryStoreOf({ directory }: { directory: D1Database }): DirectoryStore {
  return {
    findOwner: ({ ownerId }) => findOwner({ directory, ownerId }),
    refreshUserLocale: ({ ownerId, userLocale, overwritableSources }) =>
      refreshUserLocale({ directory, ownerId, userLocale, overwritableSources }),
    setOwnerLocale: ({ ownerId, locale, timeZone }) => setOwnerLocale({ directory, ownerId, locale, timeZone }),
    setOwnerEdgeCeiling: ({ ownerId, ceiling }) => setOwnerEdgeCeiling({ directory, ownerId, ceiling }),
    setOwnerRelationshipReview: ({ ownerId, mode }) => setOwnerRelationshipReview({ directory, ownerId, mode }),
    setOwnerIgnoredChunkKinds: ({ ownerId, ignoredKinds }) => setOwnerIgnoredChunkKinds({ directory, ownerId, ignoredKinds }),
    findPasskey: ({ credentialId }) => findPasskey({ directory, credentialId }),
    listPasskeys: ({ ownerId }) => listPasskeys({ directory, ownerId }),
    deletePasskey: ({ ownerId, credentialId, passkeyCount, at }) => deletePasskey({ directory, ownerId, credentialId, passkeyCount, at }),
    recordPasskeyUse: ({ credentialId, previousCounter, counter, at }) =>
      recordPasskeyUse({ directory, credentialId, previousCounter, counter, at }),
    findOpenInvite: ({ tokenHash, at }) => findOpenInvite({ directory, tokenHash, at }),
    createOwnerFromInvite: ({ invite, ownerId, displayName, passkey, userLocale, newOwnerSettings, at }) =>
      createOwnerFromInvite({ directory, invite, ownerId, displayName, passkey, userLocale, newOwnerSettings, at }),
    addPasskeyFromInvite: ({ invite, ownerId, passkey, userLocale, overwritableSources, at }) =>
      addPasskeyFromInvite({ directory, invite, ownerId, passkey, userLocale, overwritableSources, at }),
    claimRefreshToken: ({ tokenHash, grantId, ownerId, at, spentBefore }) =>
      claimRefreshToken({ directory, tokenHash, grantId, ownerId, at, spentBefore }),
    releaseRefreshToken: ({ tokenHash }) => releaseRefreshToken({ directory, tokenHash }),
  };
}
