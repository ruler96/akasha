import { DATABASE_FALSE } from './constants';
import { AgentRole, type Domain, type Sensitivity } from './contract';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import { jsonInSql, type SqlParameter, type SqlStatement } from './sql-database';
import type { auditStatement } from './role-queries';

export type GrantScope = { role: AgentRole; allowedBoxes: string[] | null };

export type BoxScope = {
  domains: Domain[];
  sensitivities: Sensitivity[];
  allowedSlugs: string[] | null;
  hidesRestricted: boolean;
  hidesArchived: boolean;
};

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

export type NewBox = {
  slug: string;
  name: string;
  description: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  at: string;
};

type BoxAudit = Parameters<typeof auditStatement>[0];

export type BoxRepository = {
  visibleBoxes({ scope }: { scope: GrantScope }): Promise<BoxRecord[]>;
  visibleBoxBySlug({ scope, slug }: { scope: GrantScope; slug: string }): Promise<BoxRecord | null>;
  createBox(box: NewBox): Promise<void>;
  renameBox({ boxId, name, audit }: { boxId: number; name: string; audit: BoxAudit }): Promise<void>;
  setBoxRestriction({ boxId, restricted, audit }: { boxId: number; restricted: boolean; audit: BoxAudit }): Promise<void>;
  archiveBox({ boxId, at, audit }: { boxId: number; at: string; audit: BoxAudit }): Promise<void>;
};
