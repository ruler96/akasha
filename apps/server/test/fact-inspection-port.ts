export type FactInspectionPort = {
  sourcesWithId: ({ sourceId }: { sourceId: string }) => Promise<{ id: string }[]>;
  factValidTo: ({ factId }: { factId: number }) => Promise<{ validTo: string | null }[]>;
  factStatus: ({ factId }: { factId: number }) => Promise<{ status: string }[]>;
};
