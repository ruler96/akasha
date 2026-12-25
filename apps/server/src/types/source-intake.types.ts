import type { Sensitivity, BoxRecord } from '@akasha/core';
import type { IntakeStatus } from '../source-intake';

export type Provenance = { originalDate: string; externalReference: string; supersedes: string | null; media: string[] };
export type IntakeOutcome =
  | { status: IntakeStatus.Rejected; message: string; suggestedBox: string | null }
  | { status: IntakeStatus.Duplicate; sourceId: string }
  | { status: IntakeStatus.Created; sourceId: string; sensitivity: Sensitivity; injectionSuspected: boolean; divergences: string[] };
export type BoxChoice = { box: BoxRecord; message: null } | { box: null; message: string };
