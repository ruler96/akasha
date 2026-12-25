import { ExportRecordKind } from '@akasha/core';
import { REHEARSAL_KINDS } from '../cutover-rehearse-report';

export type RehearsalDatabase = { prepare(statement: string): { all(): unknown[]; get(): unknown } };

export type ExportCounts = Partial<Record<ExportRecordKind, number>>;

export type RehearsalKind = (typeof REHEARSAL_KINDS)[number];

export type KindCounts = Record<RehearsalKind, number>;

export type RehearsalResult = {
  before: KindCounts;
  after: KindCounts;
  crossBoxBefore: number;
  crossBoxAfter: number;
  ignoredBefore: number;
  ignoredAfter: number;
  ownedAcrossBoxesAfter: number;
  sharedEvidenceAfter: number;
  sameLabelAfter: number;
  windowedWithoutVersion: number | null;
};
