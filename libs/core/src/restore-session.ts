import { MILLISECONDS_PER_DAY, RESTORE_SESSION_LIFETIME_DAYS } from './constants';

export function restoreSessionOpenedBeforeOf({ at }: { at: string }): string {
  return new Date(Date.parse(at) - RESTORE_SESSION_LIFETIME_DAYS * MILLISECONDS_PER_DAY).toISOString();
}
