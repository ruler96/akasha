export type OwnerTimeZone = { current: () => Promise<string> };

export function constantOwnerTimeZoneOf({ timeZone }: { timeZone: string }): OwnerTimeZone {
  return { current: async () => timeZone };
}
