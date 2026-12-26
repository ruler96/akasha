import { describe, expect, it } from 'vitest';
import { AgentRole, EXPORT_ORDER, ExportRecordKind } from '../src/index';
import { exportPage, joinExportTextParts } from '../src/export-records';
import type { ExportRepository } from '../src/export-records-port';
import type { ExportCounts, ExportMarks, ExportPage, ExportRecord, ExportRow } from '../src/types/export-records.types';

const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };
const SOURCE_UNIT = 'Cláusula "primeira"\n💬 ';
const SOURCE_UNITS = 12_000;
const PAGE_ALLOWANCE_BYTES = 4096;
const ROW_FETCH_LIMIT_FOR_TEST = 51;
const ENCODER = new TextEncoder();

function emptyRowsOf(): Record<ExportRecordKind, ExportRow[]> {
  return {
    [ExportRecordKind.Box]: [],
    [ExportRecordKind.Source]: [],
    [ExportRecordKind.Evidence]: [],
    [ExportRecordKind.Entity]: [],
    [ExportRecordKind.EntityName]: [],
    [ExportRecordKind.Alias]: [],
    [ExportRecordKind.Fact]: [],
    [ExportRecordKind.Edge]: [],
    [ExportRecordKind.EdgeOrigin]: [],
    [ExportRecordKind.EdgeChunkJudgment]: [],
    [ExportRecordKind.EntityRedirect]: [],
    [ExportRecordKind.MergeCandidate]: [],
    [ExportRecordKind.EntityIdReservation]: [],
    [ExportRecordKind.MergedEdgeArchive]: [],
    [ExportRecordKind.EntityMergeMove]: [],
    [ExportRecordKind.Commitment]: [],
    [ExportRecordKind.SourceMedia]: [],
    [ExportRecordKind.MediaJob]: [],
    [ExportRecordKind.MediaPreparation]: [],
    [ExportRecordKind.MediaRendition]: [],
    [ExportRecordKind.Handoff]: [],
    [ExportRecordKind.HandoffPickup]: [],
  };
}

function sourceRowsOf({ texts }: { texts: string[] }): ExportRow[] {
  return texts.map((text, index) => ({ position: index + 1, id: `source-${index + 1}`, title: `Memo ${index + 1}`, text }));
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

function wireBytesOf({ value }: { value: unknown }): number {
  return ENCODER.encode(JSON.stringify(JSON.stringify(value))).length;
}

async function allPagesOf({
  repository,
  byteBudget,
  limit,
}: {
  repository: ExportRepository;
  byteBudget: number;
  limit: number;
}): Promise<ExportPage[]> {
  const collect = async ({ cursor, pages }: { cursor: string | null; pages: ExportPage[] }): Promise<ExportPage[]> => {
    const page = await exportPage({ repository, scope: OWNER_SCOPE, cursor, limit, byteBudget });
    const gathered = [...pages, page];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, pages: gathered });
  };
  return collect({ cursor: null, pages: [] });
}

function sourceTextOf({ seed }: { seed: number }): string {
  return `${seed} ${SOURCE_UNIT}`.repeat(SOURCE_UNITS);
}

describe('export pages stay within the byte budget', () => {
  const texts = [sourceTextOf({ seed: 1 }), sourceTextOf({ seed: 2 }), 'Short memo'];
  const rows = { ...emptyRowsOf(), [ExportRecordKind.Source]: sourceRowsOf({ texts }) };
  const byteBudget = 96 * 1024;

  it('keeps every page under the budget with its envelope', async () => {
    const pages = await allPagesOf({ repository: repositoryOf({ rows }), byteBudget, limit: 1000 });
    const largest = Math.max(...pages.map((page) => wireBytesOf({ value: page })));
    expect(largest).toBeLessThanOrEqual(byteBudget + PAGE_ALLOWANCE_BYTES);
  });

  it('reads every source back byte for byte from its parts', async () => {
    const pages = await allPagesOf({ repository: repositoryOf({ rows }), byteBudget, limit: 1000 });
    const records = pages.flatMap((page) => page.records);
    const joined = joinExportTextParts({ records });
    expect(joined.filter((record) => record.record === ExportRecordKind.Source).map((record) => record.text)).toEqual(texts);
  });

  it('never cuts a part inside a surrogate pair', async () => {
    const pages = await allPagesOf({ repository: repositoryOf({ rows }), byteBudget, limit: 1000 });
    const parts = pages.flatMap((page) => page.records).filter((record) => record.textPart !== undefined);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((record) => !/[\uD800-\uDBFF]$/.test(String(record.text)))).toBe(true);
  });

  it('leaves records that fit in one page untouched', async () => {
    const small = { ...emptyRowsOf(), [ExportRecordKind.Source]: sourceRowsOf({ texts: ['Short memo'] }) };
    const pages = await allPagesOf({ repository: repositoryOf({ rows: small }), byteBudget, limit: 1000 });
    const records = pages.flatMap((page) => page.records);
    expect(records.every((record) => !('textPart' in record))).toBe(true);
    expect(joinExportTextParts({ records })).toEqual(records);
  });

  it('fetches rows in small batches, so a page of large texts never loads them all at once', async () => {
    const manyTexts = Array.from({ length: 40 }, (_, index) => sourceTextOf({ seed: index + 1 }).slice(0, 20 * 1024));
    const requestedLimits: number[] = [];
    const repository = repositoryOf({ rows: { ...emptyRowsOf(), [ExportRecordKind.Source]: sourceRowsOf({ texts: manyTexts }) } });
    const recordingRepository: ExportRepository = {
      ...repository,
      rows: async (request) => {
        requestedLimits.push(request.limit);
        return repository.rows(request);
      },
    };
    const pages = await allPagesOf({ repository: recordingRepository, byteBudget, limit: 1000 });
    const records = joinExportTextParts({ records: pages.flatMap((page) => page.records) });
    expect(Math.max(...requestedLimits)).toBeLessThanOrEqual(ROW_FETCH_LIMIT_FOR_TEST);
    expect(records.filter((record) => record.record === ExportRecordKind.Source).map((record) => record.text)).toEqual(manyTexts);
  });

  it('refuses a record whose fields cannot fit a page even after the longest one is split', async () => {
    const oversized = {
      ...emptyRowsOf(),
      [ExportRecordKind.Box]: [{ position: 1, id: 1, slug: 'big', name: 'x'.repeat(byteBudget), description: 'y'.repeat(byteBudget) }],
    };
    await expect(
      exportPage({ repository: repositoryOf({ rows: oversized }), scope: OWNER_SCOPE, cursor: null, limit: 10, byteBudget }),
    ).rejects.toThrow('A record is too large to export');
  });
});

describe('joinExportTextParts', () => {
  it('refuses parts that do not arrive in order', () => {
    const records: ExportRecord[] = [
      { record: ExportRecordKind.Source, id: 'source-1', text: 'ab', textPart: { field: 'text', offset: 2, length: 4 } },
    ];
    expect(() => joinExportTextParts({ records })).toThrow('Export text parts are out of order');
  });

  it('refuses a split record whose last part never arrives', () => {
    const records: ExportRecord[] = [
      { record: ExportRecordKind.Source, id: 'source-1', text: 'ab', textPart: { field: 'text', offset: 0, length: 4 } },
    ];
    expect(() => joinExportTextParts({ records })).toThrow('Export text parts are incomplete');
  });
});
