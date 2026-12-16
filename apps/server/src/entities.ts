import {
  auditStatement,
  AuditedTable,
  createEntityStatements,
  entityByAliasStatement,
  normalizeText,
  Tool,
  type AgentRole,
  type Domain,
  type EntityRequest,
  type ResolvedEntity,
  type Sensitivity,
  type SqlDatabase,
} from '@akasha/core';

export async function resolveEntity({
  database,
  role,
  name,
}: {
  database: SqlDatabase;
  role: AgentRole;
  name: string;
}): Promise<ResolvedEntity | null> {
  const rows = await database.all<ResolvedEntity>(entityByAliasStatement({ role, normalizedAlias: normalizeText({ text: name }) }));
  if (rows.length > 1) throw new Error(`Ambiguous mention: ${name}`);
  const [entity] = rows;
  return entity === undefined ? null : entity;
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
}: {
  database: SqlDatabase;
  role: AgentRole;
  request: EntityRequest;
}): Promise<ResolvedEntity | null> {
  const found = await Promise.all(namesOf({ request }).map((name) => resolveEntity({ database, role, name })));
  const entity = found.find((candidate) => candidate !== null);
  return entity === undefined ? null : entity;
}

export async function ensureEntities({
  database,
  role,
  requests,
  domain,
  sensitivity,
  model,
  at,
}: {
  database: SqlDatabase;
  role: AgentRole;
  requests: EntityRequest[];
  domain: Domain;
  sensitivity: Sensitivity;
  model: string;
  at: string;
}): Promise<Map<string, ResolvedEntity>> {
  const unique = uniqueRequests({ requests });
  const found = await Promise.all(unique.map((request) => resolveRequest({ database, role, request })));
  const missing = unique.filter((_, index) => found[index] === null);
  if (missing.length > 0) {
    await database.transaction(
      missing.flatMap((request) => [
        ...createEntityStatements({ request, domain, sensitivity }),
        auditStatement({
          role,
          action: Tool.Remember,
          table: AuditedTable.Entities,
          target: request.name,
          detail: `entity created by ${model}`,
          domain,
          sensitivity,
          at,
        }),
      ]),
    );
  }
  const resolved = await Promise.all(unique.map((request) => resolveRequest({ database, role, request })));
  return new Map(
    unique.flatMap((request, index) => {
      const entity = resolved[index];
      if (entity === null || entity === undefined) throw new Error(`Entity not resolved in this scope: ${request.name}`);
      return keysOf({ request }).map((key): [string, ResolvedEntity] => [key, entity]);
    }),
  );
}

export function entityOfName({ entities, name }: { entities: Map<string, ResolvedEntity>; name: string }): ResolvedEntity {
  const entity = entities.get(normalizeText({ text: name }));
  if (entity === undefined) throw new Error(`Entity not resolved in this scope: ${name}`);
  return entity;
}
