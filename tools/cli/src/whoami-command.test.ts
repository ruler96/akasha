import { LocaleSource, PORTUGUESE_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createFakeStatusBrain } from '../test/fakes/fake-auth-server';
import { parseWhoamiCommandLine, whoamiLines } from './whoami-command';
import { fetchWhoami, whoamiOf } from '@akasha/core';

describe('whoami', () => {
  it('calls the status tool through the brain and summarises role, scope and counts', async () => {
    expect(whoamiLines({ whoami: await fetchWhoami({ brain: createFakeStatusBrain() }) })).toEqual([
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
