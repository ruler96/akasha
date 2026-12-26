import {
  AgentRole,
  DEFAULT_IGNORED_CHUNK_KINDS,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_RELATIONSHIP_REVIEW,
  LocaleSource,
  systemClock,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { PasskeyRevocation } from '../src/capabilities';
import { CREDENTIAL_ID_PREFIX_LENGTH } from '../src/constants';
import { serverPortsOf } from '../src/index';
import { deleteOwner } from '../src/owner-deletion';
import { type ServerStores } from '../src/types/server-stores.types';
import { testEnvironment } from './adapters/test-worker';
import { oauthPort, obtainToken } from './client';
import { enroll, seedOpenInvite } from './invite-client';
import { createOwner, suspendOwner } from './owners';
import { ownerRowCountOf, ownerSettingsOf, passkeyCountOf, reinstateOwner, setOwnerSetLocale } from './adapters/owner-rows';

const BROWSER_LOCALE = 'pt-BR';
const BROWSER_TIME_ZONE = 'America/Sao_Paulo';
const OWNER_LOCALE = 'en-US';
const OWNER_TIME_ZONE = 'UTC';
const OWNER_DISPLAY_NAME = 'Test owner';
const OWNER_ROW_NOT_DELETED_MESSAGE = 'Owner row was not deleted; the owner is no longer suspended or was already deleted';
const SINGLE_PASSKEY = 1;
const SINGLE_OWNER_ROW = 1;

describe('new owner settings', () => {
  it('an owner created by an invite starts with the default settings and the browser locale', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const { owner } = await enroll({ token, flaws: {} });
    expect(await ownerSettingsOf({ ownerId: owner.ownerId })).toEqual({
      locale: BROWSER_LOCALE,
      locale_source: LocaleSource.Browser,
      time_zone: BROWSER_TIME_ZONE,
      time_zone_source: LocaleSource.Browser,
      edge_ceiling: DEFAULT_OWNER_EDGE_CEILING,
      relationship_review: DEFAULT_RELATIONSHIP_REVIEW,
      ignored_chunk_kinds: JSON.stringify(DEFAULT_IGNORED_CHUNK_KINDS),
    });
  });
});

describe('locale precedence at sign-in and re-enroll', () => {
  it('a sign-in replaces the locale and the time zone that came from the browser', async () => {
    const owner = await createOwner();
    await obtainToken({ owner, role: AgentRole.Owner });
    const settings = await ownerSettingsOf({ ownerId: owner.ownerId });
    expect([settings.locale, settings.locale_source, settings.time_zone, settings.time_zone_source]).toEqual([
      BROWSER_LOCALE,
      LocaleSource.Browser,
      BROWSER_TIME_ZONE,
      LocaleSource.Browser,
    ]);
  });

  it('a sign-in keeps the values the owner set', async () => {
    const owner = await createOwner();
    await serverPortsOf({ env: testEnvironment }).stores.directory.setOwnerLocale({
      ownerId: owner.ownerId,
      locale: OWNER_LOCALE,
      timeZone: OWNER_TIME_ZONE,
    });
    await obtainToken({ owner, role: AgentRole.Owner });
    const settings = await ownerSettingsOf({ ownerId: owner.ownerId });
    expect([settings.locale, settings.locale_source, settings.time_zone, settings.time_zone_source]).toEqual([
      OWNER_LOCALE,
      LocaleSource.OwnerSet,
      OWNER_TIME_ZONE,
      LocaleSource.OwnerSet,
    ]);
  });

  it('a sign-in decides each field on its own: an owner-set language keeps its value while the time zone follows the browser', async () => {
    const owner = await createOwner();
    await setOwnerSetLocale({ ownerId: owner.ownerId, locale: OWNER_LOCALE });
    await obtainToken({ owner, role: AgentRole.Owner });
    const settings = await ownerSettingsOf({ ownerId: owner.ownerId });
    expect([settings.locale, settings.locale_source, settings.time_zone, settings.time_zone_source]).toEqual([
      OWNER_LOCALE,
      LocaleSource.OwnerSet,
      BROWSER_TIME_ZONE,
      LocaleSource.Browser,
    ]);
  });

  it('a re-enroll replaces the browser values of the existing owner', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    await enroll({ token, flaws: {} });
    const settings = await ownerSettingsOf({ ownerId: existing.ownerId });
    expect([settings.locale, settings.locale_source, settings.time_zone, settings.time_zone_source]).toEqual([
      BROWSER_LOCALE,
      LocaleSource.Browser,
      BROWSER_TIME_ZONE,
      LocaleSource.Browser,
    ]);
  });

  it('a re-enroll keeps the values the existing owner set', async () => {
    const existing = await createOwner();
    await serverPortsOf({ env: testEnvironment }).stores.directory.setOwnerLocale({
      ownerId: existing.ownerId,
      locale: OWNER_LOCALE,
      timeZone: OWNER_TIME_ZONE,
    });
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    await enroll({ token, flaws: {} });
    const settings = await ownerSettingsOf({ ownerId: existing.ownerId });
    expect([settings.locale, settings.locale_source, settings.time_zone, settings.time_zone_source]).toEqual([
      OWNER_LOCALE,
      LocaleSource.OwnerSet,
      OWNER_TIME_ZONE,
      LocaleSource.OwnerSet,
    ]);
  });
});

describe('last passkey', () => {
  it('two revocations racing for the two passkeys of one owner leave the owner one passkey', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const account = serverPortsOf({ env: testEnvironment }).stores.accountCapabilityOf({
      ownerId: existing.ownerId,
      oauth: oauthPort(),
      clock: systemClock,
    });
    const prefixOf = ({ credentialIdText }: { credentialIdText: string }): string => credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    const outcomes = await Promise.all([
      account.revokePasskey({ credentialIdPrefix: prefixOf(existing.authenticator) }),
      account.revokePasskey({ credentialIdPrefix: prefixOf(added.authenticator) }),
    ]);
    expect(outcomes.filter((outcome) => outcome === PasskeyRevocation.Revoked)).toHaveLength(1);
    expect(await passkeyCountOf({ ownerId: existing.ownerId })).toBe(SINGLE_PASSKEY);
  });
});

describe('owner row deletion', () => {
  it('fails the deletion and keeps the owner row when the owner stops being suspended after the checks', async () => {
    const owner = await createOwner();
    await suspendOwner({ owner });
    const real = serverPortsOf({ env: testEnvironment }).stores;
    const reinstatingStores: ServerStores = {
      ...real,
      ownerDeletion: () => {
        const deletion = real.ownerDeletion();
        return {
          ...deletion,
          rows: {
            ...deletion.rows,
            deleteDirectoryRows: async ({ ownerId }) => {
              await deletion.rows.deleteDirectoryRows({ ownerId });
              await reinstateOwner({ ownerId });
            },
          },
        };
      },
    };
    await expect(
      deleteOwner({ stores: reinstatingStores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock }),
    ).rejects.toThrow(OWNER_ROW_NOT_DELETED_MESSAGE);
    expect(await ownerRowCountOf({ ownerId: owner.ownerId })).toBe(SINGLE_OWNER_ROW);
  });
});
