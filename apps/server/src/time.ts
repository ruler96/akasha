import { ISO_DATE_LENGTH, systemClock, type Clock } from '@akasha/core';

export function todayIsoDate(): string {
  return new Date(systemClock.now()).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function instantOf({ clock }: { clock: Clock }): string {
  return new Date(clock.now()).toISOString();
}

export function nowInstant(): string {
  return new Date(systemClock.now()).toISOString();
}

export function instantAfter({ clock = systemClock, milliseconds }: { clock?: Clock; milliseconds: number }): string {
  return new Date(clock.now() + milliseconds).toISOString();
}

export function instantBefore({ clock = systemClock, milliseconds }: { clock?: Clock; milliseconds: number }): string {
  return new Date(clock.now() - milliseconds).toISOString();
}
