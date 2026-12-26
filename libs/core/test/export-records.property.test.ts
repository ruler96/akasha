import { describe, expect, it } from 'vitest';
import { AgentRole, EXPORT_ORDER, ExportRecordKind } from '../src/index';
import { exportPage, joinExportTextParts } from '../src/export-records';
import type { ExportRepository } from '../src/export-records-port';
import type { ExportCounts, ExportMarks, ExportPage, ExportRecord, ExportRow } from '../src/types/export-records.types';

const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };
const SCENARIO_COUNT = 50;
const FIXED_SEED = 1;
const SPLIT_GUARD_TIMEOUT_MILLISECONDS = 120000;
const MAX_ROWS_PER_KIND = 60;
const LONG_TEXT_CHANCE = 0.2;
const MAX_TEXT_UNITS = 8000;
const MAX_LIMIT = 1000;
const MIN_BYTE_BUDGET = 300;
const MAX_BYTE_BUDGET = 30000;
const ABSENT_KIND_CHANCE = 0.4;
const ALPHABET = ['a', 'é', '💬', ' ', '"', 'ß'];

type Random = () => number;

function rngOf({ seed }: { seed: number }): Random {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

function integerBetween({ random, low, high }: { random: Random; low: number; high: number }): number {
  return Math.floor(low + random() * (high - low + 1));
}

function textOf({ random }: { random: Random }): string {
  const length =
    random() < LONG_TEXT_CHANCE
      ? integerBetween({ random, low: 1000, high: MAX_TEXT_UNITS })
      : integerBetween({ random, low: 0, high: 300 });
  return Array.from({ length }, () => {
    const piece = ALPHABET[integerBetween({ random, low: 0, high: ALPHABET.length - 1 })];
    if (piece === undefined) throw new Error('Alphabet index out of range');
    return piece;
  }).join('');
}

function rowsOf({ random }: { random: Random }): Record<ExportRecordKind, ExportRow[]> {
  const rows = {} as Record<ExportRecordKind, ExportRow[]>;
  EXPORT_ORDER.forEach((kind) => {
    const count = random() < ABSENT_KIND_CHANCE ? 0 : integerBetween({ random, low: 1, high: MAX_ROWS_PER_KIND });
    rows[kind] = Array.from({ length: count }, (_, index) => ({
      position: index + 1,
      id: `${kind}-${index + 1}`,
      title: `T${index}`,
      text: textOf({ random }),
    }));
  });
  return rows;
}

function repositoryOf({ rows }: { rows: Record<ExportRecordKind, ExportRow[]> }): ExportRepository {
  const counts = Object.fromEntries(EXPORT_ORDER.map((kind) => [kind, rows[kind].length])) as ExportCounts;
  const marks = Object.fromEntries(EXPORT_ORDER.map((kind) => [kind, rows[kind].length])) as ExportMarks;
  return {
    marks: async () => marks,
    counts: async () => counts,
    rows: async ({ record, afterPosition, throughPosition, limit }) =>
      rows[record].filter((row) => row.position > afterPosition && row.position <= throughPosition).slice(0, limit),
  };
}

async function pagesOf({
  repository,
  limit,
  byteBudget,
}: {
  repository: ExportRepository;
  limit: number;
  byteBudget: number;
}): Promise<ExportPage[]> {
  const collect = async ({ cursor, pages }: { cursor: string | null; pages: ExportPage[] }): Promise<ExportPage[]> => {
    const page = await exportPage({ repository, scope: OWNER_SCOPE, cursor, limit, byteBudget });
    const gathered = [...pages, page];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, pages: gathered });
  };
  return collect({ cursor: null, pages: [] });
}

function expectedRecordsOf({ rows }: { rows: Record<ExportRecordKind, ExportRow[]> }): ExportRecord[] {
  return EXPORT_ORDER.flatMap((kind) => rows[kind].map(({ position, ...fields }) => ({ record: kind, ...fields }) as ExportRecord));
}

describe('export paging, over many seeded scenarios', () => {
  const random = rngOf({ seed: FIXED_SEED });
  const scenarios = Array.from({ length: SCENARIO_COUNT }, () => ({
    rows: rowsOf({ random }),
    limit: integerBetween({ random, low: 1, high: MAX_LIMIT }),
    byteBudget: integerBetween({ random, low: MIN_BYTE_BUDGET, high: MAX_BYTE_BUDGET }),
  }));

  it.each(scenarios.map((scenario, index) => [index, scenario] as const))(
    'scenario %i emits every record exactly once, rebuilds each text, and resumes from every cursor',
    async (_index, { rows, limit, byteBudget }) => {
      const repository = repositoryOf({ rows });
      const pages = await pagesOf({ repository, limit, byteBudget });
      const records = pages.flatMap((page) => page.records);
      expect(joinExportTextParts({ records })).toEqual(expectedRecordsOf({ rows }));
      for (const [index, page] of pages.entries()) {
        if (page.nextCursor === null) continue;
        const resumed = await exportPage({ repository, scope: OWNER_SCOPE, cursor: page.nextCursor, limit, byteBudget });
        expect(resumed).toEqual(pages[index + 1]);
      }
    },
  );

  it(
    'splits some large texts across pages, so the reconstruction check is not vacuous',
    { timeout: SPLIT_GUARD_TIMEOUT_MILLISECONDS },
    async () => {
      const splitCounts = await Promise.all(
        scenarios.map(async ({ rows, limit, byteBudget }) => {
          const pages = await pagesOf({ repository: repositoryOf({ rows }), limit, byteBudget });
          return pages.flatMap((page) => page.records).filter((record) => record.textPart !== undefined).length;
        }),
      );
      expect(splitCounts.reduce((total, count) => total + count, 0)).toBeGreaterThan(0);
    },
  );
});
