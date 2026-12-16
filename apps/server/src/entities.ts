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
  type AgentRole,
  type Domain,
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
  role,
  name,
  scope,
}: {
  database: SqlDatabase;
  role: AgentRole;
  name: string;
  scope: EntityScope | null;
}): Promise<ResolvedEntity | null> {
  const normalizedName = normalizeText({ text: name });
  const aliased = await database.all<EntityCandidate>(entityByAliasStatement({ role, normalizedAlias: normalizedName }));
  const aliasMatch = pickEntity({ candidates: aliased, scope });
  if (aliasMatch !== null) return aliasMatch;
  const visible = await database.all<EntityCandidate>(entitiesInScopeStatement({ role }));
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
    const isRepeated = accepted.some((candidate) => keysOf({ request: candidate }).some((key) => keys.includes(key)));
    return isRepeated ? accepted : [...accepted, request];
  }, []);
}

async function resolveRequest({
  database,
  role,
  request,
  scope,
}: {
  database: SqlDatabase;
  role: AgentRole;
  request: EntityRequest;
  scope: EntityScope;
}): Promise<ResolvedEntity | null> {
  const found = await Promise.all(namesOf({ request }).map((name) => resolveEntity({ database, role, name, scope })));
  const entity = found.find((candidate) => candidate !== null);
  return entity === undefined ? null : entity;
}

export type EnsuredEntities = { statements: SqlStatement[]; targets: Map<string, EntityTarget> };

export async function ensureEntities({
  database,
  role,
  requests,
  domain,
  sensitivity,
  model,
  sourceId,
  at,
}: {
  database: SqlDatabase;
  role: AgentRole;
  requests: EntityRequest[];
  domain: Domain;
  sensitivity: Sensitivity;
  model: string;
  sourceId: string;
  at: string;
}): Promise<EnsuredEntities> {
  const unique = uniqueRequests({ requests });
  const found = await Promise.all(unique.map((request) => resolveRequest({ database, role, request, scope: { domain, sensitivity } })));
  const statements = unique.flatMap((request, index): SqlStatement[] => {
    if (found[index] !== null) return [];
    return [
      ...createEntityStatements({ request, domain, sensitivity, originSourceId: sourceId }),
      auditStatement({
        role,
        action: Tool.Remember,
        table: AuditedTable.Entities,
        target: sourceId,
        detail: `entity created by ${model}`,
        domain,
        sensitivity,
        at,
      }),
    ];
  });
  const targets = new Map(
    unique.flatMap((request, index) => {
      const entity = found[index];
      const target: EntityTarget =
        entity === null || entity === undefined
          ? { name: request.name, reference: { name: request.name, domain, sensitivity } }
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
