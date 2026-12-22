import { localDayOf, systemClock, type Clock } from '@akasha/core';

export function todayIsoDate({ clock, timeZone }: { clock: Clock; timeZone: string }): string {
  return localDayOf({ milliseconds: clock.now(), timeZone });
}

export function instantOf({ clock }: { clock: Clock }): string {
  return new Date(clock.now()).toISOString();
}

export function nowInstant(): string {
  return new Date(systemClock.now()).toISOString();
}

export function instantAfter({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() + milliseconds).toISOString();
}

export function instantBefore({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() - milliseconds).toISOString();
}
