import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, LocaleSource, parseBrowserLocale, parseBrowserTimeZone } from './locale';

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
