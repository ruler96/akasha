import type { OwnerEdgeCeiling } from './owner-edge-ceiling-port';
import { Sensitivity } from './contract';

export const DEFAULT_OWNER_EDGE_CEILING = Sensitivity.Personal;

export function constantOwnerEdgeCeilingOf({ ceiling }: { ceiling: Sensitivity }): OwnerEdgeCeiling {
  return { current: async () => ceiling };
}
