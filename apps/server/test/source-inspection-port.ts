export type FactObjectValidity = { object: string; validTo: string | null };

export type MediaRow = { sha256: string; mime: string; size: number };

export type SourceInspectionPort = {
  sourceDivergences({ sourceId }: { sourceId: string }): Promise<{ divergences: string }[]>;
  sourceCountByTitle({ title }: { title: string }): Promise<{ total: number }[]>;
  sourceIdsById({ sourceId }: { sourceId: string }): Promise<{ id: string }[]>;
  factObjectValidity({ factId }: { factId: number }): Promise<FactObjectValidity[]>;
  factIdsByPredicate({ predicate }: { predicate: string }): Promise<{ id: number }[]>;
  factStatusesById({ factId }: { factId: number }): Promise<{ status: string }[]>;
  acceptFactsByPredicate({ predicate }: { predicate: string }): Promise<void>;
  mediaRows(): Promise<MediaRow[]>;
  mediaCounts(): Promise<{ total: number }[]>;
};
