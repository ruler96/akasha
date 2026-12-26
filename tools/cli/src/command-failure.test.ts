import {
  DEFAULT_LOCALE,
  HomeDirectoryMissingError,
  LocaleSource,
  OutputTextKey,
  outputTextOf,
  PORTUGUESE_LOCALE,
  type UserLocale,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { AuthenticationExpiredError } from '@akasha/client';
import { CommandFailure, errorTextOf, failureOutputOf } from './command-failure';

const ENGLISH_NOTE = outputTextOf({ key: OutputTextKey.OwnerLocaleUnavailable, locale: DEFAULT_LOCALE }).text;

function userLocaleOf({ locale }: { locale: string }): UserLocale {
  return { locale, timeZone: 'America/Sao_Paulo', localeSource: LocaleSource.OwnerSet, timeZoneSource: LocaleSource.OwnerSet };
}

describe('authentication failure text', () => {
  it('renders a rejected token in the requested locale', () => {
    expect(errorTextOf({ error: new AuthenticationExpiredError(), locale: PORTUGUESE_LOCALE })).toContain('o token foi recusado');
  });

  it('renders a rejected token in English for the default locale', () => {
    expect(errorTextOf({ error: new AuthenticationExpiredError(), locale: DEFAULT_LOCALE })).toContain('the token was rejected');
  });
});

describe('missing home directory failure', () => {
  it('renders the no home directory text in the requested locale', () => {
    expect(errorTextOf({ error: new HomeDirectoryMissingError(), locale: PORTUGUESE_LOCALE })).toBe(
      outputTextOf({ key: OutputTextKey.NoHomeDirectory, locale: PORTUGUESE_LOCALE }).text,
    );
  });
});

describe('failure output', () => {
  it('renders a command failure in the owner locale when the lookup succeeds', async () => {
    const error = new CommandFailure({ key: OutputTextKey.SignInTimedOut, values: {} });
    const output = await failureOutputOf({ error, userLocaleOf: async () => userLocaleOf({ locale: PORTUGUESE_LOCALE }) });
    expect(output).toBe(outputTextOf({ key: OutputTextKey.SignInTimedOut, locale: PORTUGUESE_LOCALE }).text);
  });

  it('renders in English with an explicit note when the owner locale cannot be read', async () => {
    const error = new CommandFailure({ key: OutputTextKey.SignInTimedOut, values: {} });
    const output = await failureOutputOf({ error, userLocaleOf: () => Promise.reject(new Error('status failed')) });
    expect(output).toBe([outputTextOf({ key: OutputTextKey.SignInTimedOut, locale: DEFAULT_LOCALE }).text, ENGLISH_NOTE].join('\n'));
  });

  it('renders a plain error with the explicit note when the owner locale cannot be read', async () => {
    const output = await failureOutputOf({ error: new Error('boom'), userLocaleOf: () => Promise.reject(new Error('status failed')) });
    expect(output).toBe(['boom', ENGLISH_NOTE].join('\n'));
  });
});
