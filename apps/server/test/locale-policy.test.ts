import {
  AgentRole,
  DEFAULT_IGNORED_CHUNK_KINDS,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_RELATIONSHIP_REVIEW,
  LocaleSource,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { serverPortsOf } from '../src/index';
import { testEnvironment } from './adapters/test-worker';
import { obtainToken } from './client';
import { enroll, seedOpenInvite } from './invite-client';
import { createOwner } from './owners';
import { ownerSettingsOf, setOwnerSetLocale } from './adapters/owner-rows';

const BROWSER_LOCALE = 'pt-BR';
const BROWSER_TIME_ZONE = 'America/Sao_Paulo';
const OWNER_LOCALE = 'en-US';
const OWNER_TIME_ZONE = 'UTC';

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
