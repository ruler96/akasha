import {
  addDays,
  AgentRole,
  boxCountsStatement,
  localDayOf,
  nextLocalMidnightMilliseconds,
  EMBEDDING_SPEND_CAP_REASON,
  unembeddedSourceCount,
  type SqlDatabase,
  handoffSummaryStatement,
  visibleHandoffsStatement,
  type HandoffRecord,
  type HandoffSummary,
  type BoxRecord,
  connectionBoxStateOf,
  OVERDUE_WINDOW_DAYS,
  rolePendingCountStatement,
  roleOpenCommitmentsStatement,
  roleProposedCountStatement,
  roleDescription,
  roleRecentFactsStatement,
  roleRecentSourcesStatement,
  visibleBoxesStatement,
  subtractDays,
  DEFAULT_LOCALE,
  notImportedCountStatement,
  notImportedPageStatement,
  type NotImportedRow,
  Tool,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { withinBudget } from './budget';
import { HANDOFF_NO_CURSOR, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import type { RoleContext } from './context';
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
import { notImportedBriefLineOf, notImportedLiveSinceOf } from './not-imported';
import { instantOf, todayIsoDate } from './time';

type Commitment = { owner: string; description: string; dueDate: string };
type Fact = { subject: string; predicate: string; object: string; validFrom: string };
type RecentSourceRow = { title: string; occurredAt: string | null; ingestedAt: string };
type BoxCount = { slug: string; domain: string; sensitivity: string; sources: number; facts: number; entities: number };

function shortened({ text }: { text: string }): string {
  return text.slice(0, BRIEF_TEXT_MAX_CHARACTERS);
}

async function vectorBackfillOf({ context, database }: { context: RoleContext; database: SqlDatabase }) {
  const pendingSources = await unembeddedSourceCount({ database });
  const { ledger, provider, capUsd, clock, timeZone } = context.embeddingSpend;
  const spentTodayUsd = await ledger.spentOn({ provider, day: localDayOf({ milliseconds: clock.now(), timeZone }) });
  const reason = pendingSources > 0 && spentTodayUsd >= capUsd ? EMBEDDING_SPEND_CAP_REASON : null;
  const resetsAt = new Date(nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone })).toISOString();
  return { pendingSources, spentTodayUsd, capUsd, reason, resetsAt };
}

export function registerHarnessTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope, connection } = context;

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
      const commitmentRows = await database.all<Commitment>(
        roleOpenCommitmentsStatement({
          scope,
          entityId: undefined,
          from: subtractDays({ iso: today, days: OVERDUE_WINDOW_DAYS }),
          until: addDays({ iso: today, days: BRIEF_COMMITMENT_WINDOW_DAYS }),
          limit: BRIEF_COMMITMENT_LIMIT,
        }),
      );
      const factRows = await database.all<Fact>(roleRecentFactsStatement({ scope, limit: BRIEF_FACT_LIMIT }));
      const boxRows = await database.all<BoxCount>(boxCountsStatement({ scope }));
      const visibleBoxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope }));
      const enrichment = await database.first<{ count: number }>(rolePendingCountStatement({ scope }));
      const proposed = await database.first<{ facts: number; relationships: number }>(roleProposedCountStatement({ scope }));
      const handoffSince = handoffLiveSinceOf({ clock: context.clock });
      const handoffSummary = await database.first<HandoffSummary>(handoffSummaryStatement({ scope, since: handoffSince }));
      const newestRow = (
        await database.all<HandoffRecord>(visibleHandoffsStatement({ scope, beforeId: HANDOFF_NO_CURSOR, limit: 1, since: handoffSince }))
      ).at(0);
      const notImportedSince = notImportedLiveSinceOf({ clock: context.clock });
      const notImportedCounted = await database.first<{ count: number }>(notImportedCountStatement({ scope, since: notImportedSince }));
      const newestNotImportedRow = (
        await database.all<NotImportedRow>(notImportedPageStatement({ scope, since: notImportedSince, limit: 1, offset: 0 }))
      ).at(0);
      if (enrichment === null || proposed === null || handoffSummary === null || notImportedCounted === null)
        throw new Error('Count query returned no row');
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
            (await database.all<RecentSourceRow>(roleRecentSourcesStatement({ scope, boxId: box.id, limit: BRIEF_SOURCES_PER_BOX }))).map(
              (row) => ({ box: box.slug, ...row }),
            ),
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
      await recordRead({ context, tool: Tool.Brief, count: commitments.kept.length + facts.kept.length + sources.kept.length });
      return resultWithSource({
        tool: Tool.Brief,
        content: {
          today,
          openCommitments: commitments.kept,
          recentFacts: facts.kept,
          recentSources: sources.kept,
          boxes: boxes.kept,
          pending: { enrichment: enrichment.count, proposedFacts: proposed.facts, proposedRelationships: proposed.relationships },
          handoffs: {
            open: handoffSummary.open,
            newest: newestHandoff,
            line: handoffBriefLineOf({ newest: newestHandoff, now: instantOf({ clock: context.clock }) }),
          },
          notImported: notImportedCounted.count,
          notImportedLine: notImportedBriefLineOf({ count: notImportedCounted.count, newest: newestNotImported }),
          enrichment: enrichmentBriefLineOf({ pending: enrichment.count }),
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
      const boxes = await database.all<{
        slug: string;
        domain: string;
        sensitivity: string;
        sources: number;
        facts: number;
        entities: number;
      }>(boxCountsStatement({ scope }));
      const enrichment = await database.first<{ count: number }>(rolePendingCountStatement({ scope }));
      if (enrichment === null) throw new Error('Count query returned no row');
      const vectorBackfill = await vectorBackfillOf({ context, database });
      await recordRead({ context, tool: Tool.Status, count: boxes.length });
      return resultWithSource({
        tool: Tool.Status,
        content: {
          server: { name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION },
          role: scope.role,
          scope: roleDescription({ role: scope.role }),
          connection: { state: connectionBoxStateOf({ selection }), selection },
          boxes,
          pendingEnrichment: enrichment.count,
          ...(scope.role === AgentRole.Owner ? { vectorBackfill } : {}),
        },
      });
    },
  );
}
