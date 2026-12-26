import { localDayOf, type Clock } from '@akasha/core';

export function todayIsoDate({ clock, timeZone }: { clock: Clock; timeZone: string }): string {
  return localDayOf({ milliseconds: clock.now(), timeZone });
}
