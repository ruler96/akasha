type SourceVerificationRow = { verifiedAt: string | null };

export type SourceTitleAndBox = { title: string; boxId: number };

export type ChildSourceRow = { id: string; title: string; boxId: number; partIndex: number };

export type BoxSlugRestriction = { slug: string; restricted: number };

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
};
