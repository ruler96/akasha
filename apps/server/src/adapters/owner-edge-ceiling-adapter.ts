import { type Sensitivity, type OwnerEdgeCeiling } from '@akasha/core';
import { OWNER_EDGE_CEILING_KEY, OWNER_EDGE_CEILING_UNKNOWN_MESSAGE } from '../constants';

export function storedOwnerEdgeCeilingOf({ storage }: { storage: DurableObjectStorage }): OwnerEdgeCeiling {
  return {
    current: async () => {
      const ceiling = await storage.get<Sensitivity>(OWNER_EDGE_CEILING_KEY);
      if (ceiling === undefined) throw new Error(OWNER_EDGE_CEILING_UNKNOWN_MESSAGE);
      return ceiling;
    },
  };
}
