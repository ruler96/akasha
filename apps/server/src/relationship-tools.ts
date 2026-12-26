import {
  activeEdgeStatusesOf,
  boxSlugSchema,
  DEFAULT_LIMIT,
  RelationKind,
  Tool,
  type ResolvedEntity,
  boxScopeOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { BOX_NOT_FOUND_MESSAGE } from './boxes';
import { DEFAULT_PATH_DEPTH, MAX_PATH_DEPTH, MAX_RESULTS_LIMIT, NAME_MAX_LENGTH } from './constants';
import { type RoleContext } from './types/context.types';
import { ENTITY_NOT_FOUND_MESSAGE, resolveReadEntity } from './entities';
import { errorResult, resultWithSource } from './envelope';
import { relationshipView } from './relationships';
import { todayIsoDate } from './time';

const PATH_RESULT_LIMIT = 1;
const TRAIL_SEPARATOR = ',';

const limitSchema = z.number().int().min(1).max(MAX_RESULTS_LIMIT).default(DEFAULT_LIMIT);
const nameSchema = z.string().min(1).max(NAME_MAX_LENGTH);

function edgeIdsOf({ trail }: { trail: string }): number[] {
  return trail
    .split(TRAIL_SEPARATOR)
    .filter((id) => id !== '')
    .map(Number);
}

type RelationshipToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clientId'
  | 'clock'
  | 'database'
  | 'unifiedEntityRepository'
  | 'graphReadModel'
  | 'ownerIgnoredChunkKinds'
  | 'scope'
  | 'userLocale'
>;

export function registerRelationshipTools({ server, context }: { server: ToolServer; context: RelationshipToolsContext }): void {
  const { database, scope, graphReadModel, boxRepository, ownerIgnoredChunkKinds } = context;

  async function locatedEntity({
    boxSlug,
    name,
  }: {
    boxSlug: string | undefined;
    name: string;
  }): Promise<{ boxId: number | null; entity: ResolvedEntity | null } | null> {
    if (boxSlug === undefined) {
      return {
        boxId: null,
        entity: await resolveReadEntity({ unifiedEntities: context.unifiedEntityRepository, grant: scope, name, scope: null }),
      };
    }
    return entityInBox({ boxSlug, name });
  }

  async function entityInBox({
    boxSlug,
    name,
  }: {
    boxSlug: string;
    name: string;
  }): Promise<{ boxId: number; entity: ResolvedEntity | null } | null> {
    const box = await boxRepository.visibleBoxBySlug({ boxScope: boxScopeOf({ scope }), slug: boxSlug });
    if (box === null) return null;
    return {
      boxId: box.id,
      entity: await resolveReadEntity({ unifiedEntities: context.unifiedEntityRepository, grant: scope, name, scope: { boxId: box.id } }),
    };
  }

  server.registerTool(
    Tool.Neighbors,
    {
      description:
        'Lists the accepted relationships of an entity, current or as of a date: relation, direction, the other entity and validity. Without a box it reads every box the connection can see.',
      inputSchema: z.object({
        box: boxSlugSchema.optional(),
        entity: nameSchema,
        relation: z.enum(RelationKind).optional(),
        asOf: z.iso.date().optional(),
        limit: limitSchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ box, entity, relation, asOf, limit }) => {
      const located = await locatedEntity({ boxSlug: box, name: entity });
      if (located === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const { boxId, entity: found } = located;
      if (found === null) return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      const ignoredChunkKinds = await ownerIgnoredChunkKinds.current();
      const edges = await graphReadModel.neighborEdges({
        entityId: found.entityId,
        boxId,
        asOf: asOf === undefined ? todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone }) : asOf,
        relation,
        limit,
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Neighbors,
        count: edges.length,
      });
      const neighbors = edges.map((edge) => relationshipView({ edge, viewpointEntityId: found.entityId }));
      return resultWithSource({ tool: Tool.Neighbors, content: { entity: found, neighbors } });
    },
  );

  server.registerTool(
    Tool.Path,
    {
      description:
        'Finds the shortest chain of accepted, current relationships between two entities of one box. The walk never leaves the box.',
      inputSchema: z.object({
        box: boxSlugSchema,
        from: nameSchema,
        to: nameSchema,
        maxDepth: z.number().int().min(1).max(MAX_PATH_DEPTH).default(DEFAULT_PATH_DEPTH),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ box, from, to, maxDepth }) => {
      const origin = await entityInBox({ boxSlug: box, name: from });
      if (origin === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const target = await entityInBox({ boxSlug: box, name: to });
      if (origin.entity === null || target === null || target.entity === null) {
        await recordRead({
          auditLog: context.auditLog,
          scope: context.scope,
          clientId: context.clientId,
          clock: context.clock,
          tool: Tool.Path,
          count: 0,
        });
        return resultWithSource({ tool: Tool.Path, content: { found: false, from: origin.entity, hops: [] } });
      }
      const start = origin.entity;
      const reached = await graphReadModel.reachedPath({
        entityId: start.entityId,
        depth: maxDepth,
        limit: PATH_RESULT_LIMIT,
        boxId: origin.boxId,
        asOf: todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone }),
        targetEntityId: target.entity.entityId,
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: await ownerIgnoredChunkKinds.current() }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      });
      if (reached === null) {
        await recordRead({
          auditLog: context.auditLog,
          scope: context.scope,
          clientId: context.clientId,
          clock: context.clock,
          tool: Tool.Path,
          count: 0,
        });
        return resultWithSource({ tool: Tool.Path, content: { found: false, from: start, hops: [] } });
      }
      const edgeIds = edgeIdsOf({ trail: reached.edgeTrail });
      const edges = await graphReadModel.edgesByIds({
        edgeIds,
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: await ownerIgnoredChunkKinds.current() }),
      });
      const { hops } = edgeIds.reduce<{ current: number; hops: ReturnType<typeof relationshipView>[] }>(
        (walked, edgeId) => {
          const edge = edges.find((candidate) => candidate.id === edgeId);
          if (edge === undefined) throw new Error(`Edge missing from the walked path: ${edgeId}`);
          const next = edge.fromEntityId === walked.current ? edge.toEntityId : edge.fromEntityId;
          return { current: next, hops: [...walked.hops, relationshipView({ edge, viewpointEntityId: walked.current })] };
        },
        { current: start.entityId, hops: [] },
      );
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Path,
        count: hops.length,
      });
      return resultWithSource({ tool: Tool.Path, content: { found: true, from: start, hops } });
    },
  );

  server.registerTool(
    Tool.RelationshipTimeline,
    {
      description:
        'Lists every relationship between two entities, accepted and proposed, with its dates. Without a box it reads every box the connection can see.',
      inputSchema: z.object({ box: boxSlugSchema.optional(), entity: nameSchema, other: nameSchema, limit: limitSchema }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ box, entity, other, limit }) => {
      const first = await locatedEntity({ boxSlug: box, name: entity });
      if (first === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const second = await locatedEntity({ boxSlug: box, name: other });
      if (second === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      if (first.entity === null || second.entity === null) return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      const viewpointEntityId = first.entity.entityId;
      const edges = await graphReadModel.edgesBetween({
        entityId: viewpointEntityId,
        otherEntityId: second.entity.entityId,
        boxId: first.boxId,
        limit,
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: await ownerIgnoredChunkKinds.current() }),
      });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.RelationshipTimeline,
        count: edges.length,
      });
      const relationships = edges.map((edge) => relationshipView({ edge, viewpointEntityId }));
      return resultWithSource({ tool: Tool.RelationshipTimeline, content: { entity: first.entity, relationships } });
    },
  );

  server.registerTool(
    Tool.IdentityOf,
    {
      description:
        'Lists the entities in other boxes that the owner confirmed are the same real person, only those whose box this connection also sees.',
      inputSchema: z.object({ box: boxSlugSchema, entity: nameSchema }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ box, entity }) => {
      const located = await entityInBox({ boxSlug: box, name: entity });
      if (located === null) return errorResult({ message: BOX_NOT_FOUND_MESSAGE });
      const { entity: found } = located;
      const sameAs =
        found === null ? [] : await graphReadModel.identityLinksOf({ entityId: found.entityId, boxScope: boxScopeOf({ scope }) });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.IdentityOf,
        count: sameAs.length,
      });
      return resultWithSource({
        tool: Tool.IdentityOf,
        content: { entity: found, sameAs: sameAs.map((link) => ({ name: link.name, box: link.box })) },
      });
    },
  );
}
