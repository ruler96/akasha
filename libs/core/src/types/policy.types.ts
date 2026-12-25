import type { Domain, Sensitivity } from '../contract';

export type RolePolicy = { domains: Domain[]; maxSensitivity: Sensitivity };
