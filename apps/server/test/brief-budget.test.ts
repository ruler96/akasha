import { createHash } from 'node:crypto';
import {
  AgentRole,
  DATABASE_FALSE,
  Domain,
  MediaType,
  segmentsOf,
  Sensitivity,
  Tool,
  type SqlDatabase,
  type SqlStatement,
  type WriteOperation,
} from '@akasha/core';
import { sqlIntakeRepository, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { BRIEF_MAX_CHARACTERS, BRIEF_RECENT_SOURCES_LIMIT } from '../src/harness-constants';
import { withBrain } from './adapters/brain';
import { callTool, obtainToken, toolContent } from './client';
import { primaryOwner } from './owners';

type Brief = {
  recentSources: { box: string; title: string; occurredAt: string }[];
  boxes: { box: string; sources: number; facts: number }[];
  truncated: boolean;
};

const BATCH_BOX_COUNT = 40;
const SOURCES_PER_BOX = 60;
const CHUNK_OPERATION_COUNT = 300;
const BASE_INSTANT = Date.parse('2030-01-01T00:00:00.000Z');
const MINUTE_MS = 60_000;
const SEED_MODEL = 'seed';
const BATCH_SLUG_PREFIX = 'work-batch-';
const LONG_TIMEOUT_MS = 120_000;

function sourceOperationOf({ database, boxId, index }: { database: SqlDatabase; boxId: number; index: number }): WriteOperation {
  const text = `Batch note number ${index} in box ${boxId}`;
  const at = new Date(BASE_INSTANT + index * MINUTE_MS).toISOString();
  return sqlIntakeRepository({ database }).insertOperation({
    sourceId: `source-batch-${index}`,
    mediaType: MediaType.Note,
    contentHash: createHash('sha256').update(text).digest('hex'),
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    at,
    excerpts: segmentsOf({ text }),
    title: `Batch note ${index}`,
    occurredAt: at,
    url: null,
    intakeModel: SEED_MODEL,
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  });
}

async function seedWideBrain(): Promise<void> {
  await withBrain({
    owner: primaryOwner(),
    work: async (database) => {
      const boxStatements: SqlStatement[] = Array.from({ length: BATCH_BOX_COUNT }, (_, index) => ({
        sql: 'INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `${BATCH_SLUG_PREFIX}${String(index).padStart(2, '0')}`,
          `Batch ${index}`,
          null,
          Domain.Work,
          Sensitivity.Personal,
          DATABASE_FALSE,
          new Date(BASE_INSTANT).toISOString(),
        ],
      }));
      await database.transaction(boxStatements);
      const boxes = await database.all<{ id: number; slug: string }>({
        sql: 'SELECT id, slug FROM boxes WHERE slug LIKE ? ORDER BY id',
        params: [`${BATCH_SLUG_PREFIX}%`],
      });
      const sourceOperations = Array.from({ length: BATCH_BOX_COUNT * SOURCES_PER_BOX }, (_, index) => {
        const box = boxes[index % BATCH_BOX_COUNT];
        if (box === undefined) throw new Error('Batch box missing');
        return sourceOperationOf({ database, boxId: box.id, index });
      });
      for (let start = 0; start < sourceOperations.length; start += CHUNK_OPERATION_COUNT) {
        await sqlUnitOfWork({ database }).commit({ operations: sourceOperations.slice(start, start + CHUNK_OPERATION_COUNT) });
      }
    },
  });
}

describe('brief with zero facts and a wide brain', () => {
  it(
    'keeps the newest sources first, capped, and lists only boxes that hold sources, inside the budget',
    async () => {
      await seedWideBrain();
      const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
      const brief = toolContent(await callTool({ token, name: Tool.Brief, args: {} })) as Brief;
      expect(brief.recentSources).toHaveLength(BRIEF_RECENT_SOURCES_LIMIT);
      const dates = brief.recentSources.map((source) => source.occurredAt);
      expect(dates).toEqual([...dates].sort().reverse());
      const newest = new Date(BASE_INSTANT + (BATCH_BOX_COUNT * SOURCES_PER_BOX - 1) * MINUTE_MS).toISOString();
      expect(dates[0]).toBe(newest);
      expect(brief.boxes.filter((box) => box.box.startsWith(BATCH_SLUG_PREFIX))).toHaveLength(BATCH_BOX_COUNT);
      expect(brief.boxes.every((box) => box.sources > 0)).toBe(true);
      expect(JSON.stringify({ recentSources: brief.recentSources, boxes: brief.boxes }).length).toBeLessThanOrEqual(BRIEF_MAX_CHARACTERS);
    },
    LONG_TIMEOUT_MS,
  );
});
