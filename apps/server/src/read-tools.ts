import {
  activeEdgeStatusesOf,
  AgentRole,
  DEFAULT_LIMIT,
  OVERDUE_WINDOW_DAYS,
  READ_SOURCES_MAX_COUNT,
  hybridSearchSources,
  vectorQueryOf,
  readingTerms,
  TERMS_MAX_COUNT,
  readSourcePage,
  readSourcePassages,
  readSourcesPassages,
  SearchKind,
  SOURCE_PAGE_MAX_CHARACTERS,
  subtractDays,
  tokenize,
  hasUnembeddedSources,
  searchRateLimitMessage,
  Tool,
  UNBOUNDED_DATE,
  VectorLegStatus,
  QUESTION_MAX_LENGTH,
  boxScopeOf,
  timelineFactStatusesOf,
  currentFactRuleOf,
  openCommitmentStatusesOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { MAX_RESULTS_LIMIT, NAME_MAX_LENGTH, SOURCE_NOT_FOUND_MESSAGE, TERM_MAX_LENGTH } from './constants';
import { type RoleContext } from './types/context.types';
import { enrichmentHintsOf } from './enrichment-hints';
import { ENTITY_NOT_FOUND_MESSAGE, resolveReadEntity } from './entities';
import { searchRetryAfterSeconds } from './search-rate-limit';
import { relationshipView } from './relationships';
import { errorResult, resultWithSource } from './envelope';
import { identifierSchema, readingQuerySchema } from './schemas';
import { todayIsoDate } from './time';
import {
  SEARCH_DESCRIPTION,
  READ_SOURCE_DESCRIPTION,
  READ_SOURCES_DESCRIPTION,
  TIMELINE_DESCRIPTION,
  PERSON_DESCRIPTION,
  OPEN_COMMITMENTS_DESCRIPTION,
} from './prompts/read-tool-descriptions.prompt';

const VECTOR_LEG_UNAVAILABLE_LOG = 'Search answered with the lexical sources only: the vector leg is unavailable';

const limitSchema = z.number().int().min(1).max(MAX_RESULTS_LIMIT).default(DEFAULT_LIMIT);

type ReadToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clientId'
  | 'clock'
  | 'splitRepository'
  | 'embedder'
  | 'embeddingBackfill'
  | 'unifiedEntityRepository'
  | 'graphReadModel'
  | 'lexicalIndex'
  | 'ownerIgnoredChunkKinds'
  | 'pause'
  | 'roleReadModel'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'stopwatch'
  | 'userLocale'
  | 'vectorCache'
  | 'vectorIndex'
>;

export function registerReadTools({ server, context }: { server: ToolServer; context: ReadToolsContext }): void {
  const { scope, roleReadModel, splitRepository } = context;

  server.registerTool(
    Tool.Search,
    {
      description: SEARCH_DESCRIPTION,
      inputSchema: z.object({
        terms: z.array(z.string().max(TERM_MAX_LENGTH)).min(1).max(TERMS_MAX_COUNT),
        question: z.string().min(1).max(QUESTION_MAX_LENGTH).optional(),
        kind: z.enum(SearchKind).optional(),
        limit: limitSchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ terms, question, kind, limit }) => {
      const words = terms.flatMap((term) => tokenize({ text: term }));
      if (words.length === 0) throw new Error('Provide at least one term with letters or numbers');
      const retryAfterSeconds = await searchRetryAfterSeconds({ clock: context.clock, auditLog: context.auditLog });
      if (retryAfterSeconds !== null) return errorResult({ message: searchRateLimitMessage({ retryAfterSeconds }) });
      const outcome = await hybridSearchSources({
        lexicalIndex: context.lexicalIndex,
        vectorIndex: context.vectorIndex,
        stopwatch: context.stopwatch,
        terms: words,
        vectorQuery: vectorQueryOf({ question, terms }),
        kind,
        boxScope: boxScopeOf({ scope }),
        limit,
        embedder: context.embedder,
        cache: context.vectorCache,
        clock: context.clock,
        pause: context.pause,
      });
      if (await hasUnembeddedSources({ clock: context.clock, embeddings: context.embeddingBackfill }))
        await context.scheduleSourceVectors();
      if (outcome.vectorLeg === VectorLegStatus.Unavailable) console.error(VECTOR_LEG_UNAVAILABLE_LOG);
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Search,
        count: outcome.sources.length,
      });
      const { timings, ...outcomeWithoutTimings } = outcome;
      const visibleOutcome = scope.role === AgentRole.Owner ? outcome : outcomeWithoutTimings;
      const enrichmentHints = await enrichmentHintsOf({
        roleReadModel,
        scope,
        sourceIds: outcome.sources.map((source) => source.sourceId),
      });
      return resultWithSource({ tool: Tool.Search, content: { ...visibleOutcome, enrichmentHints } });
    },
  );

  server.registerTool(
    Tool.ReadSource,
    {
      description: READ_SOURCE_DESCRIPTION,
      inputSchema: z.object({
        sourceId: identifierSchema,
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(SOURCE_PAGE_MAX_CHARACTERS).default(SOURCE_PAGE_MAX_CHARACTERS),
        query: readingQuerySchema.optional(),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ sourceId, offset, limit, query }) => {
      const reading =
        query === undefined
          ? await readSourcePage({ splitRepository, roleReadModel, scope, sourceId, offset, limit })
          : await readSourcePassages({ splitRepository, roleReadModel, scope, sourceId, terms: readingTerms({ query }) });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.ReadSource,
        count: reading === null ? 0 : 1,
      });
      if (reading === null) return errorResult({ message: SOURCE_NOT_FOUND_MESSAGE });
      const enrichmentHints = await enrichmentHintsOf({ roleReadModel, scope, sourceIds: [reading.sourceId] });
      return resultWithSource({ tool: Tool.ReadSource, content: { ...reading, enrichmentHints } });
    },
  );

  server.registerTool(
    Tool.ReadSources,
    {
      description: READ_SOURCES_DESCRIPTION,
      inputSchema: z.object({
        sourceIds: z.array(identifierSchema).min(1).max(READ_SOURCES_MAX_COUNT),
        query: readingQuerySchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ sourceIds, query }) => {
      const terms = readingTerms({ query });
      const entries = await readSourcesPassages({ splitRepository, roleReadModel, scope, sourceIds, terms });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.ReadSources,
        count: entries.filter(({ reading }) => reading !== null).length,
      });
      const sources = entries.map(({ sourceId, reading }) => (reading === null ? { sourceId, error: SOURCE_NOT_FOUND_MESSAGE } : reading));
      const readIds = entries.flatMap(({ sourceId, reading }) => (reading === null ? [] : [sourceId]));
      const enrichmentHints = await enrichmentHintsOf({ roleReadModel, scope, sourceIds: readIds });
      return resultWithSource({ tool: Tool.ReadSources, content: { terms, sources, enrichmentHints } });
    },
  );

  server.registerTool(
    Tool.Timeline,
    {
      description: TIMELINE_DESCRIPTION,
      inputSchema: z.object({
        entity: z.string().min(1).max(NAME_MAX_LENGTH),
        limit: limitSchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ entity, limit }) => {
      const found = await resolveReadEntity({ unifiedEntities: context.unifiedEntityRepository, grant: scope, name: entity, scope: null });
      const records =
        found === null
          ? []
          : await roleReadModel.timeline({
              boxScope: boxScopeOf({ scope }),
              entityId: found.entityId,
              factStatuses: timelineFactStatusesOf(),
              limit,
            });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Timeline,
        count: records.length,
      });
      return resultWithSource({ tool: Tool.Timeline, content: { entity: found, facts: records } });
    },
  );

  server.registerTool(
    Tool.Person,
    {
      description: PERSON_DESCRIPTION,
      inputSchema: z.object({
        name: z.string().min(1).max(NAME_MAX_LENGTH),
        limit: limitSchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ name, limit }) => {
      const found = await resolveReadEntity({ unifiedEntities: context.unifiedEntityRepository, grant: scope, name, scope: null });
      if (found === null) {
        await recordRead({
          auditLog: context.auditLog,
          scope: context.scope,
          clientId: context.clientId,
          clock: context.clock,
          tool: Tool.Person,
          count: 0,
        });
        return errorResult({ message: ENTITY_NOT_FOUND_MESSAGE });
      }
      const boxSlugs = (await context.boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope }) }))
        .filter((box) => box.id === found.boxId)
        .map((box) => box.slug);
      const currentFacts = await roleReadModel.currentFacts({
        boxScope: boxScopeOf({ scope }),
        entityId: found.entityId,
        rule: currentFactRuleOf(),
        limit,
      });
      const openCommitments = await roleReadModel.openCommitments({
        boxScope: boxScopeOf({ scope }),
        entityId: found.entityId,
        from: subtractDays({
          iso: todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone }),
          days: OVERDUE_WINDOW_DAYS,
        }),
        until: UNBOUNDED_DATE,
        commitmentStatuses: openCommitmentStatusesOf(),
        limit,
      });
      const edges = await context.graphReadModel.neighborEdges({
        entityId: found.entityId,
        boxId: found.boxId,
        asOf: todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone }),
        limit,
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: await context.ownerIgnoredChunkKinds.current() }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      });
      const relationships = edges.map((edge) => relationshipView({ edge, viewpointEntityId: found.entityId }));
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Person,
        count: currentFacts.length + openCommitments.length + relationships.length,
      });
      return resultWithSource({
        tool: Tool.Person,
        content: { entity: { ...found, boxSlugs }, currentFacts, openCommitments, relationships },
      });
    },
  );

  server.registerTool(
    Tool.OpenCommitments,
    {
      description: OPEN_COMMITMENTS_DESCRIPTION,
      inputSchema: z.object({
        entity: z.string().min(1).max(NAME_MAX_LENGTH).optional(),
        until: z.iso.date().optional(),
        limit: limitSchema,
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ entity, until, limit }) => {
      const found =
        entity === undefined
          ? undefined
          : await resolveReadEntity({ unifiedEntities: context.unifiedEntityRepository, grant: scope, name: entity, scope: null });
      const isEntityOutOfScope = entity !== undefined && found === null;
      const records = isEntityOutOfScope
        ? []
        : await roleReadModel.openCommitments({
            boxScope: boxScopeOf({ scope }),
            entityId: found?.entityId,
            from: subtractDays({
              iso: todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone }),
              days: OVERDUE_WINDOW_DAYS,
            }),
            until: until === undefined ? UNBOUNDED_DATE : until,
            commitmentStatuses: openCommitmentStatusesOf(),
            limit,
          });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.OpenCommitments,
        count: records.length,
      });
      return resultWithSource({ tool: Tool.OpenCommitments, content: records });
    },
  );
}
