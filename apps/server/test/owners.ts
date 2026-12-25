import {
  DEFAULT_LOCALE,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_TIME_ZONE,
  LocaleSource,
  ownerLanguageOf,
  systemClock,
  type OwnerLanguagePort,
  type UserLocale,
} from '@akasha/core';
import { testEnvironment } from './adapters/test-worker';
import { instantOf } from '../src/time';
import { SoftwareAuthenticator } from './adapters/software-authenticator';

export type TestOwner = { ownerId: string; authenticator: SoftwareAuthenticator };

const TEST_DISPLAY_NAME = 'Test owner';
const INITIAL_COUNTER = 0;
const TRANSPORTS = JSON.stringify(['internal']);
export const TEST_OWNER_LANGUAGE: OwnerLanguagePort = { current: async () => ownerLanguageOf({ locale: DEFAULT_LOCALE }) };

export const TEST_USER_LOCALE: UserLocale = {
  locale: DEFAULT_LOCALE,
  timeZone: DEFAULT_TIME_ZONE,
  localeSource: LocaleSource.Fallback,
  timeZoneSource: LocaleSource.Fallback,
};
let primary: TestOwner | null = null;

export async function createOwner(): Promise<TestOwner> {
  const ownerId = crypto.randomUUID();
  const authenticator = await SoftwareAuthenticator.create({ ownerId });
  const at = instantOf({ clock: systemClock });
  await testEnvironment.DIRECTORY.batch([
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source, edge_ceiling) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      ownerId,
      TEST_DISPLAY_NAME,
      at,
      TEST_USER_LOCALE.locale,
      TEST_USER_LOCALE.localeSource,
      TEST_USER_LOCALE.timeZone,
      TEST_USER_LOCALE.timeZoneSource,
      DEFAULT_OWNER_EDGE_CEILING,
    ),
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(authenticator.credentialIdText, ownerId, authenticator.publicKeyCose, INITIAL_COUNTER, TRANSPORTS, at),
  ]);
  return { ownerId, authenticator };
}

export async function suspendOwner({ owner }: { owner: TestOwner }): Promise<void> {
  await testEnvironment.DIRECTORY.prepare('UPDATE owners SET suspended_at = ? WHERE id = ?')
    .bind(instantOf({ clock: systemClock }), owner.ownerId)
    .run();
}

export async function removeOwnerRow({ owner }: { owner: TestOwner }): Promise<void> {
  await testEnvironment.DIRECTORY.batch([
    testEnvironment.DIRECTORY.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(owner.ownerId),
    testEnvironment.DIRECTORY.prepare('DELETE FROM owners WHERE id = ?').bind(owner.ownerId),
  ]);
}

export function setPrimaryOwner({ owner }: { owner: TestOwner }): void {
  primary = owner;
}

export function primaryOwner(): TestOwner {
  if (primary === null) throw new Error('No primary owner: the test setup did not run');
  return primary;
}
