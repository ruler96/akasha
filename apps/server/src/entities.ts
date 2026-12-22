import {
  auditStatement,
  AuditedTable,
  createEntityStatements,
  entitiesInScopeStatement,
  entityByAliasStatement,
  normalizeText,
  pickEntity,
  targetOfEntity,
  Tool,
  type Domain,
  type GrantScope,
  type EntityCandidate,
  type EntityRequest,
  type EntityScope,
  type EntityTarget,
  type ResolvedEntity,
  type Sensitivity,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

export async function resolveEntity({
  database,
  grant,
  name,
  scope,
}: {
  database: SqlDatabase;
  grant: GrantScope;
  name: string;
  scope: EntityScope | null;
}): Promise<ResolvedEntity | null> {
  const normalizedName = normalizeText({ text: name });
  const aliased = await database.all<EntityCandidate>(entityByAliasStatement({ scope: grant, normalizedAlias: normalizedName }));
  const aliasMatch = pickEntity({ candidates: aliased, scope });
  if (aliasMatch !== null) return aliasMatch;
  const visible = await database.all<EntityCandidate>(entitiesInScopeStatement({ scope: grant }));
  return pickEntity({ candidates: visible.filter((candidate) => normalizeText({ text: candidate.name }) === normalizedName), scope });
}

function namesOf({ request }: { request: EntityRequest }): string[] {
  return [request.name, ...request.aliases];
}

function keysOf({ request }: { request: EntityRequest }): string[] {
  return namesOf({ request }).map((name) => normalizeText({ text: name }));
}

function uniqueRequests({ requests }: { requests: EntityRequest[] }): EntityRequest[] {
  return requests.reduce<EntityRequest[]>((accepted, request) => {
    const keys = keysOf({ request });
    const repeated = accepted.find((candidate) => keysOf({ request: candidate }).some((key) => keys.includes(key)));
    if (repeated === undefined) return [...accepted, request];
    const merged: EntityRequest = { name: repeated.name, aliases: [...repeated.aliases, request.name, ...request.aliases] };
    return accepted.map((candidate) => (candidate === repeated ? merged : candidate));
  }, []);
}

async function resolveRequest({
  database,
  grant,
  request,
  scope,
}: {
  database: SqlDatabase;
  grant: GrantScope;
  request: EntityRequest;
  scope: EntityScope;
}): Promise<ResolvedEntity | null> {
  const found = await Promise.all(namesOf({ request }).map((name) => resolveEntity({ database, grant, name, scope })));
  const entity = found.find((candidate) => candidate !== null);
  return entity === undefined ? null : entity;
}

export type EnsuredEntities = { statements: SqlStatement[]; targets: Map<string, EntityTarget> };

export async function ensureEntities({
  database,
  grant,
  requests,
  domain,
  sensitivity,
  boxId,
  model,
  sourceId,
  at,
}: {
  database: SqlDatabase;
  grant: GrantScope;
  requests: EntityRequest[];
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  model: string;
  sourceId: string;
  at: string;
}): Promise<EnsuredEntities> {
  const unique = uniqueRequests({ requests });
  const found = await Promise.all(unique.map((request) => resolveRequest({ database, grant, request, scope: { boxId } })));
  const statements = unique.flatMap((request, index): SqlStatement[] => {
    if (found[index] !== null) return [];
    return [
      ...createEntityStatements({ request, domain, sensitivity, boxId, originSourceId: sourceId }),
      auditStatement({
        role: grant.role,
        action: Tool.Remember,
        table: AuditedTable.Entities,
        target: sourceId,
        detail: `entity created by ${model}`,
        domain,
        sensitivity,
        boxId,
        at,
      }),
    ];
  });
  const targets = new Map(
    unique.flatMap((request, index) => {
      const entity = found[index];
      const target: EntityTarget =
        entity === null || entity === undefined
          ? { name: request.name, reference: { name: request.name, boxId } }
          : targetOfEntity({ entity });
      return keysOf({ request }).map((key): [string, EntityTarget] => [key, target]);
    }),
  );
  return { statements, targets };
}

export function targetOfName({ targets, name }: { targets: Map<string, EntityTarget>; name: string }): EntityTarget {
  const target = targets.get(normalizeText({ text: name }));
  if (target === undefined) throw new Error(`Entity not resolved in this scope: ${name}`);
  return target;
}
