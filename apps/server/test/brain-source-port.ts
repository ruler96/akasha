import type { Domain, Sensitivity } from '@akasha/core';

type SourceVerificationRow = { verifiedAt: string | null };

export type SourceTitleAndBox = { title: string; boxId: number };

export type ChildSourceRow = { id: string; title: string; boxId: number; partIndex: number };

export type BoxSlugRestriction = { slug: string; restricted: number };

export type FactObjectValidity = { object: string; validTo: string | null };

export type StoredSourceSummary = { type: string; title: string; occurredAt: string; url: string; model: string };

export type StoredImportedSource = {
  originalDate: string;
  occurredAt: string;
  externalReference: string;
  ingestedAt: string;
  url: string;
  model: string;
  supersededBy: string | null;
};

export type SourceVersion = { id: string; supersededBy: string | null };

export type SourceDivergences = { reference: string; divergences: string };

export type SourceBoxPlacement = { sensitivity: string; divergences: string; box: string };

export type SourcePart = { id: string; title: string; partIndex: number; injection: number; boxId: number };

export type VerificationAnswer = { reference: string; answered: number };

export type AuditAction = { actor: string; action: string; detail: string };

type QueuedSourceSeed = {
  sourceId: string;
  contentHash: string;
  ingestedAt: string;
  boxSlug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
  text: string;
};

export type BrainSourcePort = {
  insertNoteSource({
    sourceId,
    contentSha256,
    ingestedAt,
    boxSlug,
  }: {
    sourceId: string;
    contentSha256: string;
    ingestedAt: string;
    boxSlug: string;
  }): Promise<void>;
  boxSlugOfSource({ sourceId }: { sourceId: string }): Promise<string>;
  enrichmentTextOf({ sourceId }: { sourceId: string }): Promise<string | null>;
  verificationOf({ sourceId }: { sourceId: string }): Promise<SourceVerificationRow | null>;
  titleAndBoxOf({ sourceId }: { sourceId: string }): Promise<SourceTitleAndBox | null>;
  childrenOf({ parentSourceId }: { parentSourceId: string }): Promise<ChildSourceRow[]>;
  boxOf({ boxId }: { boxId: number }): Promise<BoxSlugRestriction | null>;
  countSourcesWithTitle({ title }: { title: string }): Promise<number>;
  existingSourceIds({ sourceIds }: { sourceIds: string[] }): Promise<string[]>;
  sourceCount(): Promise<number>;
  sourceCountOfId({ sourceId }: { sourceId: string }): Promise<number>;
  memoryCounts(): Promise<Record<string, number>>;
  queueSource({ source }: { source: QueuedSourceSeed }): Promise<void>;
  sourceCountByTitle({ title }: { title: string }): Promise<{ total: number }[]>;
  sourceIdsById({ sourceId }: { sourceId: string }): Promise<{ id: string }[]>;
  factObjectValidity({ factId }: { factId: number }): Promise<FactObjectValidity[]>;
  factIdsByPredicate({ predicate }: { predicate: string }): Promise<{ id: number }[]>;
  factStatusesById({ factId }: { factId: number }): Promise<{ status: string }[]>;
  acceptFactsByPredicate({ predicate }: { predicate: string }): Promise<void>;
  mediaCounts(): Promise<{ total: number }[]>;
  sourceCountOfReference({ externalReference }: { externalReference: string }): Promise<number>;
  sourceCountWithReference(): Promise<number>;
  sourceIdsOfReference({ externalReference }: { externalReference: string }): Promise<{ id: string }[]>;
  sourceSummary({ sourceId }: { sourceId: string }): Promise<StoredSourceSummary[]>;
  importedSource({ externalReference }: { externalReference: string }): Promise<StoredImportedSource[]>;
  sourceVersions({ externalReference }: { externalReference: string }): Promise<SourceVersion[]>;
  sourceSensitivities({ sourceIds }: { sourceIds: string[] }): Promise<{ sensitivity: string }[]>;
  sourceTitle({ sourceId }: { sourceId: string }): Promise<{ title: string }[]>;
  sourceBoxSlug({ sourceId }: { sourceId: string }): Promise<{ box: string }[]>;
  excerptBoxSlugs({ sourceId }: { sourceId: string }): Promise<{ box: string }[]>;
  sourcePlacement({ externalReference }: { externalReference: string }): Promise<SourceBoxPlacement[]>;
  sourceParts({ sourceId }: { sourceId: string }): Promise<SourcePart[]>;
  partTexts({ sourceId }: { sourceId: string }): Promise<{ text: string }[]>;
  sourceInjection({ sourceId }: { sourceId: string }): Promise<{ injection: number }[]>;
  sourceDivergences({ sourceId }: { sourceId: string }): Promise<{ divergences: string }[]>;
  divergencesOfReference({ externalReference }: { externalReference: string }): Promise<{ divergences: string }[]>;
  distinctReferencedDivergences(): Promise<{ divergences: string }[]>;
  referencedDivergences(): Promise<SourceDivergences[]>;
  divergentSourceIds(): Promise<{ id: string }[]>;
  referencedSources(): Promise<{ reference: string }[]>;
  setDivergences({ externalReference, divergences }: { externalReference: string; divergences: string }): Promise<void>;
  queuedTexts({ sourceId }: { sourceId: string }): Promise<{ text: string }[]>;
  queueStatuses({ sourceId }: { sourceId: string }): Promise<{ status: string }[]>;
  requestedVerificationIds(): Promise<{ sourceId: string }[]>;
  verificationTimes({ sourceId }: { sourceId: string }): Promise<{ verifiedAt: string | null }[]>;
  verifiedReferencesByReference(): Promise<{ reference: string }[]>;
  verifiedReferencesByIntake(): Promise<{ reference: string }[]>;
  verificationAnswers(): Promise<VerificationAnswer[]>;
  answeredVerificationCount(): Promise<number>;
  requestVerificationOfReference({ externalReference, requestedAt }: { externalReference: string; requestedAt: string }): Promise<void>;
  auditCountOfAction({ action }: { action: string }): Promise<number>;
  auditOfAction({ action }: { action: string }): Promise<AuditAction[]>;
  auditDetailsOfTarget({ targetId }: { targetId: string }): Promise<{ detail: string }[]>;
  backdateAuditOfAction({ action, happenedAt }: { action: string; happenedAt: string }): Promise<void>;
};
