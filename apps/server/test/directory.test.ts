import { testEnvironment } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import {
  ChunkKind,
  LocaleSource,
  RelationshipReview,
  Sensitivity,
  newOwnerSettingsOf,
  OVERWRITABLE_LOCALE_SOURCES,
  systemClock,
  userLocaleOf,
} from '@akasha/core';
import { type NewPasskey } from '../src/types/directory.types';
import { instantOf } from '../src/time';
import { countRows, seedInvite, seedOpenInvite } from './invite-client';
import { directoryStoreOf } from './adapters/directory-store';

const ALREADY_EXPIRED_SECONDS = -60;

function passkeyOf({ credentialId }: { credentialId: string }): NewPasskey {
  return { credentialId, publicKey: Uint8Array.from([1, 2, 3]), counter: 0, transports: ['internal'] };
}

async function redeem({
  tokenHash,
  ownerId,
  credentialId,
}: {
  tokenHash: string;
  ownerId: string;
  credentialId: string;
}): Promise<boolean> {
  return directoryStoreOf({ directory: testEnvironment.DIRECTORY }).redeemInvite({
    invite: { tokenHash, label: 'Test invite', ownerId: null },
    ownerId,
    displayName: 'Maria',
    passkey: passkeyOf({ credentialId }),
    userLocale: userLocaleOf({ browserLanguage: 'pt-BR', browserTimeZone: 'America/Sao_Paulo' }),
    overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
    newOwnerSettings: newOwnerSettingsOf(),
    at: instantOf({ clock: systemClock }),
  });
}

describe('invite redemption in the directory', () => {
  it('two redemptions of one invite, both holding the open invite, create one owner and one passkey', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const owners = await countRows({ table: 'owners' });
    const passkeys = await countRows({ table: 'passkeys' });
    const outcomes = await Promise.all([
      redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'first-credential' }),
      redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'second-credential' }),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(await countRows({ table: 'owners' })).toBe(owners + 1);
    expect(await countRows({ table: 'passkeys' })).toBe(passkeys + 1);
  });

  it('an expired invite redeems nothing', async () => {
    const { tokenHash } = await seedInvite({ ownerId: null, expiresInSeconds: ALREADY_EXPIRED_SECONDS });
    const owners = await countRows({ table: 'owners' });
    expect(await redeem({ tokenHash, ownerId: crypto.randomUUID(), credentialId: 'late-credential' })).toBe(false);
    expect(await countRows({ table: 'owners' })).toBe(owners);
  });

  it('a credential id that already exists fails the whole redemption and leaves the invite open', async () => {
    const taken = await seedOpenInvite({ ownerId: null });
    await redeem({ tokenHash: taken.tokenHash, ownerId: crypto.randomUUID(), credentialId: 'shared-credential' });
    const other = await seedOpenInvite({ ownerId: null });
    const owners = await countRows({ table: 'owners' });
    await expect(redeem({ tokenHash: other.tokenHash, ownerId: crypto.randomUUID(), credentialId: 'shared-credential' })).rejects.toThrow();
    expect(await countRows({ table: 'owners' })).toBe(owners);
    const row = await testEnvironment.DIRECTORY.prepare('SELECT used_at FROM invites WHERE token_hash = ?').bind(other.tokenHash).first();
    expect(row).toEqual({ used_at: null });
  });
});

describe('passkey use time in the directory', () => {
  it('a recorded passkey use stores the instant of the injected clock', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    const credentialId = 'clock-credential';
    const signedInAt = '2030-01-02T03:04:05.000Z';
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).redeemInvite({
      invite: { tokenHash, label: 'Test invite', ownerId: null },
      ownerId,
      displayName: 'Maria',
      passkey: passkeyOf({ credentialId }),
      userLocale: userLocaleOf({ browserLanguage: 'pt-BR', browserTimeZone: 'America/Sao_Paulo' }),
      overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
      newOwnerSettings: newOwnerSettingsOf(),
      at: instantOf({ clock: systemClock }),
    });
    const lastUsedAt = await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).recordPasskeyUse({
      credentialId,
      previousCounter: 0,
      counter: 1,
      at: signedInAt,
    });
    expect(lastUsedAt).toBe(signedInAt);
  });
});

describe('new owner settings in the directory', () => {
  it('a redeemed invite stores the settings it is given', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    await redeem({ tokenHash, ownerId, credentialId: 'settings-credential' });
    const owner = await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).findOwner({ ownerId });
    expect(owner).toMatchObject({
      edgeCeiling: Sensitivity.Personal,
      relationshipReview: RelationshipReview.OwnerReviews,
      ignoredChunkKinds: [ChunkKind.Code, ChunkKind.Template, ChunkKind.TechnicalSpec],
    });
  });
});

describe('user locale in the directory', () => {
  it('a new owner keeps the browser locale captured at invite acceptance', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    await redeem({ tokenHash, ownerId, credentialId: 'locale-capture-credential' });
    const owner = await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).findOwner({ ownerId });
    expect(owner?.userLocale).toEqual({
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
      localeSource: LocaleSource.Browser,
      timeZoneSource: LocaleSource.Browser,
    });
  });

  it('a sign-in refresh replaces browser values', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    await redeem({ tokenHash, ownerId, credentialId: 'refresh-credential' });
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).refreshUserLocale({
      ownerId,
      userLocale: userLocaleOf({ browserLanguage: 'en-GB', browserTimeZone: 'Europe/London' }),
      overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
    });
    const owner = await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).findOwner({ ownerId });
    expect(owner?.userLocale.locale).toBe('en-GB');
    expect(owner?.userLocale.timeZone).toBe('Europe/London');
  });

  it('a sign-in refresh keeps values the owner set', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    await redeem({ tokenHash, ownerId, credentialId: 'owner-set-credential' });
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).setOwnerLocale({ ownerId, locale: 'en-US', timeZone: 'UTC' });
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).refreshUserLocale({
      ownerId,
      userLocale: userLocaleOf({ browserLanguage: 'pt-BR', browserTimeZone: 'America/Sao_Paulo' }),
      overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
    });
    const owner = await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).findOwner({ ownerId });
    expect(owner?.userLocale).toEqual({
      locale: 'en-US',
      timeZone: 'UTC',
      localeSource: LocaleSource.OwnerSet,
      timeZoneSource: LocaleSource.OwnerSet,
    });
  });
});

describe('locale policy in the directory', () => {
  it('a refresh overwrites only the sources the caller allows', async () => {
    const { tokenHash } = await seedOpenInvite({ ownerId: null });
    const ownerId = crypto.randomUUID();
    await redeem({ tokenHash, ownerId, credentialId: 'policy-credential' });
    const store = directoryStoreOf({ directory: testEnvironment.DIRECTORY });
    await store.refreshUserLocale({
      ownerId,
      userLocale: userLocaleOf({ browserLanguage: 'en-GB', browserTimeZone: 'Europe/London' }),
      overwritableSources: [LocaleSource.Fallback],
    });
    expect((await store.findOwner({ ownerId }))?.userLocale.locale).toBe('pt-BR');
    await store.refreshUserLocale({
      ownerId,
      userLocale: userLocaleOf({ browserLanguage: 'en-GB', browserTimeZone: 'Europe/London' }),
      overwritableSources: [LocaleSource.Browser],
    });
    expect((await store.findOwner({ ownerId }))?.userLocale.locale).toBe('en-GB');
  });
});
