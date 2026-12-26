import { ChunkKind, ExportRecordKind, KindVisibility, judgedKindCountsOf, type ChunkJudgmentTally } from '@akasha/core';
import type { ExportCounts, RehearsalKind, KindCounts, RehearsalResult } from './types/cutover-rehearse-report.types';

export const REHEARSAL_KINDS = [
  ExportRecordKind.Entity,
  ExportRecordKind.EntityName,
  ExportRecordKind.EntityRedirect,
  ExportRecordKind.Edge,
  ExportRecordKind.MergedEdgeArchive,
  ExportRecordKind.Fact,
  ExportRecordKind.Commitment,
] as const;

export enum RehearsalRelation {
  Entity = 'entity',
  EntityName = 'entity_name',
  Edge = 'edge',
  Fact = 'fact',
  Commitment = 'commitment',
  OriginsAcrossBoxes = 'origins_across_boxes',
  EdgesOwnedAcrossBoxes = 'edges_owned_across_boxes',
  SharedEvidenceAcrossBoxes = 'shared_evidence_across_boxes',
  IgnoredEdges = 'ignored_edges',
}

const COLUMN_ABSENT_LABEL = 'column absent';
const PASSED_LABEL = 'ok';
const FAILED_LABEL = 'FAILED';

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
  const { before, after, crossBoxBefore, crossBoxAfter, ignoredBefore, ignoredAfter, ownedAcrossBoxesAfter, sharedEvidenceAfter } = result;
  const redirectsAdded = after[ExportRecordKind.EntityRedirect] - before[ExportRecordKind.EntityRedirect];
  const regrouped = regroupedEdgesOf({ before, after });
  return {
    [RehearsalRelation.Entity]: after[ExportRecordKind.Entity] === before[ExportRecordKind.Entity] - redirectsAdded,
    [RehearsalRelation.EntityName]: after[ExportRecordKind.EntityName] === before[ExportRecordKind.Entity],
    [RehearsalRelation.Edge]: regrouped >= 0 && regrouped <= crossBoxBefore,
    [RehearsalRelation.Fact]: after[ExportRecordKind.Fact] === before[ExportRecordKind.Fact],
    [RehearsalRelation.Commitment]: after[ExportRecordKind.Commitment] === before[ExportRecordKind.Commitment],
    [RehearsalRelation.OriginsAcrossBoxes]: crossBoxAfter === 0,
    [RehearsalRelation.EdgesOwnedAcrossBoxes]: ownedAcrossBoxesAfter === 0,
    [RehearsalRelation.SharedEvidenceAcrossBoxes]: sharedEvidenceAfter === 0,
    [RehearsalRelation.IgnoredEdges]: ignoredBefore === ignoredAfter,
  };
}

export function ignoredEdgeCountOf({ tallies, ignoredKinds }: { tallies: ChunkJudgmentTally[]; ignoredKinds: ChunkKind[] }): number {
  const counts = judgedKindCountsOf({ tallies, ignoredKinds });
  return Object.values(counts).reduce((total, kindCounts) => total + kindCounts[KindVisibility.Ignored], 0);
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
    `ignored edges: before ${result.ignoredBefore}, after ${result.ignoredAfter}`,
    `edges owned across boxes after: ${result.ownedAcrossBoxesAfter}`,
    `edges sharing evidence with an edge in another box after: ${result.sharedEvidenceAfter} (must be 0)`,
    `edges sharing a label with an edge in another box after: ${result.sameLabelAfter} (information only)`,
    `regrouped edges: ${regroupedEdgesOf({ before: result.before, after: result.after })}`,
    ...relationLines,
    `windowed origins without prompt_version: ${windowedLabel}`,
  ];
}
