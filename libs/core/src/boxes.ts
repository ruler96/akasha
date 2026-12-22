import { DATABASE_FALSE, DATABASE_TRUE } from './constants';
import { AgentRole, type Domain, type Sensitivity } from './contract';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { SqlParameter, SqlStatement } from './sql-database';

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

const BOX_COLUMNS = `b.id AS id, b.slug AS slug, b.name AS name, b.description AS description, b.domain AS domain,
  b.sensitivity AS sensitivity, b.restricted AS restricted, b.archived_at AS archivedAt`;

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
  if (allowedBoxes !== null) conditions.push({ sql: `${alias}slug IN (${placeholders({ values: allowedBoxes })})`, params: allowedBoxes });
  if (hidesRestricted) conditions.push({ sql: `${alias}restricted = ${DATABASE_FALSE}`, params: [] });
  if (!isOwner) conditions.push({ sql: `${alias}archived_at IS NULL`, params: [] });
  return { sql: conditions.map((condition) => condition.sql).join(' AND '), params: conditions.flatMap((condition) => condition.params) };
}

export function visibleBoxesStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const visibility = boxVisibility({ scope, alias: 'b.' });
  return { sql: `SELECT ${BOX_COLUMNS} FROM boxes b WHERE ${visibility.sql} ORDER BY b.id`, params: visibility.params };
}

export function visibleBoxBySlugStatement({ scope, slug }: { scope: GrantScope; slug: string }): SqlStatement {
  const visibility = boxVisibility({ scope, alias: 'b.' });
  return { sql: `SELECT ${BOX_COLUMNS} FROM boxes b WHERE b.slug = ? AND ${visibility.sql}`, params: [slug, ...visibility.params] };
}

export function createBoxStatement({
  slug,
  name,
  description,
  domain,
  sensitivity,
  restricted,
  at,
}: {
  slug: string;
  name: string;
  description: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [slug, name, description, domain, sensitivity, restricted ? DATABASE_TRUE : DATABASE_FALSE, at],
  };
}

export function renameBoxStatement({ boxId, name }: { boxId: number; name: string }): SqlStatement {
  return { sql: 'UPDATE boxes SET name = ? WHERE id = ?', params: [name, boxId] };
}

export function setBoxRestrictionStatement({ boxId, restricted }: { boxId: number; restricted: boolean }): SqlStatement {
  return { sql: 'UPDATE boxes SET restricted = ? WHERE id = ?', params: [restricted ? DATABASE_TRUE : DATABASE_FALSE, boxId] };
}

export function archiveBoxStatement({ boxId, at }: { boxId: number; at: string }): SqlStatement {
  return { sql: 'UPDATE boxes SET archived_at = ? WHERE id = ?', params: [at, boxId] };
}
