import { DATABASE_FALSE } from './constants';
import { AgentRole, type Domain, type Sensitivity } from './contract';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import { type SqlParameter, type SqlStatement } from './sql-database';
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

function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function defaultBoxSlug({ domain, sensitivity }: { domain: Domain; sensitivity: Sensitivity }): string {
  return `${domain}-${sensitivity}`;
}

// NB ADR 0008: a box is visible when the role allows its domain and sensitivity, the grant box set (when present) names it, and a restricted box is reached only through a named grant box set or by the owner.
export function boxVisibility({ scope, alias }: { scope: GrantScope; alias: string }): SqlStatement {
  const { role, allowedBoxes } = scope;
  const domains = domainsAllowedFor({ role });
  const sensitivities = sensitivitiesAllowedFor({ role });
  const isOwner = role === AgentRole.Owner;
  const hidesRestricted = !isOwner && allowedBoxes === null;
  const conditions: SqlStatement[] = [
    { sql: `${alias}domain IN (${placeholders({ values: domains })})`, params: domains },
    { sql: `${alias}sensitivity IN (${placeholders({ values: sensitivities })})`, params: sensitivities },
  ];
  if (allowedBoxes !== null)
    conditions.push({ sql: `${alias}slug IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(allowedBoxes)] });
  if (hidesRestricted) conditions.push({ sql: `${alias}restricted = ${DATABASE_FALSE}`, params: [] });
  if (!isOwner) conditions.push({ sql: `${alias}archived_at IS NULL`, params: [] });
  return { sql: conditions.map((condition) => condition.sql).join(' AND '), params: conditions.flatMap((condition) => condition.params) };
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
