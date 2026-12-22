export const DEFAULT_LOCALE = 'en-US';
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

function canonicalLocaleOf({ candidate }: { candidate: unknown }): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    const [canonicalTag] = Intl.getCanonicalLocales(candidate);
    return canonicalTag === undefined ? null : canonicalTag;
  } catch {
    return null;
  }
}

function timeZoneOf({ candidate }: { candidate: unknown }): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    return new Intl.DateTimeFormat(DEFAULT_LOCALE, { timeZone: candidate }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function parseBrowserLocale({ candidate }: { candidate: unknown }): { locale: string; source: LocaleSource } {
  const locale = canonicalLocaleOf({ candidate });
  if (locale === null) return { locale: DEFAULT_LOCALE, source: LocaleSource.Fallback };
  return { locale, source: LocaleSource.Browser };
}

export function parseBrowserTimeZone({ candidate }: { candidate: unknown }): { timeZone: string; source: LocaleSource } {
  const timeZone = timeZoneOf({ candidate });
  if (timeZone === null) return { timeZone: DEFAULT_TIME_ZONE, source: LocaleSource.Fallback };
  return { timeZone, source: LocaleSource.Browser };
}
