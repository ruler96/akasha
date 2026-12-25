import type { EdgeSourcePlacement, EdgeBacklogSource, EdgeBacklogCursor } from './types/edge-source-catalog.types';

export type EdgeSourceCatalog = {
  placementOf: ({ sourceId }: { sourceId: string }) => Promise<EdgeSourcePlacement | null>;
  backlogPage: ({ after, limit }: { after: EdgeBacklogCursor | null; limit: number }) => Promise<EdgeBacklogSource[]>;
};
