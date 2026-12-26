import type { LocaleSource } from '@akasha/core';

export type OwnerRow = { id: string; display_name: string };
export type OwnerLocaleRow = { locale_source: LocaleSource; time_zone_source: LocaleSource };
