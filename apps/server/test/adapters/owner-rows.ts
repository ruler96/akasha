import { LocaleSource } from '@akasha/core';
import { testEnvironment } from './test-worker';

export type OwnerSettingsRow = {
  locale: string;
  locale_source: string;
  time_zone: string;
  time_zone_source: string;
  edge_ceiling: string;
  relationship_review: string;
  ignored_chunk_kinds: string;
};

async function totalOf({ sql, ownerId }: { sql: string; ownerId: string }): Promise<number> {
  const row = await testEnvironment.DIRECTORY.prepare(sql).bind(ownerId).first<{ total: number }>();
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

export async function ownerSettingsOf({ ownerId }: { ownerId: string }): Promise<OwnerSettingsRow> {
  const row = await testEnvironment.DIRECTORY.prepare(
    'SELECT locale, locale_source, time_zone, time_zone_source, edge_ceiling, relationship_review, ignored_chunk_kinds FROM owners WHERE id = ?',
  )
    .bind(ownerId)
    .first<OwnerSettingsRow>();
  if (row === null) throw new Error('Owner row missing');
  return row;
}

export function passkeyCountOf({ ownerId }: { ownerId: string }): Promise<number> {
  return totalOf({ sql: 'SELECT COUNT(*) AS total FROM passkeys WHERE owner_id = ?', ownerId });
}

export function ownerRowCountOf({ ownerId }: { ownerId: string }): Promise<number> {
  return totalOf({ sql: 'SELECT COUNT(*) AS total FROM owners WHERE id = ?', ownerId });
}

export async function setOwnerSetLocale({ ownerId, locale }: { ownerId: string; locale: string }): Promise<void> {
  await testEnvironment.DIRECTORY.prepare('UPDATE owners SET locale = ?, locale_source = ? WHERE id = ?')
    .bind(locale, LocaleSource.OwnerSet, ownerId)
    .run();
}

export async function reinstateOwner({ ownerId }: { ownerId: string }): Promise<void> {
  await testEnvironment.DIRECTORY.prepare('UPDATE owners SET suspended_at = NULL WHERE id = ?').bind(ownerId).run();
}
