import {
  DEFAULT_LOCALE,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_TIME_ZONE,
  LocaleSource,
  ownerLanguageOf,
  type OwnerLanguagePort,
  type UserLocale,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { testPortsOf } from './test-ports';
import { instantOf } from '../src/time';
import { SoftwareAuthenticator } from '@akasha/software-authenticator';

export type TestOwner = { ownerId: string; authenticator: SoftwareAuthenticator };

const TEST_DISPLAY_NAME = 'Test owner';
const INITIAL_COUNTER = 0;
const TRANSPORTS = ['internal'];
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
  await testPortsOf().directory.insertOwner({
    owner: {
      ownerId,
      displayName: TEST_DISPLAY_NAME,
      createdAt: at,
      userLocale: TEST_USER_LOCALE,
      edgeCeiling: DEFAULT_OWNER_EDGE_CEILING,
      credentialId: authenticator.credentialIdText,
      publicKey: authenticator.publicKeyCose,
      counter: INITIAL_COUNTER,
      transports: TRANSPORTS,
    },
  });
  return { ownerId, authenticator };
}

export async function suspendOwner({ owner }: { owner: TestOwner }): Promise<void> {
  await testPortsOf().directory.suspendOwner({ ownerId: owner.ownerId, suspendedAt: instantOf({ clock: systemClock }) });
}

export async function removeOwnerRow({ owner }: { owner: TestOwner }): Promise<void> {
  await testPortsOf().directory.removeOwner({ ownerId: owner.ownerId });
}

export function setPrimaryOwner({ owner }: { owner: TestOwner }): void {
  primary = owner;
}

export function primaryOwner(): TestOwner {
  if (primary === null) throw new Error('No primary owner: the test setup did not run');
  return primary;
}
