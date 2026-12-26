import type { Sensitivity } from './contract';

export type OwnerEdgeCeiling = { current: () => Promise<Sensitivity> };
