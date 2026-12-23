import {
  AuditedTable,
  EntityRole,
  isOwnerAliasOf,
  normalizeText,
  pickEntity,
  targetOfEntity,
  Tool,
  type AuditLog,
  type Domain,
  type GrantScope,
  type EntityRepository,
  type EntityRequest,
  type EntityScope,
  type EntityTarget,
  type ResolvedEntity,
  type Sensitivity,
  type WriteOperation,
} from '@akasha/core';

export const ENTITY_NOT_FOUND_MESSAGE = 'Entity not found';

export async function resolveEntity({
  entities,
  grant,
  name,
  scope,
}: {
  entities: EntityRepository;
  grant: GrantScope;
  name: string;
  scope: EntityScope | null;
}): Promise<ResolvedEntity | null> {
  const normalizedName = normalizeText({ text: name });
  const aliased = await entities.aliasCandidates({ grant, normalizedAlias: normalizedName });
  const aliasMatch = pickEntity({ candidates: aliased, scope });
  if (aliasMatch !== null) return aliasMatch;
  const visible = await entities.visibleEntities({ grant });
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
  entities,
  grant,
  request,
  scope,
}: {
  entities: EntityRepository;
  grant: GrantScope;
  request: EntityRequest;
  scope: EntityScope;
}): Promise<ResolvedEntity | null> {
  const found = await Promise.all(namesOf({ request }).map((name) => resolveEntity({ entities, grant, name, scope })));
  const entity = found.find((candidate) => candidate !== null);
  return entity === undefined ? null : entity;
}

export type EnsuredEntities = { operations: WriteOperation[]; targets: Map<string, EntityTarget> };

export async function ensureEntities({
  entities,
  auditLog,
  grant,
  requests,
  domain,
  sensitivity,
  boxId,
  model,
  sourceId,
  at,
}: {
  entities: EntityRepository;
  auditLog: AuditLog;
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
  const found = await Promise.all(unique.map((request) => resolveRequest({ entities, grant, request, scope: { boxId } })));
  const operations = unique.flatMap((request, index): WriteOperation[] => {
    if (found[index] !== null) return [];
    return [
      entities.createEntityOperation({
        request,
        domain,
        sensitivity,
        boxId,
        originSourceId: sourceId,
        role: isOwnerAliasOf({ name: request.name }) ? EntityRole.Owner : EntityRole.None,
      }),
      auditLog.auditOperation({
        entry: {
          role: grant.role,
          action: Tool.Remember,
          table: AuditedTable.Entities,
          target: sourceId,
          detail: `entity created by ${model}`,
          domain,
          sensitivity,
          boxId,
          at,
        },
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
  return { operations, targets };
}

export function targetOfName({ targets, name }: { targets: Map<string, EntityTarget>; name: string }): EntityTarget {
  const target = targets.get(normalizeText({ text: name }));
  if (target === undefined) throw new Error(`Entity not resolved in this scope: ${name}`);
  return target;
}
