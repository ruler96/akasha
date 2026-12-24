import { describe, expect, it } from 'vitest';
import { AgentRole, EXPORT_ORDER, ExportRecordKind } from '../src/index';
import {
  exportPage,
  joinExportTextParts,
  type ExportCounts,
  type ExportMarks,
  type ExportPage,
  type ExportRecord,
  type ExportRepository,
  type ExportRow,
} from '../src/export-records';

const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };
const SCENARIO_COUNT = 50;
const FIXED_SEED = 20261223;
const MAX_LIMIT = 25;
const MIN_BYTE_BUDGET = 8192;
const MAX_BYTE_BUDGET = 40960;
const MAX_TEXT_UNITS = 6000;
const MAX_ROWS_PER_KIND = { [ExportRecordKind.Box]: 4, [ExportRecordKind.Source]: 6, [ExportRecordKind.Evidence]: 40 };
const TEXT_PIECES = ['a', 'é', 'Cláusula', '€', '💬', '𝄞', ' ', '\n', '"'];

type Random = () => number;

function mulberry32({ seed }: { seed: number }): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function integerBetween({ random, low, high }: { random: Random; low: number; high: number }): number {
  return low + Math.floor(random() * (high - low + 1));
}

function textOf({ random }: { random: Random }): string {
  const units = integerBetween({ random, low: 0, high: MAX_TEXT_UNITS });
  const pieces: string[] = [];
  let length = 0;
  while (length < units) {
    const piece = TEXT_PIECES[integerBetween({ random, low: 0, high: TEXT_PIECES.length - 1 })];
    if (piece === undefined) throw new Error('Text piece index out of range');
    pieces.push(piece);
    length += piece.length;
  }
  return pieces.join('');
}

function rowsOf({ random }: { random: Random }): Record<ExportRecordKind, ExportRow[]> {
  const empty = Object.fromEntries(EXPORT_ORDER.map((kind) => [kind, [] as ExportRow[]])) as Record<ExportRecordKind, ExportRow[]>;
  const boxes = Array.from({ length: integerBetween({ random, low: 0, high: MAX_ROWS_PER_KIND[ExportRecordKind.Box] }) }, (_, index) => ({
    position: index + 1,
    id: index + 1,
    slug: `box-${index + 1}`,
    name: textOf({ random }).slice(0, 40),
  }));
  const sources = Array.from(
    { length: integerBetween({ random, low: 0, high: MAX_ROWS_PER_KIND[ExportRecordKind.Source] }) },
    (_, index) => ({
      position: index + 1,
      id: `source-${index + 1}`,
      title: `Memo ${index + 1}`,
      text: textOf({ random }),
    }),
  );
  const evidence = Array.from(
    { length: integerBetween({ random, low: 0, high: MAX_ROWS_PER_KIND[ExportRecordKind.Evidence] }) },
    (_, index) => ({
      position: index + 1,
      id: index + 1,
      quote: textOf({ random }).slice(0, integerBetween({ random, low: 0, high: 200 })),
    }),
  );
  return { ...empty, [ExportRecordKind.Box]: boxes, [ExportRecordKind.Source]: sources, [ExportRecordKind.Evidence]: evidence };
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
  const random = mulberry32({ seed: FIXED_SEED });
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

  it('splits some large texts across pages, so the reconstruction check is not vacuous', async () => {
    const splitCounts = await Promise.all(
      scenarios.map(async ({ rows, limit, byteBudget }) => {
        const pages = await pagesOf({ repository: repositoryOf({ rows }), limit, byteBudget });
        return pages.flatMap((page) => page.records).filter((record) => record.textPart !== undefined).length;
      }),
    );
    expect(splitCounts.reduce((total, count) => total + count, 0)).toBeGreaterThan(0);
  });
});
