import type { OwnerTimeZone } from './owner-time-zone-port';

export function constantOwnerTimeZoneOf({ timeZone }: { timeZone: string }): OwnerTimeZone {
  return { current: async () => timeZone };
}
