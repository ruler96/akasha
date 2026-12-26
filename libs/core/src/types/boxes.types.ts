import type { AgentRole, Domain, Sensitivity } from '../contract';

export type GrantScope = { role: AgentRole; allowedBoxes: string[] | null };

declare const boxScopeBrand: unique symbol;

export type BoxScope = {
  domains: Domain[];
  sensitivities: Sensitivity[];
  allowedSlugs: string[] | null;
  hidesRestricted: boolean;
  hidesArchived: boolean;
  readonly [boxScopeBrand]: true;
};

export type NewBox = {
  slug: string;
  name: string;
  description: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  at: string;
};

export type BoxRecord = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: number;
  archivedAt: string | null;
};
