export const DEFAULT_LOCALE = 'en-US';
export const PORTUGUESE_LOCALE = 'pt-BR';
export const DEFAULT_TIME_ZONE = 'UTC';

export enum LocaleSource {
  Browser = 'browser',
  Fallback = 'fallback',
  OwnerSet = 'owner_set',
}

export type UserLocale = {
  locale: string;
  timeZone: string;
  localeSource: LocaleSource;
  timeZoneSource: LocaleSource;
};

export function canonicalLocaleOf({ candidate }: { candidate: unknown }): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    const [canonicalTag] = Intl.getCanonicalLocales(candidate);
    return canonicalTag === undefined ? null : canonicalTag;
  } catch {
    return null;
  }
}

export function canonicalTimeZoneOf({ candidate }: { candidate: unknown }): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    return new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone: candidate }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

const ISO_DATE_LOCALE = 'en-CA';

export function localDayOf({ milliseconds, timeZone }: { milliseconds: number; timeZone: string }): string {
  return new Intl.DateTimeFormat(ISO_DATE_LOCALE, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(milliseconds);
}

export function parseBrowserLocale({ candidate }: { candidate: unknown }): { locale: string; source: LocaleSource } {
  const locale = canonicalLocaleOf({ candidate });
  if (locale === null) return { locale: DEFAULT_LOCALE, source: LocaleSource.Fallback };
  return { locale, source: LocaleSource.Browser };
}

export function parseBrowserTimeZone({ candidate }: { candidate: unknown }): { timeZone: string; source: LocaleSource } {
  const timeZone = canonicalTimeZoneOf({ candidate });
  if (timeZone === null) return { timeZone: DEFAULT_TIME_ZONE, source: LocaleSource.Fallback };
  return { timeZone, source: LocaleSource.Browser };
}

export function userLocaleOf({ browserLanguage, browserTimeZone }: { browserLanguage: unknown; browserTimeZone: unknown }): UserLocale {
  const { locale, source: localeSource } = parseBrowserLocale({ candidate: browserLanguage });
  const { timeZone, source: timeZoneSource } = parseBrowserTimeZone({ candidate: browserTimeZone });
  return { locale, timeZone, localeSource, timeZoneSource };
}

export function localeOfAcceptLanguage({ acceptLanguage }: { acceptLanguage: string | null }): { locale: string; source: LocaleSource } {
  if (acceptLanguage === null) return { locale: DEFAULT_LOCALE, source: LocaleSource.Fallback };
  const [firstTag] = acceptLanguage.split(',').map((range) => range.split(';')[0]);
  return parseBrowserLocale({ candidate: firstTag });
}
