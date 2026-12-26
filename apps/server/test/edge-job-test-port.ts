export type EdgeJobRow = { sourceId: string; state: string; contentSha256: string; promptVersion: string; model: string };

export type EdgeJobTestPort = {
  edgeJobRows(): Promise<EdgeJobRow[]>;
  clearEdgeJobs(): Promise<void>;
  insertEdgeJobOfFirstSource({
    contentSha256,
    promptVersion,
    state,
    updatedAt,
  }: {
    contentSha256: string;
    promptVersion: string;
    state: string;
    updatedAt: string;
  }): Promise<void>;
};
