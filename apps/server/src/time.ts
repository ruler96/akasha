import { ISO_DATE_LENGTH, type Clock } from '@akasha/core';

export function todayIsoDate({ clock }: { clock: Clock }): string {
  return new Date(clock.now()).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function instantOf({ clock }: { clock: Clock }): string {
  return new Date(clock.now()).toISOString();
}

export function instantAfter({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() + milliseconds).toISOString();
}

export function instantBefore({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() - milliseconds).toISOString();
}
