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

export async function ownerSettingsOf({ ownerId }: { ownerId: string }): Promise<OwnerSettingsRow> {
  const row = await testEnvironment.DIRECTORY.prepare(
    'SELECT locale, locale_source, time_zone, time_zone_source, edge_ceiling, relationship_review, ignored_chunk_kinds FROM owners WHERE id = ?',
  )
    .bind(ownerId)
    .first<OwnerSettingsRow>();
  if (row === null) throw new Error('Owner row missing');
  return row;
}

export async function setOwnerSetLocale({ ownerId, locale }: { ownerId: string; locale: string }): Promise<void> {
  await testEnvironment.DIRECTORY.prepare('UPDATE owners SET locale = ?, locale_source = ? WHERE id = ?')
    .bind(locale, LocaleSource.OwnerSet, ownerId)
    .run();
}
