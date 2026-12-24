import { ExportRecordKind } from '@akasha/core';
import { z } from 'zod';

export type RehearsalDatabase = { prepare(statement: string): { all(): unknown[]; get(): unknown } };

export type ExportCounts = Partial<Record<ExportRecordKind, number>>;

const REHEARSAL_KINDS = [
  ExportRecordKind.Entity,
  ExportRecordKind.EntityName,
  ExportRecordKind.EntityRedirect,
  ExportRecordKind.Edge,
  ExportRecordKind.MergedEdgeArchive,
  ExportRecordKind.Fact,
  ExportRecordKind.Commitment,
] as const;

type RehearsalKind = (typeof REHEARSAL_KINDS)[number];

export type KindCounts = Record<RehearsalKind, number>;

export enum RehearsalRelation {
  Entity = 'entity',
  EntityName = 'entity_name',
  Edge = 'edge',
  Fact = 'fact',
  Commitment = 'commitment',
  OriginsAcrossBoxes = 'origins_across_boxes',
}

export type RehearsalResult = {
  before: KindCounts;
  after: KindCounts;
  crossBoxBefore: number;
  crossBoxAfter: number;
  windowedWithoutVersion: number | null;
};

export const LEGACY_CROSS_BOX_STATEMENT = `SELECT (SELECT COUNT(*) FROM edge_origins e JOIN edges e2 ON e2.id = e.edge_id JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e2.box_id)
  + (SELECT COUNT(*) FROM edges e3 JOIN sources s3 ON s3.id = e3.source_id WHERE s3.box_id <> e3.box_id) AS total`;

export const UNIFIED_CROSS_BOX_STATEMENT = `SELECT (SELECT COUNT(*) FROM edge_origins_unified e JOIN edges_unified e2 ON e2.id = e.edge_id JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e2.box_id)
  + (SELECT COUNT(*) FROM edges_unified e3 JOIN sources s3 ON s3.id = e3.source_id WHERE s3.box_id <> e3.box_id) AS total`;

const ORIGIN_COLUMNS_STATEMENT = 'PRAGMA table_info(edge_origins_unified)';

const WINDOWED_WITHOUT_VERSION_STATEMENT = `SELECT COUNT(*) AS total FROM edge_origins_unified
  WHERE window_index IS NOT NULL AND prompt_version IS NULL`;

const PROMPT_VERSION_COLUMN = 'prompt_version';
const COLUMN_ABSENT_LABEL = 'column absent';
const IGNORED_EDGES_LINE = 'ignored edges: not measured (edge_extraction_backlog queues extraction jobs)';
const PASSED_LABEL = 'ok';
const FAILED_LABEL = 'FAILED';

const countRowSchema = z.object({ total: z.number().int().nonnegative() });
const columnRowSchema = z.object({ name: z.string() });

function countOfKind({
  exportCounts,
  kind,
  mayBeAbsent,
}: {
  exportCounts: ExportCounts;
  kind: RehearsalKind;
  mayBeAbsent: boolean;
}): number {
  const count = exportCounts[kind];
  if (count !== undefined) return count;
  if (mayBeAbsent) return 0;
  throw new Error(`The export reports no count for ${kind}`);
}

export function kindCountsOf({ exportCounts, mayBeAbsent }: { exportCounts: ExportCounts; mayBeAbsent: boolean }): KindCounts {
  const countOf = (kind: RehearsalKind): number => countOfKind({ exportCounts, kind, mayBeAbsent });
  return {
    [ExportRecordKind.Entity]: countOf(ExportRecordKind.Entity),
    [ExportRecordKind.EntityName]: countOf(ExportRecordKind.EntityName),
    [ExportRecordKind.EntityRedirect]: countOf(ExportRecordKind.EntityRedirect),
    [ExportRecordKind.Edge]: countOf(ExportRecordKind.Edge),
    [ExportRecordKind.MergedEdgeArchive]: countOf(ExportRecordKind.MergedEdgeArchive),
    [ExportRecordKind.Fact]: countOf(ExportRecordKind.Fact),
    [ExportRecordKind.Commitment]: countOf(ExportRecordKind.Commitment),
  };
}

function regroupedEdgesOf({ before, after }: { before: KindCounts; after: KindCounts }): number {
  const archivesAdded = after[ExportRecordKind.MergedEdgeArchive] - before[ExportRecordKind.MergedEdgeArchive];
  return after[ExportRecordKind.Edge] + archivesAdded - before[ExportRecordKind.Edge];
}

export function relationsOf({ result }: { result: RehearsalResult }): Record<RehearsalRelation, boolean> {
  const { before, after, crossBoxBefore, crossBoxAfter } = result;
  const redirectsAdded = after[ExportRecordKind.EntityRedirect] - before[ExportRecordKind.EntityRedirect];
  const regrouped = regroupedEdgesOf({ before, after });
  return {
    [RehearsalRelation.Entity]: after[ExportRecordKind.Entity] === before[ExportRecordKind.Entity] - redirectsAdded,
    [RehearsalRelation.EntityName]: after[ExportRecordKind.EntityName] === before[ExportRecordKind.Entity],
    [RehearsalRelation.Edge]: regrouped >= 0 && regrouped <= crossBoxBefore,
    [RehearsalRelation.Fact]: after[ExportRecordKind.Fact] === before[ExportRecordKind.Fact],
    [RehearsalRelation.Commitment]: after[ExportRecordKind.Commitment] === before[ExportRecordKind.Commitment],
    [RehearsalRelation.OriginsAcrossBoxes]: crossBoxAfter === 0,
  };
}

export function crossBoxCountOf({ database, statement }: { database: RehearsalDatabase; statement: string }): number {
  return countRowSchema.parse(database.prepare(statement).get()).total;
}

export function windowedOriginsWithoutVersionOf({ database }: { database: RehearsalDatabase }): number | null {
  const columnNames = columnRowSchema
    .array()
    .parse(database.prepare(ORIGIN_COLUMNS_STATEMENT).all())
    .map(({ name }) => name);
  if (!columnNames.includes(PROMPT_VERSION_COLUMN)) return null;
  return countRowSchema.parse(database.prepare(WINDOWED_WITHOUT_VERSION_STATEMENT).get()).total;
}

export function isPassingOf({ relations }: { relations: Record<RehearsalRelation, boolean> }): boolean {
  return Object.values(relations).every((passed) => passed);
}

export function reportLinesOf({ result }: { result: RehearsalResult }): string[] {
  const relations = relationsOf({ result });
  const kindLines = REHEARSAL_KINDS.map((kind) => `${kind}: before ${result.before[kind]}, after ${result.after[kind]}`);
  const relationLines = Object.values(RehearsalRelation).map(
    (relation) => `relation ${relation}: ${relations[relation] ? PASSED_LABEL : FAILED_LABEL}`,
  );
  const windowedLabel = result.windowedWithoutVersion === null ? COLUMN_ABSENT_LABEL : String(result.windowedWithoutVersion);
  return [
    ...kindLines,
    `origins across boxes: before ${result.crossBoxBefore}, after ${result.crossBoxAfter}`,
    `regrouped edges: ${regroupedEdgesOf({ before: result.before, after: result.after })}`,
    ...relationLines,
    `windowed origins without prompt_version: ${windowedLabel}`,
    IGNORED_EDGES_LINE,
  ];
}
