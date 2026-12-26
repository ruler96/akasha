import type { Domain, Sensitivity } from '../contract';
import type { AuditEntry } from './audit-log.types';
import type { Excerpt } from './segments.types';

export type SourceTextRow = {
  sourceId: string;
  contentHash: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  boxSlug: string;
  restricted: number;
  divergences: string;
  injectionSuspected: number;
  isVerificationRequested: number;
};

export type DivergenceWrite = { sourceId: string; divergences: string[]; injectionSuspected: boolean };

export type ExtractedTextPlan = {
  text: { appended: string; excerpts: Excerpt[] };
  verification: DivergenceWrite | null;
  flag: DivergenceWrite | null;
  audit: AuditEntry | null;
};

export type ExtractedAssessment = { isRaised: boolean; floor: Sensitivity; injectionSuspected: boolean };
