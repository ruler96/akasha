import { MILLISECONDS_PER_DAY, NOT_IMPORTED_LIFETIME_DAYS, type Clock } from '@akasha/core';
import { instantBefore } from './time';
import { NOT_IMPORTED_LINE_PREFIX, NOT_IMPORTED_PLURAL_NOUN, NOT_IMPORTED_SINGULAR_NOUN } from './constants';
import type { NotImportedNewest } from './types/not-imported.types';

export function notImportedLiveSinceOf({ clock }: { clock: Clock }): string {
  return instantBefore({ clock, milliseconds: NOT_IMPORTED_LIFETIME_DAYS * MILLISECONDS_PER_DAY });
}

export function notImportedBriefLineOf({ count, newest }: { count: number; newest: NotImportedNewest | null }): string | null {
  if (newest === null) return null;
  const noun = count === 1 ? NOT_IMPORTED_SINGULAR_NOUN : NOT_IMPORTED_PLURAL_NOUN;
  return `${NOT_IMPORTED_LINE_PREFIX}: ${count} ${noun} em ${newest.box}: ${newest.reason}`;
}
