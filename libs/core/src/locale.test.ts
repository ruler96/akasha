import { describe, expect, it } from 'vitest';
import {
  canonicalLocaleOf,
  canonicalTimeZoneOf,
  DEFAULT_LOCALE,
  localDayOf,
  localeOfAcceptLanguage,
  DEFAULT_TIME_ZONE,
  LocaleSource,
  parseBrowserLocale,
  parseBrowserTimeZone,
  resolvedUserLocaleOf,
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

describe('localDayOf', () => {
  it('gives the calendar day in the zone, which is the previous UTC day late in the evening of Sao Paulo', () => {
    const instant = Date.parse('2026-12-22T02:30:00Z');
    expect(localDayOf({ milliseconds: instant, timeZone: 'America/Sao_Paulo' })).toBe('2026-12-21');
    expect(localDayOf({ milliseconds: instant, timeZone: 'UTC' })).toBe('2026-12-22');
  });

  it('gives the next day for a zone ahead of UTC', () => {
    expect(localDayOf({ milliseconds: Date.parse('2026-12-22T20:00:00Z'), timeZone: 'Asia/Tokyo' })).toBe('2026-12-23');
  });
});

describe('the locale from the Accept-Language header', () => {
  it('takes the first range of the header, without its quality weight', () => {
    expect(localeOfAcceptLanguage({ acceptLanguage: 'pt-BR;q=0.9,en;q=0.8' })).toEqual({ locale: 'pt-BR', source: LocaleSource.Browser });
  });

  it('falls back to en-US with source fallback when the header is missing', () => {
    expect(localeOfAcceptLanguage({ acceptLanguage: null })).toEqual({ locale: 'en-US', source: LocaleSource.Fallback });
  });

  it('falls back to en-US with source fallback when the first range is a wildcard', () => {
    expect(localeOfAcceptLanguage({ acceptLanguage: '*' })).toEqual({ locale: 'en-US', source: LocaleSource.Fallback });
  });
});

describe('resolvedUserLocaleOf', () => {
  const detected = userLocaleOf({ browserLanguage: 'pt-BR', browserTimeZone: 'America/Sao_Paulo' });
  const ownerSet = { locale: 'en-US', timeZone: 'UTC', localeSource: LocaleSource.OwnerSet, timeZoneSource: LocaleSource.OwnerSet };
  const fromBrowser = userLocaleOf({ browserLanguage: 'en-GB', browserTimeZone: 'Europe/London' });

  it('replaces a value that came from the browser with the detected one', () => {
    expect(resolvedUserLocaleOf({ current: fromBrowser, detected })).toEqual(detected);
  });

  it('keeps the values the owner set', () => {
    expect(resolvedUserLocaleOf({ current: ownerSet, detected })).toEqual(ownerSet);
  });

  it('decides the language and the time zone on their own', () => {
    const onlyLanguageSet = { ...fromBrowser, locale: 'en-US', localeSource: LocaleSource.OwnerSet };
    expect(resolvedUserLocaleOf({ current: onlyLanguageSet, detected })).toEqual({
      locale: 'en-US',
      localeSource: LocaleSource.OwnerSet,
      timeZone: detected.timeZone,
      timeZoneSource: detected.timeZoneSource,
    });
  });
});
