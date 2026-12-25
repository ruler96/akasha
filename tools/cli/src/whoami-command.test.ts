import { LocaleSource, PORTUGUESE_LOCALE, systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CLIENT_IDENTIFIER, createFakeAuthServer, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { createTemporaryLock } from '../test/fakes/fake-session-lock';
import { openSession } from './session';
import { fetchWhoami, parseWhoamiCommandLine, whoamiLines, whoamiOf } from './whoami-command';
import { fakeRandom } from '../test/fakes/fake-random';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';

describe('whoami', () => {
  it('calls the status tool through the session and summarises role, scope and counts', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: 'refresh-0' });
    const keychain = createFakeKeychain();
    keychain.items.set('akasha.example', { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: 'refresh-0' });
    const { session, fetcher } = await openSession({
      clock: systemClock.now,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      lock: await createTemporaryLock({ clock: systemClock.now, random: fakeRandom }),
      fetcher: server.fetcher,
    });
    expect(whoamiLines({ whoami: await fetchWhoami({ session, fetcher }) })).toEqual([
      'akasha 0.1.0',
      'role: owner (everything)',
      '1 boxes visible, 2 waiting for enrichment',
      'Language: en-US, Time zone: UTC',
    ]);
  });

  it('falls back to en-US and UTC, recorded as fallback, when the server returns no locale', () => {
    const whoami = whoamiOf({
      status: {
        server: { name: 'akasha', version: '0.1.0' },
        role: 'owner',
        scope: 'everything',
        boxes: [],
        pendingEnrichment: 0,
      },
    });
    expect(whoami.userLocale).toEqual({ locale: 'en-US', timeZone: 'UTC', localeSource: 'fallback', timeZoneSource: 'fallback' });
    expect(whoamiLines({ whoami })[3]).toBe('Language: en-US, Time zone: UTC');
  });

  it('labels the language and time zone in the owner language', () => {
    const whoami = whoamiOf({
      status: {
        server: { name: 'akasha', version: '0.1.0' },
        role: 'owner',
        scope: 'everything',
        boxes: [],
        pendingEnrichment: 0,
        userLocale: {
          locale: PORTUGUESE_LOCALE,
          timeZone: 'America/Sao_Paulo',
          localeSource: LocaleSource.OwnerSet,
          timeZoneSource: LocaleSource.OwnerSet,
        },
      },
    });
    expect(whoamiLines({ whoami })[3]).toBe('Idioma: pt-BR, Fuso horário: America/Sao_Paulo');
  });

  it('reads the verbose flag and nothing else', () => {
    expect(parseWhoamiCommandLine({ argv: ['whoami', '--verbose'] })).toEqual({ isVerbose: true });
    expect(parseWhoamiCommandLine({ argv: ['whoami'] })).toEqual({ isVerbose: false });
    expect(() => parseWhoamiCommandLine({ argv: ['whoami', '--unknown'] })).toThrow('usage: akasha whoami');
  });
});
