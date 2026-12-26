import type { UserLocale } from './types/locale.types';
import { MILLISECONDS_PER_SECOND, UTC_DAY_STEP, UTC_MIDNIGHT_SUFFIX } from './constants';
import { addDays } from './text';

export const DEFAULT_LOCALE = 'en-US';
export enum VerificationLocale {
  PortugueseBrazil = 'pt-BR',
  AmericanEnglish = 'en-US',
}

export const PORTUGUESE_LOCALE = 'pt-BR';
export const DEFAULT_TIME_ZONE = 'UTC';

export enum LocaleSource {
  Browser = 'browser',
  Fallback = 'fallback',
  OwnerSet = 'owner_set',
}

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

function partOf({ parts, type }: { parts: Intl.DateTimeFormatPart[]; type: Intl.DateTimeFormatPartTypes }): number {
  const part = parts.find((candidate) => candidate.type === type);
  if (part === undefined) throw new Error(`Missing ${type} in the wall clock`);
  return Number(part.value);
}

function offsetMillisecondsOf({ milliseconds, timeZone }: { milliseconds: number; timeZone: string }): number {
  const parts = new Intl.DateTimeFormat(ISO_DATE_LOCALE, {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(milliseconds);
  const wallClockMilliseconds = Date.UTC(
    partOf({ parts, type: 'year' }),
    partOf({ parts, type: 'month' }) - UTC_DAY_STEP,
    partOf({ parts, type: 'day' }),
    partOf({ parts, type: 'hour' }),
    partOf({ parts, type: 'minute' }),
    partOf({ parts, type: 'second' }),
  );
  const wholeSecondMilliseconds = milliseconds - (milliseconds % MILLISECONDS_PER_SECOND);
  return wallClockMilliseconds - wholeSecondMilliseconds;
}

function localMidnightMillisecondsOf({ isoDay, timeZone }: { isoDay: string; timeZone: string }): number {
  const midnightAsUtc = Date.parse(`${isoDay}${UTC_MIDNIGHT_SUFFIX}`);
  const firstGuess = midnightAsUtc - offsetMillisecondsOf({ milliseconds: midnightAsUtc, timeZone });
  return midnightAsUtc - offsetMillisecondsOf({ milliseconds: firstGuess, timeZone });
}

export function nextLocalMidnightMilliseconds({ milliseconds, timeZone }: { milliseconds: number; timeZone: string }): number {
  const nextDay = addDays({ iso: localDayOf({ milliseconds, timeZone }), days: UTC_DAY_STEP });
  return localMidnightMillisecondsOf({ isoDay: nextDay, timeZone });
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

export function resolvedUserLocaleOf({ current, detected }: { current: UserLocale; detected: UserLocale }): UserLocale {
  const localeSide = current.localeSource === LocaleSource.OwnerSet ? current : detected;
  const timeZoneSide = current.timeZoneSource === LocaleSource.OwnerSet ? current : detected;
  return {
    locale: localeSide.locale,
    localeSource: localeSide.localeSource,
    timeZone: timeZoneSide.timeZone,
    timeZoneSource: timeZoneSide.timeZoneSource,
  };
}

export function localeOfAcceptLanguage({ acceptLanguage }: { acceptLanguage: string | null }): { locale: string; source: LocaleSource } {
  if (acceptLanguage === null) return { locale: DEFAULT_LOCALE, source: LocaleSource.Fallback };
  const [firstTag] = acceptLanguage.split(',').map((range) => range.split(';')[0]);
  return parseBrowserLocale({ candidate: firstTag });
}
