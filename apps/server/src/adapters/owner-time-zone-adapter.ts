import type { OwnerTimeZone } from '@akasha/core';
import { OWNER_TIME_ZONE_KEY, OWNER_TIME_ZONE_UNKNOWN_MESSAGE } from '../constants';

export function storedOwnerTimeZoneOf({ storage }: { storage: DurableObjectStorage }): OwnerTimeZone {
  return {
    current: async () => {
      const timeZone = await storage.get<string>(OWNER_TIME_ZONE_KEY);
      if (timeZone === undefined) throw new Error(OWNER_TIME_ZONE_UNKNOWN_MESSAGE);
      return timeZone;
    },
  };
}
