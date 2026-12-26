import {
  addDays,
  AgentRole,
  boxScopeOf,
  localDayOf,
  nextLocalMidnightMilliseconds,
  EMBEDDING_SPEND_CAP_REASON,
  unembeddedSourceCount,
  type SqlDatabase,
  connectionBoxStateOf,
  OVERDUE_WINDOW_DAYS,
  roleDescription,
  subtractDays,
  DEFAULT_LOCALE,
  Tool,
  openCommitmentStatusesOf,
  enrichmentEligibilityOf,
  sourceEligibilityOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { withinBudget } from './budget';
import { HANDOFF_NO_CURSOR, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import { type RoleContext } from './types/context.types';
import { resultWithSource } from './envelope';
import { enrichmentBriefLineOf } from './enrichment-hints';
import {
  BRIEF_COMMITMENT_LIMIT,
  BRIEF_COMMITMENT_WINDOW_DAYS,
  BRIEF_FACT_LIMIT,
  BRIEF_MAX_CHARACTERS,
  BRIEF_RECENT_SOURCES_LIMIT,
  BRIEF_SOURCES_PER_BOX,
  BRIEF_TEXT_MAX_CHARACTERS,
} from './harness-constants';
import { handoffBriefLineOf, handoffLiveSinceOf } from './handoffs';
import { sweepExpiredAttachmentsOf } from './handoff-attachments';
import { notImportedBriefLineOf, notImportedLiveSinceOf } from './not-imported';
import { instantOf, todayIsoDate } from './time';

function shortened({ text }: { text: string }): string {
  return text.slice(0, BRIEF_TEXT_MAX_CHARACTERS);
}

async function handoffAttachmentBytesOf({
  context,
}: {
  context: Pick<RoleContext, 'clock' | 'handoffAttachmentBlobs' | 'handoffAttachmentRepository' | 'scope' | 'unitOfWork'>;
}): Promise<number> {
  const since = handoffLiveSinceOf({ clock: context.clock });
  await sweepExpiredAttachmentsOf({
    repository: context.handoffAttachmentRepository,
    blobs: context.handoffAttachmentBlobs,
    unitOfWork: context.unitOfWork,
    since,
  });
  return context.handoffAttachmentRepository.openBytes({ boxScope: boxScopeOf({ scope: context.scope }), since });
}

async function vectorBackfillOf({ context }: { context: Pick<RoleContext, 'embeddingBackfill' | 'embeddingSpend' | 'ownerTimeZone'> }) {
  const pendingSources = await unembeddedSourceCount({ embeddings: context.embeddingBackfill });
  const { ledger, provider, capUsd, clock } = context.embeddingSpend;
  const timeZone = await context.ownerTimeZone.current();
  const spentTodayUsd = await ledger.spentOn({ provider, day: localDayOf({ milliseconds: clock.now(), timeZone }) });
  const reason = pendingSources > 0 && spentTodayUsd >= capUsd ? EMBEDDING_SPEND_CAP_REASON : null;
  const resetsAt = new Date(nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone })).toISOString();
  return { pendingSources, spentTodayUsd, capUsd, reason, resetsAt };
}

type HarnessToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clientId'
  | 'clock'
  | 'connection'
  | 'database'
  | 'embeddingBackfill'
  | 'embeddingSpend'
  | 'handoffAttachmentBlobs'
  | 'handoffAttachmentRepository'
  | 'handoffRepository'
  | 'harnessReadModel'
  | 'notImportedRepository'
  | 'ownerLanguage'
  | 'ownerEdgeCeiling'
  | 'ownerIgnoredChunkKinds'
  | 'ownerRelationshipReview'
  | 'ownerTimeZone'
  | 'unitOfWork'
  | 'roleReadModel'
  | 'scope'
  | 'userLocale'
>;

export function registerHarnessTools({ server, context }: { server: ToolServer; context: HarnessToolsContext }): void {
  const {
    database,
    scope,
    connection,
    handoffRepository,
    handoffAttachmentBlobs,
    handoffAttachmentRepository,
    harnessReadModel,
    roleReadModel,
    notImportedRepository,
    boxRepository,
  } = context;

  server.registerTool(
    Tool.Brief,
    {
      description:
        'Compact state for the start of a session: open commitments due soon, the most recent accepted facts, the most recent sources per box, the counts per box and how many items wait for review or enrichment, inside the boxes of this connection. Call it once at the start.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const today = todayIsoDate({ clock: context.clock, timeZone: context.userLocale.timeZone });
      const commitmentRows = await roleReadModel.openCommitments({
        boxScope: boxScopeOf({ scope }),
        entityId: undefined,
        from: subtractDays({ iso: today, days: OVERDUE_WINDOW_DAYS }),
        until: addDays({ iso: today, days: BRIEF_COMMITMENT_WINDOW_DAYS }),
        commitmentStatuses: openCommitmentStatusesOf(),
        limit: BRIEF_COMMITMENT_LIMIT,
      });
      const factRows = await harnessReadModel.recentFacts({ boxScope: boxScopeOf({ scope }), limit: BRIEF_FACT_LIMIT });
      const boxRows = await harnessReadModel.boxCounts({ boxScope: boxScopeOf({ scope }) });
      const visibleBoxes = await boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope }) });
      const pendingEnrichment = await harnessReadModel.pendingEnrichmentCount({
        boxScope: boxScopeOf({ scope }),
        eligibility: enrichmentEligibilityOf(),
      });
      const proposed = await harnessReadModel.proposedCounts({
        boxScope: boxScopeOf({ scope }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: await context.ownerIgnoredChunkKinds.current() }),
      });
      const handoffSince = handoffLiveSinceOf({ clock: context.clock });
      const openHandoffCount = await handoffRepository.openHandoffCount({ boxScope: boxScopeOf({ scope }), since: handoffSince });
      const newestRow = (
        await handoffRepository.visibleHandoffs({
          boxScope: boxScopeOf({ scope }),
          beforeId: HANDOFF_NO_CURSOR,
          limit: 1,
          since: handoffSince,
        })
      ).at(0);
      const notImportedSince = notImportedLiveSinceOf({ clock: context.clock });
      const notImportedTotal = await notImportedRepository.notImportedCount({ boxScope: boxScopeOf({ scope }), since: notImportedSince });
      const newestNotImportedRow = (
        await notImportedRepository.notImportedPage({ boxScope: boxScopeOf({ scope }), since: notImportedSince, limit: 1, offset: 0 })
      ).at(0);
      const newestNotImported =
        newestNotImportedRow === undefined ? null : { box: newestNotImportedRow.box, reason: newestNotImportedRow.reason };
      const newestHandoff =
        newestRow === undefined
          ? null
          : { title: shortened({ text: newestRow.title }), model: newestRow.model, createdAt: newestRow.createdAt };
      const commitments = withinBudget({
        items: commitmentRows.map((row) => ({ owner: row.owner, description: shortened({ text: row.description }), dueDate: row.dueDate })),
        budget: BRIEF_MAX_CHARACTERS,
      });
      const facts = withinBudget({
        items: factRows.map((row) => ({
          subject: row.subject,
          predicate: row.predicate,
          object: shortened({ text: row.object }),
          validFrom: row.validFrom,
        })),
        budget: BRIEF_MAX_CHARACTERS - commitments.used,
      });
      const sourceRows = (
        await Promise.all(
          visibleBoxes.map(async (box) =>
            (
              await roleReadModel.recentSources({
                boxScope: boxScopeOf({ scope }),
                boxId: box.id,
                sourceEligibility: sourceEligibilityOf(),
                limit: BRIEF_SOURCES_PER_BOX,
              })
            ).map((row) => ({
              box: box.slug,
              ...row,
            })),
          ),
        )
      ).flat();
      const newestSourceRows = [...sourceRows].sort((first, second) => second.ingestedAt.localeCompare(first.ingestedAt, DEFAULT_LOCALE));
      const sources = withinBudget({
        items: newestSourceRows
          .slice(0, BRIEF_RECENT_SOURCES_LIMIT)
          .map((row) => ({ box: row.box, title: shortened({ text: row.title }), occurredAt: row.occurredAt })),
        budget: BRIEF_MAX_CHARACTERS - commitments.used - facts.used,
      });
      const boxes = withinBudget({
        items: boxRows.filter((row) => row.sources > 0).map((row) => ({ box: row.slug, sources: row.sources, facts: row.facts })),
        budget: BRIEF_MAX_CHARACTERS - commitments.used - facts.used - sources.used,
      });
      const isTruncated =
        commitments.kept.length < commitmentRows.length ||
        facts.kept.length < factRows.length ||
        boxes.kept.length < boxRows.filter((row) => row.sources > 0).length ||
        sources.kept.length < sourceRows.length;
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Brief,
        count: commitments.kept.length + facts.kept.length + sources.kept.length,
      });
      return resultWithSource({
        tool: Tool.Brief,
        content: {
          today,
          openCommitments: commitments.kept,
          recentFacts: facts.kept,
          recentSources: sources.kept,
          boxes: boxes.kept,
          relationshipReviewMode: await context.ownerRelationshipReview.current(),
          pending: {
            enrichment: pendingEnrichment,
            proposedFacts: proposed.facts,
            proposedRelationships: proposed.relationships,
            automaticRelationships: proposed.automaticRelationships,
          },
          handoffs: {
            open: openHandoffCount,
            newest: newestHandoff,
            line: handoffBriefLineOf({ newest: newestHandoff, now: instantOf({ clock: context.clock }) }),
          },
          notImported: notImportedTotal,
          notImportedLine: notImportedBriefLineOf({ count: notImportedTotal, newest: newestNotImported }),
          enrichment: enrichmentBriefLineOf({ pending: pendingEnrichment }),
          truncated: isTruncated,
        },
      });
    },
  );

  server.registerTool(
    Tool.Status,
    {
      description:
        'Server version, the role of this connection, its box selection state, the counts per visible box and how many items wait for enrichment. No content.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const selection = await connection.selection();
      const boxes = await harnessReadModel.boxCounts({ boxScope: boxScopeOf({ scope }) });
      const pendingEnrichment = await harnessReadModel.pendingEnrichmentCount({
        boxScope: boxScopeOf({ scope }),
        eligibility: enrichmentEligibilityOf(),
      });
      const vectorBackfill = await vectorBackfillOf({ context });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.Status,
        count: boxes.length,
      });
      return resultWithSource({
        tool: Tool.Status,
        content: {
          server: { name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION },
          role: scope.role,
          scope: roleDescription({ role: scope.role }),
          connection: { state: connectionBoxStateOf({ selection }), selection },
          boxes,
          pendingEnrichment,
          userLocale: context.userLocale,
          handoffAttachmentBytes: await handoffAttachmentBytesOf({ context }),
          ...(scope.role === AgentRole.Owner
            ? {
                vectorBackfill,
                language: context.ownerLanguage,
                edgeExtractionCeiling: await context.ownerEdgeCeiling.current(),
                ignoredChunkKinds: await context.ownerIgnoredChunkKinds.current(),
              }
            : {}),
        },
      });
    },
  );
}
