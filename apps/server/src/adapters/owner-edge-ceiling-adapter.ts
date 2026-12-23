import { Sensitivity, type OwnerEdgeCeiling } from '@akasha/core';
import { OWNER_EDGE_CEILING_KEY, OWNER_EDGE_CEILING_UNKNOWN_MESSAGE } from '../constants';

export async function storeOwnerEdgeCeiling({ storage, ceiling }: { storage: DurableObjectStorage; ceiling: Sensitivity }): Promise<void> {
  await storage.put(OWNER_EDGE_CEILING_KEY, ceiling);
}

export function storedOwnerEdgeCeilingOf({ storage }: { storage: DurableObjectStorage }): OwnerEdgeCeiling {
  return {
    current: async () => {
      const ceiling = await storage.get<Sensitivity>(OWNER_EDGE_CEILING_KEY);
      if (ceiling === undefined) throw new Error(OWNER_EDGE_CEILING_UNKNOWN_MESSAGE);
      return ceiling;
    },
  };
}
