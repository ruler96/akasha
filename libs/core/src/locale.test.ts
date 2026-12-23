import { describe, expect, it } from 'vitest';
import {
  canonicalLocaleOf,
  canonicalTimeZoneOf,
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  LocaleSource,
  parseBrowserLocale,
  parseBrowserTimeZone,
  userLocaleOf,
} from './locale';

describe('parseBrowserLocale', () => {
  it('keeps a valid browser tag in canonical form', () => {
    expect(parseBrowserLocale({ candidate: 'pt-br' })).toEqual({ locale: 'pt-BR', source: LocaleSource.Browser });
  });

  it('falls back to the default locale for an empty or invalid tag', () => {
    expect(parseBrowserLocale({ candidate: '' })).toEqual({ locale: DEFAULT_LOCALE, source: LocaleSource.Fallback });
    expect(parseBrowserLocale({ candidate: 'not a tag!' })).toEqual({ locale: DEFAULT_LOCALE, source: LocaleSource.Fallback });
  });

  it('falls back without an exception for a candidate that is not a string', () => {
    expect(parseBrowserLocale({ candidate: undefined })).toEqual({ locale: DEFAULT_LOCALE, source: LocaleSource.Fallback });
    expect(parseBrowserLocale({ candidate: 42 })).toEqual({ locale: DEFAULT_LOCALE, source: LocaleSource.Fallback });
  });
});

describe('parseBrowserTimeZone', () => {
  it('keeps a valid IANA zone', () => {
    expect(parseBrowserTimeZone({ candidate: 'America/Sao_Paulo' })).toEqual({
      timeZone: 'America/Sao_Paulo',
      source: LocaleSource.Browser,
    });
  });

  it('falls back to the default zone for an unknown zone', () => {
    expect(parseBrowserTimeZone({ candidate: 'Mars/Olympus' })).toEqual({ timeZone: DEFAULT_TIME_ZONE, source: LocaleSource.Fallback });
  });

  it('falls back without an exception for a candidate that is not a string', () => {
    expect(parseBrowserTimeZone({ candidate: undefined })).toEqual({ timeZone: DEFAULT_TIME_ZONE, source: LocaleSource.Fallback });
  });
});

describe('userLocaleOf', () => {
  it('marks both values as browser when the browser gives valid values', () => {
    expect(userLocaleOf({ browserLanguage: 'pt-BR', browserTimeZone: 'America/Sao_Paulo' })).toEqual({
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
      localeSource: LocaleSource.Browser,
      timeZoneSource: LocaleSource.Browser,
    });
  });

  it('falls back each value on its own when the browser gives nothing usable', () => {
    expect(userLocaleOf({ browserLanguage: undefined, browserTimeZone: 'Mars/Olympus' })).toEqual({
      locale: DEFAULT_LOCALE,
      timeZone: DEFAULT_TIME_ZONE,
      localeSource: LocaleSource.Fallback,
      timeZoneSource: LocaleSource.Fallback,
    });
  });
});

describe('canonicalLocaleOf and canonicalTimeZoneOf', () => {
  it('return the canonical form for a valid value', () => {
    expect(canonicalLocaleOf({ candidate: 'pt-br' })).toBe('pt-BR');
    expect(canonicalTimeZoneOf({ candidate: 'America/Sao_Paulo' })).toBe('America/Sao_Paulo');
  });

  it('return null for an invalid value instead of falling back', () => {
    expect(canonicalLocaleOf({ candidate: 'not a tag!' })).toBeNull();
    expect(canonicalTimeZoneOf({ candidate: 'Mars/Olympus' })).toBeNull();
  });
});
