export type Clock = { now: () => number };

export const systemClock: Clock = { now: () => Date.now() };

export function instantOf({ clock }: { clock: Clock }): string {
  return new Date(clock.now()).toISOString();
}

export function instantAfter({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() + milliseconds).toISOString();
}

export function instantBefore({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() - milliseconds).toISOString();
}
