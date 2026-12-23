import { Sensitivity } from './contract';

export const DEFAULT_OWNER_EDGE_CEILING = Sensitivity.Personal;

export type OwnerEdgeCeiling = { current: () => Promise<Sensitivity> };

export function constantOwnerEdgeCeilingOf({ ceiling }: { ceiling: Sensitivity }): OwnerEdgeCeiling {
  return { current: async () => ceiling };
}
