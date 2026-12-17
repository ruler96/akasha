import {
  addDays,
  boxCountsStatement,
  connectionBoxStateOf,
  OVERDUE_WINDOW_DAYS,
  rolePendingCountStatement,
  roleOpenCommitmentsStatement,
  roleProposedCountStatement,
  roleDescription,
  roleRecentFactsStatement,
  subtractDays,
  Tool,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { withinBudget } from './budget';
import { TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import type { RoleContext } from './context';
import { resultWithSource } from './envelope';
import {
  BRIEF_COMMITMENT_LIMIT,
  BRIEF_COMMITMENT_WINDOW_DAYS,
  BRIEF_FACT_LIMIT,
  BRIEF_MAX_CHARACTERS,
  BRIEF_TEXT_MAX_CHARACTERS,
} from './harness-constants';
import { todayIsoDate } from './time';

type Commitment = { owner: string; description: string; dueDate: string };
type Fact = { subject: string; predicate: string; object: string; validFrom: string };

function shortened({ text }: { text: string }): string {
  return text.slice(0, BRIEF_TEXT_MAX_CHARACTERS);
}

export function registerHarnessTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope, connection } = context;

  server.registerTool(
    Tool.Brief,
    {
      description:
        'Session start, once: open commitments due soon, recent accepted facts and items waiting for review, in this connection boxes.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const today = todayIsoDate();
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
      const enrichment = await database.first<{ count: number }>(rolePendingCountStatement({ scope }));
      const proposed = await database.first<{ facts: number; relationships: number }>(roleProposedCountStatement({ scope }));
      if (enrichment === null || proposed === null) throw new Error('Count query returned no row');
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
      const isTruncated = commitments.kept.length < commitmentRows.length || facts.kept.length < factRows.length;
      await recordRead({ context, tool: Tool.Brief, count: commitments.kept.length + facts.kept.length });
      return resultWithSource({
        tool: Tool.Brief,
        content: {
          today,
          openCommitments: commitments.kept,
          recentFacts: facts.kept,
          pending: { enrichment: enrichment.count, proposedFacts: proposed.facts, proposedRelationships: proposed.relationships },
          truncated: isTruncated,
        },
      });
    },
  );

  server.registerTool(
    Tool.Status,
    {
      description: 'Server version, role, box selection state, counts of the boxes with content and the enrichment backlog. No content.',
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
      const boxesWithContent = boxes.filter((box) => box.sources + box.facts + box.entities > 0);
      const enrichment = await database.first<{ count: number }>(rolePendingCountStatement({ scope }));
      if (enrichment === null) throw new Error('Count query returned no row');
      await recordRead({ context, tool: Tool.Status, count: boxes.length });
      return resultWithSource({
        tool: Tool.Status,
        content: {
          server: { name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION },
          role: scope.role,
          scope: roleDescription({ role: scope.role }),
          connection: { state: connectionBoxStateOf({ selection }), selection },
          boxes: boxesWithContent,
          emptyBoxCount: boxes.length - boxesWithContent.length,
          pendingEnrichment: enrichment.count,
        },
      });
    },
  );
}
