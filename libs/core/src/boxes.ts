import type { GrantScope, BoxScope } from './types/boxes.types';
import { DATABASE_FALSE } from './constants';
import { AgentRole, type Domain, type Sensitivity } from './contract';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import { jsonInSql, type SqlStatement } from './sql-database';
import type { SqlParameter } from './types/sql-database.types';

export function boxScopeOf({ scope }: { scope: GrantScope }): BoxScope {
  const { role, allowedBoxes } = scope;
  const isOwner = role === AgentRole.Owner;
  return {
    domains: domainsAllowedFor({ role }),
    sensitivities: sensitivitiesAllowedFor({ role }),
    allowedSlugs: allowedBoxes,
    hidesRestricted: !isOwner && allowedBoxes === null,
    hidesArchived: !isOwner,
  };
}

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

export function defaultBoxSlug({ domain, sensitivity }: { domain: Domain; sensitivity: Sensitivity }): string {
  return `${domain}-${sensitivity}`;
}
