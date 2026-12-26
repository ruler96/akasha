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
  CandidateReason,
  EXACT_NAME_MIN_TOKENS,
  SINGLE_TOKEN_COUNT,
  type EntityAliasMatch,
  type MergeCandidateMatch,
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
  boxScopeOf,
} from '@akasha/core';
import type { NameDecision, EnsuredEntities } from './types/entities.types';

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
  const names = await unifiedEntities.visibleNamesByNormalizedName({
    boxScope: boxScopeOf({ scope: grant }),
    normalizedName: normalizeText({ text: name }),
  });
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
  const named = await unifiedEntities.visibleNamesByNormalizedName({ boxScope: boxScopeOf({ scope: grant }), normalizedName });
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
  const matches = await unifiedEntities.visibleAliasMatchesByNormalizedAlias({ boxScope: boxScopeOf({ scope: grant }), normalizedAlias });
  const namesPerEntity = await Promise.all(
    matches.map(({ entityId }) => unifiedEntities.visibleNamesOf({ boxScope: boxScopeOf({ scope: grant }), entityId })),
  );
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

function tokenCountOf({ name }: { name: string }): number {
  return normalizeText({ text: name }).split(' ').length;
}

function isExactFullNameOf({ request }: { request: EntityRequest }): boolean {
  return request.kind === EntityKind.Person && tokenCountOf({ name: request.name }) >= EXACT_NAME_MIN_TOKENS;
}

function mergeReasonOf({ request }: { request: EntityRequest }): CandidateReason {
  if (request.kind !== EntityKind.Person) return CandidateReason.Organization;
  if (tokenCountOf({ name: request.name }) === SINGLE_TOKEN_COUNT) return CandidateReason.SingleTokenName;
  return CandidateReason.Ambiguous;
}

export async function visibleNamesOf({
  unifiedEntities,
  grant,
  request,
}: {
  unifiedEntities: UnifiedEntityNames;
  grant: GrantScope;
  request: EntityRequest;
}): Promise<UnifiedEntityName[]> {
  const matches = await Promise.all(
    keysOf({ request }).map((normalizedName) =>
      unifiedEntities.visibleNamesByNormalizedName({ boxScope: boxScopeOf({ scope: grant }), normalizedName }),
    ),
  );
  return matches.flat();
}

export function nameDecisionOf({
  request,
  boxId,
  names,
}: {
  request: EntityRequest;
  boxId: number;
  names: UnifiedEntityName[];
}): NameDecision {
  const sameBox = preferredNameOf({ names: names.filter((name) => name.boxId === boxId), boxId });
  if (sameBox !== undefined) return { entity: sameBox, mergeCandidates: [] };
  const others = names.filter((name, index) => names.findIndex((other) => other.entityId === name.entityId) === index);
  const [onlyMatch] = others;
  if (others.length === 1 && onlyMatch !== undefined && isExactFullNameOf({ request })) return { entity: onlyMatch, mergeCandidates: [] };
  return {
    entity: null,
    mergeCandidates: others.map((name) => ({ entityId: name.entityId, boxId: name.boxId, reason: mergeReasonOf({ request }) })),
  };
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
    keysOf({ request }).map((normalizedAlias) =>
      unifiedEntities.visibleAliasMatchesByNormalizedAlias({ boxScope: boxScopeOf({ scope: grant }), normalizedAlias }),
    ),
  );
  return matches
    .flat()
    .filter((match, index, all) => all.findIndex((other) => other.entityId === match.entityId && other.boxId === match.boxId) === index);
}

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
      const names = await visibleNamesOf({ unifiedEntities, grant, request });
      const decision = nameDecisionOf({ request, boxId, names });
      const aliasCandidates = decision.entity === null ? await aliasMatchesOf({ unifiedEntities, grant, request }) : [];
      const aliasMergeCandidates = aliasCandidates.map((match) => ({ ...match, reason: CandidateReason.AliasOnly }));
      return { request, entity: decision.entity, mergeCandidates: [...decision.mergeCandidates, ...aliasMergeCandidates] };
    }),
  );
  const operations = resolved.flatMap(({ request, entity, mergeCandidates }): WriteOperation[] => {
    if (entity !== null) {
      return [
        attachEntityNameOperation({
          unifiedEntities,
          entityId: entity.entityId,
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
        mergeCandidates,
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
    resolved.flatMap(({ request, entity }) => {
      const target: EntityTarget =
        entity === null ? { name: request.name, reference: { name: request.name, boxId } } : targetOfEntity({ entity });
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
