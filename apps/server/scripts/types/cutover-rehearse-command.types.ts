import { type OwnerTokens } from './owner-tokens.types';
import { type ExportCounts } from './cutover-rehearse-report.types';

export type ToolReply = { isError: boolean; text: string };

export type MainOutcome = { tokens: OwnerTokens; counts: ExportCounts; crossBoxBefore: number; ignoredBefore: number };

export type TrunkOutcome = {
  counts: ExportCounts;
  crossBoxAfter: number;
  ignoredAfter: number;
  ownedAcrossBoxesAfter: number;
  sharedEvidenceAfter: number;
  sameLabelAfter: number;
  windowedWithoutVersion: number | null;
};
