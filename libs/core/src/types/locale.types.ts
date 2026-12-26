import type { LocaleSource } from '../locale';

export type UserLocale = {
  locale: string;
  timeZone: string;
  localeSource: LocaleSource;
  timeZoneSource: LocaleSource;
};
