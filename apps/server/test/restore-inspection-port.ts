import type { Domain, Sensitivity } from '@akasha/core';

export type OriginKindTotal = { kind: string; injectionSignal: number; total: number };

export type RedirectRow = { mergeOrigin: string; reviewState: string; survivorNames: string };

export type SplitPartRow = { parent: string; partIndex: number };

export type PreparationRow = { originalSha256: string; status: string; renderedBy: string };

export type RenditionRow = { originalSha256: string; renditionSha256: string };

export type SourceDatesRow = { occurredAt: string | null; originalDate: string | null };

export type BoxFlagsRow = { restricted: number; archived: number };

export type SearchIndexRow = { text: string; kind: string; sourceId: string };

export type SourceBoxRow = { sensitivity: Sensitivity; domain: Domain };

export type RestoreInspectionPort = {
  currentSourceIdOf({ externalReference }: { externalReference: string }): Promise<string | null>;
  sourceIdOf({ externalReference }: { externalReference: string }): Promise<string | null>;
  factIdByObject({ predicate, objectText }: { predicate: string; objectText: string }): Promise<number | null>;
  originKindTotals(): Promise<OriginKindTotal[]>;
  redirectRows(): Promise<RedirectRow[]>;
  redirectsOfLiveEntities(): Promise<number>;
  redirectedEntityIds(): Promise<number[]>;
  ownerApprovedRedirectSources(): Promise<number[]>;
  entityNameTotal({ entityId }: { entityId: number }): Promise<number>;
  splitParts(): Promise<SplitPartRow[]>;
  preparationRows(): Promise<PreparationRow[]>;
  renditionRows(): Promise<RenditionRow[]>;
  entityKindsOf({ name }: { name: string }): Promise<string[]>;
  supersededSourceTotal(): Promise<number>;
  sourceDatesOf({ externalReference }: { externalReference: string }): Promise<SourceDatesRow[]>;
  boxFlagsOf({ slugs }: { slugs: string[] }): Promise<BoxFlagsRow[]>;
  searchIndexRows(): Promise<SearchIndexRow[]>;
  restoreLeftovers(): Promise<number>;
  sourceBoxOf({ sourceId }: { sourceId: string }): Promise<SourceBoxRow[]>;
  boxTotalWithSlug({ slug }: { slug: string }): Promise<number>;
  enrichmentTotalWithText({ text }: { text: string }): Promise<number>;
  enrichmentTotalLongerThan({ length }: { length: number }): Promise<number>;
};
