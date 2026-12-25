import { type BoxRecord, type Sensitivity } from '@akasha/core';
import { type RoleContext } from './context.types';
import { IntakeStatus } from '../source-intake';

export type Provenance = { originalDate: string; externalReference: string; supersedes: string | null; media: string[] };

export type IntakeOutcome =
  | { status: IntakeStatus.Rejected; message: string; suggestedBox: string | null }
  | { status: IntakeStatus.Duplicate; sourceId: string }
  | { status: IntakeStatus.Created; sourceId: string; sensitivity: Sensitivity; injectionSuspected: boolean; divergences: string[] };

export type BoxChoice = { box: BoxRecord; message: null } | { box: null; message: string };

export // NB ADR 0010: remember and import_sources share this one intake; Jev reads the text of any box, restricted included, when the caller asks.
type IngestSourceContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'database'
  | 'edgeJobs'
  | 'edgeJobIdentity'
  | 'entityRepository'
  | 'unifiedEntityRepository'
  | 'graphRepository'
  | 'edgeOriginRepository'
  | 'intakeRepository'
  | 'ownerEdgeCeiling'
  | 'ownerLanguage'
  | 'sourceVerifier'
  | 'mediaJobRepository'
  | 'random'
  | 'digest'
  | 'scheduleMediaExtraction'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'unitOfWork'
  | 'verificationRepository'
>;
