import {
  AuditedTable,
  EntityKind,
  EntityRole,
  isOwnerAliasOf,
  normalizeText,
  SENSITIVITY_ORDER,
  targetOfEntity,
  Tool,
  type AuditLog,
  type Domain,
  type EntityAliasMatch,
  type EntityRepository,
  type EntityRequest,
  type EntityScope,
  type EntityTarget,
  type GrantScope,
  type ResolvedEntity,
  type Sensitivity,
  type UnifiedEntityName,
  type UnifiedEntityNames,
  type WriteOperation,
} from '@akasha/core';

function preferredNameOf({ names, boxId }: { names: UnifiedEntityName[]; boxId: number | null }): UnifiedEntityName | undefined {
  const [best] = [...names].sort((left, right) => {
    const sameBoxOrder = Number(right.boxId === boxId) - Number(left.boxId === boxId);
    if (sameBoxOrder !== 0) return sameBoxOrder;
    const sensitivityOrder = SENSITIVITY_ORDER.indexOf(right.sensitivity) - SENSITIVITY_ORDER.indexOf(left.sensitivity);
    if (sensitivityOrder !== 0) return sensitivityOrder;
    return left.entityId - right.entityId;
  });
  return best;
}

export const ENTITY_NOT_FOUND_MESSAGE = 'Entity not found';

export async function resolveEntity({
  unifiedEntities,
  grant,
  name,
  scope,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  name: string;
  scope: EntityScope | null;
}): Promise<ResolvedEntity | null> {
  const names = await unifiedEntities.visibleNamesByNormalizedName({ grant, normalizedName: normalizeText({ text: name }) });
  return resolvedEntityOf({ names, scope });
}

export async function resolveReadEntity({
  unifiedEntities,
  grant,
  name,
  scope,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  name: string;
  scope: EntityScope | null;
}): Promise<ResolvedEntity | null> {
  const normalizedName = normalizeText({ text: name });
  const named = await unifiedEntities.visibleNamesByNormalizedName({ grant, normalizedName });
  const names = named.length > 0 ? named : await namesOfAliasedEntities({ unifiedEntities, grant, normalizedAlias: normalizedName });
  return resolvedEntityOf({ names, scope });
}

function resolvedEntityOf({ names, scope }: { names: UnifiedEntityName[]; scope: EntityScope | null }): ResolvedEntity | null {
  const best = preferredNameOf({ names, boxId: scope === null ? null : scope.boxId });
  if (best === undefined) return null;
  return { entityId: best.entityId, name: best.name, kind: best.kind, boxId: best.boxId };
}

async function namesOfAliasedEntities({
  unifiedEntities,
  grant,
  normalizedAlias,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  normalizedAlias: string;
}): Promise<UnifiedEntityName[]> {
  const matches = await unifiedEntities.visibleAliasMatchesByNormalizedAlias({ grant, normalizedAlias });
  const namesPerEntity = await Promise.all(matches.map(({ entityId }) => unifiedEntities.visibleNamesOf({ grant, entityId })));
  return namesPerEntity.flat();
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
    const merged: EntityRequest = {
      name: repeated.name,
      aliases: [...repeated.aliases, request.name, ...request.aliases],
      kind: repeated.kind,
    };
    return accepted.map((candidate) => (candidate === repeated ? merged : candidate));
  }, []);
}

async function resolveRequest({
  unifiedEntities,
  grant,
  request,
  scope,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  request: EntityRequest;
  scope: EntityScope;
}): Promise<ResolvedEntity | null> {
  const found = await Promise.all(namesOf({ request }).map((name) => resolveEntity({ unifiedEntities, grant, name, scope })));
  const entity = found.find((candidate) => candidate !== null);
  return entity === undefined ? null : entity;
}

async function aliasMatchesOf({
  unifiedEntities,
  grant,
  request,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  request: EntityRequest;
}): Promise<EntityAliasMatch[]> {
  const matches = await Promise.all(
    keysOf({ request }).map((normalizedAlias) => unifiedEntities.visibleAliasMatchesByNormalizedAlias({ grant, normalizedAlias })),
  );
  return matches
    .flat()
    .filter((match, index, all) => all.findIndex((other) => other.entityId === match.entityId && other.boxId === match.boxId) === index);
}

export type EnsuredEntities = { operations: WriteOperation[]; targets: Map<string, EntityTarget> };

export async function ensureEntities({
  entities,
  unifiedEntities,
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
  unifiedEntities: UnifiedEntityNames;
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
  const resolved = await Promise.all(
    unique.map(async (request) => {
      const found = await resolveRequest({ unifiedEntities, grant, request, scope: { boxId } });
      const aliasMatches = found === null ? await aliasMatchesOf({ unifiedEntities, grant, request }) : [];
      return { request, found, aliasMatches };
    }),
  );
  const operations = resolved.flatMap(({ request, found, aliasMatches }): WriteOperation[] => {
    if (found !== null) {
      return [
        attachEntityNameOperation({
          unifiedEntities,
          entityId: found.entityId,
          name: request.name,
          kind: request.kind,
          boxId,
          domain,
          sensitivity,
          originSourceId: sourceId,
          at,
        }),
      ];
    }
    return [
      entities.createEntityOperation({
        request,
        domain,
        sensitivity,
        boxId,
        originSourceId: sourceId,
        at,
        aliasMatches,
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
    resolved.flatMap(({ request, found }) => {
      const target: EntityTarget =
        found === null ? { name: request.name, reference: { name: request.name, boxId } } : targetOfEntity({ entity: found });
      return keysOf({ request }).map((key): [string, EntityTarget] => [key, target]);
    }),
  );
  return { operations, targets };
}

export function attachEntityNameOperation({
  unifiedEntities,
  entityId,
  name,
  kind,
  boxId,
  domain,
  sensitivity,
  originSourceId,
  at,
}: {
  unifiedEntities: UnifiedEntityNames;
  entityId: number;
  name: string;
  kind: EntityKind;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  originSourceId: string;
  at: string;
}): WriteOperation {
  return unifiedEntities.attachNameOperation({
    entityId,
    boxId,
    name,
    normalizedName: normalizeText({ text: name }),
    kind,
    domain,
    sensitivity,
    originSourceId,
    at,
  });
}

export function targetOfName({ targets, name }: { targets: Map<string, EntityTarget>; name: string }): EntityTarget {
  const target = targets.get(normalizeText({ text: name }));
  if (target === undefined) throw new Error(`Entity not resolved in this scope: ${name}`);
  return target;
}
