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
}

export type RehearsalResult = {
  before: KindCounts;
  after: KindCounts;
  originsAcrossBoxes: number;
  windowedWithoutVersion: number | null;
};

const ORIGINS_ACROSS_BOXES_STATEMENT = `SELECT COUNT(*) AS total FROM edge_origins_unified origin
  JOIN edges_unified edge ON edge.id = origin.edge_id
  JOIN sources source ON source.id = origin.source_id
  WHERE edge.box_id <> source.box_id`;

const ORIGIN_COLUMNS_STATEMENT = 'PRAGMA table_info(edge_origins_unified)';

const WINDOWED_WITHOUT_VERSION_STATEMENT = `SELECT COUNT(*) AS total FROM edge_origins_unified
  WHERE window_index IS NOT NULL AND prompt_version IS NULL`;

const PROMPT_VERSION_COLUMN = 'prompt_version';
const COLUMN_ABSENT_LABEL = 'column absent';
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

export function relationsOf({ before, after }: { before: KindCounts; after: KindCounts }): Record<RehearsalRelation, boolean> {
  const redirectsAdded = after[ExportRecordKind.EntityRedirect] - before[ExportRecordKind.EntityRedirect];
  const archivesAdded = after[ExportRecordKind.MergedEdgeArchive] - before[ExportRecordKind.MergedEdgeArchive];
  return {
    [RehearsalRelation.Entity]: after[ExportRecordKind.Entity] === before[ExportRecordKind.Entity] - redirectsAdded,
    [RehearsalRelation.EntityName]: after[ExportRecordKind.EntityName] === before[ExportRecordKind.Entity],
    [RehearsalRelation.Edge]: after[ExportRecordKind.Edge] + archivesAdded === before[ExportRecordKind.Edge],
    [RehearsalRelation.Fact]: after[ExportRecordKind.Fact] === before[ExportRecordKind.Fact],
    [RehearsalRelation.Commitment]: after[ExportRecordKind.Commitment] === before[ExportRecordKind.Commitment],
  };
}

export function originsAcrossBoxesOf({ database }: { database: RehearsalDatabase }): number {
  return countRowSchema.parse(database.prepare(ORIGINS_ACROSS_BOXES_STATEMENT).get()).total;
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
  const relations = relationsOf({ before: result.before, after: result.after });
  const kindLines = REHEARSAL_KINDS.map((kind) => `${kind}: before ${result.before[kind]}, after ${result.after[kind]}`);
  const relationLines = Object.values(RehearsalRelation).map(
    (relation) => `relation ${relation}: ${relations[relation] ? PASSED_LABEL : FAILED_LABEL}`,
  );
  const windowedLabel = result.windowedWithoutVersion === null ? COLUMN_ABSENT_LABEL : String(result.windowedWithoutVersion);
  return [
    ...kindLines,
    ...relationLines,
    `origins across boxes: ${result.originsAcrossBoxes}`,
    `windowed origins without prompt_version: ${windowedLabel}`,
  ];
}
